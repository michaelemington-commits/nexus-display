import { test, expect } from "@playwright/test";

async function fits(page, height) {
  await page.setViewportSize({ width: 1200, height });
  await page.goto("/");
  await expect(page.locator(".brand")).toHaveText("NEXUS");
  const dock = await page.locator("#dock").boundingBox();
  expect(dock.y + dock.height).toBeLessThanOrEqual(height + 1);
  expect(dock.y).toBeGreaterThan(height * 0.7);
  expect(dock.height).toBeGreaterThanOrEqual(56);
  for (const sel of ["#clock", "#wx-home", "#message-card", "#headlines"]) {
    const piece = await page.locator(sel).boundingBox();
    expect(piece, sel).toBeTruthy();
    expect(piece.y + piece.height).toBeLessThanOrEqual(dock.y + 1);
  }
  const box = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth
  }));
  expect(box.sw).toBeLessThanOrEqual(box.cw + 1);
}

test("home fits the partial and full Tesla window", async ({ page }) => {
  await fits(page, 1152);
  await page.screenshot({ path: test.info().outputPath("nexus-home-partial.png") });
  await fits(page, 1920);
  await page.screenshot({ path: test.info().outputPath("nexus-home-full.png") });
  await fits(page, 900);
  await fits(page, 700);
});

test("apps, notes, and the message panel", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 1152 });
  await page.goto("/");
  await expect(page.locator("#feed-label")).toHaveText("Live", { timeout: 8000 });
  await page.locator("#message-card").click();
  await expect(page.locator("#panel")).toContainText("NEXUS 9 is on the display");
  await page.screenshot({ path: test.info().outputPath("nexus-notifications.png") });
  await page.getByRole("button", { name: "Close" }).click();

  await page.locator("#dock").getByRole("button", { name: "Weather" }).click();
  await expect(page.getByRole("heading", { name: "Weather" })).toBeVisible();
  await page.locator("#wx-q").fill("Lisbon");
  await page.getByRole("button", { name: "Search" }).click();
  await page.waitForSelector(".pick, .temp-xl, .error", { timeout: 20000 });
  if (await page.locator(".pick").count()) await page.locator(".pick").first().click();
  await expect(page.locator(".temp-xl")).toBeVisible({ timeout: 20000 });
  await page.screenshot({ path: test.info().outputPath("nexus-weather.png") });

  await page.locator("#dock").getByRole("button", { name: "Briefing" }).click();
  await expect(page.locator(".story, .error").first()).toBeVisible({ timeout: 20000 });
  await page.screenshot({ path: test.info().outputPath("nexus-briefing.png") });

  await page.locator("#dock").getByRole("button", { name: "Notes" }).click();
  await page.getByRole("button", { name: "New note" }).click();
  await page.locator("#note-title").fill("Hotel");
  await page.locator("#note-body").fill("Level 2");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /Hotel/ })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("nexus-notes.png") });
  await page.reload();
  await expect(page.getByRole("button", { name: /Hotel/ })).toBeVisible();
});

test("v7 rollback does not print script source", async ({ page }) => {
  await page.goto("/v7/");
  await expect(page.locator("#clock")).not.toHaveText("", { timeout: 4000 });
  const text = await page.locator("body").innerText();
  expect(text).not.toContain("localStorage");
  expect(text).not.toContain("toFixed");
  await expect(page.getByRole("button", { name: "Communications" })).toBeVisible();
});
