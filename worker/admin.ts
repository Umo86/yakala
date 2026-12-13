import type { Config } from "./billing";
import { check } from "./store";
const DAY = 86400000;
const id = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0 && x.length < 80;
const limits = {
  max_open: [1, 20],
  strike_limit: [1, 20],
  strike_days: [1, 365],
  ban_days: [1, 365],
  reminder_minutes: [5, 60],
} as const;

/** Every action here is for Yakala admins only; the caller has checked that. */
export async function admin(
  env: Config,
  uid: string,
  action: string,
  body: any,
) {
  const q = (sql: string, ...params: unknown[]) =>
    env.DB.prepare(sql).bind(...params);
  const now = Date.now(),
    { target } = body;
  const note = typeof body.note === "string" ? body.note.trim() : "";
  const like =
    "%" +
    String(body.search || "")
      .slice(0, 80)
      .replace(/[\\%_]/g, "\\$&") +
    "%";
  /**
   * Writes the log entry and the changes in one transaction. `found` selects the
   * label of the target, and only while the change is still allowed. Without a
   * label the log entry is invalid, which undoes everything in the batch.
   */
  async function change(
    found: [string, ...unknown[]],
    ...changes: D1PreparedStatement[]
  ) {
    const [sql, ...params] = found;
    try {
      await env.DB.batch([
        q(
          `INSERT INTO audit(admin,action,target,label,note,created) VALUES(?,?,?,(SELECT label FROM (${sql})),?,?)`,
          uid,
          action.slice(6),
          target ?? "",
          ...params,
          note,
          now,
        ),
        ...changes,
      ]);
    } catch (e) {
      check(!String(e).includes("audit.label"), 409, "closed");
      throw e;
    }
    return true;
  }
  const reason = () => check(note.length >= 3 && note.length <= 500);

  switch (action) {
    case "admin_stats":
      return q(
        `SELECT
          (SELECT count(DISTINCT customer) FROM reservations WHERE created>?1) AS customers,
          (SELECT count(*) FROM active_shops) AS shops,
          (SELECT count(*) FROM applications WHERE status='pending') AS pending,
          (SELECT count(*) FROM deals d JOIN active_shops b ON b.id=d.business WHERE d.ended=0 AND d.ends>?2) AS deals,
          (SELECT count(*) FROM reservations WHERE created>?1) AS reservations,
          (SELECT count(*) FROM reservations WHERE created>?1 AND status='collected') AS collected,
          (SELECT count(*) FROM reservations WHERE created>?1 AND status IN ('expired','no_show')) AS missed`,
        now - 30 * DAY,
        now,
      ).first();
    case "admin_shops":
      return (
        await q(
          `SELECT b.id,json_extract(a.details,'$.name') AS name,json_extract(a.details,'$.postcode') AS postcode,p.email,
            b.suspended,b.suspend_reason,b.free_until,b.featured,b.status,b.trial_end,b.period_end,
            b.id IN (SELECT id FROM active_shops) AS live
           FROM businesses b JOIN applications a ON a.id=b.id JOIN profiles p ON p.id=a.applicant
           WHERE name LIKE ?1 ESCAPE '\\' OR postcode LIKE ?1 ESCAPE '\\' OR p.email LIKE ?1 ESCAPE '\\'
           ORDER BY name LIMIT 100`,
          like,
        ).all()
      ).results;
    case "admin_suspend_shop":
      check(id(target));
      reason();
      return change(
        [
          "SELECT json_extract(a.details,'$.name') AS label FROM businesses b JOIN applications a ON a.id=b.id WHERE b.id=? AND b.suspended=0",
          target,
        ],
        q(
          "UPDATE businesses SET suspended=1,suspend_reason=? WHERE id=?",
          note,
          target,
        ),
      );
    case "admin_restore_shop":
      check(id(target));
      return change(
        [
          "SELECT json_extract(a.details,'$.name') AS label FROM businesses b JOIN applications a ON a.id=b.id WHERE b.id=? AND b.suspended=1",
          target,
        ],
        q(
          "UPDATE businesses SET suspended=0,suspend_reason=NULL WHERE id=?",
          target,
        ),
      );
    case "admin_free_period": {
      // Free access lasts to the end of the chosen day. An empty date ends it.
      check(id(target));
      const until = body.until ? Date.parse(body.until + "T23:59:59Z") : 0;
      check(
        until === 0 ||
          (/^\d{4}-\d\d-\d\d$/.test(body.until) &&
            until > now &&
            until < now + 731 * DAY),
      );
      return change(
        [
          "SELECT json_extract(a.details,'$.name')||' · '||? AS label FROM businesses b JOIN applications a ON a.id=b.id WHERE b.id=? AND b.free_until<>?",
          body.until || "—",
          target,
          until,
        ],
        q("UPDATE businesses SET free_until=? WHERE id=?", until, target),
      );
    }
    case "admin_feature": {
      check(id(target) && typeof body.on === "boolean");
      return change(
        [
          "SELECT json_extract(a.details,'$.name')||? AS label FROM businesses b JOIN applications a ON a.id=b.id WHERE b.id=? AND b.featured<>?",
          body.on ? " +" : " −",
          target,
          +body.on,
        ],
        q("UPDATE businesses SET featured=? WHERE id=?", +body.on, target),
      );
    }
    case "admin_customers":
      // Customers are looked up, not listed, to limit access to personal data.
      if (String(body.search || "").trim().length < 3) return [];
      return (
        await q(
          `SELECT p.id,p.email,p.suspended,p.is_admin,p.banned_until,
            (SELECT count(*) FROM reservations WHERE customer=p.id) AS reservations,
            (SELECT json_group_array(json_object('id',s.id,'title',r.title,'status',r.status,'created',s.created))
             FROM strikes s JOIN reservations r ON r.id=s.reservation WHERE s.customer=p.id AND s.waived=0 AND s.expires>?) AS strikes
           FROM profiles p WHERE p.email LIKE ? ESCAPE '\\' ORDER BY p.email LIMIT 20`,
          now,
          like.toLowerCase(),
        ).all<any>()
      ).results.map((r) => ({ ...r, strikes: JSON.parse(r.strikes) }));
    case "admin_waive_strike":
      check(Number.isInteger(target));
      reason();
      return change(
        [
          "SELECT p.email||' · '||r.title AS label FROM strikes s JOIN profiles p ON p.id=s.customer JOIN reservations r ON r.id=s.reservation WHERE s.id=? AND s.waived=0",
          target,
        ],
        q("UPDATE strikes SET waived=1 WHERE id=?", target),
        // Reservations reopen at once if this strike was the one that caused the pause.
        q(
          `UPDATE profiles SET banned_until=0 WHERE id=(SELECT customer FROM strikes WHERE id=?)
           AND (SELECT count(*) FROM strikes WHERE customer=profiles.id AND waived=0 AND expires>?)<(SELECT strike_limit FROM settings)`,
          target,
          now,
        ),
      );
    case "admin_suspend_customer":
      check(id(target));
      reason();
      return change(
        [
          "SELECT email AS label FROM profiles WHERE id=? AND suspended=0 AND is_admin=0",
          target,
        ],
        q("UPDATE profiles SET suspended=1 WHERE id=? AND is_admin=0", target),
        q(
          "DELETE FROM sessions WHERE profile=(SELECT id FROM profiles WHERE id=? AND suspended=1)",
          target,
        ),
        q(
          "UPDATE reservations SET status='cancelled',settled=? WHERE status='reserved' AND customer=(SELECT id FROM profiles WHERE id=? AND suspended=1)",
          now,
          target,
        ),
      );
    case "admin_restore_customer":
      check(id(target));
      return change(
        [
          "SELECT email AS label FROM profiles WHERE id=? AND suspended=1",
          target,
        ],
        q("UPDATE profiles SET suspended=0 WHERE id=?", target),
      );
    case "admin_deals":
      return (
        await q(
          `SELECT d.id,json_extract(d.details,'$.title') AS title,json_extract(d.details,'$.photo') AS photo,
            json_extract(d.details,'$.price') AS price,json_extract(d.details,'$.allergens') AS allergens,
            json_extract(d.details,'$.use_by') AS use_by,d.stock,d.ends,json_extract(a.details,'$.name') AS shop,
            (SELECT count(*) FROM reservations WHERE deal=d.id AND status='reserved') AS open
           FROM deals d JOIN applications a ON a.id=d.business
           WHERE d.ended=0 AND d.ends>?1 AND (title LIKE ?2 ESCAPE '\\' OR shop LIKE ?2 ESCAPE '\\')
           ORDER BY d.created DESC LIMIT 100`,
          now,
          like,
        ).all()
      ).results;
    case "admin_remove_deal":
      check(id(target) && typeof body.cancel === "boolean");
      reason();
      return change(
        [
          "SELECT json_extract(d.details,'$.title')||' · '||json_extract(a.details,'$.name') AS label FROM deals d JOIN applications a ON a.id=d.business WHERE d.id=? AND d.ended=0",
          target,
        ],
        q("UPDATE deals SET ended=1 WHERE id=?", target),
        q(
          "INSERT INTO notices(profile,kind,ref,data,created) SELECT m.profile,'removed','removed:'||d.id,json_object('title',json_extract(d.details,'$.title'),'note',?),? FROM deals d JOIN memberships m ON m.business=d.business AND m.role='owner' WHERE d.id=? ON CONFLICT DO NOTHING",
          note,
          now,
          target,
        ),
        // Customers are told, and never get a strike for this.
        ...(body.cancel
          ? [
              q(
                "UPDATE reservations SET status='shop_cancelled',settled=? WHERE deal=? AND status='reserved'",
                now,
                target,
              ),
            ]
          : []),
      );
    case "admin_settings":
      return q("SELECT * FROM settings").first();
    case "admin_save_settings": {
      const keys = Object.keys(limits) as (keyof typeof limits)[];
      for (const k of keys)
        check(
          Number.isInteger(body[k]) &&
            body[k] >= limits[k][0] &&
            body[k] <= limits[k][1],
        );
      return change(
        ["SELECT ? AS label", keys.map((k) => k + "=" + body[k]).join(", ")],
        q(
          "UPDATE settings SET " + keys.map((k) => k + "=?").join(","),
          ...keys.map((k) => body[k]),
        ),
      );
    }
    case "admin_log":
      return (
        await q(
          "SELECT l.id,l.action,l.label,l.note,l.created,p.email FROM audit l JOIN profiles p ON p.id=l.admin ORDER BY l.id DESC LIMIT 100",
        ).all()
      ).results;
    default:
      check(false, 404);
  }
}
