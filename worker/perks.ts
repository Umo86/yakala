import type { Config } from "./billing";
import { check } from "./store";
import { pick, sign } from "./secure";
const DAY = 86400000;
const id = (x: unknown): x is string =>
  typeof x === "string" && x.length > 0 && x.length < 80;
const prose = (x: unknown, min: number, max: number): x is string =>
  typeof x === "string" && x.trim().length >= min && x.length <= max;
/** How long after collecting a customer can still leave a review. */
const RATE_DAYS = 90;

export const rewardToken = async (env: Config, key: string) =>
  "yakala-reward." +
  key +
  "." +
  (await sign(env.APP_SECRET, "reward:" + key)).slice(0, 32);
/** Recognises a paused customer who deletes their account and comes back. */
export const bar = (env: Config, email: string) =>
  sign(env.APP_SECRET, "bar:" + email);

/** Reviews shown to everyone. Nothing here says who wrote them. */
export async function publicReviews(db: D1Database, shop: unknown) {
  check(id(shop));
  const { results } = await db
    .prepare(
      "SELECT id,stars,words,reply,created FROM reviews WHERE business=? AND hidden=0 AND business IN (SELECT id FROM active_shops) ORDER BY created DESC LIMIT 30",
    )
    .bind(shop)
    .all();
  return results;
}

