import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { sample } from "../lib/business";
import { openNow } from "../lib/features";
import { convert, district, matches, blank } from "../lib/market";
import { market } from "../worker/store";
import { tellEarly } from "../worker/offers";
import { setup, webp } from "./setup.mjs";
// A Monday, noon in London.
const NOON = Date.parse("2026-12-14T12:00:00Z"),
  MIN = 60000,
  HOUR = 60 * MIN,
  DAY = 24 * HOUR;
let sql, DB, env, call, shop;
const one = (query, ...p) => sql.prepare(query).get(...p);
const refused = (promise, status, code) =>
  expect(
    promise.catch(async (e) => {
      throw { status: e.status, code: (await e.json()).code };
    }),
  ).rejects.toMatchObject(code ? { status, code } : { status });
const iso = (ms) => new Date(Date.now() + ms).toISOString();
const kinds = async (who) => (await call(who, "inbox")).map((n) => n.kind);
async function post(more = {}, opens = null) {
  await call("owner", "publish_deal", {
    shop,
    confirmed: true,
    opens,
    details: {
      title: "Lunch menu",
      category: "food",
      price: 900,
      original: 1200,
      stock: null,
      minutes: 60,
      starts: iso(-MIN),
      ends: iso(20 * DAY),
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
  });
  return one("SELECT id FROM deals ORDER BY rowid DESC LIMIT 1").id;
}
beforeEach(async () => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  ({ sql, DB, env, call } = setup());
  for (const who of ["ann", "bob", "cem"])
    sql
      .prepare("INSERT INTO profiles(id,email,created) VALUES(?,?,?)")
      .run(who, who + "@example.invalid", NOON);
  shop = await call("owner", "apply_business", { details: sample });
  await call("admin", "review_business", { target: shop, verdict: "approved" });
  sql.exec("UPDATE businesses SET status='trialing',trial_end=9999999999999");
  await call("owner", "set_feature", { shop, name: "schedule", on: true });
});
afterEach(() => {
  sql.close();
  vi.useRealTimers();
});

test("a repeating offer is on only on its days and London times", () => {
  const d = { days: [1, 2, 3, 4, 5], from: "12:00", to: "15:00" };
  expect(openNow(d, NOON)).toBe(true);
  expect(openNow(d, NOON - MIN)).toBe(false);
  expect(openNow(d, NOON + 3 * HOUR)).toBe(false);
  expect(openNow(d, NOON + 5 * DAY)).toBe(false);
  expect(openNow({ ...d, days: [7] }, NOON + 6 * DAY)).toBe(true);
  // In summer, noon in London is 11:00 UTC.
  expect(openNow(d, Date.parse("2026-07-06T11:00:00Z"))).toBe(true);
  expect(openNow({ days: null }, NOON)).toBe(true);
});

test("offers refuse impossible days, times and limits", async () => {
  const days = { days: [1], from: "12:00", to: "15:00" };
  await post(days);
  for (const bad of [
    { ...days, days: [] },
    { ...days, days: [1, 1] },
    { ...days, days: [8] },
    { ...days, to: "11:00" },
    { ...days, from: "25:00" },
    { from: "12:00" },
    { limit: "weekly" },
    { cap: 0 },
    { serve: "delivery" },
    { stock: 3, ...days },
    { stock: 3, limit: "once" },
  ])
    await refused(post(bad), 400);
});

test("a daily limit counts each customer once a day", async () => {
  const target = await post({ limit: "daily" });
  const first = await call("ann", "use_offer", { target });
  expect(first).toEqual({ used: NOON, until: NOON + 15 * MIN });
  // Reopening the screen is the same use.
  vi.setSystemTime(NOON + 5 * MIN);
  expect(await call("ann", "use_offer", { target })).toEqual(first);
  vi.setSystemTime(NOON + 20 * MIN);
  await refused(call("ann", "use_offer", { target }), 409, "offer_daily");
  await call("bob", "use_offer", { target });
  vi.setSystemTime(NOON + DAY);
  await call("ann", "use_offer", { target });
  expect((await call("owner", "shop_deals", { shop }))[0].deal.used).toBe(3);
});

test("the total limit is never passed and one use each is kept", async () => {
  const target = await post({ limit: "once", cap: 2 });
  await call("ann", "use_offer", { target });
  vi.setSystemTime(NOON + DAY);
  await refused(call("ann", "use_offer", { target }), 409, "offer_once");
  await call("bob", "use_offer", { target });
  await refused(call("cem", "use_offer", { target }), 409, "offer_full");
  expect((await market(DB))[0].deal).toMatchObject({ cap: 2, used: 2 });
});

