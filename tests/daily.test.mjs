import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { sample } from "../lib/business";
import { inDeal, products, spot } from "../lib/products";
import { market } from "../worker/store";
import worker from "../worker/index";
import en from "../messages/en.json";
import { setup, webp } from "./setup.mjs";
const NOON = Date.parse("2026-12-14T12:00:00Z"),
  MIN = 60000,
  HOUR = 60 * MIN,
  DAY = 24 * HOUR;
let sql, DB, env, call, shop;
const refused = (promise, status, code) =>
  expect(
    promise.catch(async (e) => {
      throw { status: e.status, code: (await e.json()).code };
    }),
  ).rejects.toMatchObject(code ? { status, code } : { status });
const iso = (ms) => new Date(Date.now() + ms).toISOString();
const post = (more = {}, rest = {}) =>
  call("owner", "publish_deal", {
    shop,
    confirmed: true,
    details: {
      title: "Simit bag",
      category: "bakery",
      price: 400,
      original: 1000,
      stock: 5,
      minutes: 60,
      starts: iso(0),
      ends: iso(HOUR),
      tags: [],
      description: "",
      allergens: "wheat",
      use_by: null,
      best_before: null,
      photo: webp,
      lat: 51.5,
      lng: -0.1,
      ...more,
    },
    ...rest,
  });
const flash = (more, rest) => post({ flash: true, ...more }, rest);
const on = (name) => call("owner", "set_feature", { shop, name, on: true });
const near = (who, more = {}) =>
  call(who, "flash_near", {
    on: true,
    lat: 51.5,
    lng: -0.1,
    name: "Green Lanes, N4",
    ...more,
  });
const kinds = async (who) => (await call(who, "inbox")).map((n) => n.kind);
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

test.each([
  ["Taze Poğaça ve SİMİT", ["simit", "pogaca"]],
  ["Karışık pideler", ["pide"]],
  ["Tavuk şiş", ["kebab"]],
  ["My sister's scones", []],
  ["Strawberry cheesecake", []],
  ["Zeytinyağı 1L", []],
  ["Extra virgin olive oil", []],
  ["Siyah zeytin", ["olives"]],
  ["Vegan lunch", []],
  ["Seasonal veg box", ["greens"]],
  ["Etli ekmek", ["bread"]],
])("%s is about %o", (title, found) => {
  expect(spot(title)).toEqual(found);
});
test("a shop's name never counts, and a bag's contents do", () => {
  expect(inDeal({ title: "Lunch", shop: "Ege Pide" })).toEqual([]);
  expect(inDeal({ title: "Lunch", description: "With bread" })).toEqual([]);
  expect(
    inDeal({ title: "Lunch", description: "With bread", bag: true }),
  ).toEqual(["bread", "bag"]);
  for (const k of products) expect(en["p_" + k]).toBeTruthy();
});

