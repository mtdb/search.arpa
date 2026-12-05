import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useEffect, useRef, useState } from "react";
import type { Operation, Preview, SearchItem, TrashReview } from "./types";

interface SearchOverlaysProps {
  returnFocusTarget: HTMLElement | null;
  fallbackFocusTarget: HTMLElement | null;
  preview: { item: SearchItem; data: Preview } | null;
  trashReview: TrashReview | null;
  trashOperation: Operation | null;
  busy: boolean;
  previewLoading: boolean;
  previewError: string | null;
  trashNotice: string | null;
  onClosePreview: () => void;
  onCloseTrash: () => void;
  onConfirmTrash: () => void;
  onDismissPreviewError: () => void;
  onDismissTrashNotice: () => void;
}

export function SearchOverlays(props: SearchOverlaysProps) {
  return (
    <>
      {props.preview && (
        <PreviewDialog
          preview={props.preview}
          returnFocusTarget={props.returnFocusTarget}
          fallbackFocusTarget={props.fallbackFocusTarget}
          onClose={props.onClosePreview}
        />
      )}
      {props.trashReview && (
        <TrashDialog
          review={props.trashReview}
          operation={props.trashOperation}
          returnFocusTarget={props.returnFocusTarget}
          fallbackFocusTarget={props.fallbackFocusTarget}
          busy={props.busy}
          onClose={props.onCloseTrash}
          onConfirm={props.onConfirmTrash}
        />
      )}
      {props.previewLoading && (
        <div className="toast" role="status">
          Opening preview…
        </div>
      )}
      {props.previewError && (
        <div className="toast error" role="alert">
          {props.previewError}
          <button onClick={props.onDismissPreviewError} type="button">
            Dismiss
          </button>
        </div>
      )}
      {props.trashNotice && (
        <div className="toast" role="status">
          {props.trashNotice}
          <button onClick={props.onDismissTrashNotice} type="button">
            Dismiss
          </button>
        </div>
      )}
    </>
  );
}

