import type { Config } from "./billing";
import { check, insertDeal } from "./store";
import { announce } from "./notices";
import { features } from "../lib/features";
const DAY = 86400000;
const id = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0 && x.length < 80;
const hour = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  hourCycle: "h23",
});

/** Optional extras for shops. Returns undefined for actions handled elsewhere. */
export async function tools(
  env: Config,
  user: { id: string; email: string },
  action: string,
  body: any,
) {
  const q = (sql: string, ...params: unknown[]) =>
    env.DB.prepare(sql).bind(...params);
  const { target, shop } = body,
    uid = user.id,
    now = Date.now();
  async function member(role?: "owner") {
    check(id(shop));
    const m = await q(
      "SELECT m.role,b.features FROM memberships m JOIN businesses b ON b.id=m.business WHERE m.profile=? AND m.business=?",
      uid,
      shop,
    ).first<{ role: string; features: string }>();
    check(m && (!role || m.role === role), 403);
    return JSON.parse(m.features) as string[];
  }
  const days = () => {
    check([7, 30, 90].includes(body.days));
    return now - body.days * DAY;
  };
  switch (action) {
    case "set_feature": {
      const on = await member("owner");
      check(features.includes(body.name) && typeof body.on === "boolean");
      const next = features.filter((k) =>
        k === body.name ? body.on : on.includes(k),
      );
      await q(
        "UPDATE businesses SET features=? WHERE id=?",
        JSON.stringify(next),
        shop,
      ).run();
      return next;
    }
    case "shop_templates":
      await member();
      return (
        await q(
          "SELECT id,details FROM templates WHERE business=? ORDER BY created DESC",
          shop,
        ).all<any>()
      ).results.map((r) => ({ id: r.id, ...JSON.parse(r.details) }));
    case "save_template": {
      check((await member()).includes("templates"), 403, "feature_off");
      check(id(target));
      const deal = await q(
        "SELECT details FROM deals WHERE id=? AND business=?",
        target,
        shop,
      ).first<{ details: string }>();
      check(deal, 404);
      const { starts, ends, use_by, best_before, ...rest } = JSON.parse(
        deal.details,
      );
      const length = Math.round(
        (Date.parse(ends) - Date.parse(starts)) / 60000,
      );
      const saved = await q(
        "INSERT INTO templates SELECT ?,?,?,? WHERE (SELECT count(*) FROM templates WHERE business=?)<20",
        crypto.randomUUID(),
        shop,
        JSON.stringify({
          ...rest,
          length,
          // Dates on food must be checked by a person every time.
          dated: !!(use_by || best_before),
        }),
        now,
        shop,
      ).run();
      check(saved.meta.changes, 409, "template_limit");
      return true;
    }
    case "drop_template":
      await member();
      check(id(target));
      await q(
        "DELETE FROM templates WHERE id=? AND business=?",
        target,
        shop,
      ).run();
      return true;
    case "post_template": {
      const on = await member();
      check(on.includes("templates"), 403, "feature_off");
      check(id(target));
      const row = await q(
        "SELECT details FROM templates WHERE id=? AND business=?",
        target,
        shop,
      ).first<{ details: string }>();
      check(row, 404);
      const { length, dated, ...details } = JSON.parse(row.details);
      check(!dated, 409, "needs_date");
      check(!details.bag || on.includes("bags"), 403, "feature_off");
      if (!on.includes("drops")) details.drop = null;
      if (!on.includes("flash")) details.flash = false;
      await insertDeal(
        env,
        uid,
        shop,
        {
          ...details,
          starts: new Date(now).toISOString(),
          ends: new Date(now + length * 60000).toISOString(),
          use_by: null,
          best_before: null,
        },
        0,
        body.confirmed,
      );
      return true;
    }
    case "shop_stats": {
      await member("owner");
      const since = days();
      const totals = await q(
        `SELECT
          coalesce(sum(CASE WHEN status='collected' THEN quantity END),0) AS items,
          coalesce(sum(CASE WHEN status='collected' THEN quantity*price END),0) AS revenue,
          count(CASE WHEN status='collected' THEN 1 END) AS collected,
          count(CASE WHEN status IN ('expired','no_show') THEN 1 END) AS missed
         FROM reservations WHERE business=? AND settled>?`,
        shop,
        since,
      ).first<any>();
      const people = await q(
        `SELECT count(CASE WHEN first>? THEN 1 END) AS fresh,count(CASE WHEN first<=? THEN 1 END) AS regulars FROM
          (SELECT min(settled) AS first,max(settled) AS latest FROM reservations WHERE business=? AND status='collected' GROUP BY customer)
         WHERE latest>?`,
        since,
        since,
        shop,
        since,
      ).first<any>();
      const best = await q(
        "SELECT title,sum(quantity) AS items,sum(quantity*price) AS revenue FROM reservations WHERE business=? AND status='collected' AND settled>? GROUP BY title ORDER BY items DESC,revenue DESC LIMIT 5",
        shop,
        since,
      ).all();
      const times = await q(
        "SELECT settled FROM reservations WHERE business=? AND status='collected' AND settled>? ORDER BY settled DESC LIMIT 5000",
        shop,
        since,
      ).all<{ settled: number }>();
      const hours = Array(24).fill(0);
      for (const r of times.results) hours[+hour.format(r.settled)]++;
      return { ...totals, ...people, best: best.results, hours };
    }
    case "shop_export":
      // Nothing here identifies a customer.
      await member("owner");
      return (
        await q(
          "SELECT created,settled,title,quantity,price,status FROM reservations WHERE business=? AND created>? ORDER BY created DESC LIMIT 5000",
          shop,
          days(),
        ).all()
      ).results;
    case "shop_staff": {
      await member("owner");
      const staff = await q(
        "SELECT p.id,p.email,m.role FROM memberships m JOIN profiles p ON p.id=m.profile WHERE m.business=? ORDER BY m.role,p.email",
        shop,
      ).all();
      const invites = await q(
        "SELECT id,email FROM invites WHERE business=? ORDER BY email",
        shop,
      ).all();
      return { staff: staff.results, invites: invites.results };
    }
    case "invite_staff": {
      await member("owner");
      const email = String(body.email || "")
        .trim()
        .toLowerCase();
      check(
        email.length < 255 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
        400,
        "bad_email",
      );
      check(
        !(await q(
          "SELECT 1 FROM memberships m JOIN profiles p ON p.id=m.profile WHERE m.business=? AND p.email=?",
          shop,
          email,
        ).first()),
        409,
        "already_staff",
      );
      const key = crypto.randomUUID();
      const made = await q(
        "INSERT INTO invites SELECT ?,?,?,? WHERE (SELECT count(*) FROM invites WHERE business=?)+(SELECT count(*) FROM memberships WHERE business=?)<30 ON CONFLICT(business,email) DO UPDATE SET created=excluded.created",
        key,
        shop,
        email,
        now,
        shop,
        shop,
      ).run();
      check(made.meta.changes, 409, "staff_limit");
      // Someone already using Yakala also gets a notification.
      await q(
        "INSERT INTO notices(profile,kind,ref,data,created) SELECT p.id,'invited','invited:'||i.id,json_object('shop',json_extract(a.details,'$.name')),? FROM invites i JOIN profiles p ON p.email=i.email JOIN applications a ON a.id=i.business WHERE i.id=? ON CONFLICT DO NOTHING",
        now,
        key,
      ).run();
      return true;
    }
    case "drop_invite":
      await member("owner");
      check(id(target));
      await q(
        "DELETE FROM invites WHERE id=? AND business=?",
        target,
        shop,
      ).run();
      return true;
    case "drop_staff": {
      await member("owner");
      check(id(target));
      const gone = await q(
        "DELETE FROM memberships WHERE profile=? AND business=? AND role='staff'",
        target,
        shop,
      ).run();
      check(gone.meta.changes, 403);
      return true;
    }
    case "answer_invite": {
      check(id(target) && typeof body.on === "boolean");
      const mine = await q(
        "SELECT id FROM invites WHERE id=? AND email=?",
        target,
        user.email,
      ).first();
      check(mine, 404, "invite_gone");
      await env.DB.batch([
        ...(body.on
          ? [
              q(
                "INSERT INTO memberships SELECT ?,business,'staff' FROM invites WHERE id=? AND email=? ON CONFLICT DO NOTHING",
                uid,
                target,
                user.email,
              ),
            ]
          : []),
        q("DELETE FROM invites WHERE id=? AND email=?", target, user.email),
      ]);
      return true;
    }
  }
}
/** Tells people about scheduled deals that have just become visible. */
export async function open(env: Config, now: number) {
  const { results } = await env.DB.prepare(
    "UPDATE deals SET announced=1 WHERE announced=0 AND opens<=? AND ended=0 AND ends>? AND business IN (SELECT id FROM active_shops) RETURNING id,business,details",
  )
    .bind(now, now)
    .all<{ id: string; business: string; details: string }>();
  for (const d of results)
    await announce(env, d.id, d.business, JSON.parse(d.details));
}
