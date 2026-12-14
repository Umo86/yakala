import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { sample } from "../lib/business";
import worker from "../worker/index";
import { claims, giveMonths, nudge, tellMonth, usual } from "../worker/growth";
import en from "../messages/en.json";
import { wording } from "../lib/notices";
import { setup, webp } from "./setup.mjs";
// A Monday. London is on winter time, so local and UTC times match.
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
const post = (more = {}, who = "owner", at = shop) =>
  call(who, "publish_deal", {
    shop: at,
    confirmed: true,
    details: {
      title: "Simit bag",
      category: "bakery",
      price: 400,
      original: 1000,
      stock: 9,
      minutes: 60,
      starts: iso(0),
      ends: iso(2 * HOUR),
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
const last = () =>
  sql.prepare("SELECT id FROM deals ORDER BY rowid DESC LIMIT 1").get().id;
const inbox = async (who) =>
  (await call(who, "inbox")).filter((n) => n.kind !== "shop_approved");
const open = async (who, details, more = {}) => {
  const id = await call(who, "apply_business", {
    details: { ...sample, ...details },
    ...more,
  });
  await call("admin", "review_business", { target: id, verdict: "approved" });
  sql
    .prepare(
      "UPDATE businesses SET status='trialing',trial_end=9999999999999 WHERE id=?",
    )
    .run(id);
  return id;
};
const prepare = async (more = {}) => {
  await call("admin", "admin_add_prospect", {
    details: {
      name: "Ege Pide",
      category: "food",
      address: "77 Wood Green Road",
      postcode: "n221ab",
      phone: "020 7946 0000",
      hours: "",
      ...more,
    },
  });
  return sql.prepare("SELECT id FROM prospects ORDER BY rowid DESC").get().id;
};
beforeEach(async () => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  ({ sql, DB, env, call } = setup());
  for (const who of ["ann", "bob", "sam"])
    sql
      .prepare("INSERT INTO profiles(id,email) VALUES(?,?)")
      .run(who, who + "@example.invalid");
  shop = await open("owner", {});
  sql.prepare("INSERT INTO memberships VALUES('sam',?,'staff')").run(shop);
});
afterEach(() => {
  sql.close();
  vi.useRealTimers();
});

test("everyone in the shop hears about a reservation, without the customer's details", async () => {
  await post();
  await call("sam", "set_alerts", { want_orders: false });
  await call("ann", "reserve", { target: last(), quantity: 2 });
  expect(await inbox("sam")).toEqual([]);
  const [n] = await inbox("owner");
  expect(n).toMatchObject({
    kind: "booked",
    data: { title: "2 × Simit bag", shop: "Ada Bakery", business: shop },
  });
  expect(wording(n, en)).toEqual({
    title: "New reservation: 2 × Simit bag",
    body: "Ada Bakery. Customer collects by 13:00.",
  });
  expect(JSON.stringify(n)).not.toMatch(/ann/);
  // Someone who works there and reserves is told once, as a customer.
  await call("sam", "set_alerts", { want_orders: true });
  await call("sam", "reserve", { target: last(), quantity: 1 });
  expect((await inbox("sam")).map((x) => x.kind)).toEqual(["reserved"]);
});

test("recent products are offered again without their dates", async () => {
  await post({ use_by: "2026-12-14" });
  await post({ title: "Börek" });
  await post({ title: "SİMİT BAG", price: 300 });
  expect((await call("sam", "my_shops"))[0].spot).toEqual({
    lat: 51.5,
    lng: -0.1,
  });
  const rows = await call("sam", "recent_posts", { shop });
  expect(rows.map((r) => [r.title, r.price, r.length, r.dated])).toEqual([
    ["SİMİT BAG", 300, 120, false],
    ["Börek", 400, 120, false],
  ]);
  expect(rows[0]).not.toHaveProperty("use_by");
  await refused(call("ann", "recent_posts", { shop }), 403);
  // The photo is already stored, so posting again needs no upload.
  await post({ ...rows[1], photo: rows[1].photo });
  expect(rows[1].photo).toMatch(/^\/api\/photo\//);
});

test("the usual time needs three days, including the same weekday", () => {
  const at = (...pairs) => new Map(pairs);
  const today = "2026-12-14";
  expect(usual(at(), today)).toBe(null);
  expect(
    usual(
      at(["2026-12-11", 900], ["2026-12-12", 990], ["2026-12-13", 960]),
      today,
    ),
  ).toBe(null);
  expect(
    usual(
      at(["2026-12-07", 900], ["2026-12-12", 990], ["2026-12-13", 960]),
      today,
    ),
  ).toBe(960);
});

test("shops are reminded once, at their time, and only if they have not posted", async () => {
  const made = (at) =>
    sql
      .prepare(
        "INSERT INTO deals(id,business,details,ends,stock,created,ended) VALUES(?,?,'{}',?,1,?,1)",
      )
      .run(crypto.randomUUID(), shop, at, at);
  const at = (hours, minutes = 0) =>
    Date.parse("2026-12-14T00:00:00Z") + hours * HOUR + minutes * MIN;
  for (const days of [7, 3, 2]) {
    made(at(17, 10) - days * DAY);
    made(at(19) - days * DAY);
  }
  for (const time of [at(17, 5), at(17, 45), at(23)]) await nudge(env, time);
  expect(await inbox("owner")).toEqual([]);
  await nudge(env, at(17, 10));
  await nudge(env, at(17, 15));
  expect((await inbox("owner")).map((n) => n.kind)).toEqual(["nudge"]);
  expect(await inbox("sam")).toHaveLength(1);

  // A time the owner chose, the day after. Staff who opted out hear nothing.
  await call("owner", "set_nudge", { shop, at: "09:30" });
  await call("sam", "set_alerts", { want_tips: false });
  await nudge(env, at(24 + 9, 35));
  expect(await inbox("owner")).toHaveLength(2);
  expect(await inbox("sam")).toHaveLength(1);
  made(at(48 + 8));
  await nudge(env, at(48 + 9, 35));
  await call("owner", "set_nudge", { shop, at: "off" });
  await nudge(env, at(72 + 9, 35));
  expect(await inbox("owner")).toHaveLength(2);
  for (const time of ["06:00", "22:00", "9:30", "", null])
    await refused(call("owner", "set_nudge", { shop, at: time }), 400);
  await refused(call("sam", "set_nudge", { shop, at: "off" }), 403);
});

test("the monthly report counts one London month", async () => {
  await post({ grams: 500, stock: 20 });
  const deal = last();
  const sold = (who, when, quantity, status = "collected") =>
    sql
      .prepare(
        "INSERT INTO reservations(id,deal,business,customer,quantity,price,original,grams,title,created,starts,expires,status,settled,code,nonce) VALUES(?,?,?,?,?,400,1000,500,'Simit bag',?,?,?,?,?,?,?)",
      )
      .run(
        crypto.randomUUID(),
        deal,
        shop,
        who,
        quantity,
        ...Array(3).fill(Date.parse(when)),
        status,
        Date.parse(when),
        "X",
        crypto.randomUUID(),
      );
  sold("ann", "2026-10-05T12:00Z", 1);
  sold("ann", "2026-11-01T00:30Z", 2);
  sold("bob", "2026-11-30T23:30Z", 1);
  sold("bob", "2026-11-10T12:00Z", 1, "no_show");
  sold("bob", "2026-12-01T00:30Z", 4);
  // Still 30 June by UTC, but already July in London.
  sold("ann", "2026-06-30T23:30Z", 1);
  const month = (m, who = "owner") =>
    call(who, "shop_month", { shop, month: m });
  expect(await month("2026-11")).toMatchObject({
    now: {
      customers: 2,
      fresh: 1,
      orders: 2,
      items: 3,
      revenue: 1200,
      grams: 1500,
      missed: 1,
      posts: 0,
    },
    before: { customers: 1, items: 1, fresh: 0 },
    best: [{ title: "Simit bag", items: 3, revenue: 1200 }],
  });
  expect((await month("2026-07")).now.items).toBe(1);
  expect((await month("2026-06")).now.items).toBe(0);
  for (const m of ["2027-01", "2025-11", "2026-13", "x"])
    await refused(month(m), 400);
  await refused(month("2026-11", "sam"), 403);

  // Owners hear once, after nine on the first days of the month.
  await tellMonth(env, Date.parse("2026-12-01T08:00Z"));
  await tellMonth(env, Date.parse("2026-12-14T10:00Z"));
  expect(await inbox("owner")).toEqual([]);
  await tellMonth(env, Date.parse("2026-12-01T09:00Z"));
  await tellMonth(env, Date.parse("2026-12-02T09:00Z"));
  expect((await inbox("owner")).map((n) => n.kind)).toEqual(["month"]);
  expect(await inbox("sam")).toEqual([]);
});

test("a prepared profile is private until shown, and only one person can take it over", async () => {
  const id = await prepare();
  await refused(prepare(), 409, "duplicate");
  await refused(
    prepare({ name: "Ada Bakery", postcode: "N4 1AA" }),
    409,
    "duplicate",
  );
  await refused(prepare({ name: "Other", phone: "12" }), 400);
  await refused(call("ann", "admin_add_prospect", {}), 403);
  expect(await claims(DB)).toEqual([]);
  const [shown] = await claims(DB, id);
  expect(shown).toMatchObject({ name: "Ege Pide", postcode: "N22 1AB" });
  expect(shown).not.toHaveProperty("phone");
  await call("admin", "admin_show_prospect", { target: id, on: true });
  expect(await claims(DB)).toHaveLength(1);

  const claim = (who, name) =>
    call(who, "apply_business", {
      details: { ...sample, name, postcode: "N22 1AB" },
      claim: id,
    });
  const first = await claim("ann", "Ege Pide"),
    second = await claim("bob", "Ege Pide 2");
  const rows = await call("admin", "applications", { review: true });
  expect(rows.find((r) => r.id === first).known_phone).toBe("02079460000");
  // The applicant must not be told which number the team will ring.
  expect((await call("ann", "applications"))[0].known_phone).toBe(null);
  await call("admin", "review_business", {
    target: first,
    verdict: "approved",
  });
  expect(await claims(DB, id)).toEqual([]);
  await refused(
    call("admin", "review_business", { target: second, verdict: "approved" }),
    409,
  );
  await call("admin", "review_business", {
    target: second,
    verdict: "rejected",
    note: "Already claimed",
  });
  await refused(
    call("admin", "admin_show_prospect", { target: id, on: true }),
    409,
    "closed",
  );
  await call("admin", "admin_drop_prospect", { target: id });
  expect(sql.prepare("SELECT count(*) AS n FROM prospects").get().n).toBe(0);
  expect(
    (await call("admin", "admin_log")).map((r) => r.action).slice(0, 2),
  ).toEqual(["drop_prospect", "rejected"]);
});

test("inviting a shop earns one free month when it posts", async () => {
  sql
    .prepare("UPDATE businesses SET trial_end=? WHERE id=?")
    .run(NOON + DAY, shop);
  const { code } = await call("owner", "shop_invites", { shop });
  expect(code).toMatch(/^[A-Z0-9]{8}$/);
  expect((await call("owner", "shop_invites", { shop })).code).toBe(code);
  await refused(call("sam", "shop_invites", { shop }), 403);
  // Your own second shop does not count.
  await open("owner", { name: "Ada Two" }, { from: code });
  const friend = await open(
    "ann",
    { name: "Ege Pide" },
    { from: code.toLowerCase() },
  );
  expect(await call("owner", "shop_invites", { shop })).toMatchObject({
    waiting: 1,
    earned: 0,
  });
  await giveMonths(env, NOON);
  const until = () =>
    sql.prepare("SELECT free_until AS n FROM businesses WHERE id=?").get(shop)
      .n;
  expect(until()).toBe(0);
  await post({}, "ann", friend);
  await post({}, "ann", friend);
  await giveMonths(env, NOON);
  await giveMonths(env, NOON);
  // The month starts when the current trial ends.
  expect(new Date(until()).toISOString()).toBe("2027-01-15T12:00:00.000Z");
  expect((await inbox("owner")).map((n) => n.kind)).toEqual(["free_month"]);
  expect((await call("owner", "shop_invites", { shop })).earned).toBe(1);
});

test("a shop paying through Stripe gets the month as credit", async () => {
  const { code } = await call("owner", "shop_invites", { shop });
  const friend = await open("ann", { name: "Ege Pide" }, { from: code });
  await post({}, "ann", friend);
  sql
    .prepare(
      "UPDATE businesses SET customer='cus_1',subscription='sub_1',status='active',period_end=9999999999999 WHERE id=?",
    )
    .run(shop);
  const paid = () =>
    sql.prepare("SELECT ref_paid AS n FROM applications WHERE id=?").get(friend)
      .n;
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  // Stripe is not set up, so the month stays owed.
  await giveMonths(env, NOON);
  expect(paid()).toBe(1);
  expect(quiet).toHaveBeenCalled();
  quiet.mockRestore();
  const mock = vi.fn(async (url) =>
    String(url).includes("/subscriptions/sub_1")
      ? Response.json({
          id: "sub_1",
          items: {
            data: [{ price: { id: "p", unit_amount: 2999, currency: "gbp" } }],
          },
        })
      : Response.json({ id: "cbtxn_1" }),
  );
  vi.stubGlobal("fetch", mock);
  try {
    const stripe = {
      ...env,
      STRIPE_SECRET_KEY: "sk_test_fake",
      STRIPE_PRICE: "p",
    };
    await giveMonths(stripe, NOON);
    await giveMonths(stripe, NOON);
  } finally {
    vi.unstubAllGlobals();
  }
  expect(mock).toHaveBeenCalledTimes(2);
  const [url, sent] = mock.mock.calls[1];
  expect(String(url)).toContain("/customers/cus_1/balance_transactions");
  expect(new URLSearchParams(sent.body).get("amount")).toBe("-2999");
  expect(paid()).toBe(2);
  expect(
    sql.prepare("SELECT free_until AS n FROM businesses WHERE id=?").get(shop)
      .n,
  ).toBe(0);
});

test("visitors can read shown profiles through the public address", async () => {
  const id = await prepare();
  const ask = (body) =>
    worker.fetch(
      new Request("https://example.org/api/claims", {
        method: "POST",
        headers: {
          origin: "https://example.org",
          "content-type": "application/json",
          "content-length": "20",
        },
        body: JSON.stringify(body),
      }),
      env,
    );
  expect(await (await ask({})).json()).toEqual([]);
  expect(await (await ask({ id })).json()).toHaveLength(1);
  expect((await ask({ id: 5 })).status).toBe(400);
});
