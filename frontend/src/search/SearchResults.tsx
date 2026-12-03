import { useRef, useState } from "react";
import type { SearchItem } from "./types";
import type { SearchView } from "./useSearchController";
import type { SearchSort } from "./useSearchNavigation";

interface SearchResultsProps {
  items: SearchItem[];
  selectedItems: SearchItem[];
  view: SearchView;
  sort: SearchSort;
  total: number | null;
  tagged: boolean;
  loading: boolean;
  error: string | null;
  warnings: string[];
  query: string;
  privacyTagCount: number;
  selectedTags: string[];
  trashEnabled: boolean;
  trashBusy: boolean;
  cursor: string | null;
  page: number;
  pageSize: number;
  mode: "pages" | "infinite";
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  onMode: (mode: "pages" | "infinite") => void;
  onPreview: (item: SearchItem) => void;
  onToggle: (item: SearchItem, checked: boolean, shiftKey?: boolean) => void;
  onSelectPage: () => void;
  onClearSelection: () => void;
  onPrepareTrash: () => void;
  onSort: (value: SearchSort) => void;
  onMore: () => void;
}

export function SearchResults(props: SearchResultsProps) {
  return (
    <>
      <Messages
        error={props.error}
        warnings={props.warnings}
        view={props.view}
        privacyTagCount={props.privacyTagCount}
        selectedTags={props.selectedTags}
        loading={props.loading}
        items={props.items}
        query={props.query}
      />
      {props.items.length > 0 && (
        <section className="results" aria-live="polite">
          <div className="results-toolbar">
            <p className="result-count">
              {props.total === null
                ? "Results"
                : `${props.total.toLocaleString()} result${props.total === 1 ? "" : "s"}`}
              {props.total === null && <span> · total unknown</span>}
              {props.tagged && <span> · tagged results</span>}
            </p>
            <SortControl value={props.sort} onChange={props.onSort} />
            <div className="results-preferences">
              <label>
                Navigation{" "}
                <select
                  aria-label="Navigation"
                  value={props.mode}
                  onChange={(e) =>
                    props.onMode(e.currentTarget.value as "pages" | "infinite")
                  }
                >
                  <option value="pages">Pages</option>
                  <option value="infinite">Infinite scroll</option>
                </select>
              </label>
              <label>
                Results per page{" "}
                <select
                  aria-label="Results per page"
                  value={props.pageSize}
                  onChange={(e) =>
                    props.onPageSize(Number(e.currentTarget.value))
                  }
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={30}>30</option>
                  <option value={50}>50</option>
                </select>
              </label>
            </div>
          </div>
          {props.trashEnabled && (
            <div className="page-selection">
              <button
                className="quiet-button"
                onClick={props.onSelectPage}
                type="button"
              >
                Select eligible files on this page
              </button>
              {props.selectedItems.length > 0 && (
                <button
                  className="quiet-button"
                  onClick={props.onClearSelection}
                  type="button"
                >
                  Deselect all
                </button>
              )}
            </div>
          )}
          <ResultList
            items={props.items}
            selectedItems={props.selectedItems}
            trashEnabled={props.trashEnabled}
            view={props.view}
            onPreview={props.onPreview}
            onToggle={props.onToggle}
          />
          <SelectionBar
            selectedItems={props.selectedItems}
            busy={props.trashBusy}
            onClear={props.onClearSelection}
            onPrepare={props.onPrepareTrash}
          />
          {props.mode === "pages" && (
            <nav aria-label="Result pages" className="pagination">
              {props.page > 1 && (
                <button
                  type="button"
                  onClick={() => props.onPage(props.page - 1)}
                >
                  Previous
                </button>
              )}
              {Array.from(
                {
                  length: Math.min(
                    7,
                    Math.max(
                      props.page,
                      props.total
                        ? Math.ceil(props.total / props.pageSize)
                        : props.page + (props.cursor ? 1 : 0),
                    ),
                  ),
                },
                (_, i) => Math.max(1, props.page - 3) + i,
              ).map((number) => (
                <button
                  key={number}
                  type="button"
                  aria-current={number === props.page ? "page" : undefined}
                  disabled={props.loading}
                  onClick={() => props.onPage(number)}
                >
                  {number}
                </button>
              ))}
              {props.cursor && (
                <button
                  type="button"
                  disabled={props.loading}
                  onClick={() => props.onPage(props.page + 1)}
                >
                  Next
                </button>
              )}
            </nav>
          )}
          {props.mode === "infinite" && props.cursor && (
            <button
              className="secondary-button next-page"
              disabled={props.loading}
              onClick={props.onMore}
              type="button"
            >
              More results
            </button>
          )}
        </section>
      )}
    </>
  );
}

