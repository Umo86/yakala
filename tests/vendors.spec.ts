import { test, expect } from "@playwright/test";
for (const width of [375, 1366])
  test("shop discovery " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.getByRole("button", { name: "Next shop" }).click();
    await expect(page.locator(".spot")).toContainText("Gaziantep");
    await page.getByText("All shops", { exact: true }).click();
    await expect(page.locator(".shopGrid button")).toHaveCount(6);
    await page.getByRole("searchbox").fill("Anadolu");
    await page.locator(".shopGrid button").click();
    await expect(page.locator(".storefront")).toContainText("Green Lanes");
    await page.reload();
    await expect(page.locator("h1")).toHaveText("Anadolu Bakery");
    await expect(page.locator("article")).toHaveCount(2);
    await page.screenshot({ path: "test-results/shop" + width + ".png" });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.locator("article h2").first().click();
    await expect(page.getByRole("dialog")).toContainText("Anadolu Bakery");
  });
test("shop profile updates", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Manage deals", { exact: true }).click();
  await page.locator("summary").click();
  await page.locator("[name=bio]").fill("Baked here daily");
  await page.getByText("Save changes").click();
  await expect(page.getByText("Profile updated")).toBeVisible();
  await page.getByText("Back to marketplace").click();
  await page.locator(".visitShop").first().click();
  await expect(page.locator(".storefront")).toContainText("Baked here daily");
});
