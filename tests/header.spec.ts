import { test, expect } from "@playwright/test";
import { log, signIn } from "./signin";
// Runs against `wrangler dev` with the seed data. See the README.
test.skip(!log, "needs the connected app");

test("the header stays on one line and Account can be tapped", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).first().click();
  await signIn(page, "header" + Date.now() + "@yakala.test");
  await expect(page.getByRole("button", { name: /^Notif/ })).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
  const account = page.locator("header .tools .primary");
  for (const language of ["en", "tr"]) {
    for (const width of [320, 360, 390, 412, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await account.hover();
      const logo = (await page.locator("header .logo").boundingBox())!;
      const button = (await account.boundingBox())!;
      const name = language + " at " + width;
      expect(Math.abs(logo.y - button.y), name).toBeLessThan(12);
      expect(button.x + button.width, name).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: `test-results/h-${language}-${width}.png`,
        clip: { x: 0, y: 0, width, height: 110 },
      });
      await account.click();
      await expect(page.getByRole("dialog"), name).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();
    }
    if (language === "en")
      await page
        .locator("header")
        .getByRole("button", { name: "Switch language to Turkish" })
        .click();
  }
});
