import { test, expect } from "@playwright/test";
import { log, signIn } from "./signin";
import { audit } from "./audit";
// Features that need a key from outside. The answers here are stand-ins, so nothing is sent or paid.
test.skip(!log, "needs the connected app");
test("other ways to sign in and writing help appear once they have keys", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120000);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  // Without keys there is no trace of them.
  await page.goto(baseURL!);
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByText("Continue with")).toHaveCount(0);

  await page.route("**/api/options", async (route) => {
    const res = await route.fetch();
    await route.fulfill({
      json: {
        ...(await res.json()),
        signin: ["google", "apple"],
        writer: true,
      },
    });
  });
  await page.reload();
  await page.getByRole("button", { name: "Sign in" }).first().click();
  for (const way of ["Google", "Apple"])
    await expect(
      page.getByRole("link", { name: "Continue with " + way }),
    ).toHaveAttribute("href", "/api/auth/" + way.toLowerCase());
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.screenshot({ path: "test-results/k-signin.png" });
  await signIn(page, "owner@yakala.test");

  await page.getByRole("button", { name: "Account" }).first().click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Manage deals", exact: true })
    .click();
  await page.getByLabel("Choose shop").selectOption("seed-shop-5");
  await page.getByRole("button", { name: "Post a deal" }).click();
  const help = page.getByRole("button", { name: "Suggest a title" });

  // The real server refuses politely while there is no key.
  await help.click();
  await expect(page.getByText("This feature is not set up yet.")).toBeVisible();

  let asked: any;
  await page.route("**/api/private/draft", (route) => {
    asked = route.request().postDataJSON();
    return route.fulfill({
      json: {
        title: "Cheese pide",
        description: "A warm boat of bread and cheese.",
      },
    });
  });
  await page.getByLabel("Product photo").setInputFiles("public/5.webp");
  await expect(page.locator(".productPreview")).toBeVisible();
  await page.locator("[name=title]").fill("pide");
  await help.click();
  await expect(page.locator("[name=title]")).toHaveValue("Cheese pide");
  await expect(page.locator("textarea[name=description]")).toBeVisible();
  await expect(page.locator("textarea[name=description]")).toHaveValue(
    /warm boat/,
  );
  await expect(page.getByText("Add the allergens yourself.")).toBeVisible();
  expect(asked).toMatchObject({
    shop: "seed-shop-5",
    title: "pide",
    lang: "en",
  });
  expect(asked.photo).toMatch(/^data:image\/webp;base64,/);
  expect(await audit(page)).toEqual([]);
  await page.screenshot({ path: "test-results/k-writer.png", fullPage: true });
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("[name=title]")).toHaveValue("pide");
  await expect(page.locator("textarea[name=description]")).toHaveValue("");
});
