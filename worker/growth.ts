import { creditMonth, type Config } from "./billing";
import { check, london } from "./store";
import { pick } from "./secure";
import { fold } from "../lib/notices";
const MINUTE = 60000,
  DAY = 1440 * MINUTE;
const id = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0 && x.length < 80;
const bind = (env: Config, sql: string, ...params: unknown[]) =>
  env.DB.prepare(sql).bind(...params);

/** The moment a London month starts. The clocks never change on the 1st. */
function monthStart(month: string) {
  const [y, m] = month.split("-").map(Number),
    utc = Date.UTC(y, m - 1, 1);
  return utc - Number(london(new Date(utc)).slice(11, 13)) * 60 * MINUTE;
}
const shift = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
async function figures(env: Config, shop: string, month: string) {
  const from = monthStart(month),
    to = monthStart(shift(month, 1));
  const totals = await bind(
    env,
    `SELECT
      count(DISTINCT CASE WHEN status='collected' THEN customer END) AS customers,
      count(CASE WHEN status='collected' THEN 1 END) AS orders,
      coalesce(sum(CASE WHEN status='collected' THEN quantity END),0) AS items,
      coalesce(sum(CASE WHEN status='collected' THEN quantity*price END),0) AS revenue,
      coalesce(sum(CASE WHEN status='collected' THEN quantity*grams END),0) AS grams,
      count(CASE WHEN status IN ('expired','no_show') THEN 1 END) AS missed
     FROM reservations WHERE business=? AND settled>=? AND settled<?`,
    shop,
    from,
    to,
  ).first<any>();
  const fresh = await bind(
    env,
    "SELECT count(*) AS n FROM (SELECT min(settled) AS first FROM reservations WHERE business=? AND status='collected' GROUP BY customer) WHERE first>=? AND first<?",
    shop,
    from,
    to,
  ).first<{ n: number }>();
  const posts = await bind(
    env,
    "SELECT count(*) AS n FROM deals WHERE business=? AND created>=? AND created<?",
    shop,
    from,
    to,
  ).first<{ n: number }>();
  return { ...totals, fresh: fresh!.n, posts: posts!.n };
}

/** Faster posting, reminders, monthly reports and inviting other shops. */
export async function growth(
  env: Config,
  user: { id: string },
  action: string,
  body: any,
) {
  const { shop } = body,
    now = Date.now();
  async function member(role?: "owner") {
    check(id(shop));
    const m = await bind(
      env,
      "SELECT role FROM memberships WHERE profile=? AND business=?",
      user.id,
      shop,
    ).first<{ role: string }>();
    check(m && (!role || m.role === role), 403);
  }
  switch (action) {
    case "recent_posts": {
      // The shop's own latest products, ready to post again with one check.
      await member();
      const { results } = await bind(
        env,
        "SELECT details FROM deals WHERE business=? ORDER BY created DESC LIMIT 60",
        shop,
      ).all<{ details: string }>();
      const seen = new Set<string>(),
        rows = [];
      for (const r of results) {
        const { starts, ends, use_by, best_before, ...d } = JSON.parse(
          r.details,
        );
        const name = fold(d.title);
        if (!d.photo || !d.category || seen.has(name)) continue;
        seen.add(name);
        rows.push({
          ...d,
          length: Math.round((Date.parse(ends) - Date.parse(starts)) / MINUTE),
          // Dates on food must be checked by a person every time.
          dated: !!(use_by || best_before),
        });
        if (rows.length === 6) break;
      }
      return rows;
    }
    case "set_nudge":
      await member("owner");
      check(
        typeof body.at === "string" &&
          /^(auto|off|(0[7-9]|1\d|2[01]):[0-5]\d)$/.test(body.at),
      );
      await bind(
        env,
        "UPDATE businesses SET nudge=? WHERE id=?",
        body.at,
        shop,
      ).run();
      return true;
    case "shop_month": {
      await member("owner");
      const current = london(new Date(now)).slice(0, 7),
        { month } = body;
      check(
        typeof month === "string" &&
          /^\d{4}-(0[1-9]|1[0-2])$/.test(month) &&
          month <= current &&
          month >= shift(current, -12),
      );
      const best = await bind(
        env,
        "SELECT title,sum(quantity) AS items,sum(quantity*price) AS revenue FROM reservations WHERE business=? AND status='collected' AND settled>=? AND settled<? GROUP BY title ORDER BY items DESC,revenue DESC LIMIT 3",
        shop,
        monthStart(month),
        monthStart(shift(month, 1)),
      ).all();
      return {
        now: await figures(env, shop, month),
        before: await figures(env, shop, shift(month, -1)),
        best: best.results,
      };
    }
    case "shop_invites": {
      await member("owner");
      await bind(
        env,
        "UPDATE businesses SET ref_code=? WHERE id=? AND ref_code IS NULL",
        pick("ACDEFGHJKLMNPQRTUVWXY34679", 8),
        shop,
      ).run();
      return bind(
        env,
        `SELECT ref_code AS code,
          (SELECT count(*) FROM applications WHERE invited_by=b.id AND status<>'rejected' AND ref_paid=0) AS waiting,
          (SELECT count(*) FROM applications WHERE invited_by=b.id AND ref_paid>0) AS earned
         FROM businesses b WHERE id=?`,
        shop,
      ).first();
    }
  }
}

