import type { Operation, Preview, SearchItem, TrashReview } from "./types";

interface SearchOverlaysProps {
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
        <PreviewDialog preview={props.preview} onClose={props.onClosePreview} />
      )}
      {props.trashReview && (
        <TrashDialog
          review={props.trashReview}
          operation={props.trashOperation}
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
  onClose,
}: {
  preview: { item: SearchItem; data: Preview };
  onClose: () => void;
}) {
  return (
    <div className="dialog-backdrop">
      <section
        className="preview-dialog"
        aria-label={`Preview ${preview.item.name}`}
        aria-modal="true"
        role="dialog"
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
          <img
            className="preview-image"
            src={preview.data.thumbnail_url}
            alt={preview.item.name}
          />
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
  busy,
  onClose,
  onConfirm,
}: {
  review: TrashReview;
  operation: Operation | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="dialog-backdrop">
      <section
        className="preview-dialog trash-dialog"
        aria-label="Review files to send to Trash"
        aria-modal="true"
        role="dialog"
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
