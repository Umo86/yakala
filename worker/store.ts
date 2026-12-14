import { ratings } from "../lib/business";
import { kinds, type Kinds } from "./options";
import { branches, mayBranch } from "./branches";
import type { Config } from "./billing";
import { cancel, counter, mine, reserve, scan, settle } from "./reservations";
import { announce, notices } from "./notices";
import { admin } from "./admin";
import { safety } from "./safety";
import { tools } from "./tools";
import { perks } from "./perks";
import { daily } from "./daily";
import { growth } from "./growth";
import { offers } from "./offers";
import { FLASH, priceAt } from "../lib/features";
export function check(
  ok: unknown,
  status = 400,
  message = "invalid",
): asserts ok {
  if (!ok) throw Response.json({ message, code: message }, { status });
}
const text = (x: unknown, max = 350, min = 1) =>
  typeof x === "string" && x.trim().length >= min && x.length <= max;
const image = (x: string, max: number) =>
  text(x, max) && /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(x);
// Pictures already here: uploads, and the samples shipped with the app.
const stored = /^\/(api\/photo\/[0-9a-f-]{36}|[0-5]\.webp)$/;
/** Moves a new picture into R2 and returns its address. Kept pictures pass through. */
async function keep(env: Config, value: any, max: number, current?: string) {
  if (value === null || value === current || stored.test(value)) return value;
  check(image(value, max), 400, "bad_photo");
  const data = Uint8Array.from(atob(value.split(",")[1]), (c) =>
    c.charCodeAt(0),
  );
  const label = (a: number) => String.fromCharCode(...data.slice(a, a + 4));
  check(label(0) === "RIFF" && label(8) === "WEBP", 400, "bad_photo");
  const key = crypto.randomUUID();
  await env.MEDIA.put(key, data, {
    httpMetadata: { contentType: "image/webp" },
  });
  return "/api/photo/" + key;
}
/** Customers open booking pages from the app, so only plain https addresses are kept. */
const link = (x: unknown) => {
  if (!text(x) || !/^https:\/\/\S+$/.test(x as string)) return false;
  try {
    const url = new URL(x as string);
    return !url.username && url.hostname.includes(".");
  } catch {
    return false;
  }
};
const integer = (x: number, max: number) =>
  Number.isInteger(x) && x >= 1 && x <= max;
