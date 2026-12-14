import type { Config } from "./billing";
import { check, londonDay } from "./store";
import { priceAt } from "../lib/features";
import { pick, random, same, sign } from "./secure";
import { rewardToken } from "./perks";
const HOUR = 3600000,
  GRACE = 5 * 60000;
// No characters that are easily confused when read aloud or typed.
const LETTERS = "ACDEFGHJKLMNPQRTUVWXY34679";
const id = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0 && x.length < 80;
const bind = (env: Config, sql: string, ...params: unknown[]) =>
  env.DB.prepare(sql).bind(...params);
const token = async (env: Config, nonce: string) =>
  "yakala." +
  nonce +
  "." +
  (await sign(env.APP_SECRET, "qr:" + nonce)).slice(0, 32);

/** Stock, strikes and bans are applied by database triggers in the same statement. */
export const expire = (env: Config, now = Date.now()) =>
  bind(
    env,
    "UPDATE reservations SET status='expired',settled=? WHERE status='reserved' AND expires<=?",
    now,
    now,
  ).run();

export async function reserve(env: Config, uid: string, body: any) {
  const { target, quantity } = body,
    now = Date.now();
  check(
    id(target) && Number.isInteger(quantity) && quantity > 0 && quantity <= 99,
  );
  await expire(env, now);
  const key = crypto.randomUUID();
  // The price may be falling, so fix today's price for this customer now.
  const deal = await bind(
    env,
    "SELECT details FROM deals WHERE id=?",
    target,
  ).first<{ details: string }>();
  check(deal, 409, "sold_out");
  // One statement checks every rule and takes the stock, so two customers
  // can never be given the same last item.
  const made = await bind(
    env,
    `INSERT INTO reservations(id,deal,business,customer,quantity,price,title,created,starts,expires,code,nonce,original,grams)
     SELECT ?,d.id,d.business,p.id,?,?,json_extract(d.details,'$.title'),?,
      MAX(?,unixepoch(json_extract(d.details,'$.starts'))*1000,d.opens),
      MIN(d.ends,MAX(?,unixepoch(json_extract(d.details,'$.starts'))*1000,d.opens)+json_extract(d.details,'$.minutes')*60000),?,?,
      json_extract(d.details,'$.original'),coalesce(json_extract(d.details,'$.grams'),0)
     FROM deals d JOIN active_shops b ON b.id=d.business JOIN profiles p ON p.id=? JOIN settings s
     WHERE d.id=? AND d.ended=0 AND d.ends>? AND d.details=?
      AND (d.opens<=? OR (p.early_until>? AND d.opens<=? AND NOT coalesce(json_extract(d.details,'$.flash'),0)))
      AND d.stock>=? AND p.banned_until<=?
      AND (SELECT count(*) FROM reservations WHERE customer=p.id AND status='reserved')<s.max_open+(p.extra_until>?)
      AND (SELECT count(*) FROM reservations WHERE customer=p.id AND created>?)<10`,
    key,
    quantity,
    priceAt(JSON.parse(deal.details), now),
    now,
    now,
    now,
    pick(LETTERS, 6),
    random(16),
    uid,
    target,
    now,
    deal.details,
    now,
    now,
    now + 24 * HOUR,
    quantity,
    now,
    now,
    now - HOUR,
  ).run();
  if (made.meta.changes) return key;
  const why = await bind(
    env,
    `SELECT p.banned_until>? AS banned,
      (SELECT count(*) FROM reservations WHERE customer=p.id AND status='reserved')>=s.max_open+(p.extra_until>?) AS full,
      (SELECT count(*) FROM reservations WHERE customer=p.id AND created>?)>=10 AS many
     FROM profiles p JOIN settings s WHERE p.id=?`,
    now,
    now,
    now - HOUR,
    uid,
  ).first<any>();
  check(!why?.banned, 403, "banned");
  check(!why?.full, 409, "open_limit");
  check(!why?.many, 429, "slow_down");
  check(false, 409, "sold_out");
}

export async function mine(env: Config, uid: string) {
  const now = Date.now();
  await expire(env, now);
  const { results } = await bind(
    env,
    `SELECT r.id,r.title,r.quantity,r.price,r.status,r.created,r.starts,r.expires,r.code,r.nonce,r.settled,
      v.stars,v.words,v.reply,v.hidden AS review_hidden,
      EXISTS (SELECT 1 FROM memberships WHERE profile=r.customer AND business=r.business) AS staff,
      json_extract(d.details,'$.photo') AS photo,json_extract(a.details,'$.name') AS shop,
      json_extract(a.details,'$.address')||', '||json_extract(a.details,'$.postcode') AS address
     FROM reservations r JOIN deals d ON d.id=r.deal JOIN applications a ON a.id=r.business
      LEFT JOIN reviews v ON v.reservation=r.id
     WHERE r.customer=? ORDER BY r.status='reserved' DESC,r.created DESC LIMIT 40`,
    uid,
  ).all<any>();
  const standing = await bind(
    env,
    `SELECT p.banned_until,s.strike_limit,s.strike_days,s.ban_days,
      (SELECT count(*) FROM strikes WHERE customer=p.id AND waived=0 AND expires>?) AS strikes
     FROM profiles p JOIN settings s WHERE p.id=?`,
    now,
    uid,
  ).first<any>();
  const strikes = await bind(
    env,
    "SELECT s.id,r.title,json_extract(a.details,'$.name') AS shop,r.status,s.created,s.expires,s.appeal,s.answer FROM strikes s JOIN reservations r ON r.id=s.reservation JOIN applications a ON a.id=r.business WHERE s.customer=? AND s.waived=0 AND s.expires>? ORDER BY s.created DESC",
    uid,
    now,
  ).all();
  return {
    now,
    ...standing,
    strike_rows: strikes.results,
    rows: await Promise.all(
      results.map(async ({ nonce, code, ...r }) =>
        r.status === "reserved"
          ? { ...r, code, token: await token(env, nonce) }
          : r,
      ),
    ),
  };
}
export async function cancel(env: Config, uid: string, target: unknown) {
  check(id(target));
  const now = Date.now();
  await expire(env, now);
  const done = await bind(
    env,
    "UPDATE reservations SET status='cancelled',settled=? WHERE id=? AND customer=? AND status='reserved'",
    now,
    target,
    uid,
  ).run();
  check(done.meta.changes, 409, "closed");
  return true;
}

