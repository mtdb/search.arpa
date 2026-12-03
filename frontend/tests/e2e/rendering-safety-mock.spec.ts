import { expect, test } from "@playwright/test";

test("renders hostile result metadata and preview content as text", async ({
  page,
}) => {
  const hostileName = '<img src=x onerror="window.__xss=1">.txt';
  const hostilePath = '<svg onload="window.__xss=2">/synthetic';
  const hostileContent = "<script>window.__xss=3</script>";
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/session") {
      await route.fulfill({
        json: { authenticated: true, csrf_token: "synthetic-csrf" },
      });
    } else if (path === "/api/capabilities") {
      await route.fulfill({
        json: {
          upstream_reachable: true,
          compatible: true,
          version: "4.1.2",
          backend: "sqlite",
          indices: [{ id: 1, name: "synthetic" }],
          models: [],
          features: {
            lexical_search: true,
            thumbnail_preview: true,
            text_preview: true,
            visual_search: false,
            trash: false,
            reconcile: false,
            refresh: false,
            reason: null,
          },
        },
      });
    } else if (path === "/api/facets") {
      await route.fulfill({ json: { mime_types: [], tags: [] } });
    } else if (path === "/api/index/status") {
      await route.fulfill({
        json: { pending_reconciliation: 0, refresh_available: false },
      });
    } else if (path === "/api/search") {
      await route.fulfill({
        json: {
          items: [
            {
              ref: "synthetic:hostile",
              index_id: "1",
              name: hostileName,
              display_path: { path: hostilePath },
              mime_type: "text/plain",
              size_bytes: 40,
              modified_at: null,
              snippet: [
                { id: "hostile", text: hostileContent, match: "false" },
              ],
              tags: ["<script>window.__xss=4</script>"],
              thumbnail_available: true,
              archive_member: false,
              thumbnail_url: "/api/files/synthetic:hostile/thumbnail",
              actions: { preview: true, download: true, trash: false },
            },
          ],
          next_cursor: null,
          total: 1,
          total_relation: "eq",
          warnings: [],
        },
      });
    } else if (path.endsWith("/preview")) {
      await route.fulfill({
        json: { kind: "text", content: hostileContent },
      });
    } else {
      await route.fulfill({
        status: 404,
        json: { detail: "unexpected route" },
      });
    }
  });

  await page.goto("/search?q=synthetic");
  await expect(page.locator(".result-title")).toContainText(hostileName);
  await page.locator(".result-title").hover();
  const previewTooltip = page.getByRole("tooltip");
  await expect(previewTooltip).toBeVisible({ timeout: 1500 });
  await expect(previewTooltip.locator("img")).toHaveAttribute(
    "src",
    "/api/files/synthetic:hostile/thumbnail",
  );
  await page.mouse.move(0, 0);
  await expect(previewTooltip).toHaveCount(0);
  await expect(page.locator(".metadata")).not.toContainText("[object Object]");
  await expect(page.locator(".snippet")).toContainText(hostileContent);
  await expect(page.locator(".tags")).toContainText(
    "<script>window.__xss=4</script>",
  );
  expect(
    await page
      .locator(".result-row img, .result-row svg, .result-row script")
      .count(),
  ).toBe(0);
  expect(
    await page.evaluate(() => (window as Window & { __xss?: number }).__xss),
  ).toBeUndefined();

  const resultTitle = page.locator(".result-title");
  await resultTitle.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(hostileContent);
  expect(
    await page
      .locator(
        ".preview-dialog img, .preview-dialog svg, .preview-dialog script",
      )
      .count(),
  ).toBe(0);
  expect(
    await page.evaluate(() => (window as Window & { __xss?: number }).__xss),
  ).toBeUndefined();

  const close = page.getByRole("button", { name: "Close preview" });
  const download = dialog.getByRole("link", { name: "Download" });
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(download).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(download).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(resultTitle).toBeFocused();
});
