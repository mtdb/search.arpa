import type { Dispatch, SetStateAction } from "react";
import { useCallback, useRef, useState } from "react";
import { api } from "./api";
import { createIdempotencyKey } from "./idempotency-key";
import type { Operation, SearchItem, Session, TrashReview } from "./types";

export function useSelection(items: SearchItem[]) {
  const [selectedItems, setSelectedItems] = useState<SearchItem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const selectionAnchorRef = useRef<string | null>(null);

  const clearSelection = useCallback(() => {
    selectionAnchorRef.current = null;
    setSelectedItems([]);
  }, []);
  const resetSelectionAnchor = useCallback(() => {
    selectionAnchorRef.current = null;
  }, []);

  const toggleSelection = useCallback(
    (item: SearchItem, checked: boolean, shiftKey = false) => {
      setNotice(null);
      if (!checked) {
        setSelectedItems((previous) =>
          previous.filter((selected) => selected.ref !== item.ref),
        );
        return;
      }
      const currentIndex = items.findIndex(
        (candidate) => candidate.ref === item.ref,
      );
      const anchorIndex = items.findIndex(
        (candidate) => candidate.ref === selectionAnchorRef.current,
      );
      if (shiftKey && anchorIndex >= 0 && currentIndex >= 0) {
        const start = Math.min(anchorIndex, currentIndex);
        const end = Math.max(anchorIndex, currentIndex);
        const range = items
          .slice(start, end + 1)
          .filter((candidate) => candidate.actions.trash);
        setSelectedItems((previous) => addWithinLimit(previous, range));
        return;
      }
      selectionAnchorRef.current = item.ref;
      if (selectedItems.some((selected) => selected.ref === item.ref)) return;
      if (selectedItems.length >= 200) {
        setNotice("Selection is limited to 200 files.");
        return;
      }
      setSelectedItems((previous) => [...previous, item]);
    },
    [items, selectedItems],
  );

  const selectCurrentPage = useCallback(() => {
    const available = items.filter((item) => item.actions.trash);
    selectionAnchorRef.current = available[0]?.ref ?? null;
    setSelectedItems((previous) => addWithinLimit(previous, available));
  }, [items]);

  return {
    selectedItems,
    clearSelection,
    resetSelectionAnchor,
    toggleSelection,
    selectCurrentPage,
    selectionNotice: notice,
    setSelectionNotice: setNotice,
  };
}

interface TrashActionsOptions {
  selectedItems: SearchItem[];
  clearSelection: () => void;
  session: Session | null;
  setItems: Dispatch<SetStateAction<SearchItem[]>>;
  reloadIndexStatus: () => Promise<void>;
}

export function useTrashActions({
  selectedItems,
  clearSelection,
  session,
  setItems,
  reloadIndexStatus,
}: TrashActionsOptions) {
  const [trashReview, setTrashReview] = useState<TrashReview | null>(null);
  const [trashOperation, setTrashOperation] = useState<Operation | null>(null);
  const [trashBusy, setTrashBusy] = useState(false);
  const [trashNotice, setTrashNotice] = useState<string | null>(null);

  const prepareTrash = useCallback(async () => {
    const csrf = session?.csrf_token;
    if (!csrf || selectedItems.length === 0) return;
    setTrashBusy(true);
    setTrashNotice(null);
    setTrashOperation(null);
    try {
      const review = await api.prepareTrash(
        csrf,
        selectedItems.map((item) => item.ref),
      );
      setTrashReview(review);
    } catch (reason) {
      setTrashNotice(
        reason instanceof Error
          ? reason.message
          : "Could not review these files.",
      );
    } finally {
      setTrashBusy(false);
    }
  }, [selectedItems, session]);

  const confirmTrash = useCallback(async () => {
    const csrf = session?.csrf_token;
    const intentId = trashReview?.intent_id;
    if (!csrf || !intentId) return;
    setTrashBusy(true);
    setTrashNotice(null);
    try {
      let operation = await api.commitTrash(
        csrf,
        intentId,
        createIdempotencyKey(),
      );
      setTrashOperation(operation);
      while (operation.status === "committing") {
        await new Promise((resolve) => window.setTimeout(resolve, 500));
        operation = await api.operation(csrf, operation.operation_id);
        setTrashOperation(operation);
      }
      const completedRefs = new Set(
        operation.items
          .filter((item) => item.outcome === "trashed")
          .map((item) => item.ref),
      );
      setItems((previous) =>
        previous.filter((item) => !completedRefs.has(item.ref)),
      );
      clearSelection();
      setTrashNotice(operationNotice(operation, completedRefs.size));
      await reloadIndexStatus();
    } catch (reason) {
      setTrashNotice(
        reason instanceof Error ? reason.message : "Trash operation failed.",
      );
    } finally {
      setTrashBusy(false);
    }
  }, [clearSelection, reloadIndexStatus, session, setItems, trashReview]);

  const closeTrashReview = useCallback(() => {
    setTrashReview(null);
    setTrashOperation(null);
  }, []);

  return {
    trashReview,
    trashOperation,
    trashBusy,
    trashNotice,
    setTrashNotice,
    prepareTrash,
    confirmTrash,
    closeTrashReview,
  };
}

function addWithinLimit(
  previous: SearchItem[],
  additions: SearchItem[],
): SearchItem[] {
  const byRef = new Map(previous.map((item) => [item.ref, item]));
  for (const item of additions) {
    if (byRef.size >= 200) break;
    byRef.set(item.ref, item);
  }
  return [...byRef.values()];
}

function operationNotice(operation: Operation, completedCount: number): string {
  if (operation.status === "unknown") {
    return "Some outcomes need review. Check the operation details and system Trash.";
  }
  const noun = completedCount === 1 ? "file" : "files";
  return `${completedCount} ${noun} sent to system Trash. sist2 totals may remain stale until refresh.`;
}
