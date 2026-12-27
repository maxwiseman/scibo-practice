import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3219";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.pw.ts",
  outputDir: ".cache/playwright",
  reporter: "list",
  workers: 1,
  timeout: 45000,
  expect: { timeout: 8000 },
  use: { baseURL, browserName: "chromium", actionTimeout: 10000 },
  webServer: {
    command: "bun run start --hostname 127.0.0.1 -p 3219",
    url: baseURL,
    reuseExistingServer: false,
    // Use the included starter packet and a disposable room store. The
    // integration suite must never touch the configured Postgres bank.
    env: {
      DATABASE_URL: "",
      ROOM_DATABASE_URL: "file::memory:",
      VERCEL: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
