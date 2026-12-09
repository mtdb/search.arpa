import type { FormEvent, RefCallback } from "react";
import { useState } from "react";
import type { Capabilities, Facets } from "./types";
import type { SearchView } from "./useSearchController";

interface SearchControlsProps {
  isHome: boolean;
  query: string;
  view: SearchView;
  capabilities: Capabilities | null;
  facets: Facets | null;
  showFilters: boolean;
  selectedIndex: string;
  selectedMime: string[];
  selectedMimeMode: "include" | "exclude";
  selectedTags: string[];
  selectedPath: string;
  selectedSizeMin: string;
  selectedSizeMax: string;
  selectedDateMin: string;
  selectedDateMax: string;
  inputRef: RefCallback<HTMLInputElement>;
  onQueryChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onLaunchSearch: (view: SearchView, sort?: undefined, size?: string) => void;
  onToggleFilters: () => void;
  onSelectedIndex: (value: string) => void;
  onSelectedMime: (value: string[]) => void;
  onSelectedMimeMode: (value: "include" | "exclude") => void;
  onSelectedTags: (value: string[]) => void;
  onSelectedPath: (value: string) => void;
  onSelectedSizeMin: (value: string) => void;
  onSelectedSizeMax: (value: string) => void;
  onSelectedDateMin: (value: string) => void;
  onSelectedDateMax: (value: string) => void;
  onClearFilters: () => void;
  onApplyFilters: () => void;
}

