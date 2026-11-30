import type { FormEvent, RefCallback } from "react";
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
  selectedMime: string;
  selectedTags: string[];
  inputRef: RefCallback<HTMLInputElement>;
  onQueryChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onLaunchSearch: (view: SearchView) => void;
  onToggleFilters: () => void;
  onSelectedIndex: (value: string) => void;
  onSelectedMime: (value: string) => void;
  onSelectedTags: (value: string[]) => void;
  onClearSelection: () => void;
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
      {props.isHome ? (
        <HomeSearchActions onLaunch={props.onLaunchSearch} />
      ) : (
        <>
          <SearchTabs
            view={props.view}
            onLaunch={props.onLaunchSearch}
            onToggleFilters={props.onToggleFilters}
          />
          {props.view === "images" && <ImageSearchMode />}
          {props.showFilters && (
            <FiltersPanel
              view={props.view}
              capabilities={props.capabilities}
              facets={props.facets}
              selectedIndex={props.selectedIndex}
              selectedMime={props.selectedMime}
              selectedTags={props.selectedTags}
              onSelectedIndex={props.onSelectedIndex}
              onSelectedMime={props.onSelectedMime}
              onSelectedTags={props.onSelectedTags}
              onClear={props.onClearSelection}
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
  const tabs: SearchView[] = ["all", "documents", "images", "privacy"];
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
          {tab === "all" ? "All" : tab[0].toUpperCase() + tab.slice(1)}
        </button>
      ))}
      <button className="filter-toggle" onClick={onToggleFilters} type="button">
        Filters
      </button>
    </nav>
  );
}

function ImageSearchMode() {
  return (
    <fieldset className="image-modes">
      <legend className="sr-only">Image search mode</legend>
      <button aria-pressed="true" className="active" type="button">
        Text
      </button>
      <button
        disabled
        title="No compatible local CLIP model is available."
        type="button"
      >
        Visual unavailable
      </button>
      <span>Text search uses filenames and indexed text.</span>
    </fieldset>
  );
}

interface FiltersPanelProps {
  view: SearchView;
  capabilities: Capabilities | null;
  facets: Facets | null;
  selectedIndex: string;
  selectedMime: string;
  selectedTags: string[];
  onSelectedIndex: (value: string) => void;
  onSelectedMime: (value: string) => void;
  onSelectedTags: (value: string[]) => void;
  onClear: () => void;
  onApply: () => void;
}

function FiltersPanel(props: FiltersPanelProps) {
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
      <label>
        File type
        <select
          value={props.selectedMime}
          onChange={(event) => props.onSelectedMime(event.target.value)}
        >
          <option value="">All verified types</option>
          {(props.facets?.mime_types ?? []).map((option) => (
            <option key={option.mime_type} value={option.mime_type}>
              {option.mime_type} ({option.count})
            </option>
          ))}
        </select>
      </label>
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
      <button className="quiet-button" onClick={props.onClear} type="button">
        Clear filters
      </button>
      <button className="primary-button" onClick={props.onApply} type="button">
        Apply
      </button>
    </div>
  );
}
