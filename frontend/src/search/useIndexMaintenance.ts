import { useCallback, useState } from "react";
import { api } from "./api";
import type { Capabilities, Session } from "./types";
import type { SearchView } from "./useSearchController";

interface IndexMaintenanceOptions {
  session: Session | null;
  capabilities: Capabilities | null;
  query: string;
  view: SearchView;
  reloadIndexStatus: () => Promise<void>;
  performSearch: (query: string, view: SearchView) => Promise<void>;
}

export function useIndexMaintenance({
  session,
  capabilities,
  query,
  view,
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
      if (query.trim()) void performSearch(query, view);
    } catch (reason) {
      setReconcileNotice(message(reason, "Reconciliation failed."));
    } finally {
      setReconcileBusy(false);
    }
  }, [performSearch, query, reconcileBusy, reloadIndexStatus, session, view]);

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
      if (query.trim()) void performSearch(query, view);
    } catch (reason) {
      setRefreshNotice(message(reason, "Refresh failed."));
    } finally {
      setRefreshBusy(false);
    }
  }, [
    capabilities,
    performSearch,
    query,
    refreshBusy,
    reloadIndexStatus,
    session,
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
