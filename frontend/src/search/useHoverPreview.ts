import { useEffect, useRef, useState } from "react";

const HOVER_DELAY_MS = 350;

/**
 * Delays revealing a hover/focus preview so quick pointer passes do not flash
 * a tooltip, and clears any pending timer on unmount.
 */
export function useHoverPreview(enabled: boolean) {
  const [visible, setVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setVisible(false);
  };

  const show = () => {
    if (!enabled || timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      setVisible(true);
    }, HOVER_DELAY_MS);
  };

  return { visible: visible && enabled, show, hide };
}
