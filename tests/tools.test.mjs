import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { sample } from "../lib/business";
import { priceAt } from "../lib/features";
import { market } from "../worker/store";
import worker from "../worker/index";
import { setup, webp } from "./setup.mjs";
const NOON = Date.parse("2026-12-14T12:00:00Z"),
  MIN = 60000,
  HOUR = 60 * MIN,
  DAY = 24 * HOUR;
let sql, DB, env, call, shop;
const refused = (promise, status) =>
  expect(promise).rejects.toMatchObject({ status });
const later = (ms) => vi.setSystemTime(Date.now() + ms);
const iso = (ms) => new Date(Date.now() + ms).toISOString();
const on = (name, value = true) =>
  call("owner", "set_feature", { shop, name, on: value });
const details = (more = {}) => ({
  title: "Simit bag",
  category: "bakery",
  price: 400,
  original: 800,
  stock: 5,
  minutes: 60,
  starts: iso(-MIN),
  ends: iso(8 * HOUR),
  tags: [],
  description: "",
  allergens: "wheat",
  use_by: null,
  best_before: null,
  photo: webp,
  lat: 51.5,
  lng: -0.1,
  ...more,
});
const post = (more, rest = {}, who = "owner") =>
  call(who, "publish_deal", {
    shop,
    details: details(more),
    confirmed: true,
    ...rest,
  });
const own = async () =>
  (await call("owner", "shop_deals", { shop })).map((r) => r.deal);
const visible = async () => (await market(DB)).map((r) => r.deal);
async function collect(who, deal, quantity = 1) {
  const target = await call(who, "reserve", { target: deal, quantity });
  await call("owner", "collect", { target });
}
beforeEach(async () => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  ({ sql, DB, env, call } = setup());
  for (const who of ["ann", "bob"])
    sql
      .prepare("INSERT INTO profiles(id,email) VALUES(?,?)")
      .run(who, who + "@example.invalid");
  shop = await call("owner", "apply_business", { details: sample });
  await call("admin", "review_business", { target: shop, verdict: "approved" });
  sql.exec("UPDATE businesses SET status='trialing',trial_end=9999999999999");
});
afterEach(() => {
  sql.close();
  vi.useRealTimers();
});

test("extras are off until the owner switches them on", async () => {
  expect((await call("owner", "my_shops"))[0].features).toEqual([]);
  await refused(post({ bag: true }), 403);
  await refused(post({ drop: { floor: 100, hours: 2 } }), 403);
  await refused(post({}, { opens: iso(HOUR) }), 403);
  await refused(
    call("other", "set_feature", { shop, name: "bags", on: true }),
    403,
  );
  await refused(on("nonsense"), 400);
  await on("bags");
  await post({ bag: true });
  expect((await visible())[0].bag).toBe(true);
  // Switching it off does not break a deal that already uses it.
  await on("bags", false);
  const [d] = await own();
  await post({ bag: true, title: "New name" }, { target: d.id, seen: 5 });
  expect((await visible())[0].title).toBe("New name");
});

test("the price falls in steps and never below the lowest price", () => {
  const ends = NOON + 4 * HOUR;
  const d = {
    price: 400,
    ends: new Date(ends).toISOString(),
    drop: { floor: 200, hours: 2 },
  };
  expect(priceAt(d, ends - 2 * HOUR - 1)).toBe(400);
  expect(priceAt(d, ends - 2 * HOUR)).toBe(350);
  expect(priceAt(d, ends - 90 * MIN)).toBe(300);
  expect(priceAt(d, ends - 60 * MIN)).toBe(250);
  expect(priceAt(d, ends - 30 * MIN)).toBe(200);
  expect(priceAt(d, ends + DAY)).toBe(200);
  expect(priceAt({ ...d, drop: null }, ends)).toBe(400);
});

test("a reservation keeps the price it was made at", async () => {
  await on("drops");
  await refused(post({ drop: { floor: 400, hours: 2 } }), 400);
  await refused(post({ stock: null, drop: { floor: 100, hours: 2 } }), 400);
  await post({ ends: iso(4 * HOUR), drop: { floor: 200, hours: 2 } });
  const [{ id }] = await visible();
  await call("ann", "reserve", { target: id, quantity: 1 });
  later(2 * HOUR);
  expect((await visible())[0]).toMatchObject({ price: 350, base: 400 });
  await call("bob", "reserve", { target: id, quantity: 1 });
  later(90 * MIN);
  const paid = sql
    .prepare("SELECT customer,price FROM reservations ORDER BY created")
    .all();
  expect(paid.map((r) => r.price)).toEqual([400, 350]);
});

test("a scheduled deal is hidden, then goes live and is announced once", async () => {
  await on("schedule");
  await call("owner", "tell_followers", { shop, on: true });
  await call("ann", "follow", { shop, on: true });
  await refused(post({}, { opens: iso(-HOUR) }), 400);
  await refused(post({}, { opens: iso(9 * HOUR) }), 400);
  await post({}, { opens: iso(HOUR) });
  const [d] = await own();
  expect(await visible()).toEqual([]);
  await refused(call("bob", "reserve", { target: d.id, quantity: 1 }), 409);
  await worker.scheduled({}, env);
  expect(await call("ann", "inbox")).toEqual([]);
  later(HOUR);
  await worker.scheduled({}, env);
  await worker.scheduled({}, env);
  expect(await visible()).toHaveLength(1);
  expect((await call("ann", "inbox")).map((n) => n.kind)).toEqual(["followed"]);
});

