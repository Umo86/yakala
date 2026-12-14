import { test, expect } from "@playwright/test";
import { log, signIn } from "./signin";
// Runs against `wrangler dev` with the seed data. See the README.
test.skip(!log, "needs the connected app");

test("follow, get an alert, and be looked after by an admin", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  const email = "news" + Date.now() + "@yakala.test";
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    permissions: ["notifications"],
  });
  const customer = await phone.newPage();
  customer.on("pageerror", (e) => errors.push(e.message));
  await customer.goto("/");
  await customer.getByRole("button", { name: "Sign in" }).first().click();
  await signIn(customer, email);
  const bell = customer.getByRole("button", { name: /^Notifications/ });
  await expect(bell).toBeVisible();
  expect(
    await customer.evaluate(() => document.documentElement.scrollWidth),
  ).toBe(390);

  // Follow a shop and save a search.
  await customer
    .locator("article .visitShop", { hasText: "Ege Pide" })
    .first()
    .click();
  await customer.getByRole("button", { name: "Follow", exact: true }).click();
  await expect(
    customer.getByRole("button", { name: "Following" }),
  ).toBeVisible();
  await customer.screenshot({ path: "test-results/n-follow.png" });
  await customer.getByRole("button", { name: "Back" }).click();
  await customer.getByRole("searchbox").first().fill("künefe");
  await customer
    .getByRole("button", { name: "Tell me about new matches" })
    .click();
  await expect(customer.getByText("Saved. See Notifications")).toBeVisible();

  // The owner opts in and posts a deal.
  const desk = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const owner = await desk.newPage();
  owner.on("pageerror", (e) => errors.push(e.message));
  await owner.goto("/");
  await owner.getByRole("button", { name: "Sign in" }).first().click();
  await signIn(owner, "owner@yakala.test");
  await owner.getByRole("button", { name: "Account" }).first().click();
  await owner.getByText("Manage deals").click();
  await owner.getByLabel("Choose shop").selectOption("seed-shop-5");
  // Switching shops must not leave the first shop's panel behind.
  await expect(owner.locator(".counter")).toHaveCount(1);
  await owner.getByText("Optional features").click();
  const toggle = owner.getByLabel("Tell followers when I post a deal");
  if (!(await toggle.isChecked())) await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(owner.getByText(/\d+ followers?$/)).toBeVisible();
  await owner.screenshot({ path: "test-results/n-optin.png" });
  const title = "Künefe " + Date.now();
  // Posting needs a postcode lookup and a photo, so the test sends the same request directly.
  const posted = await owner.evaluate(async (title) => {
    const c = document.createElement("canvas");
    c.width = 90;
    c.height = 50;
    c.getContext("2d")!.fillRect(0, 0, 90, 50);
    const res = await fetch("/api/private/publish_deal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        shop: "seed-shop-5",
        confirmed: true,
        details: {
          title,
          category: "food",
          price: 400,
          original: 800,
          stock: 2,
          minutes: 60,
          starts: new Date(Date.now() - 60000).toISOString(),
          ends: new Date(Date.now() + 7200000).toISOString(),
          tags: [],
          description: "",
          allergens: "milk, wheat",
          use_by: null,
          best_before: null,
          photo: c.toDataURL("image/webp"),
          lat: 51.595,
          lng: -0.108,
        },
      }),
    });
    return res.status;
  }, title);
  expect(posted).toBe(200);

  // A push wakes the phone, which fetches the wording itself.
  await customer.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
  // Headless Chrome never lists notifications, so record what it is asked to show.
  const [worker] = phone.serviceWorkers();
  await worker.evaluate(() => {
    const scope = self as any;
    scope.shown = [];
    scope.registration.showNotification = async (title: string, o: any) =>
      scope.shown.push(title + " | " + o.body + " | " + o.data.url);
  });
  const cdp = await phone.newCDPSession(customer);
  const found = new Promise<string>((resolve) =>
    cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => {
      if (e.registrations[0]) resolve(e.registrations[0].registrationId);
    }),
  );
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin: baseURL!,
    registrationId: await found,
    data: "",
  });
  const shown = () =>
    worker.evaluate(() => (self as unknown as { shown: string[] }).shown);
  await expect
    .poll(async () => (await shown()).join("\n"))
    .toMatch(/(New deal from Ege Pide|New match: Künefe).*#deal\//);

  // The same news is in the app and opens the deal, though it was posted after loading.
  await expect(bell).toHaveAccessibleName("Notifications (1)");
  await bell.click();
  await expect(customer.locator(".noticeRow").first()).toBeVisible();
  await customer.getByText("Choose what you hear about").click();
  await customer.screenshot({
    path: "test-results/n-inbox.png",
    fullPage: true,
  });
  await customer.locator(".noticeRow").first().click();
  const dialog = customer.getByRole("dialog");
  await expect(dialog).toContainText(title);

  // Reserve everything; the deal then offers an alert instead.
  await dialog.getByRole("button", { name: "More" }).click();
  await dialog.getByRole("button", { name: /Reserve · £8.00/ }).click();
  await expect(customer.getByAltText("Collection QR code")).toBeVisible();

  const office = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const admin = await office.newPage();
  admin.on("pageerror", (e) => errors.push(e.message));
  await admin.goto("/#shop/seed-shop-5");
  await admin.locator("article", { hasText: title }).locator(".card").click();
  await expect(admin.getByRole("dialog")).toContainText("Sold out");
  await admin.getByRole("button", { name: "Tell me if it's back" }).click();
  await signIn(admin, "admin@yakala.test");
  await admin.getByRole("button", { name: "Tell me if it's back" }).click();
  await expect(
    admin.getByText("We'll tell you if more become available."),
  ).toBeVisible();
  await admin.screenshot({ path: "test-results/n-soldout.png" });
  await admin.keyboard.press("Escape");

  // The shop marks a no-show, and the admin removes the unfair strike.
  await owner.reload();
  await owner.getByRole("button", { name: "Account" }).first().click();
  await owner.getByText("Manage deals").click();
  await owner.getByLabel("Choose shop").selectOption("seed-shop-5");
  await owner.locator(".orderRow", { hasText: title }).click();
  await owner.getByRole("button", { name: "Mark no-show" }).click();
  await owner.getByRole("button", { name: /Confirm no-show/ }).click();
  await expect(owner.getByText("Marked as no-show")).toBeVisible();

  await admin.getByRole("button", { name: "Account" }).first().click();
  await admin.getByRole("button", { name: "Administrator" }).click();
  await expect(admin.getByText("Active customers")).toBeVisible();
  await admin.screenshot({ path: "test-results/a-stats.png" });
  await admin.getByRole("button", { name: "Customers", exact: true }).click();
  await admin.getByRole("searchbox").fill(email);
  await admin
    .getByRole("button", { name: "Search", exact: true })
    .or(admin.locator(".codeForm button"))
    .first()
    .click();
  await admin.getByRole("button", { name: "Remove strike" }).click();
  await admin.getByLabel("Reason").fill("Shop closed early");
  await admin.screenshot({
    path: "test-results/a-customer.png",
    fullPage: true,
  });
  await admin.getByRole("button", { name: "Remove strike" }).click();
  await expect(admin.getByText("Active strikes: 0")).toBeVisible();

  await admin.getByRole("button", { name: "Businesses", exact: true }).click();
  await expect(
    // Branches left by another test are not counted.
    admin
      .locator("article")
      .filter({ hasText: "owner@yakala.test" })
      .filter({ hasNotText: "Branch, covered by" }),
  ).toHaveCount(6);
  await admin.screenshot({ path: "test-results/a-shops.png" });
  await admin
    .locator(".sections")
    .getByRole("button", { name: "Deals", exact: true })
    .click();
  await admin.getByRole("searchbox").fill(title);
  await admin.locator(".codeForm button").click();
  await expect(admin.locator("article")).toHaveCount(1);
  await admin.getByRole("button", { name: "Remove deal" }).click();
  await admin.getByLabel("Reason").fill("Test finished");
  await admin.getByRole("button", { name: "Remove deal" }).click();
  await expect(admin.getByText("Nothing found.")).toBeVisible();
  await admin.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(admin.getByLabel("Open reservations per customer")).toHaveValue(
    "3",
  );
  await admin.screenshot({ path: "test-results/a-rules.png" });
  await admin
    .getByRole("button", { name: "Switch language to Turkish" })
    .click();
  await admin.getByRole("button", { name: "İşlem kaydı" }).click();
  await expect(admin.locator(".log li").first()).toContainText(
    "Fırsat kaldırıldı",
  );
  await admin.screenshot({ path: "test-results/a-log.png" });
  expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );

  await customer.reload();
  await bell.click();
  await expect(customer.getByText("Strike removed")).toBeVisible();
  expect(errors).toEqual([]);
});
