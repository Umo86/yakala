import type { Config } from "./billing";
import { check } from "./store";
import { reasons } from "../lib/business";
const DAY = 86400000;
const id = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0 && x.length < 80;

/** Lets any signed-in person tell Yakala about a shop or one of its deals. */
export async function safety(
  env: Config,
  user: any,
  action: string,
  body: any,
) {
  if (action !== "report_problem") return;
  const q = (sql: string, ...params: unknown[]) =>
    env.DB.prepare(sql).bind(...params);
  const { shop, target = null, reason } = body,
    now = Date.now(),
    words = typeof body.words === "string" ? body.words.trim() : "";
  check(
    id(shop) &&
      (target === null || id(target)) &&
      reasons.includes(reason) &&
      words.length >= 5 &&
      words.length <= 500,
  );
  const known = await q(
    "SELECT 1 FROM businesses WHERE id=?1 AND (?2 IS NULL OR EXISTS (SELECT 1 FROM deals WHERE id=?2 AND business=?1))",
    shop,
    target,
  ).first();
  check(known, 404);
  const made = await q(
    "INSERT INTO reports(reporter,business,deal,reason,words,created) SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM reports WHERE reporter=? AND created>?)<10 ON CONFLICT DO NOTHING",
    user.id,
    shop,
    target,
    reason,
    words,
    now,
    user.id,
    now - DAY,
  ).run();
  if (!made.meta.changes) {
    const waiting = await q(
      "SELECT 1 FROM reports WHERE reporter=? AND business=? AND deal IS ? AND closed IS NULL",
      user.id,
      shop,
      target,
    ).first();
    check(waiting, 429, "slow_down");
    check(false, 409, "already_reported");
  }
  return true;
}
