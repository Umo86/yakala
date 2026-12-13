import { expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
export const log = process.env.SERVER_LOG || "";
export async function signIn(page: Page, email: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(email);
  const field = dialog.getByLabel("6-digit code");
  // The app allows one code every 45 seconds for each address.
  await expect(async () => {
    await dialog.getByRole("button", { name: "Email me a code" }).click();
    await expect(field).toBeVisible({ timeout: 2000 });
  }).toPass({ intervals: [10000], timeout: 60000 });
  const read = () =>
    readFileSync(log, "utf8")
      .split("Local sign-in code for " + email + ": ")
      .at(-1)!
      .slice(0, 6);
  await expect.poll(read).toMatch(/^\d{6}$/);
  await field.fill(read());
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
}
