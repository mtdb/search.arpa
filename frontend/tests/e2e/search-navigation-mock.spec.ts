import { expect, test } from "@playwright/test";

test("settings persist and migrate the saved navigation preference", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("search-navigation", "infinite");
  });
  await installDelayedSearch(page);
  await signIn(page);

  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await expect(page.getByLabel("Navigation")).toHaveValue("load-more");
  await expect(
    page.getByLabel("Show file selection and Trash controls"),
  ).toBeDisabled();
  await expect(
    page.getByLabel("Show file selection and Trash controls"),
  ).not.toBeChecked();
  await expect(
    page.getByText("Trash is disabled in the server configuration."),
  ).toBeVisible();
  await page.getByLabel("Results per page").selectOption("50");
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem("search-preferences") ?? "{}"),
      ),
    )
    .toMatchObject({
      navigationMode: "load-more",
      pageSize: 50,
      showTrashControls: true,
    });

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Settings" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Settings" })).toBeFocused();
  await page.reload();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByLabel("Navigation")).toHaveValue("load-more");
  await expect(page.getByLabel("Results per page")).toHaveValue("50");
  await page.getByRole("button", { name: "Close settings" }).click();
  await page.getByLabel("Search local files").fill("synthetic");
  await page.getByLabel("Search local files").press("Enter");
  await expect(
    page.getByRole("button", { name: "synthetic-result.txt" }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as Window & { __searchPageSizes?: number[] })
            .__searchPageSizes,
      ),
    )
    .toContain(50);
});

test("hiding file selection clears and hides all Trash controls", async ({
  page,
}) => {
  await installDelayedSearch(page, [], true, false, [], true);
  await signIn(page);
  await page.getByLabel("Search local files").fill("synthetic");
  await page.getByLabel("Search local files").press("Enter");
  await page
    .getByRole("checkbox", { name: "Select synthetic-result.txt" })
    .check();
  await expect(
    page.getByRole("button", { name: "Send to Trash" }),
  ).toBeVisible();
  await expect(page.getByText(/1 selected ·/)).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Show file selection and Trash controls").uncheck();
  await expect(
    page.getByRole("checkbox", { name: "Select synthetic-result.txt" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send to Trash" })).toHaveCount(
    0,
  );
  await expect(page.getByText(/1 selected ·/)).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem("search-preferences") ?? "{}"),
      ),
    )
    .toMatchObject({ showTrashControls: false });

  await page.getByLabel("Show file selection and Trash controls").check();
  await expect(
    page.getByRole("checkbox", { name: "Select synthetic-result.txt" }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Select synthetic-result.txt" }),
  ).not.toBeChecked();
});

