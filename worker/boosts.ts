import type Stripe from "stripe";
import { client, customerOf, type Config } from "./billing";
import { check } from "./store";
const HOUR = 3600000;
/** Opens a one-off Stripe payment that lifts a deal. Nothing is boosted until it is paid. */
export async function boost(
  env: Config,
  uid: string,
  target: unknown,
  origin: string,
) {
  check(typeof target === "string" && target.length < 80);
  const now = Date.now();
  const q = (sql: string, ...params: unknown[]) =>
    env.DB.prepare(sql).bind(...params);
  const d = await q(
    `SELECT d.business,d.ends,json_extract(d.details,'$.title') AS title,b.features,s.boost_pence AS pence,s.boost_hours AS hours,
      (SELECT max(until) FROM boosts WHERE deal=d.id) AS until
     FROM deals d JOIN memberships m ON m.business=d.business JOIN active_shops b ON b.id=d.business JOIN settings s
     WHERE d.id=? AND d.ended=0 AND d.opens<=? AND (d.stock IS NULL OR d.stock>0) AND m.profile=? AND m.role='owner'`,
    target,
    now,
    uid,
  ).first<any>();
  check(d, 403);
  check(JSON.parse(d.features).includes("boosts"), 403, "feature_off");
  check(!(d.until > now), 409, "boost_on");
  check(d.ends > now + HOUR, 409, "boost_late");
  const api = client(env),
    customer = await customerOf(env, api, d.business),
    id = crypto.randomUUID();
  await q(
    "INSERT INTO boosts(id,deal,business,pence,hours,created) VALUES(?,?,?,?,?,?)",
    id,
    target,
    d.business,
    d.pence,
    d.hours,
    now,
  ).run();
  const session = await api.checkout.sessions.create(
    {
      customer,
      mode: "payment",
      allowed_payment_method_types: ["card"],
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "gbp",
            unit_amount: d.pence,
            product_data: { name: `Yakala boost, ${d.hours} h: ${d.title}` },
          },
        },
      ],
      metadata: { boost: id },
      // About the shortest time Stripe allows, so an old page rarely outlives its deal.
      expires_at: Math.floor(now / 1000) + 1860,
      success_url: origin + "/?boost=paid",
      cancel_url: origin + "/?boost=back",
    },
    { idempotencyKey: "boost-" + id },
  );
  return { url: session.url };
}
/** Starts a paid boost once, or returns the money if the deal can no longer use it. */
export async function boostPaid(
  env: Config,
  api: Stripe,
  session: Stripe.Checkout.Session,
) {
  const id = session.metadata?.boost;
  if (!id || session.payment_status !== "paid") return;
  const now = Date.now();
  const q = (sql: string, ...params: unknown[]) =>
    env.DB.prepare(sql).bind(...params);
  const done = await q(
    `UPDATE boosts SET paid=?1,until=?1+hours*3600000 WHERE id=?2 AND paid IS NULL AND refunded IS NULL
      AND EXISTS (SELECT 1 FROM deals d JOIN active_shops b ON b.id=d.business WHERE d.id=boosts.deal AND d.ended=0 AND d.ends>?1)
      AND NOT EXISTS (SELECT 1 FROM boosts o WHERE o.deal=boosts.deal AND o.until>?1)`,
    now,
    id,
  ).run();
  if (done.meta.changes) return;
  const row = await q(
    "SELECT paid,refunded FROM boosts WHERE id=?",
    id,
  ).first<any>();
  if (!row || row.paid || row.refunded) return;
  check(typeof session.payment_intent === "string", 503);
  await api.refunds.create(
    { payment_intent: session.payment_intent },
    { idempotencyKey: "boost-refund-" + id },
  );
  await q("UPDATE boosts SET refunded=? WHERE id=?", now, id).run();
}