/** Reviews, stamp cards, referrals and personal data. Returns undefined for actions handled elsewhere. */
export async function perks(env: Config, user: any, action: string, body: any) {
  const q = (sql: string, ...params: unknown[]) =>
    env.DB.prepare(sql).bind(...params);
  const { target, shop } = body,
    uid: string = user.id,
    now = Date.now();
  async function member(role?: "owner") {
    check(id(shop));
    const m = await q(
      "SELECT role FROM memberships WHERE profile=? AND business=?",
      uid,
      shop,
    ).first<{ role: string }>();
    check(m && (!role || m.role === role), 403);
  }
  switch (action) {
    case "my_perks": {
      let code = user.ref_code;
      if (!code) {
        await q(
          "UPDATE profiles SET ref_code=? WHERE id=? AND ref_code IS NULL",
          pick("ACDEFGHJKLMNPQRTUVWXY34679", 8),
          uid,
        ).run();
        code = await q("SELECT ref_code FROM profiles WHERE id=?", uid).first(
          "ref_code",
        );
      }
      const saved = await q(
        "SELECT count(*) AS pickups,coalesce(sum(quantity*MAX(original-price,0)),0) AS pence,coalesce(sum(quantity*grams),0) AS grams FROM reservations WHERE customer=? AND status='collected'",
        uid,
      ).first();
      const cards = await q(
        `SELECT c.business AS id,json_extract(a.details,'$.name') AS shop,MIN(c.stamps,b.stamp_goal-1) AS stamps,b.stamp_goal AS goal,b.stamp_reward AS reward
         FROM cards c JOIN businesses b ON b.id=c.business JOIN applications a ON a.id=b.id
         WHERE c.profile=? AND b.stamp_goal>0 AND instr(b.features,'"stamps"')>0 ORDER BY shop`,
        uid,
      ).all();
      const rewards = await q(
        "SELECT r.id,r.words,r.code,r.created,json_extract(a.details,'$.name') AS shop FROM rewards r JOIN applications a ON a.id=r.business WHERE r.profile=? AND r.used IS NULL ORDER BY r.created",
        uid,
      ).all<any>();
      const friends = await q(
        "SELECT count(*) AS joined,coalesce(sum(ref_paid),0) AS collected FROM profiles WHERE invited_by=?",
        uid,
      ).first();
      const rule = await q(
        "SELECT referral_reward AS reward,referral_days AS days,max_open FROM settings",
      ).first();
      return {
        saved,
        cards: cards.results,
        rewards: await Promise.all(
          rewards.results.map(async (r) => ({
            ...r,
            token: await rewardToken(env, r.id),
          })),
        ),
        refer: {
          code,
          ...friends,
          ...rule,
          extra_until: user.extra_until,
          early_until: user.early_until,
          pardons: user.pardons,
        },
      };
    }
    case "claim_referral": {
      // Only for new customers who haven't collected anything, and never in a circle.
      check(typeof body.code === "string" && body.code.length < 20);
      const code = body.code.toUpperCase();
      const done = await q(
        `UPDATE profiles SET invited_by=(SELECT id FROM profiles WHERE ref_code=?)
         WHERE id=? AND invited_by IS NULL AND created>?
          AND NOT EXISTS (SELECT 1 FROM reservations WHERE customer=? AND status='collected')
          AND EXISTS (SELECT 1 FROM profiles WHERE ref_code=? AND id<>? AND suspended=0 AND invited_by IS NOT ?)`,
        code,
        uid,
        now - 7 * DAY,
        uid,
        code,
        uid,
        uid,
      ).run();
      return !!done.meta.changes;
    }
    case "rate": {
      const { stars, words = "" } = body;
      check(
        id(target) &&
          Number.isInteger(stars) &&
          stars >= 1 &&
          stars <= 5 &&
          prose(words, 0, 500),
      );
      const saved = await q(
        `INSERT INTO reviews(reservation,business,customer,stars,words,created)
         SELECT r.id,r.business,r.customer,?,?,? FROM reservations r
         WHERE r.id=? AND r.customer=? AND r.status='collected' AND r.settled>?
          AND NOT EXISTS (SELECT 1 FROM memberships WHERE profile=r.customer AND business=r.business)
         ON CONFLICT(reservation) DO UPDATE SET stars=excluded.stars,words=excluded.words`,
        stars,
        words.trim(),
        now,
        target,
        uid,
        now - RATE_DAYS * DAY,
      ).run();
      check(saved.meta.changes, 409, "cant_rate");
      // The owner hears about each review once, not about later edits.
      await q(
        `INSERT INTO notices(profile,kind,ref,data,created)
         SELECT m.profile,'review','rated:'||r.id,json_object('shop',json_extract(a.details,'$.name'),'title',r.title,'note',?),?
         FROM reservations r JOIN memberships m ON m.business=r.business AND m.role='owner' JOIN applications a ON a.id=r.business
         WHERE r.id=? ON CONFLICT DO NOTHING`,
        "★".repeat(stars),
        now,
        target,
      ).run();
      return true;
    }
    case "drop_review":
      check(id(target));
      await q(
        "DELETE FROM reviews WHERE reservation=? AND customer=?",
        target,
        uid,
      ).run();
      return true;
    case "appeal": {
      // One appeal for each strike, while it still counts.
      check(Number.isInteger(target) && prose(body.note, 10, 500));
      const sent = await q(
        "UPDATE strikes SET appeal=?,appealed=? WHERE id=? AND customer=? AND appeal IS NULL AND waived=0 AND expires>?",
        body.note.trim(),
        now,
        target,
        uid,
        now,
      ).run();
      check(sent.meta.changes, 409, "cant_appeal");
      return true;
    }
    case "shop_reviews":
      await member();
      return (
        await q(
          "SELECT v.id,v.stars,v.words,v.reply,v.created,v.hidden,v.reported,r.title FROM reviews v JOIN reservations r ON r.id=v.reservation WHERE v.business=? ORDER BY v.created DESC LIMIT 100",
          shop,
        ).all()
      ).results;
    case "reply_review": {
      await member("owner");
      check(Number.isInteger(target) && prose(body.reply, 0, 500));
      const reply = body.reply.trim();
      const done = await q(
        "UPDATE reviews SET reply=? WHERE id=? AND business=?",
        reply,
        target,
        shop,
      ).run();
      check(done.meta.changes, 404);
      if (reply)
        await q(
          "INSERT INTO notices(profile,kind,ref,data,created) SELECT v.customer,'reply','replied:'||v.id,json_object('shop',json_extract(a.details,'$.name'),'note',v.reply),? FROM reviews v JOIN applications a ON a.id=v.business WHERE v.id=? AND v.hidden=0 ON CONFLICT DO NOTHING",
          now,
          target,
        ).run();
      return true;
    }
    case "report_review":
      await member();
      check(Number.isInteger(target));
      await q(
        "UPDATE reviews SET reported=1 WHERE id=? AND business=? AND hidden=0",
        target,
        shop,
      ).run();
      return true;
    case "set_stamps": {
      await member("owner");
      check(
        Number.isInteger(body.goal) &&
          body.goal >= 2 &&
          body.goal <= 20 &&
          prose(body.reward, 3, 80),
      );
      await q(
        "UPDATE businesses SET stamp_goal=?,stamp_reward=? WHERE id=?",
        body.goal,
        body.reward.trim(),
        shop,
      ).run();
      return true;
    }
    case "use_reward": {
      check(id(target));
      const used = await q(
        "UPDATE rewards SET used=? WHERE id=? AND used IS NULL AND business IN (SELECT business FROM memberships WHERE profile=?)",
        now,
        target,
        uid,
      ).run();
      check(used.meta.changes, 409, "reward_used");
      return true;
    }
    case "my_data":
      return everything(env, uid, user.email);
    case "delete_account":
      check(body.sure === true);
      return erase(env, user, now);
  }
}