test("late search responses cannot replace the latest query", async ({
  page,
}) => {
  await installDelayedSearch(page);
  await signIn(page);
  const search = page.getByLabel("Search local files");
  await search.fill("first");
  await search.press("Enter");
  await expect(page).toHaveURL(/q=first/);
  await search.fill("second");
  await search.press("Enter");

  await expect(
    page.getByRole("button", { name: "second-result.txt" }),
  ).toBeVisible();
  await expect(page.getByText("first-result.txt", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.waitForTimeout(700);
  await expect(
    page.getByRole("button", { name: "second-result.txt" }),
  ).toBeVisible();
  await expect(page.getByText("first-result.txt", { exact: true })).toHaveCount(
    0,
  );
});

test("browser back and forward restore the query and results", async ({
  page,
}) => {
  await installDelayedSearch(page);
  await signIn(page);
  const search = page.getByLabel("Search local files");
  await search.fill("first");
  await search.press("Enter");
  await expect(
    page.getByRole("button", { name: "first-result.txt" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("Index").selectOption({ label: "synthetic" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/index_id=1/);

  await search.fill("second");
  await search.press("Enter");
  await expect(
    page.getByRole("button", { name: "second-result.txt" }),
  ).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/q=first/);
  await expect(search).toHaveValue("first");
  await expect(page.getByLabel("Index")).toHaveValue("1");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "first-result.txt" }),
  ).toBeVisible();

  await page.goForward();
  await expect(page).toHaveURL(/q=second/);
  await expect(search).toHaveValue("second");
  await expect(
    page.getByRole("button", { name: "second-result.txt" }),
  ).toBeVisible();
});

test("switching search tabs preserves selected filters", async ({ page }) => {
  await installDelayedSearch(page);
  await signIn(page);
  await page.getByLabel("Search local files").fill("first");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("Index").selectOption({ label: "synthetic" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/index_id=1/);

  await page.getByRole("button", { name: "Images", exact: true }).click();
  await expect(page).toHaveURL(/view=images.*index_id=1/);
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await expect(page.getByLabel("Index")).toHaveValue("1");
});

test("a PDF filter in Images produces no results", async ({ page }) => {
  await installDelayedSearch(page, [], true, false, [
    { mime_type: "application/pdf", count: 2 },
    { mime_type: "image/jpeg", count: 1 },
  ]);
  await signIn(page);
  await page.getByLabel("Search local files").fill("synthetic");
  await page.getByRole("button", { name: "Images", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "synthetic-result.txt" }),
  ).toBeVisible();

  const searchRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/search") {
      searchRequests.push(request.url());
    }
  });
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("Search file types").fill("pdf");
  await page.getByLabel("application/pdf").check();
  await page.getByRole("button", { name: "Apply" }).click();

  await expect(
    page.getByRole("button", { name: "synthetic-result.txt" }),
  ).toHaveCount(0);
  await expect(page.getByText("0 results", { exact: true })).toBeVisible();
  expect(searchRequests).toEqual([]);
});

test("discloses registered model metadata while keeping Visual unavailable", async ({
  page,
}) => {
  await installDelayedSearch(page, [
    {
      id: 7,
      name: "Synthetic CLIP",
      text_encoder_registered: true,
      size: 512,
    },
  ]);
  await signIn(page);
  await page.getByRole("button", { name: "Status" }).click();

  await expect(
    page.getByText(
      "Registered models: Synthetic CLIP. Local inference assets are not configured.",
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Visual search needs a registered 512-value CLIP model and local encoder/tokenizer files. Trash is disabled.",
    ),
  ).toBeVisible();

  await page.getByRole("button", { name: "Status" }).click();
  const search = page.getByLabel("Search local files");
  await search.fill("synthetic");
  await page.getByRole("button", { name: "Images", exact: true }).click();
  await expect(page).toHaveURL(/view=images/);
  await expect(page.getByRole("button", { name: "Visual" })).toBeDisabled();
  await expect(
    page.getByText(
      "Visual search needs a registered CLIP model and configured local encoder and tokenizer.",
    ),
  ).toBeVisible();
});

test("switching to Visual immediately starts a search", async ({ page }) => {
  await installDelayedSearch(
    page,
    [{ id: 1, name: "CLIP", text_encoder_registered: true, size: 512 }],
    true,
    true,
  );
  await signIn(page);
  await page.getByLabel("Search local files").fill("playa");
  await page.getByRole("button", { name: "Images", exact: true }).click();
  await expect(page).toHaveURL(/view=images/);

  const modelRequest = page.waitForRequest(
    (request) => new URL(request.url()).pathname === "/api/clip/model",
  );
  await page.getByRole("button", { name: "Visual" }).click();
  await modelRequest;
  await expect(page).toHaveURL(/mode=visual/);
});

test("shows the compatibility reason without sending an unsupported search", async ({
  page,
}) => {
  await installDelayedSearch(page, [], false);
  const searchRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/search") {
      searchRequests.push(request.url());
    }
  });
  await signIn(page);
  await page.getByRole("button", { name: "Status" }).click();
  await expect(
    page.getByText(
      "only the tested sist2 version 4.1.2 with SQLite is enabled",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Status" }).click();

  const search = page.getByLabel("Search local files");
  await search.fill("synthetic");
  await search.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(
    "only the tested sist2 version 4.1.2 with SQLite is enabled",
  );
  expect(searchRequests).toEqual([]);
});

