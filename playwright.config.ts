import { defineConfig } from "@playwright/test";
export default defineConfig({
  testMatch: "**/*.spec.ts",
  use: {
    channel: "chrome",
    baseURL: process.env.TEST_URL || "http://127.0.0.1:8787",
  },
});
