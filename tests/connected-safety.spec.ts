import { test, expect, type Page } from "@playwright/test";
import { log, signIn } from "./signin";
// Runs against `wrangler dev` with the seed data. See the README.
test.skip(!log, "needs the connected app");

test("report a problem, act on it, and read the policies", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  async function open(width = 390, path = "/") {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" && /MISSING|INVALID/.test(m.text()))
        errors.push(m.text());
    });
    await page.goto(baseURL + path);
    return page;
  }
  const fits = async (page: Page) =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width);
  const account = async (page: Page, name: string) => {
    await page.getByRole("button", { name: "Account" }).first().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name, exact: true })
      .click();
  };
  const email = `cem${Date.now()}@yakala.test`;

  // The note is on the deal. Reporting asks a visitor to sign in, then returns.
  const cem = await open();
  await cem.getByText("Fresh simit bag").first().click();
  const dialog = cem.getByRole("dialog");
  await expect(
    dialog.getByText("Ask the shop about allergens before you buy."),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Report a problem" }).click();
  await expect(dialog.getByRole("link", { name: "Privacy" })).toBeVisible();
  await cem.screenshot({ path: "test-results/f-signin.png" });
  await signIn(cem, email);
  await dialog.getByRole("button", { name: "Report a problem" }).click();
  await dialog.getByLabel("What's wrong?").selectOption("allergens");
  await dialog.getByLabel("What happened?").fill("Sesame isn't on the label");
  await dialog
    .getByRole("button", { name: "Send report" })
    .scrollIntoViewIfNeeded();
  await cem.screenshot({ path: "test-results/f-report.png" });
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByText(/^Thank you. Yakala will look/)).toBeVisible();
  await fits(cem);

  // The shop's own page has its hygiene rating and the same button.
  await cem.goto(baseURL + "/#shop/seed-shop-0");
  await cem.reload();
  await expect(cem.locator(".hygiene")).toContainText("5 out of 5");
  await expect(
    cem.getByRole("button", { name: "Report a problem" }),
  ).toBeVisible();
  await cem.screenshot({ path: "test-results/f-shop.png", fullPage: true });

  // An owner fills in the rating and sees the date confirmation.
  const owner = await open(1280);
  await owner.getByRole("button", { name: "Sign in" }).first().click();
  await signIn(owner, "owner@yakala.test");
  await account(owner, "Manage deals");
  await owner.getByLabel("Choose shop").selectOption("seed-shop-3");
  await owner.getByText(/^Shop profile/).click();
  await owner.getByLabel("Food hygiene rating").selectOption("4");
  await owner.screenshot({
    path: "test-results/f-profile.png",
    fullPage: true,
  });
  await owner
    .locator(".profileEditor form")
    .getByRole("button", { name: "Save changes" })
    .click();
  await owner.getByRole("button", { name: "Post a deal" }).click();
  const tick = owner.getByLabel(/^I confirm this item/);
  await expect(tick).not.toBeChecked();
  await owner.screenshot({ path: "test-results/f-post.png", fullPage: true });

  // The admin answers.
  const admin = await open();
  await admin.getByRole("button", { name: "Sign in" }).first().click();
  await signIn(admin, "admin@yakala.test");
  await account(admin, "Administrator");
  await admin.getByRole("button", { name: /^Check reported problems/ }).click();
  const card = admin.locator("article", { hasText: email });
  await expect(card.getByRole("button", { name: "Remove deal" })).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Suspend business" }),
  ).toBeVisible();
  await admin.screenshot({ path: "test-results/f-admin.png" });
  await card.getByRole("button", { name: "Close report" }).click();
  await card.getByLabel("Reason").fill("The shop has corrected the label.");
  await card.getByRole("button", { name: "Close report" }).click();
  await expect(card.getByText("Closed", { exact: true })).toBeVisible();
  await fits(admin);
  await cem.reload();
  await cem.getByRole("button", { name: /^Notifications/ }).click();
  await expect(
    cem.getByText("The shop has corrected the label."),
  ).toBeVisible();

  // The three pages open from their own address, in both languages.
  for (const [name, title, turkish] of [
    ["about", "About Yakala", "Yakala hakkında"],
    ["terms", "Terms of use", "Kullanım koşulları"],
    ["privacy", "Privacy policy", "Gizlilik politikası"],
  ]) {
    const page = await open(390, "/#" + name);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await page
      .getByRole("button", { name: "Switch language to Turkish" })
      .click();
    await expect(page.getByRole("heading", { name: turkish })).toBeVisible();
    await fits(page);
    await page.screenshot({
      path: `test-results/f-${name}.png`,
      fullPage: true,
    });
    await page.close();
  }
  expect(errors).toEqual([]);
});
