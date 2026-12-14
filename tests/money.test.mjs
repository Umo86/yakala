import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { market } from "../worker/store";
import { billing, webhook } from "../worker/billing";
import { boost } from "../worker/boosts";
import { options } from "../worker/options";
import { monday, weeks } from "../worker/weeks";
import { sample } from "../lib/business";
import { setup, webp } from "./setup.mjs";

const NOON = Date.parse("2026-12-16T12:00:00Z"),
  HOUR = 3600000,
  DAY = 24 * HOUR,
  SITE = "https://example.org";
let sql, DB, env, call, shop;
const refused = (promise, status, code) =>
  promise.then(
    () => expect.unreachable(),
    async (e) => {
      expect(e.status).toBe(status);
      if (code) expect((await e.json()).code).toBe(code);
    },
  );
const one = (query, ...args) => ({ ...sql.prepare(query).get(...args) });
async function open(details = {}, more = {}) {
  const id = await call("owner", "apply_business", {
    details: { ...sample, ...details },
    ...more,
  });
  await call("admin", "review_business", { target: id, verdict: "approved" });
  return id;
}
async function post(more = {}, at = shop, who = "owner") {
  const title = more.title || "Simit bag";
  await call(who, "publish_deal", {
    shop: at,
    confirmed: true,
    details: {
      title,
      category: "bakery",
      price: 300,
      original: 600,
      stock: 5,
      minutes: 60,
      starts: new Date(Date.now()).toISOString(),
      ends: new Date(Date.now() + 6 * HOUR).toISOString(),
      tags: [],
      description: "",
      allergens: "Wheat",
      use_by: null,
      best_before: null,
      photo: webp,
      lat: 51.5,
      lng: -0.1,
      ...more,
    },
  });
  return sql
    .prepare(
      "SELECT id FROM deals WHERE business=? ORDER BY created DESC,rowid DESC LIMIT 1",
    )
    .get(at).id;
}
/** A stand-in for Stripe that remembers what it was asked. */
function stripe(answers = {}) {
  const sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, opts) => {
      const path = new URL(String(url)).pathname.replace("/v1/", "");
      const body = new URLSearchParams(opts.body || "");
      sent.push({ method: opts.method, path, body });
      const found = answers[opts.method + " " + path];
      if (found) return Response.json(found);
      if (opts.method === "GET") return Response.json({ data: [] });
      if (path === "customers") return Response.json({ id: "cus_1" });
      if (path === "prices") return Response.json({ id: "price_new" });
      return Response.json({ id: "x_1", url: "https://checkout.example/pay" });
    }),
  );
  return sent;
}
function event(type, object, id = "evt_" + Math.random()) {
  const payload = JSON.stringify({
    id,
    type,
    livemode: false,
    data: { object },
  });
  const stamp = Math.floor(Date.now() / 1000);
  const sign = createHmac("sha256", "mock")
    .update(stamp + "." + payload)
    .digest("hex");
  return webhook(
    env,
    new Request(SITE + "/api/stripe/webhook", {
      method: "POST",
      body: payload,
      headers: { "stripe-signature": `t=${stamp},v1=${sign}` },
    }),
  );
}
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOON });
  ({ sql, DB, env, call } = setup());
  // SQLite's own clock does not follow the pretend date.
  Object.assign(env, {
    STRIPE_SECRET_KEY: "sk_test_fake",
    STRIPE_WEBHOOK_SECRET: "mock",
    STRIPE_PRICE: "price_mock",
  });
  shop = await open();
  sql
    .prepare("UPDATE businesses SET free_until=9999999999999 WHERE id=?")
    .run(shop);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  sql.close();
});

