import { defineConfig } from "@playwright/test";

const API_PORT = 8791;

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:5173",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "npm run dev -w @sentinel/api",
      cwd: "../..",
      url: `http://localhost:${API_PORT}/api/system/status`,
      reuseExistingServer: true,
      timeout: 60_000,
      env: {
        ...process.env,
        SENTINEL_LLM: "sentinel",
      },
    },
    {
      command: "npm run dev -w @sentinel/web",
      url: "http://localhost:5173/",
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
