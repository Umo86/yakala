import { SignJWT, importJWK } from "jose";
import type { Config } from "./billing";
import { check } from "./store";
import { categories } from "../lib/business";
import { fold, wording, type Notice } from "../lib/notices";
import { inDeal } from "../lib/products";
import en from "../messages/en.json";
import tr from "../messages/tr.json";
const MINUTE = 60000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR;
const bind = (env: Config, sql: string, ...params: unknown[]) =>
  env.DB.prepare(sql).bind(...params);
const id = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0 && x.length < 80;
const parse = (r: any): Notice => ({ ...r, data: JSON.parse(r.data) });

// Alerts are only ever posted to the browser makers' own push services.
const services =
  /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com))$/;
function pushAddress(value: unknown) {
  check(typeof value === "string" && value.length < 1000);
  const url = URL.canParse(value) ? new URL(value) : null;
  check(url?.protocol === "https:" && !url.port && services.test(url.hostname));
  return url.toString();
}

export async function notices(
  env: Config,
  uid: string,
  action: string,
  body: any,
) {
  const { target, shop } = body,
    now = Date.now();
  switch (action) {
    case "inbox": {
      const { results } = await bind(
        env,
        "SELECT id,kind,data,created,seen FROM notices WHERE profile=? ORDER BY id DESC LIMIT 50",
        uid,
      ).all<any>();
      return results.map(parse);
    }
    case "seen":
      check(Number.isInteger(target));
      await bind(
        env,
        "UPDATE notices SET seen=1 WHERE profile=? AND id<=? AND seen=0",
        uid,
        target,
      ).run();
      return true;
    // The phone asks for the wording itself, so push services never see it.
    case "alerts": {
      const { results } = await bind(
        env,
        "SELECT n.id,n.kind,n.data,n.created,n.seen,p.lang FROM notices n JOIN profiles p ON p.id=n.profile WHERE n.profile=? AND n.seen=0 AND n.sent=1 AND n.created>? ORDER BY n.id DESC LIMIT 3",
        uid,
        now - 15 * MINUTE,
      ).all<any>();
      return results.map((r) => {
        const n = parse(r);
        return {
          id: n.id,
          deal: n.data.deal || null,
          ...wording(n, r.lang === "tr" ? tr : en),
        };
      });
    }
    case "alert_settings": {
      const row = await bind(
        env,
        "SELECT lang,want_reminders,want_shops,want_searches,want_orders,want_tips,EXISTS (SELECT 1 FROM memberships WHERE profile=profiles.id) AS runs_shop FROM profiles WHERE id=?",
        uid,
      ).first<any>();
      const follows = await bind(
        env,
        "SELECT f.business AS id,json_extract(a.details,'$.name') AS name FROM follows f JOIN applications a ON a.id=f.business WHERE f.profile=? ORDER BY name LIMIT 200",
        uid,
      ).all<any>();
      const searches = await bind(
        env,
        "SELECT id,words,category,max,radius,tags FROM searches WHERE profile=? ORDER BY created DESC",
        uid,
      ).all<any>();
      return {
        ...row,
        follows: follows.results,
        searches: searches.results.map((s) => ({
          ...s,
          tags: JSON.parse(s.tags),
        })),
        key: env.VAPID_KEY ? publicKey(env.VAPID_KEY) : null,
      };
    }
    case "set_alerts": {
      const fields = [
        "want_reminders",
        "want_shops",
        "want_searches",
        "want_orders",
        "want_tips",
      ].filter((k) => k in body);
      for (const k of fields) {
        check(typeof body[k] === "boolean");
        await bind(
          env,
          `UPDATE profiles SET ${k}=? WHERE id=?`,
          +body[k],
          uid,
        ).run();
      }
      if ("lang" in body) {
        check(["en", "tr"].includes(body.lang));
        await bind(
          env,
          "UPDATE profiles SET lang=? WHERE id=?",
          body.lang,
          uid,
        ).run();
      }
      return true;
    }
    case "add_device": {
      const endpoint = pushAddress(body.endpoint);
      await bind(
        env,
        "INSERT INTO devices VALUES(?,?,?) ON CONFLICT(endpoint) DO UPDATE SET profile=excluded.profile,created=excluded.created",
        endpoint,
        uid,
        now,
      ).run();
      // Keep the five most recent phones or browsers.
      await bind(
        env,
        "DELETE FROM devices WHERE profile=? AND endpoint NOT IN (SELECT endpoint FROM devices WHERE profile=? ORDER BY created DESC LIMIT 5)",
        uid,
        uid,
      ).run();
      return true;
    }
    case "drop_device":
      check(typeof body.endpoint === "string");
      await bind(
        env,
        "DELETE FROM devices WHERE endpoint=? AND profile=?",
        body.endpoint,
        uid,
      ).run();
      return true;
    case "follow": {
      check(id(shop) && typeof body.on === "boolean");
      if (!body.on)
        await bind(
          env,
          "DELETE FROM follows WHERE profile=? AND business=?",
          uid,
          shop,
        ).run();
      else
        await bind(
          env,
          "INSERT INTO follows SELECT ?,id FROM businesses WHERE id=? AND (SELECT count(*) FROM follows WHERE profile=?)<200 ON CONFLICT DO NOTHING",
          uid,
          shop,
          uid,
        ).run();
      return true;
    }
    case "wait": {
      check(id(target));
      // Nothing is saved when it is already back, so the customer can just reserve.
      const saved = await bind(
        env,
        "INSERT INTO waits SELECT ?,id FROM deals WHERE id=? AND ended=0 AND ends>? AND opens<=unixepoch()*1000 AND stock=0 AND (SELECT count(*) FROM waits WHERE profile=?)<50 ON CONFLICT DO UPDATE SET deal=excluded.deal",
        uid,
        target,
        now,
        uid,
      ).run();
      check(saved.meta.changes, 409, "closed");
      return true;
    }
    case "save_search": {
      const { words, category, max, radius, tags, lat, lng } = body;
      const number = (x: unknown, top: number) =>
        x === null || (Number.isFinite(x) && Number(x) > 0 && Number(x) <= top);
      check(
        typeof words === "string" &&
          words.length <= 80 &&
          (category === "" || categories.includes(category)) &&
          (fold(words) || category) &&
          number(max, 1000000) &&
          number(radius, 100) &&
          Array.isArray(tags) &&
          tags.length <= 3 &&
          tags.every((k) => ["halal", "vegan", "vegetarian"].includes(k)) &&
          Number.isFinite(lat) &&
          Math.abs(lat) <= 90 &&
          Number.isFinite(lng) &&
          Math.abs(lng) <= 180,
      );
      const saved = await bind(
        env,
        "INSERT INTO searches SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM searches WHERE profile=?)<10",
        crypto.randomUUID(),
        uid,
        words.trim(),
        fold(words),
        category,
        max,
        radius,
        JSON.stringify(tags),
        // About 100 metres: enough for a search, less than an exact home address.
        Math.round(lat * 1000) / 1000,
        Math.round(lng * 1000) / 1000,
        now,
        uid,
      ).run();
      check(saved.meta.changes, 409, "search_limit");
      return true;
    }
    case "drop_search":
      check(id(target));
      await bind(
        env,
        "DELETE FROM searches WHERE id=? AND profile=?",
        target,
        uid,
      ).run();
      return true;
    case "tell_followers": {
      check(id(shop) && typeof body.on === "boolean");
      const done = await bind(
        env,
        "UPDATE businesses SET tell_followers=? WHERE id=? AND EXISTS (SELECT 1 FROM memberships WHERE business=businesses.id AND profile=? AND role='owner')",
        +body.on,
        shop,
        uid,
      ).run();
      check(done.meta.changes, 403);
      return true;
    }
    default:
      check(false, 404);
  }
}

