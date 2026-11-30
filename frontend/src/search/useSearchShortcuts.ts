import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { useEffect } from "react";
import type { Preview, SearchItem } from "./types";

interface ShortcutOptions {
  inputRef: MutableRefObject<HTMLInputElement | null>;
  preview: { item: SearchItem; data: Preview } | null;
  setPreview: Dispatch<
    SetStateAction<{ item: SearchItem; data: Preview } | null>
  >;
  setQuery: Dispatch<SetStateAction<string>>;
}

export function useSearchShortcuts({
  inputRef,
  preview,
  setPreview,
  setQuery,
}: ShortcutOptions) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const editing =
        target instanceof HTMLElement &&
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      focusSearchOnSlash(event, editing, Boolean(preview), inputRef);
      closePreviewOrClearSearch(event, preview, setPreview, setQuery, inputRef);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inputRef, preview, setPreview, setQuery]);
}

function focusSearchOnSlash(
  event: KeyboardEvent,
  editing: boolean,
  previewOpen: boolean,
  inputRef: MutableRefObject<HTMLInputElement | null>,
) {
  if (event.key !== "/" || editing || previewOpen) return;
  event.preventDefault();
  inputRef.current?.focus();
}

function closePreviewOrClearSearch(
  event: KeyboardEvent,
  preview: ShortcutOptions["preview"],
  setPreview: ShortcutOptions["setPreview"],
  setQuery: ShortcutOptions["setQuery"],
  inputRef: MutableRefObject<HTMLInputElement | null>,
) {
  if (event.key !== "Escape") return;
  if (preview) {
    setPreview(null);
    return;
  }
  if (document.activeElement === inputRef.current) setQuery("");
}
