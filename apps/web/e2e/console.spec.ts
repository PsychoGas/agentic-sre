import { test, expect } from "@playwright/test";

test.describe("console lifecycle", () => {
  test("fires a fault, watches investigation, approves, sees resolution", async ({ page }) => {
    await page.goto("/console");

    // Console chrome
    await expect(page.getByText("watch floor")).toBeVisible();
    await expect(page.getByText("Fire a fault scenario")).toBeVisible();
    await expect(page.getByText("api-gateway").first()).toBeVisible({ timeout: 10_000 });

    // Fire the deadlock scenario from the console UI.
    await page.getByRole("button", { name: /Database Deadlock Spike/i }).click();

    // An incident appears and gets selected; alert header renders.
    const alertHeader = page.getByRole("heading", { name: /DeadlockSpike · payments-db/ });
    await expect(alertHeader).toBeVisible({ timeout: 20_000 });

    // Investigation timeline fills with steps (sentinel brain: ~4 steps + thought).
    const timeline = page.locator("ol");
    await expect(timeline.getByText(/fetch_logs|query_runbooks|get_metrics/).first()).toBeVisible({
      timeout: 30_000,
    });

    // Proposal card arrives with decision buttons enabled.
    await expect(page.getByText("Proposed remediation")).toBeVisible({ timeout: 30_000 });
    const approve = page.getByRole("button", { name: "Approve & execute", exact: true });
    await expect(approve).toBeEnabled({ timeout: 20_000 });

    // Safety gate shows the deadlock-mitigation warning.
    await expect(page.getByText("Terminates active database sessions")).toBeVisible();

    // Approve → execution terminal streams → incident resolves.
    await approve.click();
    await expect(page.getByText(/✓ all checks passed/)).toBeVisible({ timeout: 40_000 });
    await expect(page.getByText("resolved").first()).toBeVisible({ timeout: 15_000 });

    // Decision locked afterwards.
    await expect(approve).toBeDisabled();
  });

  test("rejection flow locks the incident without execution", async ({ page }) => {
    await page.goto("/console");
    await page.getByRole("button", { name: /Certificate Expiring/i }).click();

    await expect(page.getByText("Proposed remediation")).toBeVisible({ timeout: 45_000 });
    await page.getByRole("button", { name: "Reject", exact: true }).click();
    await expect(page.getByText("rejected").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("body")).not.toContainText("all checks passed");
  });
});