/** A copy of everything Yakala holds about one person, in plain field names. */
async function everything(env: Config, uid: string, email: string) {
  async function list(dates: string[], sql: string, who = uid) {
    const { results } = await env.DB.prepare(sql).bind(who).all<any>();
    return results.map((r) => {
      const out = { ...r };
      for (const k of dates)
        out[k] = out[k] ? new Date(out[k]).toISOString() : null;
      return out;
    });
  }
  const applications = await list(
    [],
    "SELECT details,submitted,status,reason FROM applications WHERE applicant=?",
  );
  const notifications = await list(
    ["created"],
    "SELECT kind,data,created FROM notices WHERE profile=? ORDER BY id DESC",
  );
  const [account] = await list(
    [
      "created",
      "reservations_paused_until",
      "extra_reservation_until",
      "first_pick_until",
    ],
    "SELECT email,lang AS language,created,banned_until AS reservations_paused_until,want_reminders,want_shops,want_searches,want_orders,want_tips,near_name AS flash_alerts_near,near_lat AS flash_alerts_lat,near_lng AS flash_alerts_lng,ref_code AS referral_code,invited_by IS NOT NULL AS joined_from_a_friend,extra_until AS extra_reservation_until,early_until AS first_pick_until,pardons AS forgiven_pickups_left FROM profiles WHERE id=?",
  );
  return {
    exported: new Date().toISOString(),
    account,
    reservations: await list(
      ["created", "starts", "expires", "settled"],
      "SELECT r.title,json_extract(a.details,'$.name') AS shop,r.quantity,r.price AS price_pence,r.original AS original_pence,r.status,r.created,r.starts,r.expires,r.settled FROM reservations r JOIN applications a ON a.id=r.business WHERE r.customer=? ORDER BY r.created DESC",
    ),
    offers_used: await list(
      ["created"],
      "SELECT json_extract(d.details,'$.title') AS title,json_extract(a.details,'$.name') AS shop,u.created FROM offer_uses u JOIN deals d ON d.id=u.deal JOIN applications a ON a.id=d.business WHERE u.profile=?",
    ),
    strikes: await list(
      ["created", "expires"],
      "SELECT r.title,s.created,s.expires,s.waived AS removed,s.appeal,s.answer FROM strikes s JOIN reservations r ON r.id=s.reservation WHERE s.customer=?",
    ),
    reviews: await list(
      ["created"],
      "SELECT json_extract(a.details,'$.name') AS shop,v.stars,v.words,v.reply,v.created FROM reviews v JOIN applications a ON a.id=v.business WHERE v.customer=?",
    ),
    problem_reports: await list(
      ["created", "closed"],
      "SELECT json_extract(a.details,'$.name') AS shop,r.reason,r.words,r.created,r.closed,r.answer FROM reports r JOIN applications a ON a.id=r.business WHERE r.reporter=?",
    ),
    stamp_cards: await list(
      [],
      "SELECT json_extract(a.details,'$.name') AS shop,c.stamps FROM cards c JOIN applications a ON a.id=c.business WHERE c.profile=?",
    ),
    rewards: await list(
      ["created", "used"],
      "SELECT json_extract(a.details,'$.name') AS shop,r.words,r.created,r.used FROM rewards r JOIN applications a ON a.id=r.business WHERE r.profile=?",
    ),
    followed_shops: await list(
      [],
      "SELECT json_extract(a.details,'$.name') AS shop FROM follows f JOIN applications a ON a.id=f.business WHERE f.profile=?",
    ),
    waiting_for: await list(
      [],
      "SELECT json_extract(d.details,'$.title') AS title FROM waits w JOIN deals d ON d.id=w.deal WHERE w.profile=?",
    ),
    product_alerts: await list(
      [],
      "SELECT product FROM wishes WHERE profile=?",
    ),
    saved_searches: await list(
      ["created"],
      "SELECT words,category,max AS max_pence,radius AS miles,tags,lat,lng,created FROM searches WHERE profile=?",
    ),
    notifications: notifications.map((n) => ({
      ...n,
      data: JSON.parse(n.data),
    })),
    phones_with_alerts: await list(
      ["created"],
      "SELECT endpoint,created FROM devices WHERE profile=?",
    ),
    business_applications: applications.map((a) => ({
      ...a,
      details: JSON.parse(a.details),
    })),
    works_at: await list(
      [],
      "SELECT json_extract(a.details,'$.name') AS shop,m.role FROM memberships m JOIN applications a ON a.id=m.business WHERE m.profile=?",
    ),
    staff_invitations: await list(
      [],
      "SELECT json_extract(a.details,'$.name') AS shop FROM invites i JOIN applications a ON a.id=i.business WHERE i.email=?",
      email,
    ),
  };
}

