import { test, expect } from "@playwright/test";
for (const width of [390, 1366])
  test("marketplace " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    await expect(page.locator("article")).toHaveCount(6);
    await page.screenshot({ path: "test-results/home" + width + ".png" });
    await page.getByLabel("Save deal").first().click();
    await page.getByText("Saved", { exact: true }).click();
    await expect(page.locator("article")).toHaveCount(1);
    await page.getByText("Explore", { exact: true }).click();
    await page.getByText("Offers", { exact: true }).click();
    await expect(page.locator("article")).toHaveCount(3);
    await page
      .getByRole("button", { name: "Switch language to Turkish" })
      .click();
    await expect(page.locator("h1")).toHaveText("Yakındaki fırsatlar");
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await page.getByText("İşletme çalışanı").click();
    await expect(page.getByText("Faturalandırma")).toHaveCount(0);
    await page.reload();
    await expect(page.locator("h1")).toHaveText("Yakındaki fırsatlar");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    expect(errors).toEqual([]);
  });

test("location, search, owner, admin and offline fallback", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Green Lanes, N4" }).click();
  await page.getByRole("button", { name: "Wood Green, N22" }).click();
  await expect(page.locator("article").first()).toContainText("Ege Pide");
  await page.getByRole("searchbox").fill("baklava");
  await expect(page.locator("article")).toHaveCount(1);
  await page.getByText("Pistachio baklava box").click();
  await expect(page.getByRole("dialog")).toContainText("Pay in store");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Business owner").click();
  await page.getByText("Billing").click();
  await expect(page.locator("article")).toContainText("£29.99");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Administrator").click();
  await page.getByRole("button", { name: "Businesses" }).click();
  await expect(page.locator("article")).toHaveCount(6);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("body")).toContainText("offline");
});
