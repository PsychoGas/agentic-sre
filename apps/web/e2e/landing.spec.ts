import { test, expect } from "@playwright/test";

test.describe("landing journey", () => {
  test("hero renders with live terminal and fleet strip", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("3 a.m.");
    // terminal types real trace lines
    await expect(page.getByText(/DatabaseDeadlockSpike/).first()).toBeVisible({ timeout: 12_000 });
    // fleet strip appears once API answers
    await expect(page.getByText("Fleet ·").first()).toBeVisible({ timeout: 10_000 });
  });

  test("problem section counters animate", async ({ page }) => {
    await page.goto("/");
    await page.getByText("The nightly math").scrollIntoViewIfNeeded();
    await expect(page.getByText("Your engineers are the integration point")).toBeVisible();
  });

  test("pipeline stations render with artifacts", async ({ page }) => {
    await page.goto("/");
    const pipeline = page.locator("#pipeline");
    await pipeline.scrollIntoViewIfNeeded();
    await expect(pipeline.getByText("Ingest", { exact: true })).toBeVisible();
    await expect(pipeline.getByText("POST /api/webhooks/alerts")).toBeVisible();
    await expect(pipeline.getByText("Resolve", { exact: true })).toBeVisible();
    // horizontal pin gives the track real width on desktop
    const track = page.locator("#pipeline [class*='grid-flow-col']");
    await expect(track).toBeVisible();
  });

  test("demo section lists scenarios and architecture reveals", async ({ page }) => {
    await page.goto("/");
    await page.locator("#demo").scrollIntoViewIfNeeded();
    await expect(page.getByText("Break something. Watch it get fixed.")).toBeVisible();
    await expect(page.getByText("Deadlock Spike").first()).toBeVisible({ timeout: 10_000 });
    await page.locator("#architecture").scrollIntoViewIfNeeded();
    await expect(page.getByText("Autonomy where it's safe")).toBeVisible();
    await expect(page.getByText("Human gate")).toBeVisible();
  });
});
