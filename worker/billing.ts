import Stripe from "stripe";
import { check, trial } from "./store";
import { boostPaid } from "./boosts";
export type Config = {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS?: Fetcher;
  // The private test site only. See gate.ts.
  TEST_SITE?: string;
  TEAM_DOMAIN?: string;
  POLICY_AUD?: string;
  EMAIL?: SendEmail;
  EMAIL_FROM?: string;
  APP_SECRET?: string;
  VAPID_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  APPLE_CLIENT_ID?: string;
  APPLE_TEAM_ID?: string;
  APPLE_KEY_ID?: string;
  APPLE_PRIVATE_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  STRIPE_PRICE: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
};
export function client(env: Config) {
  check(
    /^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || ""),
    503,
    "not_configured",
  );
  return new Stripe(env.STRIPE_SECRET_KEY!, {
    httpClient: Stripe.createFetchHttpClient(),
  });
}
/** Yakala makes these customers itself, so a running subscription is always the shop's plan. */
async function subscription(api: Stripe, customer: string) {
  const list = await api.subscriptions.list({
    customer,
    status: "all",
    limit: 100,
  });
  return list.data.find(
    (s) => !["canceled", "incomplete_expired"].includes(s.status),
  );
}
/** The shop's Stripe customer, made the first time it pays for anything. */
export async function customerOf(env: Config, api: Stripe, shop: string) {
  const known = () =>
    env.DB.prepare("SELECT customer FROM businesses WHERE id=?")
      .bind(shop)
      .first<string>("customer");
  const found = await known();
  if (found) return found;
  const c = await api.customers.create(
    { metadata: { business: shop } },
    { idempotencyKey: "customer-" + shop },
  );
  await env.DB.prepare(
    "UPDATE businesses SET customer=? WHERE id=? AND customer IS NULL",
  )
    .bind(c.id, shop)
    .run();
  return (await known())!;
}
/** The Stripe price for a plan. Stripe prices never change, so a new amount gets a new one. */
async function priceOf(env: Config, api: Stripe, plan: any) {
  if (plan.stripe === "default") return env.STRIPE_PRICE;
  if (plan.stripe) return plan.stripe as string;
  const price = await api.prices.create(
    {
      currency: "gbp",
      unit_amount: plan.pence,
      recurring: { interval: "month" },
      product_data: { name: "Yakala " + plan.en },
    },
    { idempotencyKey: `plan-${plan.id}-${plan.pence}-${plan.en}` },
  );
  await env.DB.prepare(
    "UPDATE plans SET stripe=? WHERE id=? AND pence=? AND stripe IS NULL",
  )
    .bind(price.id, plan.id, plan.pence)
    .run();
  return price.id;
}
/** Takes one month's price off the next bill. Stripe ignores a repeat for the same shop. */
export async function creditMonth(
  env: Config,
  shop: { customer: string; subscription: string },
  from: string,
) {
  const api = client(env);
  // What this shop pays, which can differ from what new shops pay today.
  const { items } = await api.subscriptions.retrieve(shop.subscription);
  const price = items.data[0]?.price;
  check(price?.unit_amount, 503);
  await api.customers.createBalanceTransaction(
    shop.customer,
    {
      amount: -price.unit_amount,
      currency: price.currency,
      description: "Free month for inviting a shop to Yakala",
    },
    { idempotencyKey: "free-month-" + from },
  );
}
export async function billing(
  env: Config,
  uid: string,
  id: string,
  origin: string,
  chosen?: unknown,
) {
  check(typeof id === "string");
  const b = await env.DB.prepare(
    "SELECT b.* FROM businesses b JOIN memberships m ON m.business=b.id WHERE b.id=? AND profile=? AND role='owner'",
  )
    .bind(id, uid)
    .first<any>();
  check(b, 403);
  // A branch is covered by the plan of its main shop.
  check(!b.parent, 409);

  const api = client(env);
  const customer = await customerOf(env, api, id);
  if (await subscription(api, customer)) {
    const portal = await api.billingPortal.sessions.create({
      customer,
      return_url: origin + "/",
    });
    return { url: portal.url };
  }
  // A first signup always includes a trial. Never silently switch it to paid Checkout.
  check(!b.trial_end, 409);
  const plan = await env.DB.prepare(
    "SELECT * FROM plans WHERE shown=1 AND (?1 IS NULL OR id=?1) ORDER BY pence,id LIMIT 1",
  )
    .bind(typeof chosen === "string" ? chosen : null)
    .first<any>();
  check(plan, 409, "plan_gone");
  const price = await priceOf(env, api, plan);
  const sessions = await api.checkout.sessions.list({
    customer,
    status: "open",
  });
  const same = `${plan.id}-${plan.pence}-${plan.months}`;
  for (const x of sessions.data) {
    if (x.client_reference_id !== id || x.mode !== "subscription") continue;
    if (x.metadata?.plan === same && x.url) return { url: x.url };
    // Another plan was opened before. Close it so only one can be paid for.
    await api.checkout.sessions.expire(x.id);
  }
  const bucket = Math.floor(Date.now() / 600000);
  const expires = (bucket + 5) * 600;
  const session = await api.checkout.sessions.create(
    {
      customer,
      mode: "subscription",
      client_reference_id: id,
      metadata: { plan: same },
      line_items: [{ price, quantity: 1 }],
      allowed_payment_method_types: ["card"],
      payment_method_collection: "always",
      expires_at: expires,
      subscription_data: {
        metadata: { business: id, plan: plan.id },
        trial_end: Math.ceil(
          trial(new Date(expires * 1000), plan.months) / 1000,
        ),
        trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
      },
      success_url: origin + "/?billing=return",
      cancel_url: origin + "/",
    },
    {
      idempotencyKey: "subscribe-" + id + "-" + same + "-" + bucket,
    },
  );
  return { url: session.url };
}
export async function webhook(env: Config, req: Request) {
  const api = client(env);
  check(env.STRIPE_WEBHOOK_SECRET, 503);
  let event: Stripe.Event;
  try {
    event = await api.webhooks.constructEventAsync(
      await req.text(),
      req.headers.get("stripe-signature") || "",
      env.STRIPE_WEBHOOK_SECRET,
      300,
      Stripe.createSubtleCryptoProvider(),
    );
  } catch {
    throw new Response("Invalid signature", { status: 400 });
  }
  check(!event.livemode);
  if (
    ![
      "customer.subscription.created",
      "customer.subscription.updated",
      "customer.subscription.deleted",
      "invoice.paid",
      "invoice.payment_failed",
      "checkout.session.completed",
    ].includes(event.type)
  )
    return true;
  if (
    event.type === "checkout.session.completed" &&
    event.data.object.mode === "payment"
  ) {
    await boostPaid(env, api, event.data.object);
    return true;
  }
  const customer = (event.data.object as { customer?: string }).customer;
  check(typeof customer === "string");
  if (
    await env.DB.prepare("SELECT id FROM stripe_events WHERE id=?")
      .bind(event.id)
      .first()
  )
    return true;
  const b = await env.DB.prepare(
    "SELECT id,revision FROM businesses WHERE customer=?",
  )
    .bind(customer)
    .first<any>();
  if (!b) return true;
  // Read current state so a delayed delivery cannot restore an expired subscription.
  const s = await subscription(api, customer);
  const line = s?.items.data[0];
  const r = await env.DB.prepare(
    "UPDATE businesses SET subscription=?,status=?,trial_end=MAX(trial_end,?),period_end=?,plan=coalesce((SELECT id FROM plans WHERE id=?),plan),revision=revision+1 WHERE id=? AND revision=?",
  )
    .bind(
      s?.id ?? null,
      s?.status ?? "canceled",
      (s?.trial_end ?? 0) * 1000,
      line ? line.current_period_end * 1000 : null,
      s?.metadata?.plan ?? null,
      b.id,
      b.revision,
    )
    .run();
  check(r.meta.changes, 503);
  await env.DB.prepare("INSERT OR IGNORE INTO stripe_events VALUES(?,?)")
    .bind(event.id, Date.now())
    .run();
  return true;
}
