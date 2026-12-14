import { test, expect } from "@playwright/test";
for (const width of [375, 1280])
  test("business review " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const click = async (name: string) =>
      page.getByRole("button", { name, exact: true }).click({ timeout: 4000 });
    await page.goto("/");
    await click("List your business");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Free. No commission. Takes two minutes.",
    );
    await page
      .getByRole("button", { name: "List my business" })
      .first()
      .click();
    await click("Use sample details");
    await page.getByLabel("Logo (optional)").setInputFiles("public/192.png");
    await expect(page.locator(".shop img")).toBeVisible();
    await page.getByLabel("Postcode").fill("bad");
    await click("Submit for review");
    await expect(page.locator("form").getByRole("alert")).toBeVisible();
    await page.getByLabel("Postcode").fill("n41aa");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await click("Submit for review");
    await expect(page.locator(".pending")).toBeVisible();
    await page.goto("/");
    await click("List your business");
    await click("My applications");
    await click("Review applications");
    await click("Reject");
    await expect(
      page.getByRole("button", { name: "Reject", exact: true }),
    ).toBeDisabled();
    await page.locator("textarea").fill("Correct your trading name");
    await click("Reject");
    await click("My applications");
    await expect(page.locator(".shop")).toContainText(
      "Correct your trading name",
    );
    await click("Edit and reapply");
    await page.getByLabel("Business name").fill("Ada Café");
    await click("Submit for review");
    await click("Review applications");
    await click("Approve");
    await click("Confirm approval");
    await click("My applications");
    await expect(page.locator(".approved")).toHaveCount(1);
    await expect(page.locator(".rejected")).toHaveCount(1);
    await click("Switch language to Turkish");
    await expect(page.locator(".approved")).toHaveText("Onaylandı");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });
