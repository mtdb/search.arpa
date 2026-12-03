import type { ReactNode } from "react";
import {
  buildResultMessages,
  formatImageMetadata,
  formatSelectionSummary,
  formatTextMetadata,
  resultCountLabel,
  visiblePageNumbers,
} from "./search-result-view";
import type { SearchItem } from "./types";
import { useHoverPreview } from "./useHoverPreview";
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
  const hasItems = props.items.length > 0;
  return (
    <>
      <ResultMessages
        error={props.error}
        warnings={props.warnings}
        view={props.view}
        privacyTagCount={props.privacyTagCount}
        selectedTags={props.selectedTags}
        loading={props.loading}
        items={props.items}
        query={props.query}
      />
      {hasItems && (
        <section className="results" aria-live="polite">
          <ResultsToolbar
            total={props.total}
            tagged={props.tagged}
            sort={props.sort}
            mode={props.mode}
            pageSize={props.pageSize}
            onSort={props.onSort}
            onMode={props.onMode}
            onPageSize={props.onPageSize}
          />
          {props.trashEnabled && (
            <PageSelection
              selectedCount={props.selectedItems.length}
              onSelectPage={props.onSelectPage}
              onClear={props.onClearSelection}
            />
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
            <Pagination
              page={props.page}
              total={props.total}
              pageSize={props.pageSize}
              cursor={props.cursor}
              loading={props.loading}
              onPage={props.onPage}
            />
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

function ResultsToolbar({
  total,
  tagged,
  sort,
  mode,
  pageSize,
  onSort,
  onMode,
  onPageSize,
}: {
  total: number | null;
  tagged: boolean;
  sort: SearchSort;
  mode: "pages" | "infinite";
  pageSize: number;
  onSort: (value: SearchSort) => void;
  onMode: (mode: "pages" | "infinite") => void;
  onPageSize: (size: number) => void;
}) {
  const count = resultCountLabel(total, tagged);
  return (
    <div className="results-toolbar">
      <p className="result-count">
        {count.text}
        {count.suffixes.map((suffix) => (
          <span key={suffix}> · {suffix}</span>
        ))}
      </p>
      <SortControl value={sort} onChange={onSort} />
      <ResultsPreferences
        mode={mode}
        pageSize={pageSize}
        onMode={onMode}
        onPageSize={onPageSize}
      />
    </div>
  );
}

function ResultsPreferences({
  mode,
  pageSize,
  onMode,
  onPageSize,
}: {
  mode: "pages" | "infinite";
  pageSize: number;
  onMode: (mode: "pages" | "infinite") => void;
  onPageSize: (size: number) => void;
}) {
  return (
    <div className="results-preferences">
      <label>
        Navigation{" "}
        <select
          aria-label="Navigation"
          value={mode}
          onChange={(event) =>
            onMode(event.currentTarget.value as "pages" | "infinite")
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
          value={pageSize}
          onChange={(event) => onPageSize(Number(event.currentTarget.value))}
        >
          <option value={10}>10</option>
          <option value={25}>25</option>
          <option value={30}>30</option>
          <option value={50}>50</option>
        </select>
      </label>
    </div>
  );
}

function PageSelection({
  selectedCount,
  onSelectPage,
  onClear,
}: {
  selectedCount: number;
  onSelectPage: () => void;
  onClear: () => void;
}) {
  return (
    <div className="page-selection">
      <button className="quiet-button" onClick={onSelectPage} type="button">
        Select eligible files on this page
      </button>
      {selectedCount > 0 && (
        <button className="quiet-button" onClick={onClear} type="button">
          Deselect all
        </button>
      )}
    </div>
  );
}

function Pagination({
  page,
  total,
  pageSize,
  cursor,
  loading,
  onPage,
}: {
  page: number;
  total: number | null;
  pageSize: number;
  cursor: string | null;
  loading: boolean;
  onPage: (page: number) => void;
}) {
  const pages = visiblePageNumbers({
    page,
    total,
    pageSize,
    hasNextPage: Boolean(cursor),
  });
  return (
    <nav aria-label="Result pages" className="pagination">
      {page > 1 && (
        <button type="button" onClick={() => onPage(page - 1)}>
          Previous
        </button>
      )}
      {pages.map((number) => (
        <button
          key={number}
          type="button"
          aria-current={number === page ? "page" : undefined}
          disabled={loading}
          onClick={() => onPage(number)}
        >
          {number}
        </button>
      ))}
      {cursor && (
        <button
          type="button"
          disabled={loading}
          onClick={() => onPage(page + 1)}
        >
          Next
        </button>
      )}
    </nav>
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

function ResultMessages({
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
  const messages = buildResultMessages({
    error,
    warnings,
    view,
    privacyTagCount,
    selectedTags,
    loading,
    itemCount: items.length,
    query,
  });
  return (
    <>
      {messages.map(({ id, text, tone, role, live }) => (
        <p
          className={`${tone} result-message`}
          key={id}
          role={role}
          aria-live={live}
        >
          {text}
        </p>
      ))}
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
  return (
    <aside className="selection-bar" aria-label="Selected files">
      <span>{formatSelectionSummary(selectedItems)}</span>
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
        <p className="metadata">{formatTextMetadata(item)}</p>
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
  children: ReactNode;
}) {
  const { visible, show, hide } = useHoverPreview(Boolean(item.thumbnail_url));
  const tooltipId = `preview-tip-${item.ref}`;
  return (
    <span className="preview-trigger">
      <button
        aria-describedby={visible ? tooltipId : undefined}
        className={className}
        onBlur={hide}
        onClick={() => onPreview(item)}
        onFocus={show}
        onKeyDown={(event) => {
          if (event.key === "Escape") hide();
        }}
        onMouseEnter={show}
        onMouseLeave={hide}
        onTouchStart={hide}
        type="button"
      >
        {children}
      </button>
      {visible && item.thumbnail_url && (
        <span className="preview-tooltip" id={tooltipId} role="tooltip">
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
      <p className="metadata">{formatImageMetadata(item)}</p>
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
