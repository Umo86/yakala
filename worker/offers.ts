import type { Config } from "./billing";
import { check, londonDay, market } from "./store";
import { openNow, SHOWING } from "../lib/features";
const DAY = 86400000;
const bind = (env: Config, sql: string, ...params: unknown[]) =>
  env.DB.prepare(sql).bind(...params);

/** Using limited offers in the shop, and first pick of tomorrow's deals. */
export async function offers(
  env: Config,
  user: { id: string; early_until: number },
  action: string,
  body: any,
) {
  const now = Date.now(),
    uid = user.id;
  switch (action) {
    case "early_deals":
      return user.early_until > now ? market(env.DB, true) : [];
    case "use_offer": {
      const { target } = body;
      check(typeof target === "string" && target.length < 80);
      const row = await bind(
        env,
        "SELECT d.details FROM deals d JOIN active_shops b ON b.id=d.business WHERE d.id=? AND d.stock IS NULL AND d.ended=0 AND d.ends>? AND d.opens<=?",
        target,
        now,
        now,
      ).first<{ details: string }>();
      check(row, 409, "offer_gone");
      const d = JSON.parse(row.details);
      check(d.limit || d.cap);
      // Reopening the screen a moment later shows the same use, not a new one.
      const again = await bind(
        env,
        "SELECT created FROM offer_uses WHERE deal=? AND profile=? AND created>? ORDER BY created DESC LIMIT 1",
        target,
        uid,
        now - SHOWING,
      ).first<{ created: number }>();
      if (again) return { used: again.created, until: again.created + SHOWING };
      check(
        Date.parse(d.starts) <= now && openNow(d, now),
        409,
        "offer_closed",
      );
      const today = londonDay(new Date(now));
      // One statement checks both limits, so the last use is never given twice.
      const made = await bind(
        env,
        `INSERT INTO offer_uses(deal,profile,day,created) SELECT ?,?,?,?
         WHERE (? IS NULL OR (SELECT count(*) FROM offer_uses WHERE deal=?)<?)
          AND NOT EXISTS (SELECT 1 FROM offer_uses WHERE deal=? AND profile=? AND (?='once' OR (?='daily' AND day=?)))`,
        target,
        uid,
        today,
        now,
        d.cap ?? null,
        target,
        d.cap ?? null,
        target,
        uid,
        d.limit ?? "",
        d.limit ?? "",
        today,
      ).run();
      if (!made.meta.changes) {
        const mine = await bind(
          env,
          "SELECT 1 FROM offer_uses WHERE deal=? AND profile=? AND (?='once' OR (?='daily' AND day=?))",
          target,
          uid,
          d.limit ?? "",
          d.limit ?? "",
          today,
        ).first();
        check(false, 409, mine ? "offer_" + d.limit : "offer_full");
      }
      return { used: now, until: now + SHOWING };
    }
  }
}

/** At 18:00 in London, tells people with first pick that tomorrow's deals are there. */
export async function tellEarly(env: Config, now: number) {
  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(now);
  if (clock !== "18") return;
  await bind(
    env,
    `INSERT INTO notices(profile,kind,ref,data,created)
     SELECT id,'early',?,'{}',? FROM profiles
     WHERE early_until>? AND suspended=0 AND want_searches=1
      AND EXISTS (SELECT 1 FROM deals d JOIN active_shops b ON b.id=d.business
       WHERE d.ended=0 AND d.stock>0 AND d.opens>? AND d.opens<=? AND NOT coalesce(json_extract(d.details,'$.flash'),0))
     ON CONFLICT DO NOTHING`,
    "early:" + londonDay(new Date(now)),
    now,
    now,
    now,
    now + DAY,
  ).run();
}
