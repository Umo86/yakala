import { test, expect, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { execute, trial, market } from "../worker/store";
import { billing, webhook } from "../worker/billing";
import worker from "../worker/index";
import { sample } from "../lib/business";

function setup() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync("migrations/0001_yakala.sql", "utf8"));
  sql.exec(readFileSync("migrations/0002_card_trial.sql", "utf8"));
  sql.exec(
    "INSERT INTO profiles VALUES('owner','owner@example.invalid',0),('other','other@example.invalid',0),('admin','admin@example.invalid',1)",
  );
  const DB = {
    prepare(query) {
      const stmt = sql.prepare(query);
      return {
        bind(...args) {
          return {
            run: () => ({ meta: stmt.run(...args) }),
            first: (key) => {
              const row = stmt.get(...args);
              return key ? row[key] : row;
            },
            all: () => ({ results: stmt.all(...args) }),
          };
        },
      };
    },
  };
  return {
    sql,
    DB,
    call: (user, action, body = {}) => execute(DB, user, action, body),
  };
}
test("London calendar trial clamps month end and observes BST", () => {
  expect(new Date(trial(new Date("2026-01-31T10:20:00Z"))).toISOString()).toBe(
    "2026-04-30T09:20:00.000Z",
  );
  expect(new Date(trial(new Date("2026-08-31T09:20:00Z"))).toISOString()).toBe(
    "2026-11-30T10:20:00.000Z",
  );
});
test("applications, publishing, expiry, billing and signed events", async () => {
  const { sql, DB, call } = setup();
  const shop = await call("owner", "apply_business", { details: sample });
  const review = { target: shop, verdict: "approved" };
  expect(await call("other", "applications")).toEqual([]);
  await expect(
    call("other", "applications", { review: true }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(call("owner", "review_business", review)).rejects.toMatchObject({
    status: 403,
  });
  const own = await call("admin", "apply_business", {
    details: { ...sample, name: "Admin shop" },
  });
  await expect(
    call("admin", "review_business", { ...review, target: own }),
  ).rejects.toMatchObject({ status: 409 });
  await call("admin", "review_business", review);
  await expect(call("admin", "review_business", review)).rejects.toMatchObject({
    status: 409,
  });
  expect((await call("owner", "my_shops"))[0].enabled).toBe(false);
  const details = {
    title: "rolls",
    category: "food",
    price: 150,
    original: 400,
    stock: 3,
    minutes: 30,
    starts: new Date().toISOString(),
    ends: new Date(Date.now() + 3600000).toISOString(),
    tags: [],
    description: "",
    allergens: "wheat",
    use_by: null,
    best_before: null,
    photo: "data:image/webp;base64,AAAA",
    lat: 51,
    lng: 0,
  };
  await expect(
    call("owner", "publish_deal", { shop, details }),
  ).rejects.toMatchObject({ status: 403 });
  const mock = vi.fn(async (url, opts) => {
    const route = String(url);
    if (route.endsWith("/customers")) return Response.json({ id: "cus_test" });
    if (opts.method === "POST")
      return Response.json({ url: "https://checkout.stripe.com/test" });
    return Response.json({ data: [] });
  });
  vi.stubGlobal("fetch", mock);
  try {
    const stripeEnv = {
      DB,
      STRIPE_SECRET_KEY: "sk_test_fake",
      STRIPE_PRICE: "price_mock",
    };
    await billing(stripeEnv, "owner", shop, "https://example.org");
    const params = new URLSearchParams(mock.mock.calls.at(-1)[1].body);
    expect(params.get("payment_method_collection")).toBe("always");
    expect(params.get("allowed_payment_method_types[0]")).toBe("card");
    expect(params.get("mode")).toBe("subscription");
    expect(params.get("line_items[0][price]")).toBe("price_mock");
    expect(+params.get("subscription_data[trial_end]")).toBe(
      Math.ceil(trial(new Date(+params.get("expires_at") * 1000)) / 1000),
    );
    expect(+params.get("subscription_data[trial_end]")).toBeGreaterThan(
      Date.now() / 1000 + 88 * 86400,
    );
  } finally {
    vi.unstubAllGlobals();
  }
  sql.exec(
    "UPDATE businesses SET status='trialing',trial_end=(unixepoch()+600)*1000",
  );
  await expect(
    call("other", "publish_deal", { shop, details }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    call("owner", "publish_deal", {
      shop,
      details: { ...details, price: 500 },
    }),
  ).rejects.toMatchObject({ status: 400 });
  await call("owner", "publish_deal", { shop, details });
  const update = {
    shop,
    details: {
      hours: "08:00 - 18:00",
      bio: "Handmade daily",
      publicPhone: "02079460000",
    },
  };
  await expect(call("other", "profile", update)).rejects.toMatchObject({
    status: 403,
  });
  await call("owner", "profile", update);
  const [row] = await market(DB);
  expect(row.bio).toBe(update.details.bio);
  expect(row.hours).toBe(update.details.hours);
  expect(row.publicPhone).toBe(update.details.publicPhone);
  expect(row).not.toHaveProperty("phone");
  expect(row.deal.price).toBe(150);
  const env = {
    DB,
    STRIPE_SECRET_KEY: "sk_test_fake",
    STRIPE_WEBHOOK_SECRET: "mock",
    STRIPE_PRICE: "price_mock",
  };
  for (const [user, status] of [["other", 403]])
    await expect(
      billing(env, user, shop, "https://example.org"),
    ).rejects.toMatchObject({ status });
  sql.exec("UPDATE businesses SET trial_end=1,customer='cus_test'");
  expect(await market(DB)).toEqual([]);
  const stamp = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({
    id: "evt_mock",
    type: "invoice.paid",
    livemode: false,
    data: { object: { customer: "cus_test" } },
  });
  const req = (s) =>
    new Request("https://example.org/api/stripe/webhook", {
      method: "POST",
      body: payload,
      headers: { "stripe-signature": s },
    });
  await expect(webhook(env, req("invalid"))).rejects.toMatchObject({
    status: 400,
  });
  const sig =
    "t=" +
    stamp +
    ",v1=" +
    createHmac("sha256", "mock")
      .update(stamp + "." + payload)
      .digest("hex");
  const fetcher = vi.fn(async () =>
    Response.json({
      data: [
        {
          id: "sub_mock",
          status: "active",
          items: {
            data: [
              { price: { id: "price_mock" }, current_period_end: stamp + 3600 },
            ],
          },
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", fetcher);
  try {
    await webhook(env, req(sig));
    await webhook(env, req(sig));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await market(DB)).toHaveLength(1);
  } finally {
    vi.unstubAllGlobals();
  }
  await call("owner", "end_deal", { target: row.deal.id });
  expect(await market(DB)).toHaveLength(0);
  sql.close();
});
test("private endpoints reject missing Access identity", async () => {
  const origin = "https://example.org";
  const res = await worker.fetch(
    new Request(origin + "/api/private/me", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: "{}",
    }),
    {},
  );
  expect(res.status).toBe(401);
});
