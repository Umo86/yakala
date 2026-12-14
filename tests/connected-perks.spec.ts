import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { log, signIn } from "./signin";
// Runs against `wrangler dev` with the seed data. See the README.
test.skip(!log, "needs the connected app");

const rpc = (page: Page, action: string, body: object): Promise<any> =>
  page.evaluate(
    async ([action, body]) =>
      (
        await fetch("/api/private/" + action, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
      ).json(),
    [action, body] as const,
  );

test("a customer earns stamps, reviews, invites, disputes and leaves", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(300000);
  const errors: string[] = [];
  async function open(email: string, path = "/", width = 390) {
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
    await page.getByRole("button", { name: "Sign in" }).first().click();
    await signIn(page, email);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    return page;
  }
  const fits = async (page: Page) =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width);
  const shop = "seed-shop-0",
    stamp = Date.now();
  const owner = await open("owner@yakala.test", "/", 1280);
  const before = (await rpc(owner, "my_shops", {})).find(
    (s: any) => s.id === shop,
  ).rule;
  const account = async (page: Page, name: string) => {
    await page.getByRole("button", { name: "Account" }).first().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name, exact: true })
      .click();
  };

  // Ann shares her link. Bob joins with it.
  const ann = await open(`ann${stamp}@yakala.test`);
  await account(ann, "Savings and rewards");
  const link = await ann.locator(".refLink").innerText();
  expect(link).toContain("/?ref=");
  const bob = await open(`bob${stamp}@yakala.test`, new URL(link).search);
  expect(bob.url()).not.toContain("ref=");
  await expect
    .poll(async () => (await rpc(ann, "my_perks", {})).refer.joined)
    .toBe(1);

  // The owner asks for two collections.
  await account(owner, "Manage deals");
  await owner.getByLabel("Choose shop").selectOption(shop);
  await owner.getByText("Optional features").click();
  await owner.getByLabel("Collections needed").fill("2");
  await owner.getByLabel("Reward", { exact: true }).fill("A free tea");
  await owner.locator(".extra .primary").click();
  await expect(owner.getByText("Done.")).toBeVisible();
  await owner.screenshot({ path: "test-results/p-rule.png", fullPage: true });
  await owner.getByText("Optional features").click();

  // Bob collects twice.
  const deals = await rpc(owner, "shop_deals", { shop });
  const deal = deals.find((d: any) => d.deal.stock > 2).deal;
  for (let i = 0; i < 2; i++) {
    const target = await rpc(bob, "reserve", { target: deal.id, quantity: 1 });
    expect(await rpc(owner, "collect", { target })).toBe(true);
  }
  await bob
    .locator("nav")
    .getByRole("button", { name: "Reservations" })
    .click();
  await bob
    .getByRole("button", { name: /^Rate this/ })
    .first()
    .click();
  await bob.getByRole("radio", { name: "4 stars" }).check({ force: true });
  await bob.getByLabel("Your review (optional)").fill("Tasty and quick");
  await bob.screenshot({ path: "test-results/p-rate.png", fullPage: true });
  await bob.getByRole("button", { name: "Post review" }).click();
  await expect(bob.getByText("Tasty and quick")).toBeVisible();
  await fits(bob);

  await account(bob, "Savings and rewards");
  await expect(bob.getByText("£6.00")).toBeVisible();
  await expect(bob.getByText("A free tea").first()).toBeVisible();
  await bob.getByRole("button", { name: "Show reward code" }).click();
  await expect(bob.getByAltText("Reward QR code")).toBeVisible();
  const code = await bob.locator(".shortCode").innerText();
  await bob.screenshot({ path: "test-results/p-perks.png", fullPage: true });
  await fits(bob);

  // The shop types the reward code and answers the review.
  await owner.getByLabel("Or type the 6-character code").fill(code);
  await owner.getByRole("button", { name: "Check", exact: true }).click();
  await expect(owner.getByText("Stamp card reward")).toBeVisible();
  await owner.screenshot({ path: "test-results/p-reward.png" });
  await owner.getByRole("button", { name: "Give reward" }).click();
  await expect(owner.getByText(/^Reward given/)).toBeVisible();
  await owner.locator("summary", { hasText: "Reviews" }).click();
  const review = owner.locator(".reviews article", {
    hasText: "Tasty and quick",
  });
  await review.getByRole("button", { name: "Reply" }).click();
  await review.getByLabel("Your public reply").fill("Come again!");
  await review.getByRole("button", { name: "Save" }).click();
  await expect(review.getByText("Come again!")).toBeVisible();
  await review.getByRole("button", { name: "Report to Yakala" }).click();
  await expect(review.getByRole("button", { name: "Reported" })).toBeDisabled();
  await owner.screenshot({ path: "test-results/p-desk.png", fullPage: true });

  // Everyone sees the review and stamp offer on the shop's page.
  await bob.goto(baseURL + "/#shop/" + shop);
  await bob.reload();
  await expect(bob.locator("section.reviews")).toContainText("Come again!");
  await expect(bob.locator(".stampLine")).toContainText("Collect 2 times");
  await bob.screenshot({ path: "test-results/p-shop.png", fullPage: true });
  await fits(bob);

  // Ann is told about her reward, then disputes a strike, in Turkish.
  expect(
    (await rpc(ann, "inbox", {})).filter((n: any) => n.kind === "ref_slot"),
  ).toHaveLength(1);
  const missed = await rpc(ann, "reserve", { target: deal.id, quantity: 1 });
  expect(await rpc(owner, "no_show", { target: missed })).toBe(true);
  await ann
    .getByRole("button", { name: "Switch language to Turkish" })
    .first()
    .click();
  await ann.screenshot({ path: "test-results/p-perks-tr.png", fullPage: true });
  await ann.goto(baseURL + "/");
  await ann
    .locator("nav")
    .getByRole("button", { name: "Rezervasyonlar" })
    .click();
  await ann.getByText("İhlalinizi görün").click();
  await ann.getByRole("button", { name: /^Bu ihlale itiraz et/ }).click();
  await ann.getByLabel("Ne oldu?").fill("Dükkan kapalıydı, bekledim.");
  await ann.screenshot({ path: "test-results/p-appeal-tr.png" });
  await ann.getByRole("button", { name: "Yakala'ya gönder" }).click();
  await expect(ann.getByText(/^Bu ihlale itiraz ettiniz/)).toBeVisible();
  await fits(ann);

  // An admin answers the dispute and hides the review.
  const admin = await open("admin@yakala.test");
  await account(admin, "Administrator");
  await admin.getByRole("button", { name: /^Answer disputes/ }).click();
  const dispute = admin.locator("article", { hasText: `ann${stamp}` });
  await dispute.getByRole("button", { name: "Keep strike" }).click();
  await dispute.getByLabel("Reason").fill("The shop was open.");
  await admin.screenshot({ path: "test-results/p-disputes.png" });
  await dispute.getByRole("button", { name: "Keep strike" }).click();
  await expect(dispute).toHaveCount(0);
  await admin
    .locator(".sections")
    .getByRole("button", { name: "Reviews" })
    .click();
  const row = admin.locator("article", { hasText: "Tasty and quick" }).first();
  await row.getByRole("button", { name: "Hide review" }).click();
  await row.getByLabel("Reason").fill("Test finished");
  await row.getByRole("button", { name: "Hide review" }).click();
  await expect(row.getByRole("button", { name: "Show again" })).toBeVisible();
  await admin.screenshot({ path: "test-results/p-moderate.png" });
  await admin
    .locator(".sections")
    .getByRole("button", { name: "Settings" })
    .click();
  await expect(admin.getByLabel("Reward for inviting a friend")).toHaveValue(
    "slot",
  );
  await fits(admin);

  // Bob downloads his data and deletes his account.
  await bob.goto(baseURL + "/");
  await account(bob, "Your data");
  const [file] = await Promise.all([
    bob.waitForEvent("download"),
    bob.getByRole("button", { name: "Download my data" }).click(),
  ]);
  const copy = JSON.parse(readFileSync(await file.path(), "utf8"));
  expect(copy.account.email).toBe(`bob${stamp}@yakala.test`);
  expect(copy.reservations).toHaveLength(2);
  await bob.getByRole("button", { name: "Delete account" }).click();
  const last = bob.getByRole("button", { name: "Delete my account for good" });
  await expect(last).toBeDisabled();
  await bob.getByLabel("I understand this can't be undone.").check();
  await bob.screenshot({ path: "test-results/p-delete.png", fullPage: true });
  await last.click();
  await expect(bob.getByText("Your account has been deleted.")).toBeVisible();
  await expect(
    bob.getByRole("button", { name: "Sign in" }).first(),
  ).toBeVisible();

  // Leave the shop as it was found.
  await rpc(owner, "set_stamps", { shop, ...before });
  expect(errors).toEqual([]);
});