test("flash deals are short, optional and limited", async () => {
  await refused(flash(), 403, "feature_off");
  await on("flash");
  await refused(flash({ ends: iso(3 * HOUR + MIN) }), 400);
  await refused(flash({ stock: null }), 400);
  await refused(flash({ drop: { floor: 100, hours: 1 } }), 400);
  for (let i = 0; i < 3; i++) await flash();
  await refused(flash(), 409, "flash_limit");
  await post();
  expect((await market(DB)).filter((r) => r.deal.flash)).toHaveLength(3);
  vi.setSystemTime(NOON + DAY + MIN);
  await flash();
});
test("a live flash deal can be shortened, never extended or converted", async () => {
  await on("flash");
  await flash();
  const [{ deal }] = await market(DB);
  const change = (more) => post(more, { target: deal.id, seen: 5 });
  await refused(change({ flash: true, ends: iso(2 * HOUR) }), 409, "flash_end");
  await change({ flash: false, ends: iso(30 * MIN) });
  expect((await market(DB))[0].deal.flash).toBe(true);
  await post({ title: "Rolls" });
  const plain = (await market(DB)).find((r) => r.deal.title === "Rolls").deal;
  await post({ flash: true }, { target: plain.id, seen: 5 });
  expect(
    (await market(DB)).find((r) => r.deal.id === plain.id).deal.flash,
  ).toBe(false);
});
test("only people within a mile who asked hear about a flash deal", async () => {
  await on("flash");
  await near("ann");
  // About 1.2 miles north.
  await near("bob", { lat: 51.5175 });
  await post();
  expect(await kinds("ann")).toEqual([]);
  await flash();
  expect(await call("ann", "inbox")).toMatchObject([
    { kind: "flash", data: { title: "Simit bag", time: NOON + HOUR } },
  ]);
  expect(await kinds("bob")).toEqual([]);
  await near("bob", { lat: 51.51234567 });
  expect(
    sql.prepare("SELECT near_lat FROM profiles WHERE id='bob'").get().near_lat,
  ).toBe(51.512);
  await call("ann", "flash_near", { on: false });
  await flash();
  expect(await kinds("bob")).toEqual(["flash"]);
  expect(await kinds("ann")).toHaveLength(1);
  expect((await call("ann", "me")).near).toBe(null);
  expect((await call("bob", "me")).near).toBe("Green Lanes, N4");
  await refused(near("ann", { lat: "51.5" }), 400);
});
test("a scheduled flash deal is announced when it opens", async () => {
  await on("flash");
  await on("schedule");
  await near("ann");
  await flash({ starts: iso(HOUR), ends: iso(2 * HOUR) }, { opens: iso(HOUR) });
  expect(await kinds("ann")).toEqual([]);
  vi.setSystemTime(NOON + HOUR);
  await worker.scheduled({}, env);
  expect(await kinds("ann")).toEqual(["flash"]);
});
test("a followed product brings one message per deal, five a day", async () => {
  await refused(call("ann", "wish", { product: "pizza", on: true }), 400);
  await call("ann", "wish", { product: "simit", on: true });
  await call("ann", "wish", { product: "simit", on: true });
  await call("bob", "wish", { product: "baklava", on: true });
  expect((await call("ann", "me")).wishes).toEqual(["simit"]);
  // Also near a flash deal: still one message.
  await on("flash");
  await near("ann");
  await flash();
  expect(await kinds("ann")).toEqual(["flash"]);
  for (let i = 0; i < 7; i++) await post();
  expect((await kinds("ann")).filter((k) => k === "wish")).toHaveLength(5);
  expect(await kinds("bob")).toEqual([]);
  vi.setSystemTime(NOON + 2 * DAY);
  await call("ann", "set_alerts", { want_searches: false });
  await post();
  expect((await kinds("ann")).filter((k) => k === "wish")).toHaveLength(5);
});
test("shops see what is wanted as totals, never who or their words", async () => {
  const search = (who, words) =>
    call(who, "save_search", {
      words,
      category: "",
      max: null,
      radius: null,
      tags: [],
      lat: 51.5,
      lng: -0.1,
    });
  for (const who of ["ann", "bob"])
    await call(who, "wish", { product: "simit", on: true });
  await call("ann", "wish", { product: "baklava", on: true });
  // The same person asking twice counts once.
  await search("ann", "fıstıklı baklava");
  await search("bob", "my private words");
  await post();
  await refused(call("ann", "most_wanted", { shop }), 403);
  const rows = await call("owner", "most_wanted", { shop });
  expect(rows).toEqual([
    { product: "simit", people: 2, live: true },
    { product: "baklava", people: 1, live: false },
  ]);
});
test("alerts are in the data copy and go with the account", async () => {
  await near("ann");
  await call("ann", "wish", { product: "simit", on: true });
  const copy = await call("ann", "my_data");
  expect(copy.product_alerts).toEqual([{ product: "simit" }]);
  expect(copy.account.flash_alerts_near).toBe("Green Lanes, N4");
  await call("ann", "delete_account", { sure: true });
  expect(sql.prepare("SELECT count(*) AS n FROM wishes").get().n).toBe(0);
  expect(
    sql.prepare("SELECT near_lat FROM profiles WHERE id='ann'").get().near_lat,
  ).toBe(null);
});
