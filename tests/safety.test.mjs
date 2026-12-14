import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { sample } from "../lib/business";
import { market } from "../worker/store";
import worker from "../worker/index";
import { setup, webp } from "./setup.mjs";
const NOON = Date.parse("2026-12-14T12:00:00Z"),
  HOUR = 3600000,
  DAY = 24 * HOUR;
let sql, DB, env, call, shop;
const refused = (promise, status, code) =>
  expect(
    promise.catch(async (e) => {
      throw { status: e.status, code: (await e.json()).code };
    }),
  ).rejects.toMatchObject(code ? { status, code } : { status });
const one = (query, ...args) => ({ ...sql.prepare(query).get(...args) });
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
      starts: new Date(NOON - HOUR).toISOString(),
      ends: new Date(NOON + 5 * HOUR).toISOString(),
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
const report = (who, more = {}) =>
  call(who, "report_problem", {
    shop,
    reason: "unsafe",
    words: "It smelled off",
    ...more,
  });
beforeEach(async () => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  ({ sql, DB, env, call } = setup());
  sql.exec(
    "INSERT INTO profiles(id,email) VALUES('ann','ann@example.invalid')",
  );
  shop = await call("owner", "apply_business", { details: sample });
  await call("admin", "review_business", { target: shop, verdict: "approved" });
  sql.exec("UPDATE businesses SET status='trialing',trial_end=9999999999999");
});
afterEach(() => {
  sql.close();
  vi.useRealTimers();
});

test("food needs somebody to confirm its date every time", async () => {
  for (const confirmed of [undefined, false, "yes"])
    await refused(post({}, { confirmed }), 400, "confirm_date");
  await post();
  const row = one("SELECT id,confirmed,confirmed_by FROM deals");
  expect(row).toMatchObject({ confirmed: NOON, confirmed_by: "owner" });
  await refused(
    post({}, { target: row.id, seen: 5, confirmed: false }),
    400,
    "confirm_date",
  );
  await post({ title: "Rolls" }, { target: row.id, seen: 5 });
  // Other goods have no use-by date.
  await post({ category: "household", allergens: "" }, { confirmed: false });
  // Customers never see who confirmed it.
  expect(JSON.stringify(await market(DB))).not.toContain("confirmed");
});
test("nothing can be posted past its use-by date", async () => {
  await refused(post({ use_by: "2026-12-13" }), 400);
  await post({ use_by: "2026-12-14" });
  await post({ best_before: "2026-12-01" });
});
test("templates for food ask for the same confirmation", async () => {
  await call("owner", "set_feature", { shop, name: "templates", on: true });
  await post();
  await call("owner", "save_template", {
    shop,
    target: one("SELECT id FROM deals").id,
  });
  const [t] = await call("owner", "shop_templates", { shop });
  await refused(
    call("owner", "post_template", { shop, target: t.id }),
    400,
    "confirm_date",
  );
  await call("owner", "post_template", { shop, target: t.id, confirmed: true });
});
test("a food business confirms its council registration", async () => {
  const details = { ...sample, name: "Second shop", registered: false };
  await refused(
    call("other", "apply_business", { details }),
    400,
    "not_registered",
  );
  await call("other", "apply_business", {
    details: { ...details, category: "clothing" },
  });
});
test("a shop shows its hygiene rating", async () => {
  const details = { bio: "", hours: "08:00 – 18:00", publicPhone: "" };
  const save = (more) =>
    call("owner", "profile", { shop, details: { ...details, ...more } });
  await refused(save({ hygiene: "6" }), 400);
  await save({ hygiene: "5" });
  await post();
  expect((await market(DB))[0].hygiene).toBe("5");
  // An older page that doesn't send these fields leaves them alone.
  await save({});
  expect((await call("owner", "my_shops"))[0]).toMatchObject({
    hygiene: "5",
    registered: true,
  });
});
test("a reported problem reaches the admin, who acts and answers", async () => {
  await post();
  const deal = one("SELECT id FROM deals").id;
  await refused(report("ann", { reason: "bored" }), 400);
  await refused(report("ann", { words: "bad" }), 400);
  await refused(report("ann", { shop: "nowhere" }), 404);
  await refused(report("ann", { target: "nothing" }), 404);
  await report("ann", { target: deal });
  await refused(report("ann", { target: deal }), 409, "already_reported");
  await report("ann", { reason: "other" });
  expect((await call("admin", "inbox"))[0]).toMatchObject({
    kind: "report",
    data: { note: "It smelled off" },
  });
  expect((await call("admin", "admin_stats")).reports).toBe(2);
  await refused(call("owner", "admin_reports"), 403);
  const [first] = await call("admin", "admin_reports");
  expect(first).toMatchObject({
    reason: "unsafe",
    title: "Simit bag",
    live: 1,
  });
  await call("admin", "admin_remove_deal", {
    target: deal,
    note: "Unsafe food",
    cancel: false,
  });
  await refused(
    call("admin", "admin_close_report", { target: first.id, note: "" }),
    400,
  );
  const close = { target: first.id, note: "We removed the deal." };
  await call("admin", "admin_close_report", close);
  await refused(call("admin", "admin_close_report", close), 409);
  expect((await call("ann", "inbox"))[0]).toMatchObject({
    kind: "report_done",
    data: { note: "We removed the deal." },
  });
  // The shop is never told who reported it.
  expect(JSON.stringify(await call("owner", "inbox"))).not.toContain("ann");
  expect((await call("ann", "my_data")).problem_reports).toHaveLength(2);
});
test("reports are limited, and kept only as long as needed", async () => {
  await post();
  const deal = one("SELECT id FROM deals").id;
  for (let i = 0; i < 10; i++) {
    await report("ann", { target: i % 2 ? deal : null });
    sql.exec("UPDATE reports SET closed=" + NOON + ",answer='Done'");
  }
  await refused(report("ann"), 429, "slow_down");
  vi.setSystemTime(NOON + 2 * DAY);
  await report("ann");
  await call("ann", "delete_account", { sure: true });
  expect(one("SELECT count(*) AS n FROM reports").n).toBe(1);
  sql.exec("UPDATE reports SET closed=" + NOON);
  vi.setSystemTime(NOON + 366 * DAY);
  await worker.scheduled({}, env);
  expect(one("SELECT count(*) AS n FROM reports").n).toBe(0);
});
