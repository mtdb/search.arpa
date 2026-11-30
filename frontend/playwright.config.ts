import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  reporter: "list",
  use: {
    baseURL: process.env.SEARCH_ARPA_APP_URL ?? "http://127.0.0.1:18766",
    browserName: "chromium",
    headless: true,
    launchOptions: {
      executablePath:
        process.env.SEARCH_ARPA_CHROMIUM_PATH ?? "/usr/bin/chromium",
      args: ["--no-sandbox"],
    },
  },
});