function SortControl({
  value,
  onChange,
}: {
  value: SearchSort;
  onChange: (value: SearchSort) => void;
}) {
  return (
    <label className="sort-control">
      Sort
      <select
        aria-label="Sort results"
        value={value}
        onChange={(event) => {
          const selected = event.currentTarget.value;
          if (isSearchSort(selected)) onChange(selected);
        }}
      >
        <option value="relevance">Relevance</option>
        <option value="name">Name</option>
        <option value="modified">Newest first</option>
        <option value="size">Largest first</option>
      </select>
    </label>
  );
}

function isSearchSort(value: string): value is SearchSort {
  return (
    value === "relevance" ||
    value === "name" ||
    value === "modified" ||
    value === "size"
  );
}

function Messages({
  error,
  warnings,
  view,
  privacyTagCount,
  selectedTags,
  loading,
  items,
  query,
}: Pick<
  SearchResultsProps,
  | "error"
  | "warnings"
  | "view"
  | "privacyTagCount"
  | "selectedTags"
  | "loading"
  | "items"
  | "query"
>) {
  return (
    <>
      {error && (
        <p className="error result-message" role="alert">
          {error}
        </p>
      )}
      {warnings.map((warning) => (
        <p className="quiet result-message" key={warning} role="status">
          {warning}
        </p>
      ))}
      {view === "privacy" && privacyTagCount === 0 && (
        <p className="quiet result-message">
          No PII tags are available; detection coverage is unknown.
        </p>
      )}
      {view === "privacy" &&
        privacyTagCount > 0 &&
        selectedTags.length === 0 && (
          <p className="quiet result-message">
            Showing all files with PII tags. Choose a PII tag in Filters to
            narrow the results.
          </p>
        )}
      {loading && (
        <p className="quiet result-message" aria-live="polite">
          Searching…
        </p>
      )}
      {!loading && !error && items.length === 0 && query && (
        <p className="quiet result-message">
          No matching files. Try another term.
        </p>
      )}
    </>
  );
}

function ResultList({
  items,
  selectedItems,
  trashEnabled,
  view,
  onPreview,
  onToggle,
}: Pick<
  SearchResultsProps,
  "items" | "selectedItems" | "trashEnabled" | "view" | "onPreview" | "onToggle"
>) {
  const selectedRefs = new Set(selectedItems.map((item) => item.ref));
  const Result = view === "images" ? ImageResult : TextResult;
  return (
    <div className={view === "images" ? "image-grid" : "result-list"}>
      {items.map((item) => (
        <Result
          key={item.ref}
          item={item}
          trashEnabled={trashEnabled}
          onPreview={onPreview}
          selected={selectedRefs.has(item.ref)}
          onToggle={onToggle}
        />
      ))}
    </div>
  );
}

function SelectionBar({
  selectedItems,
  busy,
  onClear,
  onPrepare,
}: {
  selectedItems: SearchItem[];
  busy: boolean;
  onClear: () => void;
  onPrepare: () => void;
}) {
  if (selectedItems.length === 0) return null;
  const totalBytes = selectedItems.reduce(
    (sum, item) => sum + (item.size_bytes ?? 0),
    0,
  );
  return (
    <aside className="selection-bar" aria-label="Selected files">
      <span>
        {selectedItems.length} selected ·{" "}
        {formatSize(totalBytes) ?? "size unknown"}
      </span>
      <button className="quiet-button" onClick={onClear} type="button">
        Clear
      </button>
      <button
        className="primary-button"
        disabled={busy}
        onClick={onPrepare}
        type="button"
      >
        Send to Trash
      </button>
    </aside>
  );
}

function Snippet({ item }: { item: SearchItem }) {
  if (!item.snippet?.length) return null;
  return (
    <p className="snippet">
      {item.snippet.map((segment) =>
        segment.match === "true" ? (
          <mark key={segment.id}>{segment.text}</mark>
        ) : (
          <span key={segment.id}>{segment.text}</span>
        ),
      )}
    </p>
  );
}

function Metadata({ item }: { item: SearchItem }) {
  const parts = [
    displayText(item.display_path),
    displayText(item.mime_type),
    formatSize(item.size_bytes),
    formatModifiedDate(item.modified_at),
  ].filter(Boolean);
  return <p className="metadata">{parts.join(" · ")}</p>;
}

