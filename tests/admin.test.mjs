import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { jwtVerify, importJWK } from "jose";
import { sample } from "../lib/business";
import { wording } from "../lib/notices";
import { market } from "../worker/store";
import { deliver } from "../worker/notices";
import worker from "../worker/index";
import en from "../messages/en.json";
import tr from "../messages/tr.json";
import { setup, webp } from "./setup.mjs";

const NOON = Date.parse("2026-12-14T12:00:00Z"),
  MIN = 60000,
  DAY = 86400000;
let sql, DB, env, call, shop, deal;
const refused = (promise, status) =>
  expect(promise).rejects.toMatchObject({ status });
const later = (ms) => vi.setSystemTime(Date.now() + ms);
const cron = () => worker.scheduled({}, env);
const kinds = async (who) => (await call(who, "inbox")).map((n) => n.kind);
const one = (query, ...args) => ({ ...sql.prepare(query).get(...args) });
const post = (more = {}) =>
  call("owner", "publish_deal", {
    shop,
    confirmed: true,
    details: {
      title: "Simit bag",
      category: "bakery",
      price: 300,
      original: 600,
      stock: 3,
      minutes: 60,
      starts: new Date(Date.now() - MIN).toISOString(),
      ends: new Date(Date.now() + 300 * MIN).toISOString(),
      tags: ["vegan"],
      description: "",
      allergens: "wheat",
      use_by: null,
      best_before: null,
      photo: webp,
      lat: 51.5,
      lng: -0.1,
      ...more,
    },
  });
const reserve = (who, quantity = 1) =>
  call(who, "reserve", { target: deal, quantity });
const search = (who, more = {}) =>
  call(who, "save_search", {
    words: "simit",
    category: "",
    max: null,
    radius: null,
    tags: [],
    lat: 51.5,
    lng: -0.1,
    ...more,
  });
beforeEach(async () => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  ({ sql, DB, env, call } = setup());
  for (const who of ["ann", "bob", "cem"])
    sql
      .prepare("INSERT INTO profiles(id,email) VALUES(?,?)")
      .run(who, who + "@example.invalid");
  shop = await call("owner", "apply_business", { details: sample });
  await call("admin", "review_business", { target: shop, verdict: "approved" });
  sql.exec("UPDATE businesses SET status='trialing',trial_end=9999999999999");
  await post();
  deal = (await call("owner", "shop_deals", { shop }))[0].deal.id;
});
afterEach(() => {
  vi.unstubAllGlobals();
  sql.close();
  vi.useRealTimers();
});

