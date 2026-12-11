import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";

const refs = ["synthetic:1", "synthetic:2", "synthetic:3"];

test("mocked selection clears and cancelling review never commits Trash", async ({
  page,
}) => {
  const mock = await installSelectionMocks(page);
  await signInAndSearch(page);
  await verifySelectAndClear(page);
  await reviewAndCancel(page);
  expect(mock.commits()).toBe(0);
});

test("shows a disabled selection checkbox for files that cannot be trashed", async ({
  page,
}) => {
  await installSelectionMocks(page, refs[1]);
  await signInAndSearch(page);

  const checkboxes = selectableFiles(page);
  await expect(checkboxes).toHaveCount(3);
  await expect(checkboxes.nth(0)).toBeEnabled();
  await expect(checkboxes.nth(1)).toBeDisabled();
  await expect(checkboxes.nth(2)).toBeEnabled();
  await expect(checkboxes.nth(1)).toHaveAttribute(
    "title",
    "Can't move to Trash: a parent folder is writable by group or other users.",
  );
  await expect(checkboxes.nth(0)).not.toHaveAttribute("title");

  await page
    .getByRole("button", { name: "Select eligible files on this page" })
    .click();
  await expect(checkboxes.nth(0)).toBeChecked();
  await expect(checkboxes.nth(1)).not.toBeChecked();
  await expect(checkboxes.nth(2)).toBeChecked();
  await expect(page.getByLabel("Selected files")).toContainText("2 selected");
});

test("filter changes and browser history clear transient selection", async ({
  page,
}) => {
  const mock = await installSelectionMocks(page);
  await signInAndSearch(page);

  const checkboxes = selectableFiles(page);
  const selectPage = page.getByRole("button", {
    name: "Select eligible files on this page",
  });

  await selectPage.click();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByLabel("Index").selectOption("2");
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/index_id=2/);

  await selectPage.click();
  await page.getByLabel("File type").selectOption("application/pdf");
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/mime_type=application%2Fpdf/);

  await selectPage.click();
  await page.getByLabel("Tag").selectOption("synthetic.tag");
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/tag=synthetic.tag/);

  await selectPage.click();
  await page.getByLabel("Relative path").fill("nested");
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/path=nested/);
  await expect.poll(() => mock.filters().at(-1)?.paths).toEqual(["nested"]);

  await selectPage.click();
  await page.getByLabel("Minimum size in bytes").fill("64");
  await page.getByLabel("Maximum size in bytes").fill("128");
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/size_min=64/);
  await expect(page).toHaveURL(/size_max=128/);
  await expect
    .poll(() => mock.filters().at(-1))
    .toMatchObject({ size_min: 64, size_max: 128 });

  await selectPage.click();
  await page.getByLabel("Modified date from").fill("2025-01-01");
  await page.getByLabel("Modified date through").fill("2025-03-01");
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/date_min=2025-01-01/);
  await expect(page).toHaveURL(/date_max=2025-03-01/);
  await expect
    .poll(() => mock.filters().at(-1))
    .toMatchObject({ date_min: 1_735_689_600, date_max: 1_740_873_599 });

  await selectPage.click();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await expect(page.getByLabel("Relative path")).toHaveValue("");
  await expect(page.getByLabel("Minimum size in bytes")).toHaveValue("");
  await expect(page.getByLabel("Modified date from")).toHaveValue("");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).not.toHaveURL(/path=|size_min=|date_min=/);
  await expect
    .poll(() => mock.filters().at(-1))
    .toMatchObject({
      paths: [],
      size_min: null,
      size_max: null,
      date_min: null,
      date_max: null,
    });

  await selectPage.click();
  await page.getByLabel("Sort results").selectOption("modified");
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await expect(page).toHaveURL(/sort=modified/);
  await expect.poll(() => mock.sorts().at(-1)).toBe("modified");

  await selectPage.click();
  await expect(page.getByLabel("Selected files")).toContainText("3 selected");
  await page.goBack();
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await expect(page.getByLabel("Sort results")).toHaveValue("relevance");
  await expect(page).toHaveURL(/q=synthetic/);
  await expect(page).not.toHaveURL(/path=|size_min=|date_min=|tag=/);
  for (let index = 0; index < 3; index += 1) {
    await expect(checkboxes.nth(index)).not.toBeChecked();
  }
});

