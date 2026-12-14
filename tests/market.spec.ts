import { test, expect } from "@playwright/test";
test("publish, edit and end a demo deal", async ({ page }) => {
  await page.goto("/");
  const press = async (name: string) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await press("Sign in");
  await press("Manage deals");
  await press("Post a deal");
  for (const [name, value] of Object.entries({
    title: "Fresh buns",
    original: "5",
    price: "2",
    allergens: "Wheat",
  }))
    await page.locator("[name=" + name + "]").fill(value);
  await page.locator("[name=confirmed]").check();
  await press("Publish deal");
  await expect(page.locator("article h2")).toHaveText("Fresh buns");
  await press("Edit");
  await page.locator("[name=title]").fill("Fresh rolls");
  await page.locator("[name=confirmed]").check();
  await press("Save changes");
  await expect(page.locator("article h2")).toHaveText("Fresh rolls");
  await press("End deal");
  await press("Confirm end");
  await expect(page.locator("article")).toHaveCount(0);
});
test("diet filter", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Filters" }).first().click();
  await page.getByText("Vegan", { exact: true }).last().click();
  await page.getByText("View results").click();
  await expect(page.locator("article")).toHaveCount(2);
});
