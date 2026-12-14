import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { sample } from "../lib/business";
import { market } from "../worker/store";
import worker from "../worker/index";
import { setup, webp } from "./setup.mjs";

const NOON = Date.parse("2026-12-14T12:00:00Z"),
  MIN = 60000,
  DAY = 86400000;
let sql, DB, env, call, shop, deal;
const fails = (promise, message) =>
  promise.then(
    () => expect.unreachable("expected " + message),
    async (e) => {
      if (!(e instanceof Response)) throw e;
      expect((await e.json()).message).toBe(message);
    },
  );
const details = (more = {}) => ({
  title: "Simit bag",
  category: "bakery",
  price: 300,
  original: 600,
  stock: 3,
  minutes: 60,
  starts: new Date(NOON - 60 * MIN).toISOString(),
  ends: new Date(NOON + 300 * MIN).toISOString(),
  tags: [],
  description: "",
  allergens: "wheat, sesame",
  use_by: null,
  best_before: null,
  photo: webp,
  lat: 51.5,
  lng: -0.1,
  ...more,
});
const stock = () =>
  sql.prepare("SELECT stock FROM deals WHERE id=?").get(deal).stock;
const strikes = async (who) => (await call(who, "my_reservations")).strikes;
const reserve = (who, quantity = 1, target = deal) =>
  call(who, "reserve", { target, quantity });
const later = (ms) => vi.setSystemTime(Date.now() + ms);
const cron = () => worker.scheduled({}, env);

async function openShop(owner, name) {
  const id = await call(owner, "apply_business", {
    details: { ...sample, name },
  });
  await call("admin", "review_business", { target: id, verdict: "approved" });
  sql
    .prepare(
      "UPDATE businesses SET status='trialing',trial_end=9999999999999 WHERE id=?",
    )
    .run(id);
  return id;
}
beforeEach(async () => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  ({ sql, DB, env, call } = setup());
  // SQLite has its own clock, so shops use a trial end far beyond both.
  for (const who of ["ann", "bob", "cem"])
    sql
      .prepare("INSERT INTO profiles(id,email) VALUES(?,?)")
      .run(who, who + "@example.invalid");
  shop = await openShop("owner", "Ada Bakery");
  await call("owner", "publish_deal", {
    confirmed: true,
    shop,
    details: details(),
  });
  deal = (await call("owner", "shop_deals", { shop }))[0].deal.id;
});
afterEach(() => {
  sql.close();
  vi.useRealTimers();
});

