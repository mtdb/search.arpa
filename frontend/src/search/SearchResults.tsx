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
      {!props.loading && props.items.length > 0 && (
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
          {props.cursor && (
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
  view,
  onPreview,
  onToggle,
}: Pick<
  SearchResultsProps,
  "items" | "selectedItems" | "view" | "onPreview" | "onToggle"
>) {
  const selectedRefs = new Set(selectedItems.map((item) => item.ref));
  const Result = view === "images" ? ImageResult : TextResult;
  return (
    <div className={view === "images" ? "image-grid" : "result-list"}>
      {items.map((item) => (
        <Result
          key={item.ref}
          item={item}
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

function TextResult({ item, onPreview, selected, onToggle }: ResultProps) {
  return (
    <article className="result-row">
      <SelectionCheckbox
        item={item}
        selected={selected}
        onToggle={onToggle}
        className="selection-check"
      />
      <div className="result-copy">
        <button
          className="result-title"
          onClick={() => onPreview(item)}
          type="button"
        >
          {item.name}
        </button>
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
          <button
            className="quiet-button"
            onClick={() => onPreview(item)}
            type="button"
          >
            Preview
          </button>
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

function ImageResult({ item, onPreview, selected, onToggle }: ResultProps) {
  return (
    <article className="image-tile">
      <SelectionCheckbox
        item={item}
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
      <button
        className="image-title"
        onClick={() => onPreview(item)}
        type="button"
      >
        {item.name}
      </button>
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
  onPreview: (item: SearchItem) => void;
  selected: boolean;
  onToggle: (item: SearchItem, checked: boolean, shiftKey?: boolean) => void;
}

function SelectionCheckbox({
  item,
  selected,
  onToggle,
  className,
}: Omit<ResultProps, "onPreview"> & { className: string }) {
  if (!item.actions.trash) return null;
  return (
    <label className={className}>
      <input
        aria-label={`Select ${item.name}`}
        checked={selected}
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
