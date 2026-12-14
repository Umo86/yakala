import { test, expect, type Page } from "@playwright/test";
import { statSync } from "node:fs";
import { log, signIn } from "./signin";
// Runs against `wrangler dev` with the seed data. See the README.
test.skip(!log, "needs the connected app");

test("flash deals, product alerts, most wanted and sharing", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  async function open(width = 390, url = baseURL!) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" && /MISSING|INVALID|FORMAT/.test(m.text()))
        errors.push(m.text());
    });
    await page.goto(url);
    return page;
  }
  const fits = async (page: Page) =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width);
  const title = "Flash börek " + Date.now();

  // A customer follows a product and asks about flash deals nearby.
  const ann = await open();
  await ann.getByRole("button", { name: "Saved" }).first().click();
  await ann.getByRole("button", { name: "Börek", exact: true }).click();
  await signIn(ann, `ann${Date.now()}@yakala.test`);
  const borek = ann.getByRole("button", { name: "Börek", exact: true });
  await borek.click();
  await expect(borek).toHaveAttribute("aria-pressed", "true");
  await fits(ann);
  await ann.screenshot({ path: "test-results/d-wishes.png", fullPage: true });
  await ann.getByRole("button", { name: /^Notifications/ }).click();
  await ann.getByText("Choose what you hear about").click();
  const near = ann.getByLabel("Flash deals within a mile of Green Lanes, N4");
  await near.click();
  await expect(near).toBeChecked();
  await fits(ann);
  await ann.screenshot({ path: "test-results/d-alerts.png", fullPage: true });

  // The shop sees what is wanted and posts a flash deal.
  const owner = await open(1280);
  await owner.getByRole("button", { name: "Sign in" }).first().click();
  await signIn(owner, "owner@yakala.test");
  await owner.getByRole("button", { name: "Account" }).first().click();
  await owner.getByText("Manage deals").click();
  await owner.getByLabel("Choose shop").selectOption("seed-shop-0");
  await owner.getByText("Most wanted").click();
  await expect(owner.locator(".wanted li", { hasText: "Börek" })).toContainText(
    "Nobody is selling it now",
  );
  await owner.screenshot({ path: "test-results/d-wanted.png", fullPage: true });
  await owner.getByText("Most wanted").click();
  await owner.getByText("Optional features").click();
  const box = owner.getByLabel("Flash deals", { exact: true });
  if (!(await box.isChecked())) await box.click();
  await expect(box).toBeChecked();
  await owner.getByRole("button", { name: "Post a deal" }).click();
  await owner.getByLabel("Flash deal", { exact: true }).check();
  await owner.getByLabel("How long it lasts").selectOption("30");
  await expect(owner.locator("[name=starts]")).toHaveCount(0);
  await owner.locator("[name=title]").fill(title);
  await owner.locator("[name=original]").fill("8");
  await owner.locator("[name=price]").fill("3");
  await owner.locator("[name=stock]").fill("5");
  await owner.locator("[name=allergens]").fill("Wheat, milk");
  await owner.locator("[name=confirmed]").check();
  await owner.locator("input[type=file]").setInputFiles("public/192.png");
  await expect(owner.locator(".productPreview")).toBeVisible();
  await owner.screenshot({ path: "test-results/d-post.png", fullPage: true });
  // Postcodes are looked up online; the sample shop's is made up.
  await owner.route("https://api.postcodes.io/**", (route) =>
    route.fulfill({
      json: { result: { latitude: 51.58, longitude: -0.098 } },
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await owner.getByRole("button", { name: "Publish deal" }).click();
  await expect(owner.getByRole("heading", { name: title })).toBeVisible();

  // The customer is told, and the alert opens the deal with its countdown.
  await ann.reload();
  await ann.getByRole("button", { name: /^Notifications/ }).click();
  await ann.getByText("Flash deal near you: " + title).click();
  const dialog = ann.getByRole("dialog");
  await expect(dialog.locator(".flash")).toContainText(/(29|30):\d\d/);
  await expect(dialog.getByText("5 left")).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Börek", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await ann.screenshot({ path: "test-results/d-deal.png" });

  // Sharing: WhatsApp gets the words and link, Instagram gets a picture.
  await ann.evaluate(() => {
    (window as any).opened = [];
    window.open = ((url: string) => (window as any).opened.push(url)) as any;
    Object.defineProperty(navigator, "canShare", { value: () => false });
  });
  await dialog.getByRole("button", { name: "WhatsApp" }).click();
  const [sent] = await ann.evaluate(() => (window as any).opened);
  const said = new URL(sent).searchParams.get("text")!;
  expect(said).toContain(
    title + " from Anadolu Bakery: £3.00 instead of £8.00.",
  );
  const link = said.split(" ").at(-1)!;
  const download = ann.waitForEvent("download");
  await dialog.getByRole("button", { name: "Picture for Instagram" }).click();
  await (await download).saveAs("test-results/d-story.jpg");
  expect(statSync("test-results/d-story.jpg").size).toBeGreaterThan(20000);
  await dialog.getByText("Share this deal").scrollIntoViewIfNeeded();
  await ann.screenshot({ path: "test-results/d-share.png" });

  // A friend opens the link without an account. Flash deals come first.
  const friend = await open(390, link);
  await expect(
    friend.getByRole("dialog").getByRole("heading", { name: title }),
  ).toBeVisible();
  await friend.getByRole("button", { name: "Close" }).click();
  await expect(friend.locator(".listing").first()).toContainText(title);
  await expect(
    friend.getByRole("button", { name: /^Tell me about flash deals near/ }),
  ).toBeVisible();
  await friend
    .getByRole("button", { name: "Switch language to Turkish" })
    .first()
    .click();
  await fits(friend);
  await friend.locator("#results").scrollIntoViewIfNeeded();
  await friend.screenshot({
    path: "test-results/d-home-tr.png",
    fullPage: true,
  });

  // Once it has ended, the link says so.
  const card = owner.locator("article", { hasText: title });
  await card.getByRole("button", { name: "End deal" }).click();
  await card.getByRole("button").last().click();
  await expect(card).toHaveCount(0);
  const late = await open(390, link);
  await expect(late.getByText(/^That deal has ended/)).toBeVisible();
  expect(errors).toEqual([]);
});