/**
 * Removes a person. Shops need their sales figures, so past reservations stay,
 * joined only to a random number that no longer leads to anyone.
 */
async function erase(env: Config, user: any, now: number) {
  const uid = user.id;
  const q = (sql: string, ...params: unknown[]) =>
    env.DB.prepare(sql).bind(...params);
  check(!user.is_admin, 409, "admin_stays");
  const paying = await q(
    "SELECT 1 FROM memberships m JOIN businesses b ON b.id=m.business WHERE m.profile=? AND m.role='owner' AND b.subscription IS NOT NULL AND b.status IN ('active','trialing','past_due')",
    uid,
  ).first();
  check(!paying, 409, "cancel_plan");
  const owned =
    "(SELECT business FROM memberships WHERE profile=? AND role='owner')";
  await env.DB.batch([
    ...(user.banned_until > now
      ? [
          q(
            "INSERT INTO bars VALUES(?,?) ON CONFLICT(hash) DO UPDATE SET until=excluded.until",
            await bar(env, user.email),
            user.banned_until,
          ),
        ]
      : []),
    // Their shops close first, so nobody is left holding a reservation.
    q(
      "UPDATE reservations SET status='shop_cancelled',settled=? WHERE status='reserved' AND business IN " +
        owned,
      now,
      uid,
    ),
    q("UPDATE deals SET ended=1 WHERE business IN " + owned, uid),
    q("DELETE FROM templates WHERE business IN " + owned, uid),
    q("DELETE FROM invites WHERE business IN " + owned, uid),
    q(
      "UPDATE businesses SET suspended=1,suspend_reason='Closed by the owner',ref_code=NULL WHERE id IN " +
        owned,
      uid,
    ),
    q(
      "UPDATE applications SET details=json_set(details,'$.phone','','$.publicPhone','','$.bio','') WHERE applicant=? AND status='approved'",
      uid,
    ),
    q("DELETE FROM memberships WHERE business IN " + owned, uid),
    q("DELETE FROM memberships WHERE profile=?", uid),
    q("DELETE FROM applications WHERE applicant=? AND status<>'approved'", uid),
    q(
      "UPDATE reservations SET status='cancelled',settled=? WHERE status='reserved' AND customer=?",
      now,
      uid,
    ),
    q("UPDATE strikes SET appeal=NULL,answer=NULL WHERE customer=?", uid),
    q("DELETE FROM reviews WHERE customer=?", uid),
    // A problem somebody still has to look into stays, without the email address.
    q("DELETE FROM reports WHERE reporter=? AND closed IS NOT NULL", uid),
    ...[
      "cards",
      "rewards",
      "follows",
      "waits",
      "searches",
      "wishes",
      "offer_uses",
      "devices",
      "notices",
      "sessions",
    ].map((t) => q(`DELETE FROM ${t} WHERE profile=?`, uid)),
    q("DELETE FROM invites WHERE email=?", user.email),
    q("DELETE FROM login_codes WHERE email=?", user.email),
    q("UPDATE profiles SET invited_by=NULL WHERE invited_by=?", uid),
    q(
      "UPDATE profiles SET email='deleted-'||id,suspended=1,created=0,ref_code=NULL,invited_by=NULL,extra_until=0,early_until=0,pardons=0,banned_until=0,near_lat=NULL,near_lng=NULL,near_name=NULL WHERE id=?",
      uid,
    ),
  ]);
  return true;
}