// Staff see what to hand over, never who the customer is.
const COUNTER =
  "SELECT r.id,r.title,r.quantity,r.price,r.status,r.starts,r.expires,r.settled,r.code FROM reservations r JOIN memberships m ON m.business=r.business AND m.profile=? ";
export async function counter(env: Config, uid: string, shop: unknown) {
  check(id(shop));
  const now = Date.now();
  await expire(env, now);
  const { results } = await bind(
    env,
    COUNTER +
      "WHERE r.business=? ORDER BY r.status='reserved' DESC,r.created DESC LIMIT 100",
    uid,
    shop,
  ).all<any>();
  return { now, rows: results };
}
export async function scan(env: Config, uid: string, body: any) {
  const { shop, payload } = body,
    now = Date.now();
  check(
    id(shop) && typeof payload === "string" && payload.length < 120,
    400,
    "bad_scan",
  );
  const member = await bind(
    env,
    "SELECT role FROM memberships WHERE profile=? AND business=?",
    uid,
    shop,
  ).first();
  check(member, 403);
  await expire(env, now);
  const text = payload.trim();
  const typed = text.toUpperCase().replace(/[\s-]/g, ""),
    signed = text.startsWith("yakala-reward.");
  // Reward codes start with S, which reservation codes never contain.
  if (signed || /^S[A-Z0-9]{5}$/.test(typed)) {
    const key = text.split(".")[1] || "";
    check(!signed || same(text, await rewardToken(env, key)), 400, "bad_scan");
    const find = "SELECT id,words,used,business FROM rewards WHERE ";
    const reward = await (
      signed
        ? bind(env, find + "id=?", key)
        : bind(
            env,
            find +
              "code=? AND business=? ORDER BY used IS NOT NULL,created LIMIT 1",
            typed,
            shop,
          )
    ).first<any>();
    check(reward, 404, "bad_scan");
    check(reward.business === shop, 409, "other_shop");
    const { id, words, used } = reward;
    return { now, reward: { id, words, used: !!used } };
  }
  let row: any;
  if (text.startsWith("yakala.")) {
    const nonce = text.split(".")[1] || "";
    check(same(text, await token(env, nonce)), 400, "bad_scan");
    const found = await bind(
      env,
      "SELECT business FROM reservations WHERE nonce=?",
      nonce,
    ).first<{ business: string }>();
    check(found, 404, "bad_scan");
    check(found.business === shop, 409, "other_shop");
    row = await bind(env, COUNTER + "WHERE r.nonce=?", uid, nonce).first();
  } else
    row = await bind(
      env,
      COUNTER +
        "WHERE r.business=? AND r.code=? ORDER BY r.status='reserved' DESC,r.created DESC LIMIT 1",
      uid,
      shop,
      typed,
    ).first();
  check(row, 404, "bad_scan");
  row = { ...row };
  // A customer already at the till gets time to pay, but never past a use-by date.
  if (row.status === "reserved" && row.expires < now + GRACE) {
    const deal = await bind(
      env,
      "SELECT json_extract(d.details,'$.use_by') AS day FROM reservations r JOIN deals d ON d.id=r.deal WHERE r.id=?",
      row.id,
    ).first<{ day: string | null }>();
    if (!deal?.day || londonDay(new Date(now + GRACE)) <= deal.day) {
      await bind(
        env,
        "UPDATE reservations SET expires=? WHERE id=? AND status='reserved'",
        now + GRACE,
        row.id,
      ).run();
      row.expires = now + GRACE;
    }
  }
  return { now, row };
}
export async function settle(
  env: Config,
  uid: string,
  target: unknown,
  status: "collected" | "no_show" | "shop_cancelled",
) {
  check(id(target));
  const now = Date.now();
  await expire(env, now);
  const done = await bind(
    env,
    `UPDATE reservations SET status=?,settled=? WHERE id=? AND status='reserved'
     AND business IN (SELECT business FROM memberships WHERE profile=?)
     AND (?<>'no_show' OR starts<=?)`,
    status,
    now,
    target,
    uid,
    status,
    now,
  ).run();
  check(done.meta.changes, 409, "closed");
  return true;
}