test("only admins reach the admin panel", async () => {
  for (const action of [
    "stats",
    "shops",
    "suspend_shop",
    "restore_shop",
    "free_period",
    "feature",
    "customers",
    "waive_strike",
    "suspend_customer",
    "restore_customer",
    "deals",
    "remove_deal",
    "settings",
    "save_settings",
    "log",
  ])
    for (const who of ["ann", "owner"])
      await refused(
        call(who, "admin_" + action, { target: shop, note: "because" }),
        403,
      );
});
test("a suspended shop disappears but honours open reservations", async () => {
  const id = await reserve("ann");
  await refused(call("admin", "admin_suspend_shop", { target: shop }), 400);
  await call("admin", "admin_suspend_shop", { target: shop, note: "Unsafe" });
  await refused(
    call("admin", "admin_suspend_shop", { target: shop, note: "Again" }),
    409,
  );
  expect(await market(DB)).toEqual([]);
  await refused(reserve("bob"), 409);
  await refused(post(), 403);
  expect((await call("owner", "my_shops"))[0].suspended).toBe("Unsafe");
  await call("owner", "collect", { target: id });
  await call("admin", "admin_restore_shop", { target: shop });
  expect(await market(DB)).toHaveLength(1);
  expect((await call("admin", "admin_log")).map((l) => l.action)).toEqual([
    "restore_shop",
    "suspend_shop",
    "approved",
  ]);
});
test("free access works without a card and can be taken away", async () => {
  sql.exec("UPDATE businesses SET status=NULL,trial_end=0");
  expect(await market(DB)).toEqual([]);
  // The database uses the real clock, so the date must be in its future too.
  const until = new Date(Math.max(NOON, Date.parse("2027-06-01")) + 200 * DAY)
    .toISOString()
    .slice(0, 10);
  await call("admin", "admin_free_period", { target: shop, until });
  expect(await market(DB)).toHaveLength(1);
  for (const bad of ["2020-01-01", "nonsense", "2040-01-01"])
    await refused(
      call("admin", "admin_free_period", { target: shop, until: bad }),
      400,
    );
  await call("admin", "admin_free_period", { target: shop, until: "" });
  expect(await market(DB)).toEqual([]);
});
test("removing a strike lifts the pause, tells the customer and is logged", async () => {
  sql.exec("UPDATE deals SET ends=9999999999999");
  for (let i = 0; i < 3; i++) {
    await reserve("ann");
    later(61 * MIN);
    await cron();
  }
  await refused(reserve("ann"), 403);
  expect(await call("admin", "admin_customers", { search: "an" })).toEqual([]);
  expect(await call("admin", "admin_customers", { search: "%%%" })).toEqual([]);
  const [found] = await call("admin", "admin_customers", { search: "ANN@" });
  expect(found.strikes).toHaveLength(3);
  const strike = { target: found.strikes[0].id, note: "Shop was closed" };
  await call("admin", "admin_waive_strike", strike);
  await refused(call("admin", "admin_waive_strike", strike), 409);
  await reserve("ann");
  expect(await kinds("ann")).toContain("waived");
  expect((await call("admin", "admin_log"))[0]).toMatchObject({
    action: "waive_strike",
    label: "ann@example.invalid · Simit bag",
    note: "Shop was closed",
  });
});
test("suspending a customer frees stock without a strike; admins are safe", async () => {
  await reserve("ann", 2);
  sql.exec("INSERT INTO sessions VALUES('h','ann',9999999999999)");
  await call("admin", "admin_suspend_customer", {
    target: "ann",
    note: "Abuse",
  });
  expect(one("SELECT stock FROM deals").stock).toBe(3);
  expect(one("SELECT count(*) AS n FROM sessions").n).toBe(0);
  expect(one("SELECT count(*) AS n FROM strikes").n).toBe(0);
  await refused(
    call("admin", "admin_suspend_customer", { target: "admin", note: "Oops" }),
    409,
  );
  await call("admin", "admin_restore_customer", { target: "ann" });
  expect(one("SELECT suspended FROM profiles WHERE id='ann'").suspended).toBe(
    0,
  );
});
test("removing a deal can cancel its reservations without strikes", async () => {
  await reserve("ann");
  await call("admin", "admin_remove_deal", {
    target: deal,
    note: "Wrong allergens",
    cancel: true,
  });
  expect(await market(DB)).toEqual([]);
  expect((await call("ann", "my_reservations")).strikes).toBe(0);
  expect((await kinds("ann"))[0]).toBe("shop_cancelled");
  const [notice] = await call("owner", "inbox");
  expect(wording(notice, en).body).toBe("Reason from Yakala: Wrong allergens");
});
test("changed rules apply at once and out-of-range values are refused", async () => {
  const rules = {
    max_open: 1,
    strike_limit: 1,
    strike_days: 10,
    ban_days: 2,
    reminder_minutes: 20,
    referral_days: 30,
    referral_reward: "slot",
  };
  for (const bad of [0, 1.5, "3", 999, undefined])
    await refused(
      call("admin", "admin_save_settings", { ...rules, max_open: bad }),
      400,
    );
  await call("admin", "admin_save_settings", rules);
  await reserve("ann");
  await refused(reserve("ann"), 409);
  later(61 * MIN);
  await cron();
  expect((await call("ann", "my_reservations")).banned_until).toBe(
    Date.now() + 2 * DAY,
  );
});
test("the change log cannot be edited or deleted", () => {
  expect(() => sql.exec("DELETE FROM audit")).toThrow();
  expect(() => sql.exec("UPDATE audit SET note='x'")).toThrow();
});
test("overview counts only finished reservations in its rates", async () => {
  await call("owner", "collect", { target: await reserve("ann") });
  await call("owner", "no_show", { target: await reserve("bob") });
  await reserve("cem");
  expect({ ...(await call("admin", "admin_stats")) }).toMatchObject({
    customers: 3,
    shops: 1,
    deals: 1,
    reservations: 3,
    collected: 1,
    missed: 1,
  });
});