/** Prepared profiles that Yakala chose to show, or the one a link points to. */
export async function claims(db: D1Database, target: unknown) {
  check(target === undefined || id(target));
  const { results } = await db
    .prepare(
      "SELECT id,details FROM prospects WHERE claimed IS NULL AND (id=?1 OR (?1 IS NULL AND shown=1)) ORDER BY json_extract(details,'$.name') LIMIT 200",
    )
    .bind(target ?? null)
    .all<any>();
  // The phone number is left out: the team rings it to check who is claiming.
  return results.map((r) => {
    const { phone, ...details } = JSON.parse(r.details);
    return { id: r.id, ...details };
  });
}

/** The shop's usual time to post, in minutes after midnight, or null if it has no habit yet. */
export function usual(first: Map<string, number>, today: string) {
  const weekday = (day: string) => new Date(day + "T12:00Z").getUTCDay();
  const days = [...first.keys()].filter((d) => d !== today);
  if (days.length < 3 || !days.some((d) => weekday(d) === weekday(today)))
    return null;
  const times = days.map((d) => first.get(d)!).sort((a, b) => a - b);
  return times[Math.floor((times.length - 1) / 2)];
}
/** Reminds shops that have not posted today, once, at the time they usually do. */
export async function nudge(env: Config, now: number) {
  const clock = london(new Date(now)),
    today = clock.slice(0, 10);
  const minutes = (time: string) =>
    Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const minute = minutes(clock.slice(11));
  if (minute < 7 * 60 || minute >= 22 * 60) return;
  const shops = await bind(
    env,
    "SELECT b.id,b.nudge,json_extract(a.details,'$.name') AS name FROM active_shops b JOIN applications a ON a.id=b.id WHERE b.nudge<>'off'",
  ).all<{ id: string; nudge: string; name: string }>();
  const deals = await bind(
    env,
    "SELECT business,MAX(created,opens) AS at FROM deals WHERE stock IS NOT NULL AND created>?",
    now - 28 * DAY,
  ).all<{ business: string; at: number }>();
  const habits = new Map<string, Map<string, number>>();
  for (const d of deals.results) {
    const time = london(new Date(d.at)),
      day = time.slice(0, 10),
      first = habits.get(d.business) || new Map<string, number>();
    first.set(day, Math.min(first.get(day) ?? 1440, minutes(time.slice(11))));
    habits.set(d.business, first);
  }
  for (const shop of shops.results) {
    const first = habits.get(shop.id) || new Map<string, number>();
    if (first.has(today)) continue;
    const at =
      shop.nudge === "auto" ? usual(first, today) : minutes(shop.nudge);
    if (at === null || minute < at || minute >= at + 30) continue;
    await bind(
      env,
      "INSERT INTO notices(profile,kind,ref,data,created) SELECT p.id,'nudge',?,?,? FROM memberships m JOIN profiles p ON p.id=m.profile WHERE m.business=? AND p.want_tips=1 AND p.suspended=0 ON CONFLICT DO NOTHING",
      "nudge:" + today + ":" + shop.id,
      JSON.stringify({ shop: shop.name, business: shop.id }),
      now,
      shop.id,
    ).run();
  }
}
/** Tells owners that last month's report is ready. Safe to run again: it is sent once. */
export async function tellMonth(env: Config, now: number) {
  const clock = london(new Date(now)),
    month = shift(clock.slice(0, 7), -1);
  if (Number(clock.slice(8, 10)) > 3 || Number(clock.slice(11, 13)) < 9) return;
  const from = monthStart(month),
    to = monthStart(shift(month, 1));
  await bind(
    env,
    `INSERT INTO notices(profile,kind,ref,data,created)
     SELECT p.id,'month',?||b.id,json_object('shop',json_extract(a.details,'$.name'),'business',b.id),?
     FROM businesses b JOIN applications a ON a.id=b.id JOIN memberships m ON m.business=b.id AND m.role='owner' JOIN profiles p ON p.id=m.profile
     WHERE b.suspended=0 AND p.want_tips=1 AND p.suspended=0
      AND (EXISTS (SELECT 1 FROM deals WHERE business=b.id AND created>=? AND created<?)
       OR EXISTS (SELECT 1 FROM reservations WHERE business=b.id AND settled>=? AND settled<?))
     ON CONFLICT DO NOTHING`,
    "month:" + month + ":",
    now,
    from,
    to,
    from,
    to,
  ).run();
}
/**
 * Gives each earned free month. A shop paying through Stripe gets one month's
 * price as credit on its next bill. Any other shop gets a month of free access.
 */