export function SearchControls(props: SearchControlsProps) {
  return (
    <>
      {props.isHome && (
        <div className="wordmark">
          search<span>.arpa</span>
        </div>
      )}
      <form
        className={`search-form ${props.isHome ? "search-home" : ""}`}
        onSubmit={props.onSubmit}
      >
        <label className="sr-only" htmlFor="search-query">
          Search local files
        </label>
        <input
          ref={props.inputRef}
          id="search-query"
          autoComplete="off"
          value={props.query}
          onChange={(event) => props.onQueryChange(event.target.value)}
          placeholder="Search your local files…"
        />
        {!props.isHome && (
          <button className="primary-button" type="submit">
            Search
          </button>
        )}
      </form>
      <details className="search-syntax">
        <summary>Syntax</summary>
        <p>
          Filter by MIME type: <code>mime:application/pdf</code>,{" "}
          <code>mime:image/*</code>, or exclude with{" "}
          <code>-mime:image/gif</code>.
        </p>
      </details>
      {props.isHome ? (
        <HomeSearchActions onLaunch={props.onLaunchSearch} />
      ) : (
        <>
          <SearchTabs
            view={props.view}
            onLaunch={props.onLaunchSearch}
            onToggleFilters={props.onToggleFilters}
          />
          {props.view === "large-files" && (
            <fieldset className="large-file-thresholds">
              <legend>Minimum size</legend>
              {[100_000_000, 500_000_000, 1_000_000_000].map((bytes) => (
                <button
                  key={bytes}
                  type="button"
                  aria-pressed={
                    Number(props.selectedSizeMin || 100_000_000) === bytes
                  }
                  onClick={() => {
                    props.onLaunchSearch(
                      "large-files",
                      undefined,
                      String(bytes),
                    );
                  }}
                >
                  {bytes < 1_000_000_000 ? `+${bytes / 1_000_000} MB` : "+1 GB"}
                </button>
              ))}
            </fieldset>
          )}
          {props.view === "images" && (
            <ImageSearchMode
              available={props.capabilities?.features.visual_search ?? false}
              onLaunch={props.onLaunchSearch}
            />
          )}
          {props.showFilters && (
            <FiltersPanel
              view={props.view}
              capabilities={props.capabilities}
              facets={props.facets}
              selectedIndex={props.selectedIndex}
              selectedMime={props.selectedMime}
              selectedMimeMode={props.selectedMimeMode}
              selectedTags={props.selectedTags}
              selectedPath={props.selectedPath}
              selectedSizeMin={props.selectedSizeMin}
              selectedSizeMax={props.selectedSizeMax}
              selectedDateMin={props.selectedDateMin}
              selectedDateMax={props.selectedDateMax}
              onSelectedIndex={props.onSelectedIndex}
              onSelectedMime={props.onSelectedMime}
              onSelectedMimeMode={props.onSelectedMimeMode}
              onSelectedTags={props.onSelectedTags}
              onSelectedPath={props.onSelectedPath}
              onSelectedSizeMin={props.onSelectedSizeMin}
              onSelectedSizeMax={props.onSelectedSizeMax}
              onSelectedDateMin={props.onSelectedDateMin}
              onSelectedDateMax={props.onSelectedDateMax}
              onClear={props.onClearFilters}
              onApply={props.onApplyFilters}
            />
          )}
        </>
      )}
    </>
  );
}

function HomeSearchActions({
  onLaunch,
}: {
  onLaunch: (view: SearchView) => void;
}) {
  return (
    <div className="home-actions">
      <button
        className="primary-button"
        onClick={() => onLaunch("all")}
        type="button"
      >
        Search
      </button>
      <button
        className="secondary-button"
        type="button"
        onClick={() => onLaunch("large-files")}
      >
        Large Files
      </button>
      <button
        className="secondary-button"
        onClick={() => onLaunch("images")}
        type="button"
      >
        Images
      </button>
    </div>
  );
}

function SearchTabs({
  view,
  onLaunch,
  onToggleFilters,
}: {
  view: SearchView;
  onLaunch: (view: SearchView) => void;
  onToggleFilters: () => void;
}) {
  const tabs: SearchView[] = [
    "all",
    "documents",
    "images",
    "privacy",
    "large-files",
  ];
  return (
    <nav className="view-tabs" aria-label="Search type">
      {tabs.map((tab) => (
        <button
          aria-current={view === tab ? "page" : undefined}
          className={view === tab ? "active" : ""}
          key={tab}
          onClick={() => onLaunch(tab)}
          type="button"
        >
          {tab === "large-files"
            ? "Large Files"
            : tab === "all"
              ? "All"
              : tab[0].toUpperCase() + tab.slice(1)}
        </button>
      ))}
      <button className="filter-toggle" onClick={onToggleFilters} type="button">
        Filters
      </button>
    </nav>
  );
}

function ImageSearchMode({
  available,
  onLaunch,
}: {
  available: boolean;
  onLaunch: (view: SearchView) => void;
}) {
  const [visual, setVisual] = useState(
    () => new URLSearchParams(window.location.search).get("mode") === "visual",
  );
  const toggle = (nextVisual: boolean) => {
    if (visual === nextVisual) return;
    const params = new URLSearchParams(window.location.search);
    if (nextVisual) params.set("mode", "visual");
    else params.delete("mode");
    window.history.replaceState(
      {},
      "",
      `${window.location.pathname}?${params.toString()}`,
    );
    setVisual(nextVisual);
    onLaunch("images");
  };
  return (
    <fieldset className="image-modes">
      <legend className="sr-only">Image search mode</legend>
      <button
        aria-pressed={!visual}
        className={!visual ? "active" : ""}
        onClick={() => toggle(false)}
        type="button"
      >
        Text
      </button>
      <button
        aria-describedby="visual-search-status"
        aria-pressed={visual}
        className={visual ? "active" : ""}
        disabled={!available}
        onClick={() => available && toggle(true)}
        title={
          available
            ? "Search images by visual content."
            : "Configure local CLIP model and tokenizer."
        }
        type="button"
      >
        Visual
      </button>
      <span>Text search uses filenames and indexed text.</span>
      <span id="visual-search-status">
        {available
          ? "Visual search finds images by their contents."
          : "Visual search needs a registered CLIP model and configured local encoder and tokenizer."}
      </span>
    </fieldset>
  );
}

interface FiltersPanelProps {
  view: SearchView;
  capabilities: Capabilities | null;
  facets: Facets | null;
  selectedIndex: string;
  selectedMime: string[];
  selectedMimeMode: "include" | "exclude";
  selectedTags: string[];
  selectedPath: string;
  selectedSizeMin: string;
  selectedSizeMax: string;
  selectedDateMin: string;
  selectedDateMax: string;
  onSelectedIndex: (value: string) => void;
  onSelectedMime: (value: string[]) => void;
  onSelectedMimeMode: (value: "include" | "exclude") => void;
  onSelectedTags: (value: string[]) => void;
  onSelectedPath: (value: string) => void;
  onSelectedSizeMin: (value: string) => void;
  onSelectedSizeMax: (value: string) => void;
  onSelectedDateMin: (value: string) => void;
  onSelectedDateMax: (value: string) => void;
  onClear: () => void;
  onApply: () => void;
}

function FiltersPanel(props: FiltersPanelProps) {
  const [mimeSearch, setMimeSearch] = useState("");
  const invalidSizeInput = [props.selectedSizeMin, props.selectedSizeMax].some(
    (value) => value !== "" && !isNonNegativeInteger(value),
  );
  const invalidSizeRange =
    isNonNegativeInteger(props.selectedSizeMin) &&
    isNonNegativeInteger(props.selectedSizeMax) &&
    Number(props.selectedSizeMin) > Number(props.selectedSizeMax);
  const invalidDateRange =
    Boolean(props.selectedDateMin) &&
    Boolean(props.selectedDateMax) &&
    props.selectedDateMin > props.selectedDateMax;
  return (
    <div className="filter-panel">
      <label>
        Index
        <select
          value={props.selectedIndex}
          onChange={(event) => props.onSelectedIndex(event.target.value)}
        >
          <option value="">All configured indices</option>
          {(props.capabilities?.indices ?? []).map((index) => (
            <option key={index.id} value={index.id}>
              {index.name}
            </option>
          ))}
        </select>
      </label>
      <details className="file-type-filter">
        <summary>
          File type{" "}
          <span>
            {props.selectedMime.length
              ? `${props.selectedMime.length} selected`
              : "Any"}
          </span>
        </summary>
        <div className="file-type-menu">
          <fieldset className="file-type-mode">
            <legend>Mode</legend>
            {(["include", "exclude"] as const).map((mode) => (
              <button
                aria-pressed={props.selectedMimeMode === mode}
                key={mode}
                onClick={() => props.onSelectedMimeMode(mode)}
                type="button"
              >
                {mode === "include" ? "Include" : "Exclude"}
              </button>
            ))}
          </fieldset>
          <input
            aria-label="Search file types"
            onChange={(event) => setMimeSearch(event.currentTarget.value)}
            placeholder="Find a file type"
            type="search"
            value={mimeSearch}
          />
          <div className="file-type-options">
            {(props.facets?.mime_types ?? [])
              .filter((option) =>
                option.mime_type
                  .toLowerCase()
                  .includes(mimeSearch.toLowerCase()),
              )
              .map((option) => (
                <label key={option.mime_type}>
                  <input
                    checked={props.selectedMime.includes(option.mime_type)}
                    disabled={
                      props.selectedMimeMode === "exclude" &&
                      props.selectedMime.length >=
                        (props.facets?.mime_types.length ?? 0) - 1 &&
                      !props.selectedMime.includes(option.mime_type)
                    }
                    onChange={(event) =>
                      props.onSelectedMime(
                        event.target.checked
                          ? [...props.selectedMime, option.mime_type]
                          : props.selectedMime.filter(
                              (mime) => mime !== option.mime_type,
                            ),
                      )
                    }
                    type="checkbox"
                  />
                  <span>{option.mime_type}</span>
                  <small>{option.count}</small>
                </label>
              ))}
          </div>
        </div>
      </details>
      <label>
        {props.view === "privacy" ? "PII tag" : "Tag"}
        <select
          value={props.selectedTags[0] ?? ""}
          onChange={(event) =>
            props.onSelectedTags(event.target.value ? [event.target.value] : [])
          }
        >
          <option value="">Any tag</option>
          {(props.facets?.tags ?? [])
            .filter(
              (option) =>
                props.view !== "privacy" || option.tag.startsWith("pii."),
            )
            .map((option) => (
              <option key={option.tag} value={option.tag}>
                {option.tag} ({option.count})
              </option>
            ))}
        </select>
      </label>
      <label>
        Relative path
        <input
          aria-label="Relative path"
          autoComplete="off"
          value={props.selectedPath}
          maxLength={512}
          onChange={(event) => props.onSelectedPath(event.currentTarget.value)}
          placeholder="nested"
        />
      </label>
      <fieldset className="range-filter">
        <legend>Size in bytes</legend>
        <label>
          Minimum
          <input
            aria-label="Minimum size in bytes"
            type="number"
            min="0"
            step="1"
            value={props.selectedSizeMin}
            aria-invalid={invalidSizeInput || invalidSizeRange}
            onChange={(event) =>
              props.onSelectedSizeMin(event.currentTarget.value)
            }
          />
        </label>
        <label>
          Maximum
          <input
            aria-label="Maximum size in bytes"
            type="number"
            min="0"
            step="1"
            value={props.selectedSizeMax}
            aria-invalid={invalidSizeInput || invalidSizeRange}
            onChange={(event) =>
              props.onSelectedSizeMax(event.currentTarget.value)
            }
          />
        </label>
      </fieldset>
      <fieldset className="range-filter">
        <legend>Modified date (UTC)</legend>
        <label>
          From
          <input
            aria-label="Modified date from"
            type="date"
            value={props.selectedDateMin}
            aria-invalid={invalidDateRange}
            onChange={(event) =>
              props.onSelectedDateMin(event.currentTarget.value)
            }
          />
        </label>
        <label>
          Through
          <input
            aria-label="Modified date through"
            type="date"
            value={props.selectedDateMax}
            aria-invalid={invalidDateRange}
            onChange={(event) =>
              props.onSelectedDateMax(event.currentTarget.value)
            }
          />
        </label>
      </fieldset>
      <button className="quiet-button" onClick={props.onClear} type="button">
        Clear filters
      </button>
      <button
        className="primary-button"
        onClick={props.onApply}
        type="button"
        disabled={invalidSizeInput || invalidSizeRange || invalidDateRange}
      >
        Apply
      </button>
    </div>
  );
}

function isNonNegativeInteger(value: string): boolean {
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value));
}
