import { test, expect, type Page } from "@playwright/test";
import { log, signIn } from "./signin";
// Runs against `wrangler dev` with the seed data. See the README.
test.skip(!log, "needs the connected app");

test("categories, plans, a branch, a boost and the weekly numbers", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [],
    stamp = String(Date.now()).slice(-6);
  async function open(email: string, width: number) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" && /MISSING|INVALID|FORMATTING/.test(m.text()))
        errors.push(m.text());
    });
    await page.goto(baseURL + "/");
    await page.getByRole("button", { name: "Sign in" }).first().click();
    await signIn(page, email);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    return page;
  }
  const shot = async (page: Page, name: string, fullPage = true) => {
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.screenshot({
      path: "test-results/m-" + name + ".png",
      fullPage,
    });
  };
  const account = async (page: Page, name: string) => {
    await page.getByRole("button", { name: "Account" }).first().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name, exact: true })
      .click();
  };
  const admin = await open("admin@yakala.test", 390);
  const tab = (name: string) =>
    admin.locator(".sections").getByRole("button", { name, exact: true });
  await account(admin, "Administrator");
  await tab("Weekly numbers").click();
  await expect(admin.getByRole("row")).toHaveCount(9);
  await expect(admin.getByRole("rowheader").first()).toHaveText("This week");
  await shot(admin, "weeks");

  // A new category and a second plan.
  const flowers = "Flowers " + stamp;
  await tab("Categories").click();
  await admin.getByRole("button", { name: "Add category" }).click();
  const form = admin.locator("form.shop").first();
  await form.getByLabel("English name").fill(flowers);
  await form.getByLabel("Turkish name").fill("Çiçek " + stamp);
  await form.getByLabel(/^Position/).fill("5");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(admin.getByRole("heading", { name: flowers })).toBeVisible();
  await shot(admin, "categories");
  await tab("Plans").click();
  await admin.getByRole("button", { name: "Add plan" }).click();
  await form.getByLabel("English name").fill("Plus " + stamp);
  await form.getByLabel("Turkish name").fill("Artı " + stamp);
  await form.getByLabel(/^Price per month/).fill("39.99");
  await form.getByLabel(/^Free months/).fill("1");
  await form.getByLabel(/^Branches included/).fill("10");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(
    admin.getByRole("heading", { name: "Plus " + stamp }),
  ).toBeVisible();
  await shot(admin, "plans");

  // The owner sends in a branch, with most of it filled in already.
  const owner = await open("owner@yakala.test", 1280);
  await expect(owner.getByRole("button", { name: flowers })).toBeVisible();
  await account(owner, "Manage deals");
  await owner.getByLabel("Choose shop").selectOption("seed-shop-5");
  await owner.locator("summary", { hasText: "Branches" }).click();
  await owner.getByRole("button", { name: "Add a branch" }).click();
  const branch = "Ege Pide " + stamp;
  await owner.getByLabel(/^Branch name/).fill(branch);
  await owner.getByLabel("Street address and town").fill("3 Fore St, London");
  await owner.getByLabel("Postcode").fill("n9 0aa");
  await owner.getByLabel("UK phone number").fill("020 7946 0044");
  await owner.getByLabel(/^This address is registered/).check();
  await shot(owner, "branch");
  await owner.getByRole("button", { name: "Submit for review" }).click();
  await expect(owner.getByText(/^Branch sent for approval/)).toBeVisible();

  await account(admin, "Review applications");
  const row = admin.locator("article.shop", { hasText: branch });
  await expect(row.getByText("Branch of Ege Pide")).toBeVisible();
  await row.getByRole("button", { name: "Approve" }).click();
  await row.getByRole("button", { name: "Confirm approval" }).click();
  await expect(row).toHaveCount(0);

  // It is live straight away, on the plan of the main shop.
  await owner.reload();
  await account(owner, "Manage deals");
  const id = await owner
    .getByLabel("Choose shop")
    .locator("option", { hasText: branch })
    .getAttribute("value");
  await owner.getByLabel("Choose shop").selectOption(id);
  await expect(
    owner.getByText("This branch is covered by the plan of Ege Pide."),
  ).toBeVisible();
  await shot(owner, "covered");

  // Paying for a boost needs Stripe, which is not set up here.
  await owner.getByLabel("Choose shop").selectOption("seed-shop-5");
  await owner.locator("summary", { hasText: "Optional features" }).click();
  await owner.getByLabel("Paid boosts").click();
  await owner.getByRole("button", { name: "Boost this deal" }).first().click();
  await expect(owner.getByText(/^£2\.00 moves this deal/)).toBeVisible();
  await owner.getByRole("button", { name: "Pay £2.00 with Stripe" }).click();
  await expect(
    owner.getByText("This feature is not set up yet."),
  ).toBeVisible();
  await shot(owner, "boost");

  // The team gives one for free, and customers see it first, marked as sponsored.
  await account(admin, "Administrator");
  await tab("Deals").click();
  const deal = admin
    .locator("article.shop", { hasText: "Ege Pide" })
    .filter({ hasNotText: "Offers" })
    .first();
  await deal.getByRole("button", { name: "Boost for free" }).click();
  await expect(deal.getByText(/^Boosted until/)).toBeVisible();
  const visitor = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  visitor.on("pageerror", (e) => errors.push(e.message));
  await visitor.goto(baseURL + "/");
  const top = visitor.locator("#results article, article").first();
  await expect(top).toContainText("Ege Pide");
  await expect(top.getByText("Sponsored")).toBeVisible();
  await shot(visitor, "sponsored");
  await visitor
    .getByRole("button", { name: "Switch language to Turkish" })
    .first()
    .click();
  await expect(top.getByText("Sponsorlu")).toBeVisible();
  await expect(
    visitor.getByRole("button", { name: "Çiçek " + stamp }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
