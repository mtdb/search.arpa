import { useState } from "react";
import { AuthenticatedApp } from "./AuthenticatedApp";
import { LoadingScreen, LoginScreen } from "./AuthScreens";
import type { SearchItem } from "./types";
import { useSelection, useTrashActions } from "./useFileActions";
import { useIndexMaintenance } from "./useIndexMaintenance";
import { useLogout } from "./useLogout";
import { usePreview } from "./usePreview";
import { useSearchController } from "./useSearchController";
import { useSessionAuth } from "./useSessionAuth";

function App() {
  const auth = useSessionAuth();
  const [items, setItems] = useState<SearchItem[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const selection = useSelection(items);
  const search = useSearchController({
    session: auth.session,
    setItems,
    clearSelection: selection.clearSelection,
    resetSelectionAnchor: selection.resetSelectionAnchor,
  });
  const trash = useTrashActions({
    selectedItems: selection.selectedItems,
    clearSelection: selection.clearSelection,
    session: auth.session,
    setItems,
    reloadIndexStatus: search.reloadIndexStatus,
  });
  const maintenance = useIndexMaintenance({
    session: auth.session,
    capabilities: search.capabilities,
    query: search.query,
    view: search.view,
    sort: search.selectedSort,
    filtersFor: search.filtersFor,
    reloadIndexStatus: search.reloadIndexStatus,
    performSearch: search.performSearch,
  });
  const preview = usePreview(auth.session);
  const logout = useLogout({
    session: auth.session,
    setSession: auth.setSession,
    setCapabilities: search.setCapabilities,
    setFacets: search.setFacets,
    setIndexStatus: search.setIndexStatus,
    setItems,
    setWarnings: search.setWarnings,
    clearSelection: selection.clearSelection,
    setError: search.setError,
  });

  if (!auth.session) return <LoadingScreen />;
  if (!auth.session.authenticated) {
    return (
      <LoginScreen
        secret={auth.secret}
        error={auth.loginError}
        onSecretChange={auth.setSecret}
        onSubmit={auth.login}
      />
    );
  }

  return (
    <AuthenticatedApp
      items={items}
      search={search}
      selection={selection}
      trash={trash}
      maintenance={maintenance}
      preview={preview}
      showSettings={showSettings}
      setShowSettings={setShowSettings}
      logout={logout}
    />
  );
}

export { App };