test("reserving takes stock and the last item is never sold twice", async () => {
  await reserve("ann", 2);
  expect(stock()).toBe(1);
  await fails(reserve("bob", 2), "sold_out");
  const results = await Promise.allSettled([reserve("bob"), reserve("cem")]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(stock()).toBe(0);
  expect((await market(DB))[0].deal.stock).toBe(0);
  expect(await call("owner", "shop_deals", { shop })).toHaveLength(1);
});
test("the database itself refuses negative stock", () => {
  expect(() => sql.prepare("UPDATE deals SET stock=-1").run()).toThrow();
});
test.each([0, -1, 1.5, 100, "1", null])("rejects quantity %s", async (q) => {
  await expect(reserve("ann", q)).rejects.toMatchObject({ status: 400 });
  expect(stock()).toBe(3);
});
test("cancelling returns stock straight away without a strike", async () => {
  const id = await reserve("ann", 2);
  await fails(call("bob", "cancel_reservation", { target: id }), "closed");
  await call("ann", "cancel_reservation", { target: id });
  expect(stock()).toBe(3);
  expect(await strikes("ann")).toBe(0);
  await fails(call("ann", "cancel_reservation", { target: id }), "closed");
  expect(stock()).toBe(3);
});
test("a missed pickup expires once, returns stock and adds one strike", async () => {
  await reserve("ann", 2);
  later(60 * MIN - 1);
  await cron();
  expect(stock()).toBe(1);
  later(1);
  await cron();
  await cron();
  expect(stock()).toBe(3);
  expect(await strikes("ann")).toBe(1);
  expect((await call("ann", "my_reservations")).rows[0].status).toBe("expired");
});
test("expiry holds even if the scheduled job has not run", async () => {
  const id = await reserve("ann");
  later(61 * MIN);
  await fails(call("owner", "collect", { target: id }), "closed");
  await fails(call("ann", "cancel_reservation", { target: id }), "closed");
  expect(await strikes("ann")).toBe(1);
});
test("three strikes ban for seven days and strikes fade after thirty", async () => {
  sql.exec("UPDATE deals SET ends=9999999999999");
  for (let i = 0; i < 3; i++) {
    await reserve("ann");
    later(61 * MIN);
    await cron();
  }
  expect(await strikes("ann")).toBe(3);
  await fails(reserve("ann"), "banned");
  await reserve("bob");
  later(7 * DAY);
  await call("ann", "cancel_reservation", { target: await reserve("ann") });
  later(24 * DAY);
  expect(await strikes("ann")).toBe(0);
});
test("a waived strike does not count towards a ban", async () => {
  sql.exec("UPDATE deals SET ends=9999999999999");
  for (let i = 0; i < 3; i++) {
    await reserve("ann");
    later(61 * MIN);
    await cron();
    if (!i) sql.exec("UPDATE strikes SET waived=1");
  }
  expect(await strikes("ann")).toBe(2);
  await reserve("ann");
});
test("limits open reservations and repeated reserve and cancel", async () => {
  for (let i = 0; i < 3; i++) await reserve("ann");
  sql.exec("UPDATE deals SET stock=5");
  await fails(reserve("ann"), "open_limit");
  for (let i = 0; i < 10; i++)
    await call("bob", "cancel_reservation", { target: await reserve("bob") });
  await fails(reserve("bob"), "slow_down");
});
test("collection: preview, pay, mark collected, and never twice", async () => {
  await reserve("ann", 2);
  const { token, code } = (await call("ann", "my_reservations")).rows[0];
  const { row } = await call("owner", "scan", { shop, payload: token });
  expect(row).toMatchObject({ quantity: 2, price: 300, status: "reserved" });
  expect(JSON.stringify(row)).not.toContain("ann");
  expect(
    (
      await call("owner", "scan", {
        shop,
        payload: " " + code.toLowerCase() + " ",
      })
    ).row.id,
  ).toBe(row.id);
  await call("owner", "collect", { target: row.id });
  await fails(call("owner", "collect", { target: row.id }), "closed");
  expect(
    (await call("owner", "scan", { shop, payload: token })).row.status,
  ).toBe("collected");
  expect((await call("ann", "my_reservations")).rows[0]).not.toHaveProperty(
    "token",
  );
  expect(stock()).toBe(1);
  later(120 * MIN);
  await cron();
  expect(await strikes("ann")).toBe(0);
  expect(stock()).toBe(1);
});
test("forged codes, strangers and other shops are refused", async () => {
  const id = await reserve("ann");
  const { token } = (await call("ann", "my_reservations")).rows[0];
  const forged = token.slice(0, -1) + (token.endsWith("0") ? "1" : "0");
  await fails(call("owner", "scan", { shop, payload: forged }), "bad_scan");
  await fails(call("owner", "scan", { shop, payload: id }), "bad_scan");
  for (const action of ["collect", "no_show", "shop_cancel"])
    await fails(call("bob", action, { target: id }), "closed");
  await expect(
    call("bob", "scan", { shop, payload: token }),
  ).rejects.toMatchObject({
    status: 403,
  });
  expect((await call("bob", "shop_reservations", { shop })).rows).toEqual([]);
  const second = await openShop("other", "Ege Pide");
  await fails(
    call("other", "scan", { shop: second, payload: token }),
    "other_shop",
  );
  expect((await call("bob", "my_reservations")).rows).toEqual([]);
});
test("scanning at the last second gives time to pay", async () => {
  const id = await reserve("ann");
  const { token } = (await call("ann", "my_reservations")).rows[0];
  later(60 * MIN - 1000);
  await call("owner", "scan", { shop, payload: token });
  later(2 * MIN);
  await cron();
  await call("owner", "collect", { target: id });
  expect(await strikes("ann")).toBe(0);
});
test("extra time never runs past the use-by date", async () => {
  vi.setSystemTime(Date.parse("2026-12-14T23:30:00Z"));
  await call("owner", "publish_deal", {
    confirmed: true,
    shop,
    details: details({
      title: "Late bag",
      use_by: "2026-12-14",
      ends: "2026-12-14T23:59:00.000Z",
      starts: "2026-12-14T23:00:00.000Z",
    }),
  });
  const late = (await call("owner", "shop_deals", { shop })).find(
    (d) => d.deal.title === "Late bag",
  ).deal.id;
  const id = await reserve("ann", 1, late);
  const { token, expires } = (await call("ann", "my_reservations")).rows[0];
  expect(expires).toBe(Date.parse("2026-12-14T23:59:00Z"));
  later(28 * MIN);
  await call("owner", "scan", { shop, payload: token });
  later(2 * MIN);
  await fails(call("owner", "collect", { target: id }), "closed");
});
test("a shop cancelling never costs the customer a strike", async () => {
  const id = await reserve("ann");
  await call("owner", "shop_cancel", { target: id });
  expect(await strikes("ann")).toBe(0);
  expect(stock()).toBe(2);
});
test("no-show adds a strike but not before collection opens", async () => {
  await call("owner", "publish_deal", {
    confirmed: true,
    shop,
    details: details({
      title: "Evening bag",
      starts: new Date(NOON + 120 * MIN).toISOString(),
    }),
  });
  const evening = (await call("owner", "shop_deals", { shop })).find(
    (d) => d.deal.title === "Evening bag",
  ).deal.id;
  const id = await reserve("ann", 1, evening);
  const { starts, expires } = (await call("ann", "my_reservations")).rows[0];
  expect([starts, expires]).toEqual([NOON + 120 * MIN, NOON + 180 * MIN]);
  await fails(call("owner", "no_show", { target: id }), "closed");
  later(130 * MIN);
  await call("owner", "no_show", { target: id });
  expect(await strikes("ann")).toBe(1);
});
test("editing keeps reserved prices and counts reservations made meanwhile", async () => {
  await reserve("ann", 1);
  // Staff opened the form at 3, one sold, and they raise it to 5.
  await call("owner", "publish_deal", {
    confirmed: true,
    shop,
    target: deal,
    seen: 3,
    details: details({ price: 500, stock: 5 }),
  });
  expect(stock()).toBe(4);
  expect((await call("ann", "my_reservations")).rows[0].price).toBe(300);
  await reserve("bob", 4);
  await fails(
    call("owner", "publish_deal", {
      confirmed: true,
      shop,
      target: deal,
      seen: 4,
      details: details({ stock: 1 }),
    }),
    "stock_changed",
  );
});
test("ended, unpaid and offer listings cannot be reserved", async () => {
  await call("owner", "publish_deal", {
    confirmed: true,
    shop,
    details: details({ title: "Lunch", stock: null }),
  });
  const offer = (await call("owner", "shop_deals", { shop })).find(
    (d) => d.deal.stock === null,
  ).deal.id;
  await fails(reserve("ann", 1, offer), "sold_out");
  sql.exec("UPDATE businesses SET trial_end=1");
  await fails(reserve("ann"), "sold_out");
  sql.exec("UPDATE businesses SET trial_end=9999999999999");
  const kept = await reserve("ann");
  await call("owner", "end_deal", { target: deal });
  await fails(reserve("bob"), "sold_out");
  await call("owner", "collect", { target: kept });
});
test("photos are stored once and checked", async () => {
  const [{ deal: d }] = await call("owner", "shop_deals", { shop });
  expect(d.photo).toMatch(/^\/api\/photo\//);
  const res = await worker.fetch(new Request("https://x.test" + d.photo), env);
  expect(res.headers.get("content-type")).toBe("image/webp");
  const bad =
    "data:image/webp;base64," +
    Buffer.from("<svg onload=x>").toString("base64");
  for (const photo of [bad, "https://evil.test/a.webp", null])
    await fails(
      call("owner", "publish_deal", {
        confirmed: true,
        shop,
        details: details({ photo }),
      }),
      "bad_photo",
    );
});
