import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { log, signIn } from "./signin";
// Runs against `wrangler dev` with the seed data. See the README.
test.skip(!log, "needs the connected app");

test("an owner uses the optional business tools", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const owner = await context.newPage();
  owner.on("pageerror", (e) => errors.push(e.message));
  await owner.goto("/");
  await owner.screenshot({ path: "test-results/t-flags.png" });
  await owner.getByRole("button", { name: "Sign in" }).first().click();
  await signIn(owner, "owner@yakala.test");
  await owner.getByRole("button", { name: "Account" }).first().click();
  await owner.getByText("Manage deals").click();
  await owner.getByLabel("Choose shop").selectOption("seed-shop-4");

  // Switch every extra on.
  await owner.getByText("Optional features").click();
  for (const name of [
    "Templates",
    "Scheduled deals",
    "Surprise bag",
    "Automatic price drops",
  ]) {
    const box = owner.getByLabel(name, { exact: true });
    if (!(await box.isChecked())) await box.click();
    await expect(box).toBeChecked();
  }
  await owner.screenshot({
    path: "test-results/t-features.png",
    fullPage: true,
  });
  await owner.getByText("Optional features").click();

  // Keep a deal as a template and post it again.
  await owner.getByRole("button", { name: "Save as template" }).first().click();
  await expect(owner.getByText("Saved to your templates.")).toBeVisible();
  await owner
    .getByRole("button", { name: /^Post now/ })
    .first()
    .click();
  await owner.getByLabel(/^I confirm this item/).check();
  await owner
    .getByRole("button", { name: /^Post now/ })
    .first()
    .click();
  await expect(owner.getByText("Posted. It's live now.")).toBeVisible();
  await owner.screenshot({
    path: "test-results/t-templates.png",
    fullPage: true,
  });
  await owner
    .getByRole("button", { name: /^Delete/ })
    .first()
    .click();
  await owner
    .getByRole("button", { name: /^Confirm delete/ })
    .first()
    .click();
  await expect(owner.getByText("Template deleted.")).toBeVisible();

  // The form offers the extras.
  await owner.getByRole("button", { name: "Post a deal" }).first().click();
  await owner.getByText("More options", { exact: true }).click();
  for (const name of ["Surprise bag", "Automatic price drops", "Publish later"])
    await owner.getByLabel(name, { exact: true }).check();
  await expect(owner.getByLabel("Lowest price (£)")).toBeVisible();
  await expect(
    owner.getByRole("button", { name: "Schedule deal" }),
  ).toBeVisible();
  await owner.screenshot({ path: "test-results/t-form.png", fullPage: true });
  expect(await owner.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await owner.getByRole("button", { name: "Cancel", exact: true }).click();

  // Sales open with figures and a spreadsheet.
  await owner.getByText("Sales", { exact: true }).click();
  await expect(owner.getByText("Items sold")).toBeVisible();
  await owner.screenshot({ path: "test-results/t-sales.png", fullPage: true });
  const [file] = await Promise.all([
    owner.waitForEvent("download"),
    owner.getByRole("button", { name: "Download spreadsheet (CSV)" }).click(),
  ]);
  expect(readFileSync(await file.path(), "utf8")).toContain("Price each (£)");
  await owner.getByText("Sales", { exact: true }).click();

  // Invite someone, who accepts.
  const helper = "helper" + Date.now() + "@yakala.test";
  await owner.getByText("Staff", { exact: true }).click();
  await owner.getByLabel("Staff member's email").fill(helper);
  await owner.getByRole("button", { name: "Invite", exact: true }).click();
  await expect(owner.getByText(/^Invited\. Ask them/)).toBeVisible();
  await owner.screenshot({ path: "test-results/t-staff.png", fullPage: true });
  const other = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const staff = await other.newPage();
  staff.on("pageerror", (e) => errors.push(e.message));
  await staff.goto(baseURL!);
  await staff.getByRole("button", { name: "Sign in" }).first().click();
  await signIn(staff, helper);
  await expect(staff.getByText(/has invited you/)).toBeVisible();
  await staff.screenshot({ path: "test-results/t-invite.png" });
  await staff.getByRole("button", { name: "Accept" }).click();
  await expect(staff.getByText(/has invited you/)).toHaveCount(0);
  await staff.getByRole("button", { name: "Account" }).first().click();
  await expect(staff.getByText("Business staff").first()).toBeVisible();

  // Leave the shop as it was found.
  await owner.reload();
  await owner.evaluate(async (email) => {
    const rpc = async (action: string, body: object): Promise<any> =>
      (
        await fetch("/api/private/" + action, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ shop: "seed-shop-4", ...body }),
        })
      ).json();
    for (const { deal } of await rpc("shop_deals", {}))
      if (!deal.id.startsWith("seed-"))
        await rpc("end_deal", { target: deal.id });
    const { staff } = await rpc("shop_staff", {});
    await rpc("drop_staff", {
      target: staff.find((p: any) => p.email === email).id,
    });
    for (const name of ["templates", "schedule", "bags", "drops"])
      await rpc("set_feature", { name, on: false });
  }, helper);
  expect(errors).toEqual([]);
});
