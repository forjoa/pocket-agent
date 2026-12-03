import { defineConfig, devices } from "@playwright/test";

// Runs against the static web export (npx expo export --platform web --output-dir dist).
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: "http://127.0.0.1:4182", trace: "retain-on-failure" },
  projects: [{ name: "mobile", use: { ...devices["Pixel 7"] } }],
  webServer: { command: "npx serve -s dist -l tcp://127.0.0.1:4182", url: "http://127.0.0.1:4182", reuseExistingServer: !process.env.CI },
});