test("keyboard users can preview, select, and cancel a Trash review", async ({
  page,
}) => {
  const mock = await installSelectionMocks(page);
  await signInAndSearch(page);

  const title = page.getByRole("button", {
    name: "synthetic-1.txt",
    exact: true,
  });
  const firstCheckbox = page.getByLabel("Select synthetic-1.txt");
  await firstCheckbox.focus();
  await page.keyboard.press("Space");
  await expect(firstCheckbox).toBeChecked();

  await page.keyboard.press("Tab");
  await expect(title).toBeFocused();
  await page.keyboard.press("Enter");
  const preview = page.getByRole("dialog", { name: "Preview synthetic-1.txt" });
  await expect(preview).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Close preview" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(title).toBeFocused();

  const sendToTrash = page.getByRole("button", { name: "Send to Trash" });
  await sendToTrash.focus();
  await page.keyboard.press("Enter");
  const review = page.getByRole("dialog", {
    name: "Review files to send to Trash",
  });
  await expect(review).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(review).toHaveCount(0);
  await expect(sendToTrash).toBeFocused();
  expect(mock.commits()).toBe(0);
});

async function installSelectionMocks(page: Page, ineligibleRef?: string) {
  const state = {
    authenticated: false,
    commits: 0,
    sorts: [] as string[],
    filters: [] as Record<string, unknown>[],
    ineligibleRef,
  };
  await page.route("**/api/**", (route) => routeSelectionMock(route, state));
  return {
    commits: () => state.commits,
    sorts: () => state.sorts,
    filters: () => state.filters,
  };
}

async function routeSelectionMock(
  route: Route,
  state: {
    authenticated: boolean;
    commits: number;
    sorts: string[];
    filters: Record<string, unknown>[];
    ineligibleRef: string | undefined;
  },
) {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  if (path === "/api/session") {
    return route.fulfill({ json: sessionResponse(state.authenticated) });
  }
  if (path === "/api/login") {
    state.authenticated = true;
    return route.fulfill({ json: { authenticated: true } });
  }
  if (path === "/api/capabilities") {
    return route.fulfill({ json: capabilityResponse() });
  }
  if (path === "/api/facets") {
    return route.fulfill({
      json: {
        mime_types: [
          { mime_type: "text/plain", count: 2 },
          { mime_type: "application/pdf", count: 1 },
        ],
        tags: [{ tag: "synthetic.tag", count: 1 }],
      },
    });
  }
  if (path === "/api/index/status") {
    return route.fulfill({
      json: { pending_reconciliation: 0, refresh_available: false },
    });
  }
  if (path === "/api/search") {
    const body = request.postDataJSON() as {
      sort?: string;
      filters?: Record<string, unknown>;
    };
    state.sorts.push(String(body.sort ?? "relevance"));
    state.filters.push(body.filters ?? {});
    return route.fulfill({ json: searchResponse(state.ineligibleRef) });
  }
  if (path.endsWith("/preview")) {
    return route.fulfill({
      json: { kind: "text", content: "synthetic preview content" },
    });
  }
  if (path === "/api/trash/prepare") {
    const body = request.postDataJSON() as { refs: string[] };
    expect(body.refs.length).toBeGreaterThan(0);
    expect(body.refs.every((ref) => refs.includes(ref))).toBe(true);
    expect(new Set(body.refs).size).toBe(body.refs.length);
    return route.fulfill({ json: reviewResponse(body.refs) });
  }
  if (path === "/api/trash/commit") {
    state.commits += 1;
    return route.fulfill({
      status: 500,
      json: { detail: "unexpected commit" },
    });
  }
  return route.fulfill({ status: 404, json: { detail: "unexpected route" } });
}

function sessionResponse(authenticated: boolean) {
  return {
    authenticated,
    csrf_token: authenticated ? "synthetic-csrf" : null,
  };
}

