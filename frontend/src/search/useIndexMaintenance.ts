import { useCallback, useState } from "react";
import { api } from "./api";
import type { Capabilities, Session } from "./types";
import type { SearchView } from "./useSearchController";
import type { SearchFilters, SearchSort } from "./useSearchNavigation";

interface IndexMaintenanceOptions {
  session: Session | null;
  capabilities: Capabilities | null;
  query: string;
  view: SearchView;
  sort: SearchSort;
  filtersFor: (view: SearchView) => SearchFilters;
  reloadIndexStatus: () => Promise<void>;
  performSearch: (
    query: string,
    view: SearchView,
    cursor?: string | null,
    append?: boolean,
    filters?: SearchFilters,
    sort?: SearchSort,
  ) => Promise<void>;
}

export function useIndexMaintenance({
  session,
  capabilities,
  query,
  view,
  sort,
  filtersFor,
  reloadIndexStatus,
  performSearch,
}: IndexMaintenanceOptions) {
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [reconcileNotice, setReconcileNotice] = useState<string | null>(null);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);

  const reconcile = useCallback(async () => {
    const csrf = session?.csrf_token;
    if (!csrf || reconcileBusy) return;
    setReconcileBusy(true);
    setReconcileNotice(null);
    try {
      const result = await api.reconcile(csrf);
      setReconcileNotice(
        `Checked ${result.checked} indexed record${result.checked === 1 ? "" : "s"}; ` +
          `${result.reconciled} confirmed removed from the index; ` +
          `${result.pending} still pending.`,
      );
      await reloadIndexStatus();
      if (query.trim() || view === "large-files")
        void performSearch(query, view, null, false, filtersFor(view), sort);
    } catch (reason) {
      setReconcileNotice(message(reason, "Reconciliation failed."));
    } finally {
      setReconcileBusy(false);
    }
  }, [
    filtersFor,
    performSearch,
    query,
    reconcileBusy,
    reloadIndexStatus,
    session,
    sort,
    view,
  ]);

  const refresh = useCallback(async () => {
    const csrf = session?.csrf_token;
    if (!csrf || refreshBusy) return;
    setRefreshBusy(true);
    setRefreshNotice(null);
    try {
      await api.refresh(csrf);
      const message = await refreshNoticeText(csrf, capabilities);
      await reloadIndexStatus();
      setRefreshNotice(message);
      if (query.trim() || view === "large-files")
        void performSearch(query, view, null, false, filtersFor(view), sort);
    } catch (reason) {
      setRefreshNotice(message(reason, "Refresh failed."));
    } finally {
      setRefreshBusy(false);
    }
  }, [
    capabilities,
    filtersFor,
    performSearch,
    query,
    refreshBusy,
    reloadIndexStatus,
    session,
    sort,
    view,
  ]);

  return {
    reconcileBusy,
    reconcileNotice,
    reconcile,
    refreshBusy,
    refreshNotice,
    refresh,
  };
}

async function refreshNoticeText(
  csrf: string,
  capabilities: Capabilities | null,
): Promise<string> {
  if (!capabilities?.features.reconcile) return "Configured refresh completed.";
  const result = await api.reconcile(csrf);
  return `Configured refresh completed. Reconciled ${result.reconciled}; ${result.pending} still pending.`;
}

function message(reason: unknown, fallback: string): string {
  return reason instanceof Error ? reason.message : fallback;
}