test("a scheduled deal can be moved or published early", async () => {
  await on("schedule");
  await post({}, { opens: iso(HOUR) });
  const [d] = await own();
  await post({}, { target: d.id, seen: 5, opens: iso(3 * HOUR) });
  later(2 * HOUR);
  expect(await visible()).toEqual([]);
  await post({}, { target: d.id, seen: 5, opens: null });
  expect(await visible()).toHaveLength(1);
  // A live deal cannot be hidden again by an edit.
  await post({}, { target: d.id, seen: 5, opens: iso(HOUR) });
  expect(await visible()).toHaveLength(1);
});

test("templates repost a deal, but never with an old food date", async () => {
  await post();
  const [d] = await own();
  await refused(call("owner", "save_template", { shop, target: d.id }), 403);
  await on("templates");
  await refused(call("other", "save_template", { shop, target: d.id }), 403);
  await call("owner", "save_template", { shop, target: d.id });
  await call("owner", "end_deal", { target: d.id });
  later(2 * DAY);
  let [t] = await call("owner", "shop_templates", { shop });
  await call("owner", "post_template", { shop, target: t.id, confirmed: true });
  const [again] = await visible();
  expect(again).toMatchObject({ title: "Simit bag", price: 400, stock: 5 });
  expect(Date.parse(again.ends) - Date.now()).toBe(8 * HOUR + MIN);
  await post({ title: "Yoghurt", use_by: "2026-12-20" });
  const milk = (await own()).find((x) => x.title === "Yoghurt");
  later(MIN);
  await call("owner", "save_template", { shop, target: milk.id });
  [t] = await call("owner", "shop_templates", { shop });
  expect(t).toMatchObject({ title: "Yoghurt", dated: true });
  expect(t.use_by).toBeUndefined();
  await refused(
    call("owner", "post_template", { shop, target: t.id, confirmed: true }),
    409,
  );
});

test("staff are invited by email, accept, and can be removed", async () => {
  await refused(call("other", "invite_staff", { shop, email: "a@b.co" }), 403);
  await refused(call("owner", "invite_staff", { shop, email: "nope" }), 400);
  await refused(
    call("owner", "invite_staff", { shop, email: "owner@example.invalid" }),
    409,
  );
  await call("owner", "invite_staff", { shop, email: " ANN@example.invalid " });
  const [invite] = (await call("ann", "me")).invites;
  expect(invite.shop).toBe(sample.name);
  expect((await call("ann", "inbox"))[0].kind).toBe("invited");
  // Knowing the invitation is not enough: it belongs to one address.
  await refused(
    call("bob", "answer_invite", { target: invite.id, on: true }),
    404,
  );
  await refused(post({}, {}, "ann"), 403);
  await call("ann", "answer_invite", { target: invite.id, on: true });
  await post({}, {}, "ann");
  // Staff sell and scan, but do not see sales figures, staff or features.
  for (const [action, body] of [
    ["shop_stats", { days: 30 }],
    ["shop_export", { days: 30 }],
    ["shop_staff", {}],
    ["invite_staff", { email: "x@y.co" }],
    ["set_feature", { name: "bags", on: true }],
  ])
    await refused(call("ann", action, { shop, ...body }), 403);
  await refused(call("owner", "drop_staff", { shop, target: "owner" }), 403);
  await call("owner", "drop_staff", { shop, target: "ann" });
  await refused(post({}, {}, "ann"), 403);
  await call("owner", "invite_staff", { shop, email: "bob@example.invalid" });
  const [second] = (await call("bob", "me")).invites;
  await call("bob", "answer_invite", { target: second.id, on: false });
  expect((await call("bob", "me")).assigned).toEqual(["customer"]);
  expect((await call("owner", "shop_staff", { shop })).invites).toEqual([]);
});

test("sales figures count only this shop's collected items", async () => {
  await post({ stock: 50, ends: iso(40 * DAY) });
  const [{ id }] = await visible();
  await collect("ann", id, 2);
  later(31 * DAY);
  await collect("ann", id, 1);
  await collect("bob", id, 3);
  const lost = await call("bob", "reserve", { target: id, quantity: 1 });
  await call("owner", "no_show", { target: lost });
  later(MIN);
  const s = await call("owner", "shop_stats", { shop, days: 30 });
  expect(s).toMatchObject({
    items: 4,
    revenue: 1600,
    collected: 2,
    missed: 1,
    fresh: 1,
    regulars: 1,
  });
  expect(s.best).toMatchObject([{ title: "Simit bag", items: 4 }]);
  expect(s.hours[12]).toBe(2);
  await refused(call("owner", "shop_stats", { shop, days: 5000 }), 400);
  const rows = await call("owner", "shop_export", { shop, days: 30 });
  expect(rows).toHaveLength(3);
  expect(Object.keys(rows[0]).join()).not.toMatch(/customer|email|code/);
});
