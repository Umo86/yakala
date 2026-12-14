import { test, expect, type Page } from "@playwright/test";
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

test("a repeating offer is used once, and friends get first pick", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [],
    stamp = Date.now(),
    shop = "seed-shop-3";
  async function open(email: string, width = 390, path = "/") {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      acceptDownloads: true,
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
  const shot = async (page: Page, name: string, fullPage = true) => {
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.screenshot({
      path: "test-results/o-" + name + ".png",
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

  // The shop adds a booking page, then posts an offer that repeats.
  const owner = await open("owner@yakala.test");
  await account(owner, "Manage deals");
  await owner.getByLabel("Choose shop").selectOption(shop);
  await owner.getByText(/^Shop profile/).click();
  await owner.getByLabel(/^Public phone/).fill("020 7946 0033");
  await owner.getByLabel(/^Booking page/).fill("https://example.com/book");
  await owner
    .locator(".profileEditor")
    .getByRole("button", { name: "Save changes" })
    .click();
  await expect(
    owner.getByText("Profile updated", { exact: true }),
  ).toBeVisible();
  const title = "Lunch menu " + stamp;
  await owner.getByRole("button", { name: "Post a deal" }).click();
  await owner.getByLabel("Product photo").setInputFiles("public/3.webp");
  await owner.getByLabel("Deal title").fill(title);
  await owner.getByLabel("Original price (£)").fill("14");
  await owner.getByLabel("Deal price (£)").fill("9");
  await owner.getByLabel("Allergen information").fill("Wheat, milk");
  await owner.getByText("More options", { exact: true }).click();
  await owner.getByLabel("Listing type").selectOption("offer");
  await owner.getByLabel("Only on certain days and times").check();
  await owner.getByLabel("Saturday").check();
  await owner.getByLabel("Sunday").check();
  await owner.getByLabel("From (time)").fill("00:00");
  await owner.getByLabel("Until (time)").fill("23:59");
  await owner.getByLabel("Uses per customer").selectOption("once");
  await owner.getByLabel("Total uses (optional)").fill("20");
  await owner.getByLabel("Eat in or take away").selectOption("dine_in");
  await owner.getByLabel(/^I confirm/).check();
  await shot(owner, "form");
  await owner.getByRole("button", { name: "Publish deal" }).click();
  await expect(owner.getByRole("heading", { name: title })).toBeVisible();
  const posted = (await rpc(owner, "shop_deals", { shop })).find(
    (r: any) => r.deal.title === title,
  ).deal;
  expect(Date.parse(posted.ends) - Date.now()).toBeGreaterThan(27 * 86400000);

  // Ann finds it by area, then uses it in the shop.
  const ann = await open(`ann${stamp}@yakala.test`);
  await ann.getByRole("button", { name: "Offers", exact: true }).click();
  await ann.getByLabel("Filter by area").selectOption("N8");
  await expect(ann.locator(".listing").first()).toBeVisible();
  for (const name of await ann.locator(".visitShop span").allInnerTexts())
    expect(name).toBe("Mangal Kitchen");
  await shot(ann, "area");
  await ann.locator(".card").filter({ hasText: title }).click();
  const dialog = ann.getByRole("dialog");
  await expect(dialog.getByText(/Every day 00:00–23:59/)).toBeVisible();
  await expect(
    dialog.getByRole("link", { name: "Call the shop" }),
  ).toHaveAttribute("href", "tel:02079460033");
  await expect(
    dialog.getByRole("link", { name: "Book", exact: true }),
  ).toHaveAttribute("href", "https://example.com/book");
  await shot(ann, "deal", false);
  await dialog.getByRole("button", { name: "Show in store" }).click();
  await expect(dialog.getByText("20 uses left")).toBeVisible();
  await shot(ann, "before", false);
  await dialog.getByRole("button", { name: "Use now" }).click();
  await expect(dialog.getByText("Show this to staff")).toBeVisible();
  await expect(dialog.getByRole("timer")).toHaveText(/^14:\d\d$/);
  await shot(ann, "pass", false);
  await ann.keyboard.press("Escape");

  // Bob joins with Ann's link. His first collection rewards them both.
  const { code } = (await rpc(ann, "my_perks", {})).refer;
  const bob = await open(`bob${stamp}@yakala.test`, 390, "/?ref=" + code);
  await expect
    .poll(async () => (await rpc(ann, "my_perks", {})).refer.joined)
    .toBe(1);
  const now = Date.now(),
    iso = (ms: number) => new Date(now + ms).toISOString(),
    details = {
      title: "Adana kebap " + stamp,
      category: "food",
      price: 500,
      original: 1100,
      stock: 5,
      minutes: 60,
      starts: iso(-60000),
      ends: iso(26 * 3600000),
      tags: ["halal"],
      description: "",
      allergens: "Wheat",
      use_by: null,
      best_before: null,
      photo: "/3.webp",
      grams: 1200,
      lat: 51.588,
      lng: -0.103,
    };
  await rpc(owner, "set_feature", { shop, name: "schedule", on: true });
  await rpc(owner, "publish_deal", { shop, confirmed: true, details });
  const first = (await rpc(owner, "shop_deals", { shop })).find(
    (r: any) => r.deal.title === details.title,
  ).deal.id;
  const target = await rpc(bob, "reserve", { target: first, quantity: 1 });
  await rpc(owner, "collect", { target });
  const tomorrow = "Tomorrow's lahmacun " + stamp;
  await rpc(owner, "publish_deal", {
    shop,
    confirmed: true,
    opens: iso(12 * 3600000),
    details: { ...details, title: tomorrow },
  });

  await ann.reload();
  const early = ann.locator(".card").filter({ hasText: tomorrow });
  await expect(early.getByText(/^First pick · opens/)).toBeVisible();
  await shot(ann, "first", false);
  await early.click();
  await expect(dialog.getByText(/before everyone else/)).toBeVisible();
  await shot(ann, "pick", false);
  await dialog.getByRole("button", { name: /^Reserve/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(ann.getByText(tomorrow)).toBeVisible();
  const stranger = await open(`cem${stamp}@yakala.test`);
  await expect(stranger.locator(".card").first()).toBeVisible();
  await expect(stranger.getByText(tomorrow)).toHaveCount(0);

  // Bob shares what he saved.
  await bob.reload();
  await account(bob, "Savings and rewards");
  await expect(bob.getByText(/^You have first pick/)).toBeVisible();
  // Without a share sheet the picture is saved instead.
  await bob.evaluate(() => {
    navigator.canShare = () => false;
  });
  const saved = bob.waitForEvent("download");
  await bob
    .getByRole("button", { name: "Share your food-saving badge" })
    .click();
  await (await saved).saveAs("test-results/o-badge.jpg");
  await bob
    .getByRole("button", { name: "Türkçe" })
    .or(bob.locator(".flags button").nth(1))
    .first()
    .click();
  await shot(bob, "perks-tr");

  // The shop page has the same buttons on a computer.
  const wide = await open(`dee${stamp}@yakala.test`, 1280, "/#shop/" + shop);
  await expect(
    wide.getByRole("link", { name: "Book", exact: true }),
  ).toBeVisible();
  await shot(wide, "shop", false);
  await wide.locator(".logo").click();
  await expect(wide.getByLabel("Filter by area")).toBeVisible();
  await wide.getByLabel("Filter by area").scrollIntoViewIfNeeded();
  await shot(wide, "wide", false);

  await rpc(owner, "set_feature", { shop, name: "schedule", on: false });
  expect(errors).toEqual([]);
});
