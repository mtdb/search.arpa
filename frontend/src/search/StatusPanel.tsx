import type { Capabilities, IndexStatus } from "./types";

interface StatusPanelProps {
  capabilities: Capabilities | null;
  indexStatus: IndexStatus | null;
  error: string | null;
  reconcileBusy: boolean;
  reconcileNotice: string | null;
  refreshBusy: boolean;
  refreshNotice: string | null;
  onReconcile: () => void;
  onRefresh: () => void;
}

export function StatusPanel({
  capabilities,
  indexStatus,
  error,
  reconcileBusy,
  reconcileNotice,
  refreshBusy,
  refreshNotice,
  onReconcile,
  onRefresh,
}: StatusPanelProps) {
  return (
    <aside className="status-panel" aria-label="Connection status">
      <StatusSummary
        capabilities={capabilities}
        indexStatus={indexStatus}
        error={error}
      />
      <span>
        {capabilities?.features.visual_search
          ? "Visual search is ready with the configured local CLIP assets. Trash is "
          : "Visual search needs a registered 512-value CLIP model and local encoder/tokenizer files. Trash is "}
        {capabilities?.features.trash
          ? "enabled for mapped files."
          : "disabled."}
      </span>
      {capabilities?.features.reconcile && (
        <ReconcileControls
          busy={reconcileBusy}
          notice={reconcileNotice}
          onReconcile={onReconcile}
        />
      )}
      {capabilities?.features.refresh && indexStatus?.refresh_available && (
        <RefreshControls
          busy={refreshBusy}
          disabled={reconcileBusy}
          notice={refreshNotice}
          onRefresh={onRefresh}
        />
      )}
    </aside>
  );
}

function StatusSummary({
  capabilities,
  indexStatus,
  error,
}: Pick<StatusPanelProps, "capabilities" | "indexStatus" | "error">) {
  return (
    <>
      <strong>
        {capabilities?.upstream_reachable
          ? "sist2 reachable"
          : "Checking sist2"}
      </strong>
      {capabilities && (
        <span>
          {capabilities.backend} · version {capabilities.version}
        </span>
      )}
      {capabilities && (
        <span>
          {capabilities.indices.length} configured index
          {capabilities.indices.length === 1 ? "" : "es"}
        </span>
      )}
      {capabilities && capabilities.models.length > 0 && (
        <span>
          Registered models:{" "}
          {capabilities.models.map((model) => model.name).join(", ")}.{" "}
          {capabilities.features.visual_search
            ? "Local CLIP assets are configured."
            : "Local inference assets are not configured."}
        </span>
      )}
      {capabilities?.features.reason && (
        <span>{capabilities.features.reason}</span>
      )}
      {indexStatus && (
        <span>
          {indexStatus.pending_reconciliation === 0
            ? "No stale results awaiting reconciliation."
            : `${indexStatus.pending_reconciliation} stale result${indexStatus.pending_reconciliation === 1 ? "" : "s"} awaiting reconciliation.`}
        </span>
      )}
      {!capabilities && error && <span className="error">{error}</span>}
    </>
  );
}

function ReconcileControls({
  busy,
  notice,
  onReconcile,
}: {
  busy: boolean;
  notice: string | null;
  onReconcile: () => void;
}) {
  return (
    <>
      <button
        className="quiet-button"
        disabled={busy}
        onClick={onReconcile}
        type="button"
      >
        {busy ? "Reconciling…" : "Reconcile stale results"}
      </button>
      {notice && <span role="status">{notice}</span>}
      <span>
        This checks known stale document IDs after you refresh the index using
        your normal sist2 workflow.
      </span>
    </>
  );
}

function RefreshControls({
  busy,
  disabled,
  notice,
  onRefresh,
}: {
  busy: boolean;
  disabled: boolean;
  notice: string | null;
  onRefresh: () => void;
}) {
  return (
    <>
      <button
        className="quiet-button"
        disabled={busy || disabled}
        onClick={onRefresh}
        type="button"
      >
        {busy ? "Refreshing…" : "Run configured refresh"}
      </button>
      <span>Runs the operator-configured command for this local index.</span>
      {notice && <span role="status">{notice}</span>}
    </>
  );
}