export async function giveMonths(env: Config, now: number) {
  const { results } = await bind(
    env,
    `SELECT a.id,b.id AS shop,b.customer,b.subscription,b.subscription IS NOT NULL AND b.status IN ('active','trialing','past_due') AS billed
     FROM applications a JOIN businesses b ON b.id=a.invited_by WHERE a.ref_paid=1 AND b.suspended=0 LIMIT 10`,
  ).all<any>();
  for (const r of results)
    try {
      if (r.billed) await creditMonth(env, r, r.id);
      await env.DB.batch([
        ...(r.billed
          ? []
          : [
              bind(
                env,
                `UPDATE businesses SET free_until=unixepoch(MAX(?,free_until,
                  CASE status WHEN 'trialing' THEN trial_end WHEN 'active' THEN coalesce(period_end,0) ELSE 0 END)/1000,'unixepoch','+1 month')*1000
                 WHERE id=? AND EXISTS (SELECT 1 FROM applications WHERE id=? AND ref_paid=1)`,
                now,
                r.shop,
                r.id,
              ),
            ]),
        bind(
          env,
          "INSERT INTO notices(profile,kind,ref,data,created) SELECT m.profile,'free_month','month_for:'||?,json_object('shop',json_extract(a.details,'$.name'),'business',a.id),? FROM memberships m JOIN applications a ON a.id=m.business WHERE m.business=? AND m.role='owner' ON CONFLICT DO NOTHING",
          r.id,
          now,
          r.shop,
        ),
        bind(
          env,
          "UPDATE applications SET ref_paid=2 WHERE id=? AND ref_paid=1",
          r.id,
        ),
      ]);
    } catch (e) {
      // Left as earned, so the next run tries again.
      console.error(
        "Free month not given",
        e instanceof Response ? e.status : e,
      );
    }
}