export function london(d: Date) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
    .format(d)
    .replace(" ", "T");
}
export const londonDay = (d: Date) => london(d).slice(0, 10);
export function trial(now: Date, months = 3) {
  const d = new Date(london(now) + "Z"),
    day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months + 1, 0);
  d.setUTCDate(Math.min(day, d.getUTCDate()));
  const summer = new Date(+d - 3600000);
  return (
    (london(summer) === d.toISOString().slice(0, 19) ? +summer : +d) +
    now.getUTCMilliseconds()
  );
}
function application(d: any, all: Kinds) {
  const { name, category, address, postcode, phone, hours, logo } = d;
  const registered = d.registered === true;
  check(registered || !all.get(category), 400, "not_registered");
  check(
    text(name, 90, 2) &&
      all.has(category) &&
      text(address, 180, 3) &&
      text(hours) &&
      text(phone, 24) &&
      /^([+]44|0)\d{9,10}$/.test(phone) &&
      text(postcode, 10) &&
      /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/.test(postcode) &&
      (logo === null || stored.test(logo) || image(logo, 90000)),
  );
  return JSON.stringify({
    name: name.trim(),
    category,
    address,
    postcode: postcode.replace(/\s/g, "").replace(/(.{3})$/, " $1"),
    phone,
    hours,
    logo,
    registered,
  });
}
function listing(d: any, all: Kinds) {
  const {
    title,
    price,
    original,
    category,
    stock,
    minutes,
    starts,
    ends,
    tags,
    description,
    allergens,
    use_by,
    best_before,
    photo,
    lat,
    lng,
    bag = false,
    drop = null,
    grams = null,
    flash = false,
    days = null,
    from = null,
    to = null,
    limit = null,
    cap = null,
    serve = null,
  } = d;
  const clock = (x: unknown) =>
    typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
  // Repeating days and limits are for offers shown in the shop, not for stock.
  check(
    (stock === null || (days === null && limit === null && cap === null)) &&
      (days === null
        ? from === null && to === null
        : Array.isArray(days) &&
          days.length > 0 &&
          new Set(days).size === days.length &&
          days.every((n) => integer(n, 7)) &&
          clock(from) &&
          clock(to) &&
          from < to) &&
      [null, "once", "daily"].includes(limit) &&
      (cap === null || integer(cap, 9999)) &&
      [null, "dine_in", "takeaway", "both"].includes(serve),
  );
  check(grams === null || integer(grams, 50000));
  check(
    typeof bag === "boolean" &&
      !(bag && stock === null) &&
      (drop === null ||
        (drop &&
          stock !== null &&
          integer(drop.floor, price - 1) &&
          integer(drop.hours, 12))),
  );
  check(
    text(title, 150, 2) &&
      integer(original, 1000000) &&
      integer(price, original - 1) &&
      all.has(category) &&
      (stock === null || integer(stock, 9999)) &&
      integer(minutes, 1440),
  );
  check(
    text(starts, 30) &&
      text(ends, 30) &&
      Date.parse(ends) > Math.max(Date.now(), Date.parse(starts)),
  );
  check(
    flash === false ||
      (flash === true &&
        stock !== null &&
        drop === null &&
        Date.parse(ends) - Date.parse(starts) <= FLASH),
  );
  check(
    Array.isArray(tags) &&
      tags.length <= 3 &&
      tags.every((t) => ["halal", "vegan", "vegetarian"].includes(t)),
  );
  check(
    text(description, 2000, 0) &&
      text(allergens, 1000, all.get(category) ? 1 : 0),
  );
  for (const day of [use_by, best_before])
    check(
      day === null ||
        (text(day, 10) &&
          /^\d{4}-\d\d-\d\d$/.test(day) &&
          new Date(day).toISOString().startsWith(day)),
    );
  check(!use_by || london(new Date(ends)).slice(0, 10) <= use_by);
  check(
    Number.isFinite(lat) &&
      Math.abs(lat) <= 90 &&
      Number.isFinite(lng) &&
      Math.abs(lng) <= 180,
  );
  return JSON.stringify({
    title,
    price,
    original,
    category,
    stock,
    minutes,
    starts,
    ends,
    tags,
    description,
    allergens,
    use_by,
    best_before,
    photo,
    lat,
    lng,
    bag,
    drop: drop && { floor: drop.floor, hours: drop.hours },
    grams,
    flash,
    days: days && [...days].sort(),
    from,
    to,
    limit,
    cap,
    serve: all.get(category) ? serve : null,
  });
}
/** Food is only posted or changed by somebody who confirms its date. */
const inDate = (details: any, confirmed: unknown, all: Kinds) =>
  check(confirmed === true || !all.get(details.category), 400, "confirm_date");
/** Saves a new deal. A later "opens" keeps it hidden until then. */
export async function insertDeal(
  env: Config,
  uid: string,
  shop: string,
  details: any,
  opens: number,
  confirmed: unknown,
) {
  const all = await kinds(env);
  inDate(details, confirmed, all);
  const q = (sql: string, ...params: any[]) =>
    env.DB.prepare(sql).bind(...params);
  const now = Date.now(),
    data = listing(details, all),
    id = crypto.randomUUID();
  const recent = await q(
    "SELECT count(*) AS n FROM deals WHERE business=? AND created>?",
    shop,
    now - 3600000,
  ).first<{ n: number }>();
  check(recent!.n < 40, 429, "slow_down");
  if (details.flash) {
    const today = await q(
      "SELECT count(*) AS n FROM deals WHERE business=? AND created>? AND json_extract(details,'$.flash')",
      shop,
      now - 86400000,
    ).first<{ n: number }>();
    check(today!.n < 3, 409, "flash_limit");
  }
  const r = await q(
    "INSERT INTO deals(id,business,details,ends,stock,created,opens,announced,confirmed,confirmed_by) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS (" +
      ACCESS +
      ")",
    id,
    shop,
    data,
    Date.parse(details.ends),
    details.stock,
    now,
    opens,
    opens ? 0 : 1,
    confirmed === true ? now : null,
    confirmed === true ? uid : null,
    uid,
    shop,
  ).run();
  check(r.meta.changes, 403);
  if (!opens) await announce(env, id, shop, JSON.parse(data));
}
const ACCESS =
  "SELECT 1 FROM memberships m JOIN active_shops b ON b.id=m.business WHERE m.profile=? AND m.business=?";