function capabilityResponse() {
  return {
    upstream_reachable: true,
    compatible: true,
    version: "4.1.2",
    backend: "sqlite",
    indices: [
      { id: 1, name: "synthetic-a" },
      { id: 2, name: "synthetic-b" },
    ],
    models: [],
    features: {
      lexical_search: true,
      thumbnail_preview: true,
      text_preview: true,
      visual_search: false,
      trash: true,
      reconcile: false,
      refresh: false,
      reason: null,
    },
  };
}

function searchResponse(ineligibleRef?: string) {
  return {
    items: refs.map((ref, index) => ({
      ref,
      index_id: "1",
      name: `synthetic-${index + 1}.txt`,
      display_path: `/synthetic/synthetic-${index + 1}.txt`,
      mime_type: "text/plain",
      size_bytes: 10,
      modified_at: null,
      snippet: null,
      tags: [],
      thumbnail_available: false,
      archive_member: false,
      thumbnail_url: null,
      actions: {
        preview: true,
        download: true,
        trash: ref !== ineligibleRef,
      },
      trash_reason:
        ref === ineligibleRef
          ? "a parent folder is writable by group or other users"
          : null,
    })),
    next_cursor: null,
    total: 3,
    total_relation: "eq",
    warnings: [],
  };
}

function reviewResponse(reviewRefs: string[] = refs) {
  return {
    intent_id: "synthetic-intent",
    expires_at: Date.now() / 1000 + 60,
    eligible_count: reviewRefs.length,
    eligible_bytes: reviewRefs.length * 10,
    items: reviewRefs.map((ref) => ({
      ref,
      index_id: "1",
      name: `synthetic-${refs.indexOf(ref) + 1}.txt`,
      display_path: `/synthetic/synthetic-${refs.indexOf(ref) + 1}.txt`,
      local_path: `/isolated/synthetic-${refs.indexOf(ref) + 1}.txt`,
      size_bytes: 10,
      eligible: true,
      reason: null,
    })),
  };
}

async function signInAndSearch(page: Page) {
  await page.goto("/");
  await page.getByLabel("Local sign-in secret").fill("synthetic-only");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Status" }).click();
  await expect(
    page.getByText("No stale results awaiting reconciliation."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Status" }).click();
  const search = page.getByLabel("Search local files");
  await search.waitFor();
  await search.fill("synthetic");
  await search.press("Enter");
  await expect(selectableFiles(page)).toHaveCount(3);
}

async function verifySelectAndClear(page: Page) {
  const checkboxes = selectableFiles(page);
  await page
    .getByRole("button", { name: "Select eligible files on this page" })
    .click();
  await expect(page.getByLabel("Selected files")).toContainText("3 selected");

  await page.getByRole("button", { name: "Documents", exact: true }).click();
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  await expect(checkboxes).toHaveCount(3);
  for (let index = 0; index < 3; index += 1) {
    await expect(checkboxes.nth(index)).not.toBeChecked();
  }

  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(checkboxes).toHaveCount(3);
  await page
    .getByRole("button", { name: "Select eligible files on this page" })
    .click();
  await expect(page.getByLabel("Selected files")).toContainText("3 selected");
  await page.getByRole("button", { name: "Deselect all" }).click();
  await expect(page.getByLabel("Selected files")).toHaveCount(0);
  for (let index = 0; index < 3; index += 1) {
    await expect(checkboxes.nth(index)).not.toBeChecked();
  }
}

async function reviewAndCancel(page: Page) {
  await page
    .getByRole("button", { name: "Select eligible files on this page" })
    .click();
  const sendToTrash = page.getByRole("button", { name: "Send to Trash" });
  await sendToTrash.focus();
  await page.keyboard.press("Enter");
  const review = page.getByRole("dialog", {
    name: "Review files to send to Trash",
  });
  await expect(review.getByText("3 eligible")).toBeVisible();
  const close = review.getByRole("button", { name: "Close" });
  const confirm = review.getByRole("button", {
    name: "Confirm send 3 to Trash",
  });
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(confirm).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(review).toHaveCount(0);
  await expect(sendToTrash).toBeFocused();
  await expect(page.getByLabel("Selected files")).toContainText("3 selected");
}

function selectableFiles(page: Page) {
  return page.locator('input[type="checkbox"][aria-label^="Select "]');
}
