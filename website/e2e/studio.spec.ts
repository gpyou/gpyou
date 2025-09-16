import { test, expect } from "@playwright/test";

test.describe("Studio UI", () => {
  test("disables Generate when insufficient credits", async ({ page }) => {
    await page.route("**/api/billing/summary", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ creditsUSD: 0, credits: 0 }) });
    });
    await page.route("**/api/studio/estimate", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ wu_estimate: 10, price_usd: 10 }) });
    });

    await page.goto("/studio/image");
    const genBtn = page.getByRole('button', { name: /generate/i });
    await expect(genBtn).toBeDisabled();
    await expect(page.getByText(/Insufficient credits/i)).toBeVisible();
  });

  test("wires SSE and shows preview", async ({ page }) => {
    await page.route("**/api/billing/summary", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ creditsUSD: 100, credits: 100 }) });
    });
    await page.route("**/api/studio/estimate", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ wu_estimate: 10, price_usd: 10 }) });
    });
    await page.route("**/api/studio/jobs", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ job_id: "00000000-0000-0000-0000-000000000001", status: "PENDING", estimate: { wu_estimate: 10, price_usd: 10 } }) });
    });
    await page.route("**/api/studio/jobs/00000000-0000-0000-0000-000000000001/events", async (route) => {
      const sse = [
        "event: status\n",
        'data: {"job_id":"00000000-0000-0000-0000-000000000001","status":"RUNNING"}\n\n',
        "event: progress\n",
        'data: {"job_id":"00000000-0000-0000-0000-000000000001","pct":50,"preview":"https://example.com/preview.png"}\n\n',
        "event: status\n",
        'data: {"job_id":"00000000-0000-0000-0000-000000000001","status":"COMPLETED"}\n\n',
      ].join("");
      await route.fulfill({ status: 200, contentType: "text/event-stream", headers: { "cache-control": "no-cache", "x-accel-buffering": "no" }, body: sse });
    });

    await page.goto("/studio/image");
    const genBtn = page.getByRole('button', { name: /generate/i });
    await expect(genBtn).toBeEnabled();
    await genBtn.click();
    // Expect progress to move and preview link to appear
    await expect(page.getByRole('link', { name: /download preview/i })).toBeVisible();
  });
});

