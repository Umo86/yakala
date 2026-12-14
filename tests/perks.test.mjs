import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { sample } from "../lib/business";
import { market } from "../worker/store";
import { publicReviews } from "../worker/perks";
import worker from "../worker/index";
import { setup, webp } from "./setup.mjs";
const NOON = Date.parse("2026-12-14T12:00:00Z"),
  MIN = 60000,
  HOUR = 60 * MIN,
  DAY = 24 * HOUR;
let sql, DB, env, call, shop, deal;
const one = (query, ...p) => sql.prepare(query).get(...p);
const refused = (promise, status, code) =>
  expect(
    promise.catch(async (e) => {
      throw { status: e.status, code: (await e.json()).code };
    }),
  ).rejects.toMatchObject(code ? { status, code } : { status });
const later = (ms) => vi.setSystemTime(Date.now() + ms);
const iso = (ms) => new Date(Date.now() + ms).toISOString();
const person = (name, created = Date.now()) =>
  sql
    .prepare("INSERT INTO profiles(id,email,created) VALUES(?,?,?)")
    .run(name, name + "@example.invalid", created);
async function post(more = {}) {
  await call("owner", "publish_deal", {
    shop,
    confirmed: true,
    details: {
      title: "Simit bag",
      category: "bakery",
      price: 400,
      original: 1000,
      stock: 50,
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
const reserve = (who, quantity = 1, target = deal) =>
  call(who, "reserve", { target, quantity });
async function collect(who, quantity = 1) {
  const target = await reserve(who, quantity);
  await call("owner", "collect", { target });
  return target;
}
async function miss(who) {
  const target = await reserve(who);
  await call("owner", "no_show", { target });
  return target;
}
const kinds = async (who) => (await call(who, "inbox")).map((n) => n.kind);
async function stampsOn(goal = 3, reward = "A free tea") {
  await call("owner", "set_feature", { shop, name: "stamps", on: true });
  await call("owner", "set_stamps", { shop, goal, reward });
}
beforeEach(async () => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  ({ sql, DB, env, call } = setup());
  for (const who of ["ann", "bob", "cem"]) person(who);
  shop = await call("owner", "apply_business", { details: sample });
  await call("admin", "review_business", { target: shop, verdict: "approved" });
  sql.exec("UPDATE businesses SET status='trialing',trial_end=9999999999999");
  deal = await post();
});
afterEach(() => {
  sql.close();
  vi.useRealTimers();
});

test("only someone who collected can review, once for each reservation", async () => {
  const open = await reserve("ann");
  await refused(
    call("ann", "rate", { target: open, stars: 5 }),
    409,
    "cant_rate",
  );
  await call("owner", "collect", { target: open });
  await refused(
    call("bob", "rate", { target: open, stars: 1 }),
    409,
    "cant_rate",
  );
  for (const stars of [0, 6, 2.5, "5"])
    await refused(call("ann", "rate", { target: open, stars }), 400);
  await refused(
    call("ann", "rate", { target: open, stars: 5, words: "x".repeat(501) }),
    400,
  );
  await call("ann", "rate", { target: open, stars: 5, words: " Lovely " });
  await call("ann", "rate", { target: open, stars: 4, words: "Good" });
  const rows = await publicReviews(DB, shop);
  expect(rows).toMatchObject([{ stars: 4, words: "Good" }]);
  expect(Object.keys(rows[0]).join()).not.toMatch(/customer|reservation/);
  // The owner hears once, not again about the change.
  expect((await kinds("owner")).filter((k) => k === "review")).toHaveLength(1);
  expect((await call("ann", "my_reservations")).rows[0]).toMatchObject({
    stars: 4,
    words: "Good",
  });
  await call("ann", "drop_review", { target: open });
  expect(await publicReviews(DB, shop)).toEqual([]);
});
test("reviews close after 90 days, and staff can't review their own shop", async () => {
  const old = await collect("ann");
  later(91 * DAY);
  await refused(call("ann", "rate", { target: old, stars: 5 }), 409);
  deal = await post({ ends: iso(DAY) });
  const own = await collect("owner");
  await refused(call("owner", "rate", { target: own, stars: 5 }), 409);
});
test("the shop's average, replies, reports and hidden reviews", async () => {
  const [a, b] = [await collect("ann"), await collect("bob")];
  await call("ann", "rate", { target: a, stars: 5 });
  await call("bob", "rate", { target: b, stars: 2, words: "Rude words" });
  const listed = async () => (await market(DB))[0];
  expect(await listed()).toMatchObject({ rating: 3.5, ratings: 2 });
  const bad = (await call("owner", "shop_reviews", { shop })).find(
    (r) => r.stars === 2,
  );
  await refused(call("bob", "shop_reviews", { shop }), 403);
  await refused(
    call("bob", "reply_review", { shop, target: bad.id, reply: "No" }),
    403,
  );
  await call("owner", "reply_review", { shop, target: bad.id, reply: "Sorry" });
  expect(await kinds("bob")).toContain("reply");
  await call("owner", "report_review", { shop, target: bad.id });
  expect(await call("admin", "admin_stats")).toMatchObject({ reported: 1 });
  expect((await call("admin", "admin_reviews"))[0].id).toBe(bad.id);
  await refused(call("admin", "admin_hide_review", { target: bad.id }), 400);
  await call("admin", "admin_hide_review", {
    target: bad.id,
    note: "Bad language",
  });
  expect(await listed()).toMatchObject({ rating: 5, ratings: 1 });
  expect(await publicReviews(DB, shop)).toHaveLength(1);
  // Changing a hidden review does not bring it back.
  await call("bob", "rate", { target: b, stars: 3 });
  expect(await publicReviews(DB, shop)).toHaveLength(1);
  await call("admin", "admin_show_review", { target: bad.id });
  expect(await publicReviews(DB, shop)).toHaveLength(2);
  expect((await call("admin", "admin_log"))[0].action).toBe("show_review");
  await refused(call("ann", "admin_reviews"), 403);
});

test("a full stamp card becomes one reward, used once, only in that shop", async () => {
  await collect("ann");
  expect((await call("ann", "my_perks")).cards).toEqual([]);
  await refused(
    call("ann", "set_stamps", { shop, goal: 3, reward: "Tea" }),
    403,
  );
  for (const goal of [1, 21, 2.5])
    await refused(
      call("owner", "set_stamps", { shop, goal, reward: "Tea" }),
      400,
    );
  await stampsOn();
  expect((await market(DB))[0].stamps).toEqual({
    goal: 3,
    reward: "A free tea",
  });
  // One stamp for each collection, whatever the quantity.
  await collect("ann", 4);
  await collect("ann");
  expect((await call("ann", "my_perks")).cards[0]).toMatchObject({
    stamps: 2,
    goal: 3,
  });
  await collect("ann");
  // The promise made to this customer stays the same.
  await call("owner", "set_stamps", { shop, goal: 10, reward: "A smile" });
  const { cards, rewards } = await call("ann", "my_perks");
  expect(cards[0].stamps).toBe(0);
  expect(rewards).toHaveLength(1);
  expect(rewards[0].words).toBe("A free tea");
  expect(rewards[0].code).toMatch(/^S[A-Z0-9]{5}$/);
  expect(await kinds("ann")).toContain("reward");

  await refused(
    call("owner", "scan", {
      shop,
      payload: "yakala-reward." + rewards[0].id + "." + "0".repeat(32),
    }),
    400,
    "bad_scan",
  );
  for (const payload of [rewards[0].token, rewards[0].code.toLowerCase()])
    expect((await call("owner", "scan", { shop, payload })).reward).toEqual({
      id: rewards[0].id,
      words: "A free tea",
      used: false,
    });
  await refused(call("bob", "use_reward", { target: rewards[0].id }), 409);
  await call("owner", "use_reward", { target: rewards[0].id });
  await refused(
    call("owner", "use_reward", { target: rewards[0].id }),
    409,
    "reward_used",
  );
  expect((await call("ann", "my_perks")).rewards).toEqual([]);
});
test("shop staff don't earn stamps in their own shop", async () => {
  await stampsOn(2);
  await collect("owner");
  expect(one("SELECT count(*) AS n FROM cards").n).toBe(0);
});

test("savings count what was collected, at the price it was reserved for", async () => {
  deal = await post({ grams: 500 });
  await collect("ann", 2);
  await reserve("ann", 5);
  expect((await call("ann", "my_perks")).saved).toEqual({
    pickups: 1,
    pence: 1200,
    grams: 1000,
  });
  for (const grams of [0, 60000, 1.5, "5"])
    await expect(post({ grams })).rejects.toMatchObject({ status: 400 });
});

test("a friend's first collection gives the referrer one more open reservation", async () => {
  const rules = await call("admin", "admin_settings");
  await call("admin", "admin_save_settings", {
    ...rules,
    referral_reward: "slot",
  });
  const { code } = (await call("ann", "my_perks")).refer;
  expect(code).toMatch(/^[A-Z0-9]{8}$/);
  expect((await call("ann", "my_perks")).refer.code).toBe(code);
  expect(await call("ann", "claim_referral", { code })).toBe(false);
  expect(await call("bob", "claim_referral", { code: "WRONG" })).toBe(false);
  expect(await call("bob", "claim_referral", { code })).toBe(true);
  // Not twice, and not in a circle.
  const back = (await call("bob", "my_perks")).refer.code;
  expect(await call("bob", "claim_referral", { code })).toBe(false);
  expect(await call("ann", "claim_referral", { code: back })).toBe(false);
  // Not for someone who already uses Yakala.
  person("old", 0);
  expect(await call("old", "claim_referral", { code })).toBe(false);
  await collect("cem");
  expect(await call("cem", "claim_referral", { code })).toBe(false);

  for (let i = 0; i < 3; i++) await reserve("ann");
  await refused(reserve("ann"), 409, "open_limit");
  await collect("bob");
  await collect("bob");
  expect((await call("ann", "my_perks")).refer).toMatchObject({
    joined: 1,
    collected: 1,
    extra_until: NOON + 30 * DAY,
  });
  expect((await kinds("ann")).filter((k) => k === "ref_slot")).toHaveLength(1);
  await reserve("ann");
  await refused(reserve("ann"), 409, "open_limit");
});
test("the other reward forgives one missed pickup", async () => {
  const rules = await call("admin", "admin_settings");
  await refused(
    call("admin", "admin_save_settings", { ...rules, referral_reward: "cash" }),
    400,
  );
  await call("admin", "admin_save_settings", {
    ...rules,
    referral_reward: "pardon",
  });
  const { code } = (await call("ann", "my_perks")).refer;
  await call("bob", "claim_referral", { code });
  await collect("bob");
  await miss("ann");
  expect(await kinds("ann")).toContain("pardoned");
  expect(await kinds("ann")).not.toContain("no_show");
  expect((await call("ann", "my_reservations")).strikes).toBe(0);
  await miss("ann");
  expect(await kinds("ann")).toContain("no_show");
  expect((await call("ann", "my_reservations")).strikes).toBe(1);
});
test("no reward is given while referrals are off", async () => {
  const rules = await call("admin", "admin_settings");
  await call("admin", "admin_save_settings", {
    ...rules,
    referral_reward: "off",
  });
  const { code } = (await call("ann", "my_perks")).refer;
  await call("bob", "claim_referral", { code });
  await collect("bob");
  expect((await call("ann", "my_perks")).refer.extra_until).toBe(0);
});

test("a customer can dispute a strike once and gets an answer", async () => {
  await miss("ann");
  await miss("ann");
  const strikes = async () =>
    (await call("ann", "my_reservations")).strike_rows;
  const [x, y] = await strikes();
  const note = "The shop was closed when I came.";
  await refused(call("ann", "appeal", { target: x.id, note: "No" }), 400);
  await refused(call("bob", "appeal", { target: x.id, note }), 409);
  await call("ann", "appeal", { target: x.id, note });
  await call("ann", "appeal", { target: y.id, note });
  await refused(
    call("ann", "appeal", { target: x.id, note }),
    409,
    "cant_appeal",
  );
  expect(await call("admin", "admin_stats")).toMatchObject({ appeals: 2 });
  expect(await call("admin", "admin_appeals")).toHaveLength(2);
  await refused(call("ann", "admin_appeals"), 403);
  await call("admin", "admin_waive_strike", { target: x.id, note: "Fair" });
  await call("admin", "admin_reject_appeal", {
    target: y.id,
    note: "The shop was open.",
  });
  await refused(
    call("admin", "admin_reject_appeal", { target: y.id, note: "Again" }),
    409,
  );
  expect(await call("admin", "admin_appeals")).toEqual([]);
  expect(await strikes()).toMatchObject([
    { id: y.id, answer: "The shop was open." },
  ]);
  expect(await kinds("ann")).toEqual(
    expect.arrayContaining(["waived", "appeal_rejected"]),
  );
});

test("a customer's copy holds their own data and nobody else's", async () => {
  const mine = await collect("ann");
  await call("ann", "rate", { target: mine, stars: 5, words: "Thanks" });
  const hers = await collect("bob");
  await call("bob", "rate", { target: hers, stars: 1, words: "Secret" });
  const data = await call("ann", "my_data");
  expect(data.account.email).toBe("ann@example.invalid");
  expect(data.reservations).toHaveLength(1);
  expect(data.reviews[0].words).toBe("Thanks");
  expect(JSON.stringify(data)).not.toMatch(/bob|Secret/);
});
test("deleting an account removes the person but keeps the shop's figures", async () => {
  await stampsOn(2);
  const done = await collect("ann");
  await call("ann", "rate", { target: done, stars: 5, words: "Thanks" });
  await call("ann", "follow", { shop, on: true });
  await miss("ann");
  const open = await reserve("ann", 2);
  const stock = one("SELECT stock FROM deals").stock;
  sql
    .prepare("INSERT INTO sessions(hash,profile,expires) VALUES('h','ann',?)")
    .run(NOON + DAY);
  await refused(call("ann", "delete_account"), 400);
  await call("ann", "delete_account", { sure: true });
  expect(one("SELECT stock FROM deals").stock).toBe(stock + 2);
  expect(one("SELECT status FROM reservations WHERE id=?", open).status).toBe(
    "cancelled",
  );
  for (const [table, key] of [
    ["reviews", "customer"],
    ["cards", "profile"],
    ["follows", "profile"],
    ["notices", "profile"],
    ["sessions", "profile"],
  ])
    expect(one(`SELECT count(*) AS n FROM ${table} WHERE ${key}='ann'`).n).toBe(
      0,
    );
  expect(
    one("SELECT count(*) AS n FROM profiles WHERE email LIKE 'ann@%'").n,
  ).toBe(0);
  expect((await call("owner", "shop_stats", { shop, days: 30 })).items).toBe(1);
  expect(await call("admin", "admin_customers", { search: "deleted" })).toEqual(
    [],
  );
  expect(one("SELECT count(*) AS n FROM bars").n).toBe(0);
});
test("deleting an account doesn't end a pause early", async () => {
  for (let i = 0; i < 3; i++) await miss("ann");
  const until = NOON + 7 * DAY;
  await call("ann", "delete_account", { sure: true });
  expect(JSON.stringify(one("SELECT * FROM bars"))).not.toContain("ann@");
  const email = "ann@example.invalid",
    base = "http://localhost";
  const ask = (action, body) =>
    worker.fetch(
      new Request(base + "/api/auth/" + action, {
        method: "POST",
        headers: {
          origin: base,
          "content-type": "application/json",
          "content-length": "99",
        },
        body: JSON.stringify(body),
      }),
      env,
    );
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  expect((await ask("code", { email })).status).toBe(200);
  const code = log.mock.calls.at(-1)[0].slice(-6);
  log.mockRestore();
  expect((await ask("verify", { email, code })).status).toBe(200);
  expect(one("SELECT * FROM profiles WHERE email=?", email)).toMatchObject({
    banned_until: until,
    created: NOON,
  });
});
test("an owner's shop closes with their account, after any paid plan ends", async () => {
  sql.exec("UPDATE businesses SET subscription='sub_1',status='active'");
  await refused(
    call("owner", "delete_account", { sure: true }),
    409,
    "cancel_plan",
  );
  sql.exec("UPDATE businesses SET subscription=NULL,status='trialing'");
  const open = await reserve("ann");
  await call("owner", "delete_account", { sure: true });
  expect(await market(DB)).toEqual([]);
  expect(one("SELECT status FROM reservations WHERE id=?", open).status).toBe(
    "shop_cancelled",
  );
  expect(await kinds("ann")).toContain("shop_cancelled");
  expect(one("SELECT details FROM applications").details).not.toContain(
    sample.phone,
  );
  await refused(
    call("admin", "delete_account", { sure: true }),
    409,
    "admin_stays",
  );
});