test("admins rename, add and hide categories, and the food rules hold", async () => {
  await refused(call("owner", "admin_categories"), 403);
  const add = (more) =>
    call("admin", "admin_save_category", {
      en: "Flowers",
      tr: "Çiçek",
      food: false,
      shown: true,
      position: 35,
      ...more,
    });
  await add({});
  await add({ en: "Tea house", tr: "Çay evi", food: true, position: 36 });
  const { categories } = await options({ DB });
  const id = (en) => categories.find((c) => c.en === en).id;
  expect(categories.map((c) => c.id).indexOf(id("Flowers"))).toBe(3);
  // Anything that is not food needs no allergens or date check.
  await call("owner", "publish_deal", {
    shop,
    confirmed: false,
    details: {
      ...JSON.parse(
        one("SELECT details FROM deals WHERE id=?", await post()).details,
      ),
      category: id("Flowers"),
      allergens: "",
      photo: webp,
    },
  });
  await refused(post({ category: id("Tea house"), allergens: "" }), 400);
  await refused(post({ category: "nonsense" }), 400);
  await refused(add({ en: "" }), 400);
  // Whether a category is food cannot be changed later.
  await call("admin", "admin_save_category", {
    target: id("Tea house"),
    en: "Tea houses",
    tr: "Çay evleri",
    food: false,
    shown: false,
    position: 5,
  });
  const tea = (await options({ DB })).categories[0];
  expect(tea).toMatchObject({ en: "Tea houses", food: 1, shown: 0 });
  // The last visible category cannot be hidden.
  sql.prepare("UPDATE categories SET shown=0 WHERE id<>'food'").run();
  await refused(
    call("admin", "admin_save_category", {
      target: "food",
      en: "Food",
      tr: "Gıda",
      shown: false,
      position: 1,
    }),
    409,
  );
  expect((await call("admin", "admin_log"))[0].action).toBe("save_category");
});

test("a new plan price gets a new Stripe price, and the trial follows the plan", async () => {
  sql.prepare("UPDATE businesses SET free_until=0 WHERE id=?").run(shop);
  const plan = (more) =>
    call("admin", "admin_save_plan", {
      en: "Plus",
      tr: "Artı",
      pence: 3999,
      months: 1,
      branches: 10,
      shown: true,
      ...more,
    });
  await refused(
    call("owner", "admin_save_plan", { en: "Free", tr: "Bedava", pence: 1 }),
    403,
  );
  await refused(plan({ pence: 0 }), 400);
  await refused(plan({ months: 0 }), 400);
  await plan({});
  const plus = (await options({ DB })).plans[1];
  expect(plus).toMatchObject({ en: "Plus", pence: 3999 });
  const sent = stripe();
  await billing(env, "owner", shop, SITE, plus.id);
  const made = sent.find((s) => s.method === "POST" && s.path === "prices");
  expect(made.body.get("unit_amount")).toBe("3999");
  const checkout = sent.at(-1).body;
  expect(checkout.get("line_items[0][price]")).toBe("price_new");
  expect(checkout.get("subscription_data[metadata][plan]")).toBe(plus.id);
  const days =
    (+checkout.get("subscription_data[trial_end]") - NOON / 1000) / 86400;
  expect(Math.round(days)).toBe(31);
  // The same price is used again, and the standard plan keeps the set one.
  sent.length = 0;
  await billing(env, "owner", shop, SITE, plus.id);
  expect(sent.some((s) => s.path === "prices")).toBe(false);
  await billing(env, "owner", shop, SITE);
  expect(sent.at(-1).body.get("line_items[0][price]")).toBe("price_mock");
  await plan({ target: plus.id, pence: 4999 });
  expect(one("SELECT stripe FROM plans WHERE id=?", plus.id).stripe).toBe(null);
  await plan({ target: plus.id, shown: false });
  await refused(billing(env, "owner", shop, SITE, plus.id), 409, "plan_gone");
});

test("choosing another plan closes the payment page opened before", async () => {
  const sent = stripe({
    "GET checkout/sessions": {
      data: [
        {
          id: "cs_old",
          url: "https://checkout.example/old",
          mode: "subscription",
          client_reference_id: shop,
          metadata: { plan: "old-100-3" },
        },
      ],
    },
  });
  await billing(env, "owner", shop, SITE);
  expect(sent.map((s) => s.path)).toContain("checkout/sessions/cs_old/expire");
});

