import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";

test("privacy search shows all PII-tagged files and filters by selection", async ({
  page,
}) => {
  const mock = await installPrivacyMocks(page, [
    { tag: "pii.email.#e11d48", count: 2 },
    { tag: "clip.landscape", count: 4 },
  ]);

  await page.goto("/search?q=synthetic&view=privacy");
  const allPiiSearch = mock.waitForSearchWithTags(["pii"]);
  await expect(
    page.getByText(
      "Showing all files with PII tags. Choose a PII tag in Filters to narrow the results.",
    ),
  ).toBeVisible();
  await allPiiSearch;
  await page.getByRole("button", { name: "Filters" }).click();

  const tagFilter = page.getByLabel("PII tag");
  await expect(tagFilter.locator("option")).toHaveText([
    "Any tag",
    "pii.email.#e11d48 (2)",
  ]);
  await tagFilter.selectOption("pii.email.#e11d48");

  const selectedSearch = mock.waitForSearchWithTags(["pii.email.#e11d48"]);
  await page.getByRole("button", { name: "Apply" }).click();
  await selectedSearch;
});

test("privacy search reports unknown coverage when no PII tags exist", async ({
  page,
}) => {
  const mock = await installPrivacyMocks(page, []);

  await page.goto("/search?q=synthetic&view=privacy");
  await expect(
    page.getByText("No PII tags are available; detection coverage is unknown."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Filters" }).click();
  await expect(page.getByLabel("PII tag").locator("option")).toHaveText([
    "Any tag",
  ]);
  await expect(mock.waitForSearchWithTags([])).resolves.toBeDefined();
});

async function installPrivacyMocks(
  page: Page,
  tags: { tag: string; count: number }[],
) {
  const searchBodies: Record<string, unknown>[] = [];
  const pendingSearches: {
    tags: string[];
    resolve: (body: Record<string, unknown>) => void;
  }[] = [];
  await page.route("**/api/**", (route) =>
    routePrivacyMock(route, tags, searchBodies, pendingSearches),
  );
  return {
    waitForSearchWithTags: (expectedTags: string[]) => {
      const existing = searchBodies.find((body) =>
        hasSelectedTags(body, expectedTags),
      );
      if (existing) return Promise.resolve(existing);
      return new Promise<Record<string, unknown>>((resolve) => {
        pendingSearches.push({ tags: expectedTags, resolve });
      });
    },
  };
}

async function routePrivacyMock(
  route: Route,
  tags: { tag: string; count: number }[],
  searchBodies: Record<string, unknown>[],
  pendingSearches: {
    tags: string[];
    resolve: (body: Record<string, unknown>) => void;
  }[],
) {
  const path = new URL(route.request().url()).pathname;
  if (path === "/api/session") {
    return route.fulfill({
      json: { authenticated: true, csrf_token: "synthetic-csrf" },
    });
  }
  if (path === "/api/capabilities") {
    return route.fulfill({ json: capabilityResponse() });
  }
  if (path === "/api/facets") {
    return route.fulfill({ json: { mime_types: [], tags } });
  }
  if (path === "/api/index/status") {
    return route.fulfill({
      json: { pending_reconciliation: 0, refresh_available: false },
    });
  }
  if (path === "/api/search") {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    searchBodies.push(body);
    const filters = body.filters as { tags?: string[] };
    for (const pending of [...pendingSearches]) {
      if (sameStrings(filters.tags ?? [], pending.tags)) {
        pending.resolve(body);
        pendingSearches.splice(pendingSearches.indexOf(pending), 1);
      }
    }
    return route.fulfill({
      json: {
        items: [],
        next_cursor: null,
        total: 0,
        total_relation: "eq",
        warnings: [],
      },
    });
  }
  return route.fulfill({ status: 404, json: { detail: "unexpected route" } });
}

function hasSelectedTags(body: Record<string, unknown>, expected: string[]) {
  const filters = body.filters as { tags?: string[] } | undefined;
  return sameStrings(filters?.tags ?? [], expected);
}

function sameStrings(left: string[], right: string[]) {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function capabilityResponse() {
  return {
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
  };
}