function PreviewDialog({
  preview,
  returnFocusTarget,
  fallbackFocusTarget,
  onClose,
}: {
  preview: { item: SearchItem; data: Preview };
  returnFocusTarget: HTMLElement | null;
  fallbackFocusTarget: HTMLElement | null;
  onClose: () => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const [renderedPreview, setRenderedPreview] = useState(preview);
  if (renderedPreview !== preview) {
    // A new preview must not inherit the previous image failure.
    setRenderedPreview(preview);
    setImageFailed(false);
  }
  const { dialogRef, onKeyDown } = useDialogFocus(
    onClose,
    returnFocusTarget,
    fallbackFocusTarget,
  );
  return (
    <div className="dialog-backdrop">
      <section
        ref={dialogRef}
        className="preview-dialog"
        aria-label={`Preview ${preview.item.name}`}
        aria-modal="true"
        role="dialog"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <header>
          <div>
            <strong>{preview.item.name}</strong>
            <span>{preview.item.display_path}</span>
          </div>
          <button
            aria-label="Close preview"
            className="quiet-button"
            onClick={onClose}
            type="button"
          >
            Close
          </button>
        </header>
        {preview.data.kind === "image" ? (
          imageFailed ? (
            <p className="text-preview" role="status">
              Preview image unavailable. You can still download the file.
            </p>
          ) : (
            <img
              className="preview-image"
              src={preview.data.thumbnail_url}
              alt={`Preview of ${preview.item.name}`}
              onError={() => setImageFailed(true)}
            />
          )
        ) : (
          <pre className="text-preview">{preview.data.content}</pre>
        )}
        <div className="preview-actions">
          <a
            href={`/api/files/${encodeURIComponent(preview.item.ref)}/download`}
          >
            Download
          </a>
          <span>{preview.item.mime_type ?? "Unknown type"}</span>
        </div>
      </section>
    </div>
  );
}

function TrashDialog({
  review,
  operation,
  returnFocusTarget,
  fallbackFocusTarget,
  busy,
  onClose,
  onConfirm,
}: {
  review: TrashReview;
  operation: Operation | null;
  returnFocusTarget: HTMLElement | null;
  fallbackFocusTarget: HTMLElement | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { dialogRef, onKeyDown } = useDialogFocus(
    onClose,
    returnFocusTarget,
    fallbackFocusTarget,
  );
  return (
    <div className="dialog-backdrop">
      <section
        ref={dialogRef}
        className="preview-dialog trash-dialog"
        aria-label="Review files to send to Trash"
        aria-modal="true"
        role="dialog"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <header>
          <div>
            <strong>
              {operation ? "Trash operation" : "Review selection"}
            </strong>
            <span>
              {operation
                ? `Status: ${operation.status}`
                : `${review.eligible_count} eligible · ${formatSize(review.eligible_bytes) ?? "size unknown"}`}
            </span>
          </div>
          <button
            className="quiet-button"
            disabled={busy}
            onClick={onClose}
            type="button"
          >
            Close
          </button>
        </header>
        <TrashReviewList review={review} operation={operation} />
        {!operation && (
          <p className="quiet">
            Only the listed eligible regular files will be sent to your system
            Trash. You can restore them using your desktop Trash.
          </p>
        )}
        {operation?.status === "unknown" && (
          <p className="error" role="alert">
            At least one result is uncertain. Do not retry it; inspect the
            system Trash and review the affected file.
          </p>
        )}
        <TrashDialogActions
          review={review}
          operation={operation}
          busy={busy}
          onConfirm={onConfirm}
          onClose={onClose}
        />
      </section>
    </div>
  );
}

export function useDialogFocus(
  onClose: () => void,
  returnFocusTarget: HTMLElement | null,
  fallbackFocusTarget: HTMLElement | null,
) {
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previousFocus =
      returnFocusTarget ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
    const dialog = dialogRef.current;
    if (!dialog) return;
    const firstFocusable = getDialogFocusableElements(dialog)[0];
    (firstFocusable ?? dialog).focus();
    return () => {
      if (previousFocus?.isConnected && !previousFocus.matches(":disabled")) {
        previousFocus.focus();
      } else {
        fallbackFocusTarget?.focus();
      }
    };
  }, [fallbackFocusTarget, returnFocusTarget]);

  function onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = getDialogFocusableElements(dialog);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) {
      event.preventDefault();
      dialog.focus();
    } else if (
      (event.shiftKey && document.activeElement === first) ||
      (!dialog.contains(document.activeElement) && event.shiftKey)
    ) {
      event.preventDefault();
      last.focus();
    } else if (
      (!event.shiftKey && document.activeElement === last) ||
      (!dialog.contains(document.activeElement) && !event.shiftKey)
    ) {
      event.preventDefault();
      first.focus();
    }
  }

  return { dialogRef, onKeyDown };
}

function getDialogFocusableElements(dialog: HTMLElement): HTMLElement[] {
  const selector =
    'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(dialog.querySelectorAll<HTMLElement>(selector)).filter(
    (element) =>
      element.getClientRects().length > 0 &&
      window.getComputedStyle(element).visibility !== "hidden",
  );
}

function TrashReviewList({
  review,
  operation,
}: {
  review: TrashReview;
  operation: Operation | null;
}) {
  return (
    <div className="trash-review-list">
      {operation
        ? operation.items.map((item) => (
            <article className="trash-review-item" key={item.ref}>
              <strong>{item.name}</strong>
              <span>{item.display_path}</span>
              <span className="quiet">{item.outcome}</span>
              {item.reason && <span className="error">{item.reason}</span>}
            </article>
          ))
        : review.items.map((item) => (
            <article className="trash-review-item" key={item.ref}>
              <strong>{item.name}</strong>
              <span>{item.local_path ?? item.display_path}</span>
              <span className={item.eligible ? "quiet" : "error"}>
                {item.eligible
                  ? `${formatSize(item.size_bytes) ?? "size unknown"} · eligible`
                  : (item.reason ?? "not eligible")}
              </span>
            </article>
          ))}
    </div>
  );
}

function TrashDialogActions({
  review,
  operation,
  busy,
  onConfirm,
  onClose,
}: {
  review: TrashReview;
  operation: Operation | null;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <footer className="trash-dialog-actions">
      {!operation && (
        <button
          className="primary-button"
          disabled={busy || !review.intent_id}
          onClick={onConfirm}
          type="button"
        >
          {busy ? "Working…" : `Confirm send ${review.eligible_count} to Trash`}
        </button>
      )}
      {operation && operation.status !== "committing" && (
        <button className="secondary-button" onClick={onClose} type="button">
          Done
        </button>
      )}
    </footer>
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
