import { check } from "./store";
const DAY = 86400000;
type Query = (sql: string, ...params: unknown[]) => D1PreparedStatement;
type Change = (
  found: [string, ...unknown[]],
  ...changes: D1PreparedStatement[]
) => Promise<unknown>;
const id = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0 && x.length < 80;
const name = (x: unknown) => {
  const v = typeof x === "string" ? x.trim() : "";
  check(v.length >= 2 && v.length <= 40);
  return v;
};
const whole = (n: unknown, min: number, max: number) =>
  check(Number.isInteger(n) && Number(n) >= min && Number(n) <= max);
const pounds = (pence: number) => "£" + (pence / 100).toFixed(2);

/** Categories, plans and boosts. Like admin(), only reached by Yakala admins. */
export async function money(
  q: Query,
  change: Change,
  action: string,
  body: any,
  now: number,
) {
  const { target } = body;
  switch (action) {
    case "admin_categories":
      return (
        await q(
          `SELECT c.*,(SELECT count(*) FROM applications WHERE status='approved' AND json_extract(details,'$.category')=c.id) AS shops,
            (SELECT count(*) FROM deals WHERE ended=0 AND ends>? AND json_extract(details,'$.category')=c.id) AS deals
           FROM categories c ORDER BY position,id`,
          now,
        ).all()
      ).results;
    case "admin_save_category": {
      const en = name(body.en),
        tr = name(body.tr),
        { shown, position, food } = body;
      check(typeof shown === "boolean");
      whole(position, 1, 999);
      const label = en + " / " + tr + (shown ? "" : " −");
      if (!target) {
        check(typeof food === "boolean");
        return change(
          [
            "SELECT ? AS label WHERE (SELECT count(*) FROM categories)<30",
            label,
          ],
          q(
            "INSERT INTO categories VALUES(?,?,?,?,?,?)",
            "c_" + crypto.randomUUID().slice(0, 8),
            en,
            tr,
            +food,
            +shown,
            position,
          ),
        );
      }
      // Whether it is food never changes, so its deals keep their safety checks.
      check(id(target));
      return change(
        [
          "SELECT ? AS label FROM categories WHERE id=? AND (?=1 OR EXISTS (SELECT 1 FROM categories WHERE shown=1 AND id<>?))",
          label,
          target,
          +shown,
          target,
        ],
        q(
          "UPDATE categories SET en=?,tr=?,shown=?,position=? WHERE id=?",
          en,
          tr,
          +shown,
          position,
          target,
        ),
      );
    }
    case "admin_plans":
      return {
        plans: (
          await q(
            "SELECT p.id,p.en,p.tr,p.pence,p.months,p.branches,p.shown,(SELECT count(*) FROM businesses WHERE plan=p.id AND subscription IS NOT NULL AND status IN ('active','trialing','past_due')) AS shops FROM plans p ORDER BY p.created,p.id",
          ).all()
        ).results,
        boost: await q(
          "SELECT boost_pence AS pence,boost_hours AS hours,(SELECT count(*) FROM boosts WHERE paid>? AND pence>0) AS sold FROM settings",
          now - 30 * DAY,
        ).first(),
      };
    case "admin_save_plan": {
      const en = name(body.en),
        tr = name(body.tr),
        { pence, months, branches, shown } = body;
      whole(pence, 100, 100000);
      whole(months, 1, 24);
      whole(branches, 0, 50);
      check(typeof shown === "boolean");
      const label =
        [en, pounds(pence), months + "m", "+" + branches].join(" · ") +
        (shown ? "" : " −");
      if (!target)
        return change(
          ["SELECT ? AS label WHERE (SELECT count(*) FROM plans)<10", label],
          q(
            "INSERT INTO plans VALUES(?,?,?,?,?,?,?,NULL,?)",
            "p_" + crypto.randomUUID().slice(0, 8),
            en,
            tr,
            pence,
            months,
            branches,
            +shown,
            now,
          ),
        );
      check(id(target));
      return change(
        [
          "SELECT ? AS label FROM plans WHERE id=? AND (?=1 OR EXISTS (SELECT 1 FROM plans WHERE shown=1 AND id<>?))",
          label,
          target,
          +shown,
          target,
        ],
        // A new amount needs a new Stripe price. Shops already paying keep theirs.
        q(
          "UPDATE plans SET en=?,tr=?,months=?,branches=?,shown=?,stripe=CASE WHEN pence=? THEN stripe END,pence=? WHERE id=?",
          en,
          tr,
          months,
          branches,
          +shown,
          pence,
          pence,
          target,
        ),
      );
    }
    case "admin_save_boost": {
      const { pence, hours } = body;
      whole(pence, 50, 10000);
      whole(hours, 1, 168);
      return change(
        ["SELECT ? AS label", pounds(pence) + " · " + hours + " h"],
        q("UPDATE settings SET boost_pence=?,boost_hours=?", pence, hours),
      );
    }
    case "admin_boost":
      // A free boost, for example to say thank you or sorry.
      check(id(target));
      return change(
        [
          "SELECT json_extract(d.details,'$.title')||' · '||json_extract(a.details,'$.name') AS label FROM deals d JOIN applications a ON a.id=d.business WHERE d.id=? AND d.ended=0 AND d.ends>? AND d.opens<=? AND NOT EXISTS (SELECT 1 FROM boosts WHERE deal=d.id AND until>?)",
          target,
          now,
          now,
          now,
        ],
        q(
          "INSERT INTO boosts(id,deal,business,pence,hours,created,paid,until) SELECT ?,d.id,d.business,0,s.boost_hours,?,?,?+s.boost_hours*3600000 FROM deals d JOIN settings s WHERE d.id=?",
          crypto.randomUUID(),
          now,
          now,
          now,
          target,
        ),
      );
    default:
      check(false, 404);
  }
}