/**
 * Tells people about a new deal: those near a flash deal, followers, and those
 * waiting for the product or with a matching saved search. One message each.
 */
export async function announce(
  env: Config,
  deal: string,
  shop: string,
  d: any,
) {
  const now = Date.now();
  const about = await bind(
    env,
    "SELECT json_extract(details,'$.name') AS name FROM applications WHERE id=?",
    shop,
  ).first<{ name: string }>();
  const data = JSON.stringify({ title: d.title, shop: about!.name, deal });
  const north = 69,
    east = 69 * Math.cos((d.lat * Math.PI) / 180);
  if (d.flash)
    await bind(
      env,
      `INSERT INTO notices(profile,kind,ref,data,created)
       SELECT p.id,'flash',?,?,? FROM profiles p
       WHERE p.near_lat IS NOT NULL AND p.suspended=0
        AND ((p.near_lat-?)*?)*((p.near_lat-?)*?)+((p.near_lng-?)*?)*((p.near_lng-?)*?)<=1
        AND (SELECT count(*) FROM notices WHERE profile=p.id AND kind='flash' AND created>?)<3
       ON CONFLICT DO NOTHING`,
      "deal:" + deal,
      JSON.stringify({
        title: d.title,
        shop: about!.name,
        deal,
        time: Date.parse(d.ends),
      }),
      now,
      d.lat,
      north,
      d.lat,
      north,
      d.lng,
      east,
      d.lng,
      east,
      now - DAY,
    ).run();
  // At most one message to followers every three hours, and only if the owner opted in.
  const turn = await bind(
    env,
    "UPDATE businesses SET told=? WHERE id=? AND tell_followers=1 AND told<=?",
    now,
    shop,
    now - 3 * HOUR,
  ).run();
  if (turn.meta.changes)
    await bind(
      env,
      "INSERT INTO notices(profile,kind,ref,data,created) SELECT f.profile,'followed',?,?,? FROM follows f JOIN profiles p ON p.id=f.profile WHERE f.business=? AND p.want_shops=1 AND p.suspended=0 ON CONFLICT DO NOTHING",
      "deal:" + deal,
      data,
      now,
      shop,
    ).run();
  const kinds = inDeal(d);
  if (kinds.length)
    await bind(
      env,
      `INSERT INTO notices(profile,kind,ref,data,created)
       SELECT DISTINCT w.profile,'wish',?,?,? FROM wishes w JOIN profiles p ON p.id=w.profile
       WHERE w.product IN (SELECT value FROM json_each(?)) AND p.want_searches=1 AND p.suspended=0
        AND (SELECT count(*) FROM notices WHERE profile=w.profile AND kind IN ('match','wish') AND created>?)<5
       ON CONFLICT DO NOTHING`,
      "deal:" + deal,
      data,
      now,
      JSON.stringify(kinds),
      now - DAY,
    ).run();
  await bind(
    env,
    `INSERT INTO notices(profile,kind,ref,data,created)
     SELECT DISTINCT s.profile,'match',?,?,? FROM searches s JOIN profiles p ON p.id=s.profile
     WHERE p.want_searches=1 AND p.suspended=0
      AND (s.needle='' OR instr(?,s.needle)>0) AND (s.category='' OR s.category=?)
      AND (s.max IS NULL OR s.max>=?)
      AND NOT EXISTS (SELECT 1 FROM json_each(s.tags) WHERE value NOT IN (SELECT value FROM json_each(?)))
      AND (s.radius IS NULL OR ((s.lat-?)*?)*((s.lat-?)*?)+((s.lng-?)*?)*((s.lng-?)*?)<=s.radius*s.radius)
      AND (SELECT count(*) FROM notices WHERE profile=s.profile AND kind IN ('match','wish') AND created>?)<5
     ON CONFLICT DO NOTHING`,
    "deal:" + deal,
    data,
    now,
    fold([d.title, d.description, about!.name].join(" ")),
    d.category,
    d.price,
    JSON.stringify(d.tags),
    d.lat,
    north,
    d.lat,
    north,
    d.lng,
    east,
    d.lng,
    east,
    now - DAY,
  ).run();
}
/** Warns once, shortly before time runs out. Very short windows get no warning. */
export const remind = (env: Config, now: number) =>
  bind(
    env,
    `INSERT INTO notices(profile,kind,ref,data,created)
     SELECT r.customer,'reminder','reminder:'||r.id,
      json_object('title',r.title,'shop',json_extract(a.details,'$.name'),'time',r.expires),?
     FROM reservations r JOIN applications a ON a.id=r.business JOIN profiles p ON p.id=r.customer JOIN settings s
     WHERE r.status='reserved' AND p.want_reminders=1 AND r.starts<=? AND r.expires>? AND r.expires<=?+s.reminder_minutes*60000
      AND r.expires-MAX(r.starts,r.created)>s.reminder_minutes*60000
     ON CONFLICT DO NOTHING`,
    now,
    now,
    now,
    now,
  ).run();