test("Stripe tells us which plan a shop is on", async () => {
  sql.prepare("UPDATE businesses SET customer='cus_1' WHERE id=?").run(shop);
  sql
    .prepare(
      "INSERT INTO plans VALUES('plus','Plus','Artı',3999,1,10,1,NULL,1)",
    )
    .run();
  stripe({
    "GET subscriptions": {
      data: [
        {
          id: "sub_1",
          status: "active",
          metadata: { plan: "plus" },
          items: {
            data: [{ price: { id: "any" }, current_period_end: 9999999999 }],
          },
        },
      ],
    },
  });
  await event("invoice.paid", { customer: "cus_1" });
  expect(one("SELECT plan,status FROM businesses WHERE id=?", shop)).toEqual({
    plan: "plus",
    status: "active",
  });
});

test("branches have their own deals, share the main plan and respect the limit", async () => {
  const second = { name: "Ada Bakery", postcode: "N22 1AA" };
  await refused(
    call("other", "apply_business", {
      details: { ...sample, ...second },
      branch: shop,
    }),
    403,
  );
  const branch = await open(second, { branch: shop });
  const mine = await call("owner", "my_shops");
  expect(mine.find((s) => s.id === branch)).toMatchObject({
    parent: shop,
    main_shop: "Ada Bakery",
    enabled: true,
  });
  await post();
  await post({ title: "Börek" }, branch);
  const rows = await market(DB);
  expect(rows.map((r) => r.brand)).toEqual([shop, shop]);
  expect(new Set(rows.map((r) => r.deal.business_id)).size).toBe(2);
  const list = await call("owner", "shop_branches", { shop });
  expect(list).toMatchObject({ allowed: 3, used: 1 });
  expect(list.rows.map((r) => [r.id, r.live, r.deals])).toEqual([
    [shop, 1, 1],
    [branch, 1, 1],
  ]);
  await refused(call("other", "shop_branches", { shop }), 403);
  // A branch cannot pay for itself or have branches of its own.
  stripe();
  await refused(billing(env, "owner", branch, SITE), 409);
  const another = (postcode, at = shop) =>
    call("owner", "apply_business", {
      details: { ...sample, postcode },
      branch: at,
    });
  await refused(another("N9 1AA", branch), 403);
  await another("N9 1AA");
  await another("N9 1AB");
  await refused(another("N9 1AC"), 409, "branch_limit");
  // Without a plan, or with the main shop suspended, the branch is hidden too.
  sql.prepare("UPDATE businesses SET suspended=1 WHERE id=?").run(shop);
  expect(await market(DB)).toEqual([]);
  sql
    .prepare("UPDATE businesses SET suspended=0,free_until=0 WHERE id=?")
    .run(shop);
  expect(await market(DB)).toEqual([]);
});

test("a boost starts once it is paid, and lifts the deal", async () => {
  const first = await post({ title: "Ends first" });
  const deal = await post({
    title: "Boost me",
    ends: new Date(NOON + 9 * HOUR).toISOString(),
  });
  const sent = stripe();
  await refused(boost(env, "owner", deal, SITE), 403, "feature_off");
  await call("owner", "set_feature", { shop, name: "boosts", on: true });
  await refused(boost(env, "other", deal, SITE), 403);
  const { url } = await boost(env, "owner", deal, SITE);
  expect(url).toContain("checkout");
  const asked = sent.at(-1).body;
  expect(asked.get("mode")).toBe("payment");
  expect(asked.get("line_items[0][price_data][unit_amount]")).toBe("200");
  const order = async () => (await market(DB)).map((r) => r.deal.id);
  expect(await order()).toEqual([first, deal]);
  const paid = {
    customer: "cus_1",
    mode: "payment",
    payment_status: "paid",
    payment_intent: "pi_1",
    metadata: { boost: asked.get("metadata[boost]") },
  };
  await event("checkout.session.completed", {
    ...paid,
    payment_status: "unpaid",
  });
  expect(one("SELECT paid FROM boosts").paid).toBe(null);
  await event("checkout.session.completed", paid);
  await event("checkout.session.completed", paid);
  expect(one("SELECT until,refunded FROM boosts")).toEqual({
    until: NOON + DAY,
    refunded: null,
  });
  expect((await market(DB)).find((r) => r.deal.id === deal).deal.boosted).toBe(
    NOON + DAY,
  );
  await refused(boost(env, "owner", deal, SITE), 409, "boost_on");
  expect(sent.some((s) => s.path === "refunds")).toBe(false);
});