export const member = (db: D1Database, uid: string, shop: string) =>
  db.prepare(ACCESS).bind(uid, shop).first();
const USED = "(SELECT count(*) FROM offer_uses WHERE deal=d.id) AS used";
/** Deals anyone can see, or with `early` the ones opening within a day. */
export async function market(db: D1Database, early = false) {
  const now = Date.now();
  const { results } = await db
    .prepare(
      "SELECT d.id,d.business,d.details,d.stock,d.opens," +
        USED +
        ",(SELECT coalesce(sum(quantity*grams),0) FROM reservations WHERE business=b.id AND status='collected') AS rescued,coalesce(b.parent,b.id) AS brand,(SELECT max(until) FROM boosts WHERE deal=d.id) AS boosted,b.featured,b.features,b.stamp_goal,b.stamp_reward,(SELECT round(avg(stars),1) FROM reviews WHERE business=b.id AND hidden=0) AS rating,(SELECT count(*) FROM reviews WHERE business=b.id AND hidden=0) AS ratings,a.details AS store FROM deals d JOIN active_shops b ON d.business=b.id JOIN applications a ON a.id=b.id WHERE d.ended=0 AND d.ends>? AND d.opens<=? " +
        (early
          ? "AND d.opens>? AND d.stock>0 AND NOT coalesce(json_extract(d.details,'$.flash'),0) "
          : "") +
        "ORDER BY d.stock=0,coalesce(boosted,0)>unixepoch()*1000 DESC,d.ends LIMIT 200",
    )
    .bind(now, early ? now + 86400000 : now, ...(early ? [now] : []))
    .all<any>();
  return results.map(present);
}
function present(r: any) {
  const {
    name,
    address,
    postcode,
    hours,
    logo,
    bio,
    publicPhone,
    category,
    pic,
    hygiene,
    booking,
  } = JSON.parse(r.store);
  const details = JSON.parse(r.details);
  return {
    deal: {
      ...details,
      base: details.price,
      price: priceAt(details, Date.now()),
      opens: r.opens,
      stock: r.stock,
      id: r.id,
      business_id: r.business,
      used: r.used,
      boosted: r.boosted > Date.now() ? r.boosted : 0,
    },
    brand: r.brand,
    shop: name,
    logo,
    bio,
    publicPhone,
    booking,
    rescued: r.rescued || 0,
    category,
    address,
    postcode,
    hours,
    pic,
    featured: !!r.featured,
    hygiene,
    rating: r.rating ?? null,
    ratings: r.ratings || 0,
    stamps:
      r.stamp_goal && r.features.includes('"stamps"')
        ? { goal: r.stamp_goal, reward: r.stamp_reward }
        : null,
  };
}
export async function execute(
  env: Config,
  uid: string,
  action: string,
  body: any,
) {
  const db = env.DB;
  const q = (sql: string, ...params: any[]) => db.prepare(sql).bind(...params);
  const user = await q("SELECT * FROM profiles WHERE id=?", uid).first<any>();
  check(user, 403);
  const { details, target, shop, review, verdict, note } = body;
  if (action.startsWith("admin_")) {
    check(user.is_admin, 403);
    return admin(env, uid, action, body);
  }
  switch (action) {
    case "me":
      return {
        uid,
        email: user.email,
        lang: user.lang,
        near: user.near_name,
        early: user.early_until > Date.now(),
        wishes: (
          await q("SELECT product FROM wishes WHERE profile=?", uid).all<any>()
        ).results.map((x) => x.product),
        follows: (
          await q(
            "SELECT business FROM follows WHERE profile=?",
            uid,
          ).all<any>()
        ).results.map((x) => x.business),
        unread: (await q(
          "SELECT count(*) AS n FROM notices WHERE profile=? AND seen=0",
          uid,
        ).first<{ n: number }>())!.n,
        invites: (
          await q(
            "SELECT i.id,json_extract(a.details,'$.name') AS shop FROM invites i JOIN applications a ON a.id=i.business WHERE i.email=?",
            user.email,
          ).all()
        ).results,
        assigned: [
          "customer",
          ...(user.is_admin ? ["admin"] : []),
          ...(
            await q(
              "SELECT DISTINCT role FROM memberships WHERE profile=?",
              uid,
            ).all<any>()
          ).results.map((x) => x.role),
        ],
      };
    case "reserve":
      return reserve(env, uid, body);
    case "my_reservations":
      return mine(env, uid);
    case "cancel_reservation":
      return cancel(env, uid, target);
    case "shop_reservations":
      return counter(env, uid, shop);
    case "scan":
      return scan(env, uid, body);
    case "collect":
      return settle(env, uid, target, "collected");
    case "no_show":
      return settle(env, uid, target, "no_show");
    case "shop_cancel":
      return settle(env, uid, target, "shop_cancelled");
    case "shop_deals":
      check(text(shop));
      return (
        await q(
          "SELECT d.id,d.business,d.details,d.stock,d.opens," +
            USED +
            ",(SELECT max(until) FROM boosts WHERE deal=d.id) AS boosted,a.details AS store FROM deals d JOIN applications a ON a.id=d.business JOIN memberships m ON m.business=d.business WHERE m.profile=? AND d.business=? AND d.ended=0 AND d.ends>? ORDER BY d.ends LIMIT 200",
          uid,
          shop,
          Date.now(),
        ).all<any>()
      ).results.map(present);
    case "applications": {
      check(!review || user.is_admin, 403);
      return (
        await q(
          `SELECT a.id,a.details,a.submitted,a.status,a.applicant,a.reason,a.claim,
            (SELECT json_extract(details,'$.name') FROM applications WHERE id=a.branch_of) AS main_shop,
            CASE WHEN ?2=1 THEN json_extract(p.details,'$.phone') END AS known_phone,
            CASE WHEN ?2=1 THEN (SELECT json_extract(details,'$.name') FROM applications WHERE id=a.invited_by) END AS inviter
           FROM applications a LEFT JOIN prospects p ON p.id=a.claim WHERE a.applicant=?1 OR ?2=1 ORDER BY a.submitted DESC LIMIT 100`,
          uid,
          review ? 1 : 0,
        ).all<any>()
      ).results.map(({ details, ...r }) => ({ ...JSON.parse(details), ...r }));
    }
    case "apply_business": {
      check(details);
      const all = await kinds(env);
      application(details, all);
      if (body.branch) await mayBranch(env, uid, body.branch);
      const id = crypto.randomUUID();
      const recent = await q(
        "SELECT count(*) AS n FROM applications WHERE applicant=? AND submitted>?",
        uid,
        new Date(Date.now() - 86400000).toISOString(),
      ).first<{ n: number }>();
      check(recent!.n < 5, 429, "submission_limit");
      const saved = application(
        { ...details, logo: await keep(env, details.logo, 90000) },
        all,
      );
      try {
        const r = await q(
          `INSERT INTO applications(id,applicant,details,submitted,branch_of,claim,invited_by) SELECT ?,?,?,?,?,
            (SELECT id FROM prospects WHERE id=? AND claimed IS NULL),
            (SELECT id FROM businesses b WHERE ref_code=? AND suspended=0 AND NOT EXISTS (SELECT 1 FROM memberships WHERE business=b.id AND profile=?))
           WHERE (SELECT count(*) FROM applications WHERE applicant=? AND submitted>?)<5`,
          id,
          uid,
          saved,
          new Date().toISOString(),
          body.branch || null,
          text(body.claim, 80) ? body.claim : null,
          !body.branch && text(body.from, 8) ? body.from.toUpperCase() : null,
          uid,
          uid,
          new Date(Date.now() - 86400000).toISOString(),
        ).run();
        check(r.meta.changes, 429, "submission_limit");
      } catch (e) {
        if (String(e).includes("UNIQUE")) check(false, 409, "duplicate");
        throw e;
      }
      return id;
    }
    case "review_business": {
      check(user.is_admin, 403);
      check(
        text(target) &&
          (verdict === "approved" ||
            (verdict === "rejected" && text(note, 500))),
      );
      const now = new Date();
      // Two people may claim the same prepared profile. Only one can be approved.
      const free =
        verdict === "approved"
          ? " AND NOT EXISTS (SELECT 1 FROM prospects WHERE id=applications.claim AND claimed IS NOT NULL)"
          : "";
      const [logged] = await db.batch([
        q(
          "INSERT INTO audit(admin,action,target,label,note,created) SELECT ?,?,id,json_extract(details,'$.name'),?,? FROM applications WHERE id=? AND status='pending' AND applicant<>?" +
            free,
          uid,
          verdict,
          verdict === "approved" ? "" : note,
          +now,
          target,
          uid,
        ),
        q(
          "UPDATE applications SET status=?,reason=?,reviewer=?,reviewed=? WHERE id=? AND status='pending' AND applicant<>?" +
            free,
          verdict,
          verdict === "approved" ? null : note,
          uid,
          +now,
          target,
          uid,
        ),
        q(
          "UPDATE prospects SET claimed=?,shown=0 WHERE claimed IS NULL AND id=(SELECT claim FROM applications WHERE id=? AND status='approved')",
          +now,
          target,
        ),
      ]);
      check(logged.meta.changes, 409);
      return true;
    }
    case "profile": {
      check(
        text(shop) &&
          details &&
          text(details.bio, 300, 0) &&
          text(details.hours, 350, 3) &&
          typeof details.publicPhone === "string" &&
          (details.publicPhone === "" ||
            /^([+]44|0)\d{9,10}$/.test(details.publicPhone)) &&
          (details.hygiene === undefined ||
            ratings.includes(details.hygiene)) &&
          (!details.booking || link(details.booking)),
      );
      const result = await q(
        "UPDATE applications SET details=json_set(details,'$.bio',?,'$.hours',?,'$.publicPhone',?,'$.booking',coalesce(?,json_extract(details,'$.booking'),''),'$.hygiene',coalesce(?,json_extract(details,'$.hygiene'),''),'$.registered',json(CASE WHEN ? OR json_extract(details,'$.registered') THEN 'true' ELSE 'false' END)) WHERE id=? AND EXISTS (SELECT 1 FROM memberships WHERE profile=? AND business=? AND role='owner')",
        details.bio,
        details.hours,
        details.publicPhone,
        details.booking ?? null,
        details.hygiene ?? null,
        details.registered === true ? 1 : 0,
        shop,
        uid,
        shop,
      ).run();
      check(result.meta.changes, 403);
      return true;
    }
    case "my_shops":
      return (
        await q(
          "SELECT b.id,a.details,b.parent,(SELECT json_extract(details,'$.name') FROM applications WHERE id=b.parent) AS main_shop,b.trial_end,b.subscription,b.suspended,b.suspend_reason,b.free_until,b.tell_followers,b.nudge,b.features,b.stamp_goal,b.stamp_reward,(SELECT count(*) FROM follows WHERE business=b.id) AS followers,(SELECT coalesce(sum(quantity*grams),0) FROM reservations WHERE business=b.id AND status='collected') AS rescued,(SELECT json_object('lat',json_extract(details,'$.lat'),'lng',json_extract(details,'$.lng')) FROM deals WHERE business=b.id AND json_extract(details,'$.lat') IS NOT NULL ORDER BY created DESC LIMIT 1) AS spot,m.role,s.id AS enabled FROM memberships m JOIN businesses b ON m.business=b.id JOIN applications a ON a.id=b.id LEFT JOIN active_shops s ON s.id=b.id WHERE profile=?",
          uid,
        ).all<any>()
      ).results.map((r) => ({
        ...JSON.parse(r.details),
        id: r.id,
        enabled: !!r.enabled,
        suspended: r.suspended ? r.suspend_reason : null,
        free_until: r.free_until,
        followers: r.followers,
        rescued: r.rescued,
        tell: !!r.tell_followers,
        nudge: r.nudge,
        // Known from its last deal, so posting does not look the postcode up again.
        spot: r.spot ? JSON.parse(r.spot) : null,
        features: JSON.parse(r.features),
        rule: { goal: r.stamp_goal, reward: r.stamp_reward },
        role: r.role,
        parent: r.parent,
        main_shop: r.main_shop,
        ...(r.role === "owner"
          ? { trial_end: r.trial_end, customer: !!r.subscription }
          : {}),
      }));
    case "publish_deal": {
      check(details && text(shop) && (!target || text(target)));
      const all = await kinds(env);
      listing(details, all);
      inDate(details, body.confirmed, all);
      check(await q(ACCESS, uid, shop).first(), 403);
      const now = Date.now(),
        ends = Date.parse(details.ends),
        opens = body.opens ? Date.parse(body.opens) : 0;
      check(
        !opens || (opens > now && opens < ends && opens < now + 31 * 86400000),
        400,
        "bad_opens",
      );
      const on = JSON.parse(
        (await q("SELECT features FROM businesses WHERE id=?", shop).first(
          "features",
        ))!,
      );
      // A deal keeps the extras it already has after one is switched off.
      const may = (name: string, had: unknown) =>
        check(had || on.includes(name), 403, "feature_off");
      if (target) {
        const old = await q(
          "SELECT json_extract(details,'$.photo') AS photo,json_extract(details,'$.bag') AS bag,json_extract(details,'$.drop.floor') AS floor,json_extract(details,'$.flash') AS flash,ends,stock,opens FROM deals WHERE id=? AND business=?",
          target,
          shop,
        ).first<any>();
        check(old && (old.stock === null) === (details.stock === null), 403);
        if (details.bag) may("bags", old.bag);
        if (details.drop) may("drops", old.floor);
        const waiting = old.opens > now;
        // Customers were shown a countdown, so a live flash deal never gets longer.
        check(!old.flash || waiting || ends <= old.ends, 409, "flash_end");
        // Apply the change staff made, so reservations since the form opened still count.
        const change = details.stock === null ? 0 : details.stock - body.seen;
        check(Number.isInteger(change));
        const data = listing(
          {
            ...details,
            flash: !!old.flash,
            photo: await keep(env, details.photo, 400000, old.photo),
          },
          all,
        );
        const r = await q(
          "UPDATE deals SET details=?,ends=?,opens=?,stock=stock+?,confirmed=?,confirmed_by=? WHERE id=? AND business=? AND ended=0 AND ends>? AND (stock IS NULL OR stock+?>=0)",
          data,
          ends,
          waiting ? opens : old.opens,
          change,
          body.confirmed === true ? now : null,
          body.confirmed === true ? uid : null,
          target,
          shop,
          now,
          change,
        ).run();
        check(r.meta.changes, 409, "stock_changed");
        return true;
      }
      check(details.photo, 400, "bad_photo");
      if (details.bag) may("bags", false);
      if (details.drop) may("drops", false);
      if (details.flash) may("flash", false);
      if (opens) may("schedule", false);
      await insertDeal(
        env,
        uid,
        shop,
        { ...details, photo: await keep(env, details.photo, 400000) },
        opens,
        body.confirmed,
      );
      return true;
    }
    case "end_deal": {
      check(text(target));
      const r = await q(
        "UPDATE deals SET ended=1 WHERE id=? AND business IN (SELECT business FROM memberships WHERE profile=?)",
        target,
        uid,
      ).run();
      check(r.meta.changes, 403);
      return true;
    }
    default: {
      for (const part of [
        tools,
        perks,
        safety,
        daily,
        growth,
        offers,
        branches,
      ]) {
        const done = await part(env, user, action, body);
        if (done !== undefined) return done;
      }
      return notices(env, uid, action, body);
    }
  }
}
