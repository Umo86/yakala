import { test, expect, type Page } from "@playwright/test";
import { log, signIn } from "./signin";
// Runs against `wrangler dev` with the seed data. See the README.
test.skip(!log, "needs the connected app");

test("claim a shop, post in seconds, hear about a reservation, read the report", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [],
    stamp = Date.now();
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
  const shot = async (page: Page, name: string) => {
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.screenshot({
      path: "test-results/g-" + name + ".png",
      fullPage: true,
    });
  };
  const account = async (page: Page, name: string) => {
    await page.getByRole("button", { name: "Account" }).first().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name, exact: true })
      .click();
  };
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

  // The team prepares a profile and shows it.
  const name = "Hazır Fırın " + stamp;
  const admin = await open(1280);
  await admin.getByRole("button", { name: "Sign in" }).first().click();
  await signIn(admin, "admin@yakala.test");
  await account(admin, "Administrator");
  await admin.getByRole("button", { name: "Prepared profiles" }).click();
  await admin.getByRole("button", { name: "Prepare a profile" }).click();
  await admin.getByLabel("Business name").fill(name);
  await admin.getByLabel("Category").selectOption("bakery");
  await admin.getByLabel("Street address").fill("3 Example Road, London");
  await admin.getByLabel("Postcode", { exact: true }).fill("n4 1aa");
  await admin.getByLabel(/^Public phone/).fill("020 7946 0011");
  await admin.getByRole("button", { name: "Prepare a profile" }).click();
  const card = admin.locator("article").filter({ hasText: name });
  await card.getByLabel(/^Show under/).click();
  await expect(card.getByLabel(/^Show under/)).toBeChecked();
  await shot(admin, "admin");

  // The owner finds it, claims it and signs in on the way.
  const cem = await open(390, "/#shops");
  await cem.getByRole("button", { name: "Claim: " + name }).click();
  await expect(cem.getByRole("heading", { level: 1 })).toHaveText(
    "Is " + name + " your shop?",
  );
  await shot(cem, "claim");
  await cem
    .getByRole("button", { name: "Yes, claim this shop" })
    .first()
    .click();
  await signIn(cem, `cem${stamp}@yakala.test`);
  await expect(cem.getByLabel("Business name")).toHaveValue(name);
  await cem.getByLabel("UK phone number").fill("02079460011");
  await cem.getByLabel("Opening days and hours").fill("Every day 08:00–18:00");
  await cem.getByRole("checkbox").check();
  await shot(cem, "apply");
  await cem.getByRole("button", { name: "Submit for review" }).click();
  await expect(cem.getByText("Application submitted")).toBeVisible();

  // The team sees which number to ring.
  await account(admin, "Review applications");
  const row = admin.locator("article").filter({ hasText: name });
  await expect(row).toContainText("Ring 02079460011");
  await shot(admin, "review");
  await row.getByRole("button", { name: "Approve", exact: true }).click();
  await row.getByRole("button", { name: "Confirm approval" }).click();
  await expect(row).toHaveCount(0);

  // Posting again: the time includes a second to read each step.
  const owner = await open();
  await owner.getByRole("button", { name: "Sign in" }).first().click();
  await signIn(owner, "owner@yakala.test");
  await account(owner, "Manage deals");
  await owner.getByLabel("Choose shop").selectOption("seed-shop-5");
  await expect(
    owner.getByRole("button", { name: /^Post again/ }).first(),
  ).toBeVisible();
  await shot(owner, "manage");
  const think = () => owner.waitForTimeout(1000);
  let from = Date.now();
  await think();
  await owner.getByRole("button", { name: /^Post again: Cheese pide/ }).click();
  await think();
  await shot(owner, "again");
  await owner.locator("[name=confirmed]").check();
  await think();
  await owner.getByRole("button", { name: "Publish deal" }).click();
  await expect(owner.locator("article h2").first()).toBeVisible();
  console.log("Post again took", Date.now() - from, "ms");

  // A new product, typed at a slow phone pace (about 35 words a minute).
  const title = "Ispanaklı pide " + (stamp % 1000);
  const type = async (field: string, text: string) => {
    await think();
    await owner.locator(`[name=${field}]`).fill("");
    await owner.locator(`[name=${field}]`).pressSequentially(text, {
      delay: 340,
    });
  };
  from = Date.now();
  await owner.getByRole("button", { name: "Post a deal" }).click();
  await think();
  await owner.getByLabel("Product photo").setInputFiles("public/5.webp");
  await type("title", title);
  await type("original", "9");
  await think();
  await owner.getByRole("button", { name: "50% off" }).click();
  await expect(owner.locator("[name=price]")).toHaveValue("4.50");
  await type("stock", "6");
  await type("allergens", "Wheat, milk");
  await think();
  await owner.locator("[name=confirmed]").check();
  await shot(owner, "new");
  await think();
  await owner.getByRole("button", { name: "Publish deal" }).click();
  await expect(
    owner.locator("article").filter({ hasText: title }),
  ).toBeVisible();
  const took = Date.now() - from;
  console.log("A new deal took", took, "ms");
  expect(took).toBeLessThan(30000);

  // The shop hears about a reservation, and the alert opens the right shop.
  const rows = await rpc(owner, "shop_deals", { shop: "seed-shop-5" });
  const target = rows.find((r: any) => r.deal.title === title).deal.id;
  await rpc(cem, "reserve", { target, quantity: 2 });
  await owner.reload();
  await owner.getByRole("button", { name: /^Notifications/ }).click();
  const alert = owner.getByRole("button", {
    name: "New reservation: 2 × " + title,
  });
  await expect(alert).toBeVisible();
  await owner.getByText("Choose what you hear about").click();
  await expect(owner.getByLabel("New reservations at my shop")).toBeChecked();
  await shot(owner, "alerts");
  await alert.click();
  await expect(owner.getByLabel("Choose shop")).toHaveValue("seed-shop-5");

  // Report, reminder and invitation.
  await owner.getByText("Monthly report", { exact: true }).click();
  await owner
    .getByLabel(/^Month/)
    .selectOption(new Date().toISOString().slice(0, 7));
  await expect(owner.getByText("Food saved from waste")).toBeVisible();
  await owner.getByText("Invite another shop", { exact: true }).click();
  await expect(owner.getByText(/^Waiting: \d+/)).toBeVisible();
  await owner.getByText("Optional features", { exact: true }).click();
  await owner.getByLabel("Reminder to post").selectOption("17:30");
  await shot(owner, "report");
  await owner.getByLabel("Reminder to post").selectOption("auto");

  // The invitation link leads to the sign-up page, in Turkish too.
  const { code } = await rpc(owner, "shop_invites", { shop: "seed-shop-5" });
  const guest = await open(390, "/?shop=" + code + "#business");
  await expect(guest.getByRole("heading", { level: 1 })).toContainText("Free.");
  expect(guest.url()).not.toContain(code);
  await shot(guest, "join");
  await guest.getByRole("button", { name: "Switch language" }).first().click();
  await expect(guest.getByRole("heading", { level: 1 })).toContainText(
    "Ücretsiz.",
  );
  await shot(guest, "join-tr");
  await guest.setViewportSize({ width: 1280, height: 900 });
  await shot(guest, "join-wide");

  // Leave the shop as it was found.
  for (const { deal } of await rpc(owner, "shop_deals", {
    shop: "seed-shop-5",
  }))
    if (!deal.id.startsWith("seed-"))
      await rpc(owner, "end_deal", { target: deal.id });
  expect(errors).toEqual([]);
});
