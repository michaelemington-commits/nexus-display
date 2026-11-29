import { test, expect } from "@playwright/test";

test("two browsers pair, exchange private handoffs, acknowledge, and reconnect", async ({ browser, baseURL }) => {
  const car = await browser.newContext({ baseURL, viewport: { width: 1200, height: 900 } });
  const mobile = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  const messages = [];
  let dropAfterPublish = false;
  const relay = async route => {
    const req = route.request(), url = new URL(req.url()), topic = url.pathname.split("/")[1];
    const headers = { "access-control-allow-origin": "*", "cache-control": "no-store" };
    if (req.method() === "POST") {
      const event = { id: String(messages.length + 1), topic, event: "message", message: req.postData() };
      messages.push(event);
      if (dropAfterPublish) { dropAfterPublish = false; await route.abort(); return; }
      await route.fulfill({ headers, json: event }); return;
    }
    const cursor = Number(url.searchParams.get("since")) || 0;
    const rows = messages.filter(m => m.topic === topic && Number(m.id) > cursor);
    await route.fulfill({ headers, contentType: "application/x-ndjson", body: rows.map(m => JSON.stringify(m)).join("\n") });
  };
  for (const context of [car, mobile]) await context.route("https://ntfy.sh/**", relay);
  const display = await car.newPage(), phone = await mobile.newPage();
  const errors = [];
  for (const p of [display, phone]) p.on("pageerror", err => errors.push(err.message));
  async function check(p) { await p.getByRole("button", { name: "Check now", exact: true }).click(); }
  async function published(n) { await expect.poll(() => messages.length).toBeGreaterThanOrEqual(n); }
  await display.goto("/#phone-link");
  await display.getByRole("button", { name: "Show pairing code" }).click();
  await expect(display.getByRole("img", { name: /Private pairing QR/ })).toBeVisible();
  await display.getByRole("button", { name: "Show pairing link" }).click();
  const invite = await display.getByLabel("Private pairing link", { exact: true }).inputValue();
  await phone.goto(invite); await expect(phone).toHaveURL(/#phone-link$/);
  await phone.reload();
  await phone.getByRole("button", { name: "Connect this phone" }).click();
  await published(1); await check(display); await published(2); await check(phone);
  await expect(phone.getByRole("button", { name: "Send to display", exact: true })).toBeVisible();

  await phone.getByRole("button", { name: "Destination", exact: true }).click();
  await phone.getByLabel("Place or street address").fill("Test station entrance");
  await phone.getByRole("button", { name: "Send to display", exact: true }).click();
  await expect(phone.locator(".handoff").first()).toContainText("Queued");
  await check(display);
  await expect(display.getByRole("link", { name: "Open in Maps" })).toHaveAttribute("href", /Test%20station%20entrance/);
  await published(4); await check(phone);
  await expect(phone.locator(".handoff").first()).toContainText("Received");
  await display.getByRole("button", { name: "Mark read" }).click();
  await published(5); await check(phone); await expect(phone.locator(".handoff").first()).toContainText("Opened");

  await display.getByLabel("Note text").fill("Meeting at the test gate");
  await display.getByRole("button", { name: "Send to phone", exact: true }).click();
  await published(6); await check(phone);
  await phone.getByRole("button", { name: "Save to Notes" }).click();
  await phone.getByRole("button", { name: "Save to Notes" }).click();
  await phone.locator("#dock").getByRole("button", { name: "Notes" }).click();
  await expect(phone.locator(".note")).toHaveCount(1);
  await expect(phone.locator(".note")).toContainText("Meeting at the test gate");
  await phone.reload();
  await expect(phone.locator(".note")).toContainText("Meeting at the test gate");

  // Simulate a relay accepting the ciphertext but the phone losing its response.
  await phone.goto("/#phone-link");
  await phone.getByRole("button", { name: "App shortcut" }).click();
  await phone.getByLabel("App on the other screen").selectOption("audio");
  dropAfterPublish = true;
  await phone.getByRole("button", { name: "Send to display", exact: true }).click();
  await expect(phone.locator(".handoff").first()).toContainText("Waiting to send");
  await expect.poll(() => dropAfterPublish).toBe(false);
  await phone.reload(); // The outbox retries with the original application message ID.
  await expect(phone.locator(".handoff").first()).toContainText("Queued");
  await check(display);
  await expect(display.getByRole("button", { name: "Open Audio" })).toHaveCount(1);
  await display.getByRole("button", { name: "Open Audio" }).click();
  await expect(display.getByRole("heading", { name: "Audio", exact: true })).toBeVisible();

  expect(messages.every(m => m.message.startsWith("NX9."))).toBe(true);
  expect(JSON.stringify(messages)).not.toMatch(/station entrance|Meeting at the test gate/);
  expect(JSON.stringify(messages)).not.toContain(invite.split("#pair=")[1]);
  expect(errors).toEqual([]);
  await mobile.close(); await car.close();
});

test("audio plays, seeks, and keeps its place when switching apps", async ({ page }) => {
  await page.goto("/#apps");
  await page.getByRole("button", { name: /^Audio Play/ }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => page.locator("audio").evaluate(a => a.currentTime)).toBeGreaterThan(0.2);
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.getByLabel("Seek in track").fill("6");
  await page.locator("#dock").getByRole("button", { name: "Notes" }).click();
  await expect.poll(() => page.locator("audio").evaluate(a => a.currentTime)).toBeGreaterThan(6);
  await page.goto("#audio");
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.locator("#audio-state")).toHaveText("Paused");
  await page.locator('input[type="file"]').setInputFiles("media/night-signal.mp3");
  await expect(page.locator("#track-title")).toHaveText("night-signal.mp3");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => page.locator("audio").evaluate(a => a.currentTime)).toBeGreaterThan(0.2);
});

test("phone layout fits and an invalid invite cannot replace an existing pairing", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/#phone-link"); await page.getByRole("button", { name: "Show pairing code" }).click();
  await expect(page.locator(".pair-qr")).toBeVisible();
  await page.goto("#pair=bad"); await expect(page.getByText("This pairing link is incomplete")).toBeVisible();
  await page.getByRole("button", { name: "Back to Phone Link" }).click();
  await expect(page.locator(".pair-qr")).toBeVisible();
  const sizes = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  expect(sizes[0]).toBeLessThanOrEqual(sizes[1]);
  await page.getByRole("button", { name: "Forget link" }).click();
  await page.getByRole("button", { name: "Remove pairing" }).click();
  await expect(page.getByRole("button", { name: "Show pairing code" })).toBeVisible();
});

test("saved headlines survive a failed refresh and existing NEXUS 8 notes still open", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("nexus8.notes", JSON.stringify([{ id: "old-note", title: "Earlier parking level", body: "P2", updated: 7 }]));
    localStorage.setItem("nexus9.news.bbc", JSON.stringify({ title: "BBC World", at: Date.now() - 86400000,
      items: [{ title: "Previously saved headline", link: "https://www.bbc.com/news", pubDate: "" }] }));
  });
  await page.route("**/api.rss2json.com/**", route => route.abort());
  await page.goto("/");
  await expect(page.locator("#headlines")).toContainText("Saved");
  await expect(page.locator("#headlines")).toContainText("Previously saved headline");
  await page.locator("#dock").getByRole("button", { name: "Notes" }).click();
  await page.getByRole("button", { name: /Earlier parking level/ }).click();
  await expect(page.locator("#note-body")).toHaveValue("P2");
});
