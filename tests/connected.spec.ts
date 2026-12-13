import { test, expect, chromium, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
// Runs against `wrangler dev` with the seed data. See the README.
const log = process.env.SERVER_LOG || "";
test.skip(!log, "needs the connected app");

async function signIn(page: Page, email: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByRole("button", { name: "Email me a code" }).click();
  const field = dialog.getByLabel("6-digit code");
  await expect(field).toBeVisible();
  const read = () =>
    readFileSync(log, "utf8")
      .split("Local sign-in code for " + email + ": ")
      .at(-1)!
      .slice(0, 6);
  await expect.poll(read).toMatch(/^\d{6}$/);
  await field.fill(read());
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("reserve on a phone, survive no signal, collect in the shop", async ({
  browser,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const customer = await phone.newPage();
  customer.on("pageerror", (e) => errors.push(e.message));
  await customer.goto("/");
  await expect(customer.locator("article")).toHaveCount(6);
  await customer.getByText("Fresh simit bag").first().click();
  const dialog = customer.getByRole("dialog");
  await dialog.getByRole("button", { name: "More" }).click();
  await customer.screenshot({ path: "test-results/c-deal.png" });
  await dialog.getByRole("button", { name: /Reserve · £6.00/ }).click();
  await customer.screenshot({ path: "test-results/c-signin.png" });
  await signIn(customer, "customer" + Date.now() + "@yakala.test");
  // Signing in returns to the same deal with the chosen quantity.
  await dialog.getByRole("button", { name: /Reserve · £6.00/ }).click();
  await expect(customer.getByAltText("Collection QR code")).toBeVisible();
  await expect(customer.getByRole("timer")).toContainText(/59:\d\d|01:00/);
  await customer.screenshot({
    path: "test-results/c-ticket.png",
    fullPage: true,
  });
  const code = (await customer.locator(".shortCode").innerText()).trim();
  expect(
    await customer.evaluate(() => document.documentElement.scrollWidth),
  ).toBe(390);

  await customer.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await phone.setOffline(true);
  await customer.reload();
  await customer.getByText("Reservations", { exact: true }).first().click();
  await expect(customer.getByAltText("Collection QR code")).toBeVisible();
  await expect(customer.locator(".shortCode")).toHaveText(code);
  await expect(customer.getByRole("timer")).toContainText(/5\d:\d\d/);
  await customer.screenshot({ path: "test-results/c-offline.png" });
  await phone.setOffline(false);

  const till = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const staff = await till.newPage();
  staff.on("pageerror", (e) => errors.push(e.message));
  await staff.goto("/");
  await staff.getByRole("button", { name: "Sign in" }).first().click();
  await signIn(staff, "owner@yakala.test");
  await expect(staff.getByRole("dialog")).toBeHidden();
  await staff
    .getByRole("button", { name: /owner@yakala.test|Account|Sign in/ })
    .first()
    .click();
  await staff.getByText("Manage deals").click();
  await staff.getByRole("combobox").first().selectOption("seed-shop-0");
  const field = staff.getByPlaceholder("Or type the 6-character code");
  await field.fill("ZZZZZZ");
  await staff.getByRole("button", { name: "Check", exact: true }).click();
  await expect(staff.getByText("Code not recognised")).toBeVisible();
  await field.fill(code);
  await staff.getByRole("button", { name: "Check", exact: true }).click();
  await expect(staff.locator(".handover")).toContainText("£6.00");
  await staff.screenshot({ path: "test-results/s-handover.png" });
  await staff.getByRole("button", { name: "Paid and collected" }).click();
  await expect(staff.getByText("Collected. All done.")).toBeVisible();

  await customer.reload();
  await customer.getByText("Reservations", { exact: true }).first().click();
  await expect(customer.locator(".pastRow")).toContainText("Collected");
  // Reserve again, then cancel, in Turkish.
  await customer.getByText("Explore", { exact: true }).first().click();
  await customer
    .getByRole("button", { name: "Switch language to Turkish" })
    .click();
  await customer.locator("article").first().click();
  await dialog.getByRole("button", { name: /Rezerve et/ }).click();
  await customer.getByRole("button", { name: "Rezervasyonu iptal et" }).click();
  await customer.screenshot({
    path: "test-results/c-tr.png",
    fullPage: true,
  });
  await customer.getByRole("button", { name: "Evet, iptal et" }).click();
  await expect(customer.locator(".pastRow").first()).toContainText(
    "İptal edildi",
  );
  expect(errors).toEqual([]);
});

test("the shop camera reads a customer's QR code", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90000);
  const customer = await browser.newPage();
  await customer.goto("/");
  await customer.getByText("Seasonal veg box").first().click();
  const dialog = customer.getByRole("dialog");
  await dialog.getByRole("button", { name: /Reserve · / }).click();
  await signIn(customer, "camera" + Date.now() + "@yakala.test");
  await dialog.getByRole("button", { name: /Reserve · / }).click();
  const qr = await customer.getByAltText("Collection QR code").screenshot();
  // Chrome plays this file as if it were the shop's camera.
  const frame = await sharp({
    create: { width: 640, height: 480, channels: 3, background: "#064536" },
  })
    .composite([{ input: await sharp(qr).resize(300).rotate(8).toBuffer() }])
    .jpeg({ quality: 90 })
    .toBuffer();
  const film = process.cwd() + "/test-results/camera.mjpeg";
  writeFileSync(film, Buffer.concat(Array(20).fill(frame)));
  const till = await chromium.launch({
    channel: "chrome",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--use-file-for-fake-video-capture=" + film,
    ],
  });
  const staff = await till.newPage({ baseURL });
  await staff.goto("/");
  await staff.getByRole("button", { name: "Sign in" }).first().click();
  await signIn(staff, "staff@yakala.test");
  await staff.getByRole("button", { name: "Account" }).first().click();
  await staff.getByText("Manage deals").click();
  await staff.getByLabel("Choose shop").selectOption("seed-shop-2");
  await staff.getByRole("button", { name: "Scan customer's code" }).click();
  await expect(staff.locator(".handover")).toContainText("Seasonal veg box");
  await staff.getByRole("button", { name: "Mark no-show" }).click();
  await staff.getByRole("button", { name: /Confirm no-show/ }).click();
  await expect(staff.getByText("Marked as no-show")).toBeVisible();
  await staff.screenshot({ path: "test-results/s-desk.png" });
  await till.close();
  await customer.reload();
  await customer.getByText("Reservations", { exact: true }).first().click();
  await expect(customer.getByText("You have 1 of 3 strikes.")).toBeVisible();
  await customer.screenshot({ path: "test-results/c-strike.png" });
});
