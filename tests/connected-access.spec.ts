import { test, expect, type Browser, type Page } from "@playwright/test";
import { audit } from "./audit";
import { log, signIn } from "./signin";
// Runs against `wrangler dev` with the seed data. See the README.
test.skip(!log, "needs the connected app");

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
async function open(browser: Browser, base: string, more = {}) {
  const context = await browser.newContext({
    viewport: { width: 320, height: 740 },
    ...more,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(base + "/");
  await expect(page.locator("article").first()).toBeVisible();
  return page;
}
/** Screens that load late are only checked once they have arrived. */
const ready = async (page: Page) => {
  await expect(page.locator(".waiting")).toHaveCount(0);
  await page.waitForTimeout(500);
};

test("every screen can be read, reached and tapped", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(300000);
  const bad: Record<string, string[]> = {};
  const look = async (page: Page, name: string) => {
    await ready(page);
    const found = await audit(page);
    if (found.length) bad[name] = found;
  };
  const account = async (page: Page, name: string) => {
    await page.locator("header .tools .primary").click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name, exact: true })
      .click();
  };

  // What anyone can see, on the narrowest phone.
  const guest = await open(browser, baseURL!);
  await look(guest, "home");
  await guest.getByRole("button", { name: "Filters" }).click();
  await look(guest, "filters");
  await guest.locator("header .location").click();
  await look(guest, "area");
  await guest.keyboard.press("Escape");
  await guest.locator("article .card").first().click();
  await look(guest, "deal");
  await guest.keyboard.press("Escape");
  await guest.locator("article .visitShop").first().click();
  await look(guest, "shop");
  for (const at of ["shops", "business", "about", "terms", "privacy"]) {
    await guest.goto(baseURL + "/#" + at);
    await look(guest, at);
  }
  await guest.goto(baseURL + "/#");
  await guest
    .getByRole("button", { name: "Switch language to Turkish" })
    .first()
    .click();
  await look(guest, "home in Turkish");
  await guest.locator("header .tools .primary").click();
  await look(guest, "sign in");

  const customer = await open(browser, baseURL!);
  await customer.locator("header .tools .primary").click();
  await signIn(customer, "access" + Date.now() + "@yakala.test");
  await customer.getByText("Fresh simit bag").first().click();
  await customer.getByRole("button", { name: /^Reserve ·/ }).click();
  await expect(customer.getByRole("timer")).toBeVisible();
  await look(customer, "reservation");
  await customer
    .getByRole("button", { name: /^Notifications/ })
    .first()
    .click();
  await look(customer, "notifications");
  await account(customer, "Savings and rewards");
  await look(customer, "rewards");
  await account(customer, "Your data");
  await look(customer, "your data");
  await customer.locator("header .tools .primary").click();
  await look(customer, "account");

  for (const width of [320, 1280]) {
    const owner = await open(browser, baseURL!, {
      viewport: { width, height: 800 },
    });
    await owner.locator("header .tools .primary").click();
    await signIn(owner, "owner@yakala.test");
    await expect(owner.getByRole("dialog")).toHaveCount(0);
    await account(owner, "Manage deals");
    await expect(
      owner.getByRole("heading", { name: "Manage deals" }),
    ).toBeVisible();
    for (const part of await owner.locator("details > summary").all())
      await part.click();
    await owner.waitForTimeout(1500);
    await look(owner, "shop desk " + width);
    await owner.getByRole("button", { name: "Post a deal" }).click();
    await owner.getByText("More options", { exact: true }).click();
    await look(owner, "post a deal " + width);
    await account(owner, "List your business");
    await look(owner, "application " + width);
  }

  const admin = await open(browser, baseURL!);
  await admin.locator("header .tools .primary").click();
  await signIn(admin, "admin@yakala.test");
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  await account(admin, "Administrator");
  await ready(admin);
  for (const tab of await admin.locator(".sections button").all()) {
    const name = await tab.innerText();
    await tab.click();
    await look(admin, "admin: " + name);
  }
  expect(bad).toEqual({});
});

test("the keyboard starts at the top of each new screen", async ({
  browser,
  baseURL,
}) => {
  const page = await open(browser, baseURL!);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("button", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  await page.locator("article .visitShop").first().press("Enter");
  await expect(page.locator("main")).toBeFocused();
  await expect(page).toHaveTitle(/.+ · Yakala$/);
  // Closing a window returns to the button that opened it.
  await page.goto(baseURL + "/#");
  await expect(page).toHaveTitle("Yakala");
  const card = page.locator("article .card").first();
  await card.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toBeFocused();
});

test("installing is offered to people who came back, and can be declined", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(60000);
  const offer = (page: Page) =>
    page.evaluate(() => {
      const e = new Event("beforeinstallprompt", { cancelable: true });
      Object.assign(e, {
        prompt: async () => ((window as any).asked = true),
        userChoice: Promise.resolve({ outcome: "accepted" }),
      });
      window.dispatchEvent(e);
    });
  const android = await open(browser, baseURL!, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const title = (page: Page) =>
    page.getByRole("heading", { name: "Keep Yakala on your phone" });
  await offer(android);
  await android.waitForTimeout(300);
  await expect(title(android)).toHaveCount(0);
  // A later visit.
  const again = async (page: Page) => {
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await expect(page.locator("article").first()).toBeVisible();
  };
  await again(android);
  await offer(android);
  await expect(title(android)).toBeVisible();
  await android
    .locator(".installCard")
    .screenshot({ path: "test-results/i-android.png" });
  await android.getByRole("button", { name: "Install", exact: true }).click();
  await expect(title(android)).toHaveCount(0);
  expect(await android.evaluate(() => (window as any).asked)).toBe(true);

  const iphone = await open(browser, baseURL!, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    userAgent: IPHONE,
  });
  await again(iphone);
  await expect(iphone.getByText("Choose Add to Home Screen.")).toBeVisible();
  await iphone
    .locator(".installCard")
    .screenshot({ path: "test-results/i-iphone.png" });
  await iphone.getByRole("button", { name: "Not now" }).click();
  await again(iphone);
  await iphone.waitForTimeout(300);
  await expect(title(iphone)).toHaveCount(0);
  // It stays available in the account menu.
  await iphone.locator("header .tools .primary").click();
  await iphone.getByRole("button", { name: "Install the app" }).click();
  await expect(iphone.getByText("Choose Add to Home Screen.")).toBeVisible();
  await iphone.screenshot({ path: "test-results/i-menu.png" });

  // Links opened inside Instagram can't be installed from there.
  const inside = await open(browser, baseURL!, {
    hasTouch: true,
    isMobile: true,
    userAgent: IPHONE + " Instagram 380.0",
  });
  await again(inside);
  await inside.waitForTimeout(300);
  await expect(title(inside)).toHaveCount(0);
});
