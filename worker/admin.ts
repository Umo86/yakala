import type { Config } from "./billing";
import { check } from "./store";
import { kinds } from "./options";
import { weeks } from "./weeks";
import { money } from "./money";
const DAY = 86400000;
const id = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0 && x.length < 80;
const limits = {
  max_open: [1, 20],
  strike_limit: [1, 20],
  strike_days: [1, 365],
  ban_days: [1, 365],
  reminder_minutes: [5, 60],
  referral_days: [1, 365],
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
          (SELECT count(*) FROM strikes WHERE appeal IS NOT NULL AND answer IS NULL AND waived=0) AS appeals,
          (SELECT count(*) FROM reports WHERE closed IS NULL) AS reports,
          (SELECT count(*) FROM reviews WHERE reported=1 AND hidden=0) AS reported,
          (SELECT count(*) FROM deals d JOIN active_shops b ON b.id=d.business WHERE d.ended=0 AND d.ends>?2) AS deals,
          (SELECT count(*) FROM reservations WHERE created>?1) AS reservations,
          (SELECT count(*) FROM reservations WHERE created>?1 AND status='collected') AS collected,
          (SELECT count(*) FROM reservations WHERE created>?1 AND status IN ('expired','no_show')) AS missed`,
        now - 30 * DAY,
        now,
      ).first();
    case "admin_weeks":
      return weeks(env, now);
    case "admin_shops":
      return (
        await q(
          `SELECT b.id,json_extract(a.details,'$.name') AS name,json_extract(a.details,'$.postcode') AS postcode,p.email,
            b.suspended,b.suspend_reason,b.free_until,b.featured,b.parent IS NOT NULL AS branch,b.status,b.trial_end,b.period_end,
            b.id IN (SELECT id FROM active_shops) AS live
           FROM businesses b JOIN applications a ON a.id=b.id JOIN profiles p ON p.id=a.applicant
           WHERE name LIKE ?1 ESCAPE '\\' OR postcode LIKE ?1 ESCAPE '\\' OR p.email LIKE ?1 ESCAPE '\\'
           ORDER BY name LIMIT 100`,
          like,
        ).all()
      ).results;
    case "admin_prospects":
      return (
        await q(
          "SELECT id,details,shown,claimed FROM prospects WHERE json_extract(details,'$.name') LIKE ?1 ESCAPE '\\' OR json_extract(details,'$.postcode') LIKE ?1 ESCAPE '\\' ORDER BY claimed IS NOT NULL,created DESC LIMIT 200",
          like,
        ).all<any>()
      ).results.map(({ details, ...r }) => ({ ...JSON.parse(details), ...r }));
    case "admin_add_prospect": {
      const d = body.details || {};
      const word = (k: string, min: number, max: number) => {
        const v = typeof d[k] === "string" ? d[k].trim() : "";
        check(v.length >= min && v.length <= max);
        return v;
      };
      const details = {
        name: word("name", 2, 90),
        category: word("category", 1, 20),
        address: word("address", 5, 180),
        postcode: word("postcode", 5, 10)
          .toUpperCase()
          .replace(/\s/g, "")
          .replace(/(.{3})$/, " $1"),
        phone: word("phone", 0, 24).replace(/[\s()-]/g, ""),
        hours: word("hours", 0, 350),
      };
      check(
        (await kinds(env)).has(details.category) &&
          /^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/.test(details.postcode) &&
          (!details.phone || /^([+]44|0)\d{9,10}$/.test(details.phone)),
      );
      const taken = await q(
        "SELECT 1 FROM applications WHERE status<>'rejected' AND lower(json_extract(details,'$.name'))=lower(?1) AND json_extract(details,'$.postcode')=?2 UNION ALL SELECT 1 FROM prospects WHERE lower(json_extract(details,'$.name'))=lower(?1) AND json_extract(details,'$.postcode')=?2",
        details.name,
        details.postcode,
      ).first();
      check(!taken, 409, "duplicate");
      return change(
        ["SELECT ? AS label", details.name],
        q(
          "INSERT INTO prospects(id,details,created) VALUES(?,?,?)",
          crypto.randomUUID(),
          JSON.stringify(details),
          now,
        ),
      );
    }
    case "admin_show_prospect":
      check(id(target) && typeof body.on === "boolean");
      return change(
        [
          "SELECT json_extract(details,'$.name') AS label FROM prospects WHERE id=? AND claimed IS NULL AND shown<>?",
          target,
          +body.on,
        ],
        q("UPDATE prospects SET shown=? WHERE id=?", +body.on, target),
      );
    case "admin_drop_prospect":
      check(id(target));
      return change(
        [
          "SELECT json_extract(details,'$.name') AS label FROM prospects WHERE id=?",
          target,
        ],
        q("UPDATE applications SET claim=NULL WHERE claim=?", target),
        q("DELETE FROM prospects WHERE id=?", target),
      );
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
           FROM profiles p WHERE p.email LIKE ? ESCAPE '\\' AND p.email LIKE '%@%' ORDER BY p.email LIMIT 20`,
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
            (SELECT count(*) FROM reservations WHERE deal=d.id AND status='reserved') AS open,
            (SELECT max(until) FROM boosts WHERE deal=d.id) AS boosted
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
      check(["off", "slot", "pardon", "early"].includes(body.referral_reward));
      return change(
        [
          "SELECT ? AS label",
          [...keys, "referral_reward"].map((k) => k + "=" + body[k]).join(", "),
        ],
        q(
          "UPDATE settings SET referral_reward=?," +
            keys.map((k) => k + "=?").join(","),
          body.referral_reward,
          ...keys.map((k) => body[k]),
        ),
      );
    }
    case "admin_appeals":
      return (
        await q(
          `SELECT s.id,s.appeal,s.appealed,s.created,s.expires,p.email,r.title,r.status,json_extract(a.details,'$.name') AS shop
           FROM strikes s JOIN profiles p ON p.id=s.customer JOIN reservations r ON r.id=s.reservation JOIN applications a ON a.id=r.business
           WHERE s.appeal IS NOT NULL AND s.answer IS NULL AND s.waived=0 ORDER BY s.appealed LIMIT 100`,
        ).all()
      ).results;
    case "admin_reject_appeal":
      check(Number.isInteger(target));
      reason();
      return change(
        [
          "SELECT p.email||' · '||r.title AS label FROM strikes s JOIN profiles p ON p.id=s.customer JOIN reservations r ON r.id=s.reservation WHERE s.id=? AND s.waived=0 AND s.appeal IS NOT NULL AND s.answer IS NULL",
          target,
        ],
        q("UPDATE strikes SET answer=? WHERE id=?", note, target),
        q(
          "INSERT INTO notices(profile,kind,ref,data,created) SELECT s.customer,'appeal_rejected','appeal:'||s.id,json_object('title',r.title,'note',s.answer),? FROM strikes s JOIN reservations r ON r.id=s.reservation WHERE s.id=?",
          now,
          target,
        ),
      );
    case "admin_reports":
      return (
        await q(
          `SELECT r.id,r.reason,r.words,r.created,r.closed,r.answer,p.email,r.business,b.suspended,json_extract(a.details,'$.name') AS shop,
            r.deal,json_extract(d.details,'$.title') AS title,coalesce(d.ended=0 AND d.ends>?,0) AS live,
            (SELECT count(*) FROM reservations WHERE deal=r.deal AND status='reserved') AS open
           FROM reports r JOIN profiles p ON p.id=r.reporter JOIN businesses b ON b.id=r.business JOIN applications a ON a.id=b.id LEFT JOIN deals d ON d.id=r.deal
           ORDER BY r.closed IS NOT NULL,r.reason IN ('unsafe','allergens') DESC,r.created DESC LIMIT 100`,
          now,
        ).all()
      ).results;
    case "admin_close_report":
      check(Number.isInteger(target));
      reason();
      return change(
        [
          "SELECT json_extract(a.details,'$.name')||' · '||r.reason AS label FROM reports r JOIN applications a ON a.id=r.business WHERE r.id=? AND r.closed IS NULL",
          target,
        ],
        q("UPDATE reports SET closed=?,answer=? WHERE id=?", now, note, target),
        q(
          "INSERT INTO notices(profile,kind,ref,data,created) SELECT r.reporter,'report_done','report_done:'||r.id,json_object('shop',json_extract(a.details,'$.name'),'note',r.answer),? FROM reports r JOIN applications a ON a.id=r.business WHERE r.id=?",
          now,
          target,
        ),
      );
    case "admin_reviews":
      return (
        await q(
          `SELECT v.id,v.stars,v.words,v.reply,v.created,v.hidden,v.reported,json_extract(a.details,'$.name') AS shop
           FROM reviews v JOIN applications a ON a.id=v.business
           WHERE shop LIKE ?1 ESCAPE '\\' OR v.words LIKE ?1 ESCAPE '\\'
           ORDER BY (v.reported=1 AND v.hidden=0) DESC,v.created DESC LIMIT 100`,
          like,
        ).all()
      ).results;
    case "admin_hide_review":
    case "admin_show_review":
    case "admin_keep_review": {
      check(Number.isInteger(target));
      const hide = action === "admin_hide_review";
      if (hide) reason();
      const state = {
        admin_hide_review: "v.hidden=0",
        admin_show_review: "v.hidden=1",
        admin_keep_review: "v.hidden=0 AND v.reported=1",
      }[action];
      return change(
        [
          "SELECT json_extract(a.details,'$.name')||' · '||v.stars||'★' AS label FROM reviews v JOIN applications a ON a.id=v.business WHERE v.id=? AND " +
            state,
          target,
        ],
        q("UPDATE reviews SET hidden=?,reported=0 WHERE id=?", +hide, target),
      );
    }
    case "admin_log":
      return (
        await q(
          "SELECT l.id,l.action,l.label,l.note,l.created,p.email FROM audit l JOIN profiles p ON p.id=l.admin ORDER BY l.id DESC LIMIT 100",
        ).all()
      ).results;
    default:
      return money(q, change, action, body, now);
  }
}
