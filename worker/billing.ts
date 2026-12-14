import Stripe from "stripe";
import { check, trial } from "./store";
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
  STRIPE_PRICE: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
};
function client(env: Config) {
  check(/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY || ""), 503);
  return new Stripe(env.STRIPE_SECRET_KEY!, {
    httpClient: Stripe.createFetchHttpClient(),
  });
}
async function subscription(api: Stripe, customer: string, price: string) {
  const list = await api.subscriptions.list({
    customer,
    status: "all",
    limit: 100,
  });
  return list.data.find(
    (s) =>
      !["canceled", "incomplete_expired"].includes(s.status) &&
      s.items.data.some((i) => i.price.id === price),
  );
}
/** Takes one month's price off the next bill. Stripe ignores a repeat for the same shop. */
export async function creditMonth(env: Config, customer: string, from: string) {
  const api = client(env);
  const price = await api.prices.retrieve(env.STRIPE_PRICE);
  check(price.unit_amount, 503);
  await api.customers.createBalanceTransaction(
    customer,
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
) {
  check(typeof id === "string");
  const b = await env.DB.prepare(
    "SELECT b.* FROM businesses b JOIN memberships m ON m.business=b.id WHERE b.id=? AND profile=? AND role='owner'",
  )
    .bind(id, uid)
    .first<any>();
  check(b, 403);

  const api = client(env);
  if (!b.customer) {
    const c = await api.customers.create(
      { metadata: { business: id } },
      { idempotencyKey: "customer-" + id },
    );
    await env.DB.prepare(
      "UPDATE businesses SET customer=? WHERE id=? AND customer IS NULL",
    )
      .bind(c.id, id)
      .run();
    b.customer = await env.DB.prepare(
      "SELECT customer FROM businesses WHERE id=?",
    )
      .bind(id)
      .first("customer");
  }
  const customer = b.customer;
  if (await subscription(api, customer, env.STRIPE_PRICE)) {
    const portal = await api.billingPortal.sessions.create({
      customer,
      return_url: origin + "/",
    });
    return { url: portal.url };
  }
  const sessions = await api.checkout.sessions.list({
    customer,
    status: "open",
  });
  const pending = sessions.data.find(
    (x) => x.client_reference_id === id && x.mode === "subscription",
  );
  if (pending?.url) return { url: pending.url };
  // A first signup always includes a trial. Never silently switch it to paid Checkout.
  check(!b.trial_end, 409);
  const bucket = Math.floor(Date.now() / 600000);
  const expires = (bucket + 5) * 600;
  const session = await api.checkout.sessions.create(
    {
      customer,
      mode: "subscription",
      client_reference_id: id,
      line_items: [{ price: env.STRIPE_PRICE, quantity: 1 }],
      allowed_payment_method_types: ["card"],
      payment_method_collection: "always",
      expires_at: expires,
      subscription_data: {
        metadata: { business: id },
        trial_end: Math.ceil(trial(new Date(expires * 1000)) / 1000),
        trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
      },
      success_url: origin + "/?billing=return",
      cancel_url: origin + "/",
    },
    {
      idempotencyKey: "subscribe-" + id + "-" + bucket,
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
  const s = await subscription(api, customer, env.STRIPE_PRICE);
  const line = s?.items.data.find((i) => i.price.id === env.STRIPE_PRICE);
  const r = await env.DB.prepare(
    "UPDATE businesses SET subscription=?,status=?,trial_end=MAX(trial_end,?),period_end=?,revision=revision+1 WHERE id=? AND revision=?",
  )
    .bind(
      s?.id ?? null,
      s?.status ?? "canceled",
      (s?.trial_end ?? 0) * 1000,
      line ? line.current_period_end * 1000 : null,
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