test("shows capability discovery error without issuing search", async ({
  page,
}) => {
  const searchRequests: string[] = [];
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/session") {
      return route.fulfill({
        json: { authenticated: true, csrf_token: "synthetic-csrf" },
      });
    }
    if (path === "/api/capabilities") {
      return route.fulfill({
        status: 502,
        json: { detail: "synthetic sist2 connection failure" },
      });
    }
    if (path === "/api/facets") {
      return route.fulfill({ json: { mime_types: [], tags: [] } });
    }
    if (path === "/api/index/status") {
      return route.fulfill({
        json: { pending_reconciliation: 0, refresh_available: false },
      });
    }
    if (path === "/api/search") searchRequests.push(path);
    return route.fulfill({ status: 404, json: { detail: "unexpected route" } });
  });

  await page.goto("/search?q=synthetic");
  await expect(page.getByRole("alert")).toHaveText(
    "synthetic sist2 connection failure",
  );
  expect(searchRequests).toEqual([]);
});

test("keeps search controls within a 375px viewport", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await installDelayedSearch(page);
  await signIn(page);
  const search = page.getByLabel("Search local files");
  await search.fill("coast");
  await search.press("Enter");
  await expect(
    page.getByRole("button", { name: "coast-result.txt" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Images", exact: true }).click();
  await expect(page).toHaveURL(/view=images/);
  await expect(
    page.getByText(
      "Visual search needs a registered CLIP model and configured local encoder and tokenizer.",
    ),
  ).toBeVisible();

  const dimensions = await page.evaluate(() => ({
    viewportWidth: document.documentElement.clientWidth,
    contentWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.contentWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await expect(page.getByLabel("Index")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("narrow-search.png"),
    fullPage: true,
  });
});

test("keeps visible search text at WCAG AA contrast on white", async ({
  page,
}) => {
  await installDelayedSearch(page);
  await signIn(page);
  const search = page.getByLabel("Search local files");
  await search.fill("coast");
  await search.press("Enter");
  await expect(
    page.getByRole("button", { name: "coast-result.txt" }),
  ).toBeVisible();

  const textColors = await page.evaluate(() => {
    const selectors = [".result-title", ".metadata", "footer"];
    return selectors.map((selector) => {
      const element = document.querySelector(selector);
      if (!element) throw new Error(`missing rendered element: ${selector}`);
      const [red, green, blue] =
        getComputedStyle(element)
          .color.match(/\d+/g)
          ?.slice(0, 3)
          .map(Number) ?? [];
      const channels = [red, green, blue].map((channel) => {
        const value = channel / 255;
        return value <= 0.04045
          ? value / 12.92
          : ((value + 0.055) / 1.055) ** 2.4;
      });
      const luminance =
        0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
      return {
        selector,
        contrast: 1.05 / (luminance + 0.05),
      };
    });
  });
  for (const textColor of textColors) {
    expect(
      textColor.contrast,
      `${textColor.selector} contrast`,
    ).toBeGreaterThanOrEqual(4.5);
  }
});

test("large files browses by threshold and restores its URL", async ({
  page,
}) => {
  await installDelayedSearch(page);
  await signIn(page);
  await page.getByRole("button", { name: "Large Files" }).click();
  await expect(page).toHaveURL(/view=large-files/);
  await expect(page.getByRole("button", { name: "+100 MB" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "+500 MB" }).click();
  await expect(page).toHaveURL(/size_min=500000000/);
  await expect(page.getByRole("button", { name: "+500 MB" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.reload();
  await expect(page.getByRole("button", { name: "+500 MB" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("leaving large files resets the sort for other views", async ({
  page,
}) => {
  await installDelayedSearch(page);
  await signIn(page);
  await page.getByRole("button", { name: "Large Files" }).click();
  await expect(page).toHaveURL(/sort=size/);
  await page.getByRole("button", { name: "Documents" }).click();
  await expect(page).toHaveURL(/view=documents/);
  await expect(page).not.toHaveURL(/sort=size/);
  await page.getByLabel("Search local files").fill("report");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByLabel("Sort results")).toHaveValue("relevance");
  await page.getByRole("button", { name: "Large Files" }).click();
  await expect(page.getByLabel("Sort results")).toHaveValue("size");
  await page.getByRole("button", { name: "Images", exact: true }).click();
  await expect(page).not.toHaveURL(/sort=size/);
  await expect(page.getByLabel("Sort results")).toHaveValue("relevance");
});

async function installDelayedSearch(
  page: import("@playwright/test").Page,
  models: {
    id: number;
    name: string;
    text_encoder_registered: boolean;
    size: number | null;
  }[] = [],
  lexicalSearch = true,
  visualSearch = false,
  mimeTypes: { mime_type: string; count: number }[] = [],
  trashAvailable = false,
) {
  await page.addInitScript((isTrashAvailable) => {
    Object.defineProperty(window, "__searchPageSizes", {
      value: [] as number[],
    });
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = new URL(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input
            : input.url,
        window.location.href,
      );
      if (url.pathname !== "/api/search") return nativeFetch(input, init);

      const payload = JSON.parse(String(init?.body ?? "{}")) as {
        query?: string;
        page_size?: number;
      };
      const searchPageSizes = (
        window as Window & {
          __searchPageSizes?: number[];
        }
      ).__searchPageSizes;
      searchPageSizes?.push(payload.page_size ?? -1);
      await new Promise((resolve) =>
        window.setTimeout(resolve, payload.query === "first" ? 500 : 20),
      );
      const query = payload.query ?? "";
      return new Response(
        JSON.stringify({
          items: [
            {
              ref: `synthetic:${query}`,
              index_id: "1",
              name: `${query}-result.txt`,
              display_path: `${query}-result.txt`,
              mime_type: "text/plain",
              size_bytes: 12,
              modified_at: null,
              snippet: null,
              tags: [],
              thumbnail_available: false,
              archive_member: false,
              thumbnail_url: null,
              actions: {
                preview: true,
                download: true,
                trash: isTrashAvailable,
              },
            },
          ],
          next_cursor: null,
          total: 1,
          total_relation: "eq",
          warnings: [],
        }),
        {
          headers: { "Content-Type": "application/json" },
        },
      );
    };
  }, trashAvailable);

  let authenticated = false;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/session") {
      return route.fulfill({
        json: {
          authenticated,
          csrf_token: authenticated ? "synthetic-csrf" : null,
        },
      });
    }
    if (path === "/api/login") {
      authenticated = true;
      return route.fulfill({ json: { authenticated: true } });
    }
    if (path === "/api/capabilities") {
      return route.fulfill({
        json: {
          upstream_reachable: true,
          compatible: lexicalSearch,
          version: "4.1.2",
          backend: "sqlite",
          indices: [{ id: 1, name: "synthetic" }],
          models,
          features: {
            lexical_search: lexicalSearch,
            thumbnail_preview: true,
            text_preview: true,
            visual_search: visualSearch,
            trash: trashAvailable,
            reconcile: false,
            refresh: false,
            reason: lexicalSearch
              ? null
              : "only the tested sist2 version 4.1.2 with SQLite is enabled",
          },
        },
      });
    }
    if (path === "/api/facets") {
      return route.fulfill({ json: { mime_types: mimeTypes, tags: [] } });
    }
    if (path === "/api/index/status") {
      return route.fulfill({
        json: { pending_reconciliation: 0, refresh_available: false },
      });
    }
    return route.fulfill({ status: 404, json: { detail: "unexpected route" } });
  });
}

async function signIn(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill("synthetic-only");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Search local files").waitFor();
}