function displayText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function TextResult({
  item,
  trashEnabled,
  onPreview,
  selected,
  onToggle,
}: ResultProps) {
  return (
    <article className="result-row">
      <SelectionCheckbox
        item={item}
        trashEnabled={trashEnabled}
        selected={selected}
        onToggle={onToggle}
        className="selection-check"
      />
      <div className="result-copy">
        <PreviewTrigger
          className="result-title"
          item={item}
          onPreview={onPreview}
        >
          {item.name}
        </PreviewTrigger>
        <Metadata item={item} />
        <Snippet item={item} />
        {item.tags.length > 0 && (
          <div className="tags">
            {item.tags.map((tag) => (
              <span
                className={tag.startsWith("pii.") ? "pii-tag" : undefined}
                key={tag}
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="result-actions">
        {item.actions.preview && (
          <PreviewTrigger
            className="quiet-button"
            item={item}
            onPreview={onPreview}
          >
            Preview
          </PreviewTrigger>
        )}
        {item.actions.download && (
          <a
            className="quiet-link"
            href={`/api/files/${encodeURIComponent(item.ref)}/download`}
          >
            Download
          </a>
        )}
      </div>
    </article>
  );
}

function PreviewTrigger({
  item,
  onPreview,
  className,
  children,
}: {
  item: SearchItem;
  onPreview: (item: SearchItem) => void;
  className: string;
  children: React.ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => {
    if (!item.thumbnail_url) return;
    timer.current = setTimeout(() => setVisible(true), 350);
  };
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setVisible(false);
  };

  return (
    <span className="preview-trigger" onMouseEnter={show} onMouseLeave={hide}>
      <button
        aria-describedby={visible ? `preview-tip-${item.ref}` : undefined}
        className={className}
        onBlur={hide}
        onClick={() => onPreview(item)}
        onFocus={show}
        onKeyDown={(event) => {
          if (event.key === "Escape") hide();
        }}
        onTouchStart={hide}
        type="button"
      >
        {children}
      </button>
      {visible && item.thumbnail_url && (
        <span
          className="preview-tooltip"
          id={`preview-tip-${item.ref}`}
          role="tooltip"
        >
          <img src={item.thumbnail_url} alt="" />
        </span>
      )}
    </span>
  );
}

function ImageResult({
  item,
  trashEnabled,
  onPreview,
  selected,
  onToggle,
}: ResultProps) {
  return (
    <article className="image-tile">
      <SelectionCheckbox
        item={item}
        trashEnabled={trashEnabled}
        selected={selected}
        onToggle={onToggle}
        className="image-selection-check"
      />
      <button
        className="image-button"
        onClick={() => onPreview(item)}
        type="button"
        aria-label={`Preview ${item.name}`}
      >
        {item.thumbnail_url ? (
          <img loading="lazy" src={item.thumbnail_url} alt="" />
        ) : (
          <span className="missing-thumbnail">Preview unavailable</span>
        )}
      </button>
      <PreviewTrigger className="image-title" item={item} onPreview={onPreview}>
        {item.name}
      </PreviewTrigger>
      <p className="metadata">
        {[
          formatSize(item.size_bytes) ?? item.mime_type,
          formatModifiedDate(item.modified_at),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </article>
  );
}

interface ResultProps {
  item: SearchItem;
  trashEnabled: boolean;
  onPreview: (item: SearchItem) => void;
  selected: boolean;
  onToggle: (item: SearchItem, checked: boolean, shiftKey?: boolean) => void;
}

function SelectionCheckbox({
  item,
  trashEnabled,
  selected,
  onToggle,
  className,
}: Omit<ResultProps, "onPreview"> & { className: string }) {
  if (!trashEnabled) return null;
  return (
    <label className={className}>
      <input
        aria-label={`Select ${item.name}`}
        checked={selected}
        disabled={!item.actions.trash}
        onChange={(event) =>
          onToggle(
            item,
            event.target.checked,
            event.nativeEvent instanceof MouseEvent &&
              event.nativeEvent.shiftKey,
          )
        }
        type="checkbox"
      />
    </label>
  );
}

function formatSize(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) return null;
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let size = value / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[unit]}`;
}

function formatModifiedDate(value: string | null): string | null {
  if (value === null) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date.toLocaleDateString();
}
