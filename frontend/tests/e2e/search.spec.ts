import fs from "node:fs";
import { expect, test } from "@playwright/test";

const appUrl = process.env.SEARCH_ARPA_APP_URL ?? "http://127.0.0.1:18766";
const secretFile = process.env.SEARCH_ARPA_TEST_SECRET_FILE;
const attackerUrl = process.env.SEARCH_ARPA_ATTACKER_URL;
const trashEnabled = process.env.SEARCH_ARPA_E2E_TRASH_ENABLED === "1";

function localOrigin(value: string): boolean {
  const parsed = new URL(value);
  return parsed.protocol === "http:" && parsed.hostname === "127.0.0.1";
}

function readSecret(): string {
  if (!secretFile)
    throw new Error("set SEARCH_ARPA_TEST_SECRET_FILE for E2E login");
  return fs.readFileSync(secretFile, "utf8");
}

test.beforeAll(() => {
  if (!localOrigin(appUrl))
    throw new Error("E2E tests require a loopback app URL");
  if (!secretFile)
    throw new Error("set SEARCH_ARPA_TEST_SECRET_FILE for E2E login");
  if (!fs.existsSync(secretFile))
    throw new Error("the synthetic app secret file does not exist");
});

test("rejects Host, media, CSRF, and Origin attacks over real HTTP", async ({
  page,
}) => {
  const fixtureResponse = await page.request.get(
    `${appUrl}/__synthetic_fixture/security`,
  );
  expect(fixtureResponse.status()).toBe(200);
  expect(await fixtureResponse.json()).toEqual({
    fixture: "search-arpa-synthetic-security",
    synthetic: true,
    index_mappings: 0,
    upstream_transport: "httpx.MockTransport",
    upstream_origin: "http://127.0.0.1:14091",
  });

  const badHost = await page.request.get(`${appUrl}/api/session`, {
    headers: { Host: "attacker.invalid" },
  });
  expect(badHost.status()).toBe(403);
  expect(badHost.headers()["cache-control"]).toBe("no-store");

  const unlistedLoopbackPort = new URL(appUrl);
  unlistedLoopbackPort.port = String(Number(unlistedLoopbackPort.port) + 1);
  const badPort = await page.request.get(`${appUrl}/api/session`, {
    headers: { Host: unlistedLoopbackPort.host },
  });
  expect(badPort.status()).toBe(403);

  const unauthenticatedMedia = await page.request.get(
    `${appUrl}/api/files/not-a-reference/preview`,
  );
  expect(unauthenticatedMedia.status()).toBe(401);

  await page.goto(appUrl);
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Search local files").waitFor();

  const sessionResponse = await page.request.get(`${appUrl}/api/session`);
  const session = (await sessionResponse.json()) as {
    csrf_token: string | null;
  };
  expect(typeof session.csrf_token).toBe("string");

  const spoofedForwardedHost = await page.request.get(`${appUrl}/api/session`, {
    headers: {
      "X-Forwarded-Host": "attacker.invalid",
      "X-Forwarded-Proto": "https",
      Forwarded: 'host="attacker.invalid";proto=https',
    },
  });
  expect(spoofedForwardedHost.status()).toBe(200);
  expect(spoofedForwardedHost.headers()["access-control-allow-origin"]).toBe(
    undefined,
  );
  expect((await spoofedForwardedHost.json()).authenticated).toBe(true);

  const missingCsrf = await page.request.post(`${appUrl}/api/search`, {
    data: { query: "synthetic" },
    headers: { Origin: appUrl },
  });
  expect(missingCsrf.status()).toBe(403);

  const wrongOrigin = await page.request.post(`${appUrl}/api/search`, {
    data: { query: "synthetic" },
    headers: {
      Origin: "http://attacker.invalid",
      "X-CSRF-Token": session.csrf_token ?? "",
    },
  });
  expect(wrongOrigin.status()).toBe(403);

  const preflight = await page.request.fetch(`${appUrl}/api/logout`, {
    method: "OPTIONS",
    headers: {
      Origin: "http://127.0.0.1:18768",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type,x-csrf-token",
    },
  });
  expect(preflight.status()).toBe(405);
  expect(preflight.headers()["access-control-allow-origin"]).toBe(undefined);

  expect(attackerUrl).toBeTruthy();
  expect(new URL(attackerUrl ?? appUrl).origin).not.toBe(appUrl);
  const attackerFixture = await page.request.get(
    `${attackerUrl}/__synthetic_attacker_fixture`,
  );
  expect(attackerFixture.status()).toBe(200);
  expect(await attackerFixture.text()).toBe("search-arpa-synthetic-attacker");
  await page.goto(attackerUrl ?? appUrl);
  await expect(page.getByText("search-arpa-synthetic-attacker")).toBeVisible();
  await page.getByRole("button", { name: "Send cross-origin logout" }).click();
  await expect(page.locator("body")).toContainText(
    "request origin is not allowed",
  );

  await page.goto(attackerUrl ?? appUrl);
  const crossOriginFetch = await page.evaluate(async (target) => {
    try {
      await fetch(`${target}/api/logout`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      return "request unexpectedly succeeded";
    } catch {
      return "blocked by browser CORS policy";
    }
  }, appUrl);
  expect(crossOriginFetch).toBe("blocked by browser CORS policy");

  const sessionAfterAttack = await page.request.get(`${appUrl}/api/session`);
  expect(sessionAfterAttack.status()).toBe(200);
  expect((await sessionAfterAttack.json()).authenticated).toBe(true);
});

test("searches the synthetic text fixture with keyboard input", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  const search = page.getByLabel("Search local files");
  await search.waitFor();
  await search.fill("coast");
  await search.press("Enter");
  await expect(
    page.getByRole("button", { name: "coast-notes.txt" }),
  ).toBeVisible();
  await expect(
    page.getByText(/hidden beach photo described in words/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByLabel("Index").selectOption({ label: "synthetic-main" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(
    page.getByRole("button", { name: "coast-notes.txt" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("does not search or reveal the corpus for empty queries", async ({
  page,
}) => {
  const searchRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/search") {
      searchRequests.push(request.postData() ?? "");
    }
  });

  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  const search = page.getByLabel("Search local files");
  await search.waitFor();
  await expect(page.locator(".result-row, .image-tile")).toHaveCount(0);

  const sessionResponse = await page.request.get(`${appUrl}/api/session`);
  const session = (await sessionResponse.json()) as {
    csrf_token: string;
  };
  const emptyRequest = await page.request.post(`${appUrl}/api/search`, {
    data: { query: "" },
    headers: {
      Origin: appUrl,
      "X-CSRF-Token": session.csrf_token,
    },
  });
  expect(emptyRequest.status()).toBe(422);

  await search.fill("   ");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".result-row, .image-tile")).toHaveCount(0);
  expect(searchRequests).toEqual([]);

  await page.goto("/search?q=");
  await expect(search).toHaveValue("");
  await expect(page.locator(".result-row, .image-tile")).toHaveCount(0);
  expect(searchRequests).toEqual([]);
});

test("restores real sist2 query and index-filter results with browser history", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  const search = page.getByLabel("Search local files");
  await search.waitFor();
  await search.fill("coast");
  await search.press("Enter");
  await expect(
    page.getByRole("button", { name: "coast-notes.txt" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("Index").selectOption({ label: "synthetic-main" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/index_id=\d+/);
  const indexId = new URL(page.url()).searchParams.get("index_id");
  expect(indexId).not.toBeNull();

  await search.fill("alpine");
  await search.press("Enter");
  await expect(
    page.getByRole("button", { name: "mountain-notes.txt" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/q=alpine/);

  await page.goBack();
  await expect(page).toHaveURL(/q=coast/);
  await expect(page).toHaveURL(/index_id=\d+/);
  await expect(search).toHaveValue("coast");
  await expect(
    page.getByRole("button", { name: "coast-notes.txt" }),
  ).toBeVisible();
  await expect(
    page.getByText("mountain-notes.txt", { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Index")).toHaveValue(indexId ?? "");
  await page.getByRole("button", { name: "Filters", exact: true }).click();

  await page.goForward();
  await expect(page).toHaveURL(/q=alpine/);
  await expect(page).toHaveURL(/index_id=\d+/);
  await expect(search).toHaveValue("alpine");
  await expect(
    page.getByRole("button", { name: "mountain-notes.txt" }),
  ).toBeVisible();
  await expect(page.getByText("coast-notes.txt", { exact: true })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await expect(page.getByLabel("Index")).toHaveValue(indexId ?? "");
});

test("shows a generated image in the gallery", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  const search = page.getByLabel("Search local files");
  await search.waitFor();
  await search.fill("synthetic");
  await page.getByRole("button", { name: "Images", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Preview synthetic-image.jpg" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Text", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Visual unavailable" }),
  ).toBeDisabled();
  await expect(
    page.getByText(
      "Visual search stays disabled until a compatible local encoder, tokenizer, and indexed vectors are verified.",
    ),
  ).toBeVisible();
  await expect(page.locator(".image-button img").first()).toHaveAttribute(
    "src",
    /\/api\/files\//,
  );
});

test("renders hostile real sist2 names, snippets, and previews as inert text", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  const search = page.getByLabel("Search local files");
  await search.waitFor();
  await search.fill("a09syntheticunique731");
  await search.press("Enter");

  const result = page.locator(".result-title");
  await expect(result).toContainText(
    '<img src=x onerror="window.__searchArpaXss=1">.txt',
  );
  await expect(page.locator(".snippet")).toContainText(
    "window.__searchArpaXss 2 /script",
  );
  expect(
    await page.evaluate(() => Reflect.get(window, "__searchArpaXss") ?? null),
  ).toBeNull();
  expect(
    await page.locator('img[src="x"], svg[onload], script:not([src])').count(),
  ).toBe(0);

  await result.click();
  const preview = page.getByRole("dialog");
  await expect(preview.locator("pre")).toContainText(
    "<script>window.__searchArpaXss=2</script>",
  );
  expect(
    await page.evaluate(() => Reflect.get(window, "__searchArpaXss") ?? null),
  ).toBeNull();
  expect(
    await page.locator('img[src="x"], svg[onload], script:not([src])').count(),
  ).toBe(0);
  expect(errors).toEqual([]);
});

test("refuses real HTML and SVG inline previews while allowing attachment downloads", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  const search = page.getByLabel("Search local files");
  await search.waitFor();

  const cases = [
    {
      token: "a09htmlunique731",
      name: "a09htmlunique731.html",
      payload:
        "<!doctype html><script>window.__searchArpaHtml=1</script><p>synthetic html fixture</p>",
    },
    {
      token: "a09svgunique731",
      name: "a09svgunique731.svg",
      payload:
        '<svg xmlns="http://www.w3.org/2000/svg" onload="window.__searchArpaSvg=1"><text>synthetic svg fixture</text></svg>',
    },
  ];

  for (const fixture of cases) {
    await search.fill(fixture.token);
    await search.press("Enter");
    const row = page.locator(".result-row").filter({ hasText: fixture.name });
    await expect(row.locator(".result-title")).toHaveText(fixture.name);
    await row.locator(".result-title").click();
    await expect(page.getByRole("alert")).toContainText(
      "use download for this file type",
    );
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(
      await page.evaluate(() => ({
        html: Reflect.get(window, "__searchArpaHtml") ?? null,
        svg: Reflect.get(window, "__searchArpaSvg") ?? null,
      })),
    ).toEqual({ html: null, svg: null });
    expect(await page.locator("script:not([src]), svg[onload]").count()).toBe(
      0,
    );

    const downloadEvent = page.waitForEvent("download");
    await row.getByRole("link", { name: "Download" }).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe(fixture.name);
    const path = await download.path();
    expect(path).not.toBeNull();
    expect(fs.readFileSync(path ?? "", "utf8")).toBe(fixture.payload);
  }

  expect(errors).toEqual([]);
});

test("offers read-only reconciliation while Trash stays disabled", async ({
  page,
}) => {
  test.skip(
    trashEnabled,
    "this case verifies the normal non-mutating app configuration",
  );
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Status" }).click();
  await expect(
    page.getByRole("button", { name: "Reconcile stale results" }),
  ).toBeVisible();
  await expect(page.getByText("Trash is disabled.")).toBeVisible();
});

test("shows and runs the fixed operator refresh workflow", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Status" }).click();
  const refresh = page.getByRole("button", { name: "Run configured refresh" });
  await expect(refresh).toBeVisible();
  if (!trashEnabled) {
    await expect(page.getByText("Trash is disabled.")).toBeVisible();
  }
  await refresh.click();
  await expect(page.getByRole("status")).toContainText(
    "Configured refresh completed.",
  );
});

test("shift-selects the eligible range on the current page", async ({
  page,
}) => {
  test.skip(
    !trashEnabled,
    "requires the disposable synthetic Trash fixture configuration",
  );
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  const search = page.getByLabel("Search local files");
  await search.waitFor();
  await search.fill("synthetic");
  await search.press("Enter");

  const checkboxes = page.locator(
    'input[type="checkbox"][aria-label^="Select "]',
  );
  await expect(checkboxes).toHaveCount(10);
  await checkboxes.first().click();
  await checkboxes.last().click({ modifiers: ["Shift"] });
  for (let index = 0; index < 10; index += 1) {
    await expect(checkboxes.nth(index)).toBeChecked();
  }
  await expect(page.getByLabel("Selected files")).toContainText("10 selected");
});

test("clears selection on real sort, filter, view, and query changes", async ({
  page,
}) => {
  test.skip(
    !trashEnabled,
    "requires the isolated synthetic fixture's selection capability override",
  );
  const commitRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/trash/commit") {
      commitRequests.push(request.url());
    }
  });
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  const search = page.getByLabel("Search local files");
  await search.waitFor();
  await search.fill("synthetic");
  await search.press("Enter");

  const firstCheckbox = page
    .locator('input[type="checkbox"][aria-label^="Select "]')
    .first();
  const checkboxes = page.locator(
    'input[type="checkbox"][aria-label^="Select "]',
  );
  await expect(checkboxes).toHaveCount(10);
  await expect(firstCheckbox).toBeVisible();
  await firstCheckbox.check();
  await expect(page.getByLabel("Selected files")).toContainText("1 selected");

  await page
    .getByRole("button", { name: "Select eligible files on this page" })
    .click();
  await expect(page.getByLabel("Selected files")).toContainText("10 selected");
  for (let index = 0; index < 10; index += 1) {
    await expect(checkboxes.nth(index)).toBeChecked();
  }
  await page.getByRole("button", { name: "Deselect all" }).click();
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  for (let index = 0; index < 10; index += 1) {
    await expect(checkboxes.nth(index)).not.toBeChecked();
  }

  await firstCheckbox.check();
  await checkboxes.last().click({ modifiers: ["Shift"] });
  for (let index = 0; index < 10; index += 1) {
    await expect(checkboxes.nth(index)).toBeChecked();
  }

  await page.getByLabel("Sort results").selectOption("name");
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await firstCheckbox.check();

  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByLabel("Index").selectOption({ label: "synthetic-main" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await firstCheckbox.check();

  await page.getByRole("button", { name: "Images", exact: true }).click();
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(firstCheckbox).toBeVisible();
  await firstCheckbox.check();
  await expect(page.getByLabel("Selected files")).toContainText("1 selected");
  await search.fill("coast");
  await search.press("Enter");
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  expect(commitRequests).toEqual([]);
});

test("selects and clears the page, then cancels Trash review", async ({
  page,
}) => {
  test.skip(
    !trashEnabled,
    "requires the disposable synthetic Trash fixture configuration",
  );
  const commitRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/trash/commit") {
      commitRequests.push(request.url());
    }
  });
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  const search = page.getByLabel("Search local files");
  await search.waitFor();
  await search.fill("synthetic");
  await search.press("Enter");

  const checkboxes = page.locator(
    'input[type="checkbox"][aria-label^="Select "]',
  );
  await expect(checkboxes).toHaveCount(10);
  await page
    .getByRole("button", { name: "Select eligible files on this page" })
    .click();
  await expect(page.getByLabel("Selected files")).toContainText("10 selected");

  await page.getByRole("button", { name: "Deselect all" }).click();
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  for (let index = 0; index < 10; index += 1) {
    await expect(checkboxes.nth(index)).not.toBeChecked();
  }

  await page
    .getByRole("button", { name: "Select eligible files on this page" })
    .click();
  await page.getByRole("button", { name: "Send to Trash" }).click();
  const review = page.getByRole("dialog", {
    name: "Review files to send to Trash",
  });
  await expect(review.getByText("10 eligible")).toBeVisible();
  await review.getByRole("button", { name: "Close" }).click();
  await expect(review).toHaveCount(0);
  await expect(page.getByLabel("Selected files")).toContainText("10 selected");
  expect(commitRequests).toEqual([]);
});

test("reviews and confirms Trash for one synthetic fixture file", async ({
  page,
}) => {
  test.skip(
    !trashEnabled,
    "requires explicit opt-in and a disposable synthetic Trash fixture",
  );
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill(readSecret());
  await page.getByRole("button", { name: "Sign in" }).click();
  const search = page.getByLabel("Search local files");
  await search.waitFor();
  await search.fill("913");
  await search.press("Enter");
  const result = page.getByRole("button", {
    name: "trash-target-fixture-913.txt",
  });
  await expect(result).toBeVisible();
  await page.getByLabel("Select trash-target-fixture-913.txt").check();
  await page.getByRole("button", { name: "Send to Trash" }).click();

  const review = page.getByRole("dialog", {
    name: "Review files to send to Trash",
  });
  await expect(review.getByText("1 eligible")).toBeVisible();
  await expect(
    review.getByText("trash-target-fixture-913.txt", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/trash-review.png",
    fullPage: true,
  });
  await review.getByRole("button", { name: "Confirm send 1 to Trash" }).click();
  await expect(review.getByText("Status: completed")).toBeVisible({
    timeout: 10_000,
  });
  await expect(review.getByText("trashed", { exact: true })).toBeVisible();
  await expect(result).toHaveCount(0);
  await expect(page.getByText(/1 file sent to system Trash/)).toBeVisible();
});