test("an offer can't be used outside its times, after it ends or without a limit", async () => {
  const evening = await post({
    limit: "daily",
    days: [1],
    from: "18:00",
    to: "21:00",
  });
  await refused(
    call("ann", "use_offer", { target: evening }),
    409,
    "offer_closed",
  );
  await refused(call("ann", "use_offer", { target: await post() }), 400);
  const ended = await post({ cap: 5 });
  await call("owner", "end_deal", { target: ended });
  await refused(call("ann", "use_offer", { target: ended }), 409, "offer_gone");
});

test("offer uses are in a customer's data and leave with them", async () => {
  const target = await post({ limit: "once" });
  await call("ann", "use_offer", { target });
  expect((await call("ann", "my_data")).offers_used).toEqual([
    { title: "Lunch menu", shop: sample.name, created: iso(0) },
  ]);
  await call("ann", "delete_account", { sure: true });
  expect(one("SELECT count(*) AS n FROM offer_uses").n).toBe(0);
});

test("a friend's first collection gives both first pick of tomorrow's deals", async () => {
  const { code, reward } = (await call("ann", "my_perks")).refer;
  expect(reward).toBe("early");
  await call("bob", "claim_referral", { code });
  const now = await post({ stock: 9, title: "Simit" });
  await call("owner", "collect", {
    target: await call("bob", "reserve", { target: now, quantity: 1 }),
  });
  expect(await kinds("ann")).toContain("ref_early");
  expect(await kinds("bob")).toContain("ref_welcome");
  for (const who of ["ann", "bob"]) {
    expect((await call(who, "me")).early).toBe(true);
    expect((await call(who, "my_perks")).refer.early_until).toBe(
      NOON + 30 * DAY,
    );
  }

  const opens = NOON + 20 * HOUR;
  const soon = await post({ stock: 5, title: "Börek" }, iso(20 * HOUR)),
    far = await post({ stock: 5, title: "Pide" }, iso(30 * HOUR));
  const seen = async (who) =>
    (await call(who, "early_deals")).map((r) => r.deal.id);
  expect(await seen("ann")).toEqual([soon]);
  expect(await seen("cem")).toEqual([]);
  expect((await market(DB)).map((r) => r.deal.id)).toEqual([now]);
  await refused(
    call("cem", "reserve", { target: soon, quantity: 1 }),
    409,
    "sold_out",
  );
  await refused(
    call("ann", "reserve", { target: far, quantity: 1 }),
    409,
    "sold_out",
  );
  const kept = await call("ann", "reserve", { target: soon, quantity: 1 });
  // The collection time starts when the deal opens, not when it was reserved.
  expect(
    one("SELECT starts,expires FROM reservations WHERE id=?", kept),
  ).toEqual({ starts: opens, expires: opens + HOUR });

  await tellEarly(env, NOON);
  expect(await kinds("ann")).not.toContain("early");
  vi.setSystemTime(NOON + 6 * HOUR);
  await tellEarly(env, NOON + 6 * HOUR);
  await tellEarly(env, NOON + 6 * HOUR);
  expect((await kinds("ann")).filter((k) => k === "early")).toHaveLength(1);
  expect(await kinds("cem")).not.toContain("early");

  vi.setSystemTime(NOON + 31 * DAY);
  expect(await seen("ann")).toEqual([]);
});

test("shops keep a safe booking page, and older apps don't clear it", async () => {
  const details = { bio: "", hours: "Every day", publicPhone: "" };
  const save = (booking) =>
    call("owner", "profile", { shop, details: { ...details, booking } });
  for (const bad of [
    "http://a.co",
    "javascript:alert(1)",
    "https://x",
    "https://a:b@c.co",
  ])
    await refused(save(bad), 400);
  await save("https://example.com/book");
  await call("owner", "profile", { shop, details });
  await post();
  expect((await market(DB))[0].booking).toBe("https://example.com/book");
  await save("");
  expect((await market(DB))[0].booking).toBe("");
});

test("deals are filtered by postcode area, and by eating in or taking away", async () => {
  expect(district("12 Example Street, London, N4 1AA")).toBe("N4");
  expect(district("Unit B2 1st floor, London, EC1A 1BB")).toBe("EC1A");
  expect(district("Wood Green, N22, London")).toBe("N22");
  expect(district("Somewhere")).toBe("");
  await post({ serve: "both" });
  const [{ deal, shop: name, ...s }] = await market(DB);
  const d = convert(deal, { ...s, id: shop, name });
  const shows = (f) => matches(d, { ...blank, ...f }, 1, NOON);
  expect(shows({ area: "N4" })).toBe(true);
  expect(shows({ area: "N22" })).toBe(false);
  expect(shows({ tags: ["dine_in", "now"] })).toBe(true);
  expect(shows({ tags: ["halal"] })).toBe(false);
});