test("the money goes back when a deal ended before the payment arrived", async () => {
  const deal = await post();
  await call("owner", "set_feature", { shop, name: "boosts", on: true });
  const sent = stripe();
  await boost(env, "owner", deal, SITE);
  const paid = {
    mode: "payment",
    payment_status: "paid",
    payment_intent: "pi_1",
    metadata: { boost: sent.at(-1).body.get("metadata[boost]") },
  };
  await call("owner", "end_deal", { target: deal });
  await event("checkout.session.completed", paid);
  await event("checkout.session.completed", paid);
  const refunds = sent.filter((s) => s.path === "refunds");
  expect(refunds).toHaveLength(1);
  expect(refunds[0].body.get("payment_intent")).toBe("pi_1");
  expect(one("SELECT paid,refunded FROM boosts")).toEqual({
    paid: null,
    refunded: NOON,
  });
});

test("boosts need enough time left and a Stripe key; admins can give one free", async () => {
  await call("owner", "set_feature", { shop, name: "boosts", on: true });
  const short = await post({ ends: new Date(NOON + HOUR / 2).toISOString() });
  await refused(boost(env, "owner", short, SITE), 409, "boost_late");
  const deal = await post();
  delete env.STRIPE_SECRET_KEY;
  await refused(boost(env, "owner", deal, SITE), 503, "not_configured");
  expect(one("SELECT count(*) AS n FROM boosts").n).toBe(0);
  await refused(call("owner", "admin_boost", { target: deal }), 403);
  await call("admin", "admin_save_boost", { pence: 350, hours: 6 });
  await call("admin", "admin_boost", { target: deal });
  await refused(call("admin", "admin_boost", { target: deal }), 409);
  expect(one("SELECT pence,until FROM boosts")).toEqual({
    pence: 0,
    until: NOON + 6 * HOUR,
  });
  expect((await options({ DB })).boost).toEqual({ pence: 350, hours: 6 });
  expect((await call("admin", "admin_plans")).boost.sold).toBe(0);
});

test("weeks start on Monday in London, also when the clocks change", async () => {
  const at = (s) => new Date(monday(Date.parse(s))).toISOString();
  expect(at("2026-12-16T12:00:00Z")).toBe("2026-12-14T00:00:00.000Z");
  expect(at("2026-12-20T23:59:00Z")).toBe("2026-12-14T00:00:00.000Z");
  // Sunday 23:30 UTC is already Monday in London during summer.
  expect(at("2026-07-05T23:30:00Z")).toBe("2026-07-05T23:00:00.000Z");
  expect(at("2026-03-31T12:00:00Z")).toBe("2026-03-29T23:00:00.000Z");
  const deal = await post();
  sql
    .prepare("INSERT INTO profiles(id,email) VALUES('ann','ann@x.invalid')")
    .run();
  for (const [status, when] of [
    ["collected", NOON],
    ["collected", NOON],
    ["no_show", NOON],
    ["cancelled", NOON],
    ["expired", NOON - 7 * DAY],
  ])
    sql
      .prepare(
        "INSERT INTO reservations(id,deal,business,customer,quantity,price,original,title,created,starts,expires,status,settled,code,nonce) VALUES(?1,?2,?3,'ann',1,300,600,'x',?4,?4,?4,?5,?4,substr(?1,1,6),?1)",
      )
      .run(crypto.randomUUID(), deal, shop, when, status);
  const rows = await weeks(env, NOON);
  expect(rows).toHaveLength(8);
  expect({ ...rows[0] }).toEqual({
    start: monday(NOON),
    shops: 1,
    deals: 1,
    reservations: 4,
    collected: 2,
    missed: 1,
  });
  expect(rows[1]).toMatchObject({ deals: 0, reservations: 1, missed: 1 });
  await refused(call("owner", "admin_weeks"), 403);
});
