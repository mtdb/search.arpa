import type { Dispatch, SetStateAction } from "react";
import { useCallback } from "react";
import { api } from "./api";
import type {
  Capabilities,
  Facets,
  IndexStatus,
  SearchItem,
  Session,
} from "./types";

interface LogoutOptions {
  session: Session | null;
  setSession: (session: Session) => void;
  setCapabilities: (value: Capabilities | null) => void;
  setFacets: (value: Facets | null) => void;
  setIndexStatus: (value: IndexStatus | null) => void;
  setItems: Dispatch<SetStateAction<SearchItem[]>>;
  setWarnings: (value: string[]) => void;
  clearSelection: () => void;
  setError: (value: string) => void;
}

export function useLogout({
  session,
  setSession,
  setCapabilities,
  setFacets,
  setIndexStatus,
  setItems,
  setWarnings,
  clearSelection,
  setError,
}: LogoutOptions) {
  return useCallback(async () => {
    const csrf = session?.csrf_token;
    if (!csrf) return;
    try {
      await api.logout(csrf);
      resetLocalSearch({
        setSession,
        setCapabilities,
        setFacets,
        setIndexStatus,
        setItems,
        setWarnings,
        clearSelection,
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Sign-out failed.");
    }
  }, [
    clearSelection,
    session,
    setCapabilities,
    setError,
    setFacets,
    setIndexStatus,
    setItems,
    setSession,
    setWarnings,
  ]);
}

function resetLocalSearch(
  options: Omit<LogoutOptions, "session" | "setError">,
) {
  options.setSession({ authenticated: false, csrf_token: null });
  options.setCapabilities(null);
  options.setFacets(null);
  options.setIndexStatus(null);
  options.setItems([]);
  options.setWarnings([]);
  options.clearSelection();
  window.history.replaceState({}, "", "/");
}