const raw = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
/** VAPID_KEY holds "x.y.d" of a P-256 key. Browsers want 0x04, x and y. */
function publicKey(secret: string) {
  const [x, y] = secret.split(".");
  const key = new Uint8Array([4, ...raw(x), ...raw(y)]);
  return btoa(String.fromCharCode(...key))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
/** Wakes the phones of everyone with a new notice. Each notice is claimed once. */
export async function deliver(env: Config) {
  for (let round = 0; round < 10; round++) {
    const { results } = await bind(
      env,
      "UPDATE notices SET sent=1 WHERE id IN (SELECT id FROM notices WHERE sent=0 ORDER BY id LIMIT ?) RETURNING profile,created",
      100,
    ).all<{ profile: string; created: number }>();
    if (!results.length) return;
    if (!env.VAPID_KEY) continue;
    const people = new Set(
      results
        .filter((r) => r.created > Date.now() - 10 * MINUTE)
        .map((r) => r.profile),
    );
    const { results: devices } = await bind(
      env,
      "SELECT endpoint FROM devices WHERE profile IN (SELECT value FROM json_each(?))",
      JSON.stringify([...people]),
    ).all<{ endpoint: string }>();
    await Promise.all(devices.map(({ endpoint }) => wake(env, endpoint)));
    if (results.length < 100) return;
  }
}
async function wake(env: Config, endpoint: string) {
  try {
    const [x, y, d] = env.VAPID_KEY!.split(".");
    const key = await importJWK({ kty: "EC", crv: "P-256", x, y, d }, "ES256");
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", typ: "JWT" })
      .setAudience(new URL(endpoint).origin)
      .setExpirationTime("2h")
      .setSubject(
        env.EMAIL_FROM
          ? "mailto:" + env.EMAIL_FROM
          : "https://yakala.yakala.workers.dev",
      )
      .sign(key);
    const res = await fetch(endpoint, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: {
        authorization: `vapid t=${token}, k=${publicKey(env.VAPID_KEY!)}`,
        ttl: "900",
        urgency: "high",
      },
    });
    // The customer switched alerts off or removed the app.
    if (res.status === 404 || res.status === 410)
      await bind(env, "DELETE FROM devices WHERE endpoint=?", endpoint).run();
    else if (!res.ok) console.error("Push refused", res.status);
  } catch (e) {
    console.error("Push failed", e);
  }
}
export const tidyNotices = (env: Config, now: number) =>
  bind(env, "DELETE FROM notices WHERE created<?", now - 60 * DAY).run();
