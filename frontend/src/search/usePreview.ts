import { useCallback, useState } from "react";
import { api } from "./api";
import type { Preview, SearchItem, Session } from "./types";

export function usePreview(session: Session | null) {
  const [preview, setPreview] = useState<{
    item: SearchItem;
    data: Preview;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = useCallback(
    async (item: SearchItem) => {
      const csrf = session?.csrf_token;
      if (!csrf) return;
      setLoading(true);
      setError(null);
      try {
        setPreview({ item, data: await api.preview(csrf, item.ref) });
      } catch (reason) {
        setError(
          reason instanceof Error ? reason.message : "Preview unavailable.",
        );
      } finally {
        setLoading(false);
      }
    },
    [session],
  );

  return { preview, setPreview, loading, error, setError, open };
}
