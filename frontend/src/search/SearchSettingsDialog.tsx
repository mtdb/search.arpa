import { useDialogFocus } from "./SearchOverlays";
import type { NavigationMode } from "./search-preferences";
import { resolveTrashControlsState } from "./search-preferences";

interface SearchSettingsDialogProps {
  returnFocusTarget: HTMLElement | null;
  fallbackFocusTarget: HTMLElement | null;
  navigationMode: NavigationMode;
  pageSize: number;
  showTrashControls: boolean;
  trashAvailable: boolean | null;
  capabilitiesError: string | null;
  onClose: () => void;
  onNavigationMode: (value: NavigationMode) => void;
  onPageSize: (value: number) => void;
  onShowTrashControls: (value: boolean) => void;
}

export function SearchSettingsDialog(props: SearchSettingsDialogProps) {
  const { dialogRef, onKeyDown } = useDialogFocus(
    props.onClose,
    props.returnFocusTarget,
    props.fallbackFocusTarget,
  );
  const trashControls = resolveTrashControlsState(
    props.showTrashControls,
    props.trashAvailable,
    props.capabilitiesError,
  );

  return (
    <div className="dialog-backdrop">
      <section
        ref={dialogRef}
        className="preview-dialog settings-dialog"
        aria-label="Settings"
        aria-modal="true"
        role="dialog"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <header>
          <div>
            <strong>Settings</strong>
            <span>Preferences are saved automatically on this device.</span>
          </div>
          <button
            aria-label="Close settings"
            className="quiet-button"
            onClick={props.onClose}
            type="button"
          >
            Close
          </button>
        </header>
        <div className="settings-options">
          <label>
            Navigation
            <select
              aria-label="Navigation"
              value={props.navigationMode}
              onChange={(event) =>
                props.onNavigationMode(
                  event.currentTarget.value as NavigationMode,
                )
              }
            >
              <option value="pages">Pages</option>
              <option value="load-more">Load more</option>
            </select>
          </label>
          <label>
            Results per page
            <select
              aria-label="Results per page"
              value={props.pageSize}
              onChange={(event) =>
                props.onPageSize(Number(event.currentTarget.value))
              }
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={30}>30</option>
              <option value={50}>50</option>
            </select>
          </label>
          <div className="settings-checkbox-group">
            <label className="settings-checkbox">
              <input
                aria-describedby={
                  trashControls.hint ? "trash-controls-hint" : undefined
                }
                checked={trashControls.checked}
                disabled={trashControls.disabled}
                onChange={(event) =>
                  props.onShowTrashControls(event.currentTarget.checked)
                }
                type="checkbox"
              />
              Show file selection and Trash controls
            </label>
            {trashControls.hint && (
              <p className="settings-hint" id="trash-controls-hint">
                {trashControls.hint}
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