test("customers hear about each step of a reservation once", async () => {
  await reserve("ann");
  later(49 * MIN);
  await cron();
  expect(await kinds("ann")).toEqual(["reserved"]);
  later(MIN);
  await cron();
  await cron();
  expect(await kinds("ann")).toEqual(["reminder", "reserved"]);
  later(10 * MIN);
  await cron();
  expect(await kinds("ann")).toEqual(["expired", "reminder", "reserved"]);
  expect(await kinds("bob")).toEqual([]);
});
test("reminders can be switched off but strike news cannot", async () => {
  await call("ann", "set_alerts", { want_reminders: false });
  await reserve("ann");
  later(55 * MIN);
  await cron();
  later(6 * MIN);
  await cron();
  expect(await kinds("ann")).toEqual(["expired", "reserved"]);
});
test("followers hear only if the owner opts in, at most every three hours", async () => {
  await call("ann", "follow", { shop, on: true });
  await post();
  expect(await kinds("ann")).toEqual([]);
  await refused(call("ann", "tell_followers", { shop, on: true }), 403);
  await call("owner", "tell_followers", { shop, on: true });
  await post();
  await post();
  expect(await kinds("ann")).toEqual(["followed"]);
  later(181 * MIN);
  await post();
  expect(await kinds("ann")).toHaveLength(2);
  await call("ann", "follow", { shop, on: false });
  later(181 * MIN);
  await post();
  expect(await kinds("ann")).toHaveLength(2);
});
test.each([
  [{ words: "ŞİMİT" }, 1],
  [{ words: "baklava" }, 0],
  [{ words: "", category: "bakery" }, 1],
  [{ words: "", category: "food" }, 0],
  [{ max: 299 }, 0],
  [{ max: 300 }, 1],
  [{ tags: ["vegan"] }, 1],
  [{ tags: ["halal"] }, 0],
  [{ lat: 51.53, radius: 2 }, 0],
  [{ lat: 51.53, radius: 2.2 }, 1],
  [{ lng: -0.14, radius: 1.6 }, 0],
  [{ lng: -0.14, radius: 1.8 }, 1],
])("saved search %o finds %i", async (more, n) => {
  await search("ann", more);
  await post();
  expect(await kinds("ann")).toHaveLength(n);
});
test("saved searches are limited, and empty ones refused", async () => {
  await refused(search("ann", { words: " " }), 400);
  await refused(search("ann", { tags: ["x"] }), 400);
  for (let i = 0; i < 10; i++) await search("ann");
  await refused(search("ann"), 409);
  // Ten searches that all match still mean one message per deal, five a day.
  for (let i = 0; i < 7; i++) await post();
  expect(await kinds("ann")).toHaveLength(5);
});
test("a sold-out deal can be waited for, once", async () => {
  await refused(call("bob", "wait", { target: deal }), 409);
  const id = await reserve("ann", 3);
  await call("bob", "wait", { target: deal });
  await call("bob", "wait", { target: deal });
  await call("ann", "cancel_reservation", { target: id });
  expect(await kinds("bob")).toEqual(["restock"]);
  const again = await reserve("ann", 3);
  await call("ann", "cancel_reservation", { target: again });
  expect(await kinds("bob")).toHaveLength(1);
});

test("phones are woken with an empty, signed message; dead ones are dropped", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const { x, y, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
  env.VAPID_KEY = [x, y, d].join(".");
  const live = "https://fcm.googleapis.com/fcm/send/live",
    dead = "https://web.push.apple.com/dead";
  await call("ann", "add_device", { endpoint: live });
  await call("ann", "add_device", { endpoint: dead });
  const calls = [];
  vi.stubGlobal("fetch", async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: url === dead ? 410 : 201 });
  });
  await reserve("ann");
  await deliver(env);
  await deliver(env);
  expect(calls).toHaveLength(2);
  const { init } = calls.find((c) => c.url === live);
  expect(init.body).toBeUndefined();
  const [, token, key] = init.headers.authorization.match(
    /^vapid t=(.+), k=(.+)$/,
  );
  await jwtVerify(
    token,
    await importJWK({ kty: "EC", crv: "P-256", x, y }, "ES256"),
    {
      audience: "https://fcm.googleapis.com",
      currentDate: new Date(),
    },
  );
  expect(Buffer.from(key, "base64url")).toHaveLength(65);
  expect((await call("ann", "alert_settings")).key).toBe(key);
  expect(sql.prepare("SELECT endpoint FROM devices").all()).toHaveLength(1);
  await call("ann", "set_alerts", { lang: "tr" });
  expect((await call("ann", "alerts"))[0].title).toBe(
    "Rezerve edildi: Simit bag",
  );
  expect(await call("bob", "alerts")).toEqual([]);
});
test("alerts are never sent to addresses outside the push services", async () => {
  for (const endpoint of [
    "http://fcm.googleapis.com/x",
    "https://evil.test/x",
    "https://fcm.googleapis.com.evil.test/x",
    "https://evilpush.apple.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://localhost/x",
    "nonsense",
    null,
  ])
    await refused(call("ann", "add_device", { endpoint }), 400);
  await call("ann", "add_device", {
    endpoint: "https://updates.push.services.mozilla.com/x",
  });
});
test("a phone passed to someone else stops getting the first person's alerts", async () => {
  const endpoint = "https://fcm.googleapis.com/shared";
  await call("ann", "add_device", { endpoint });
  await call("bob", "add_device", { endpoint });
  await call("ann", "drop_device", { endpoint });
  expect(one("SELECT profile FROM devices").profile).toBe("bob");
});
test("every message exists in both languages", () => {
  expect(Object.keys(tr).sort()).toEqual(Object.keys(en).sort());
  const holes = (s) => (s.match(/\{\w+(?=[,}])/g) || []).sort();
  for (const k in en) expect([k, holes(tr[k])]).toEqual([k, holes(en[k])]);
});
