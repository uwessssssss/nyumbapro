"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * One feedback vocabulary for the whole product.
 *
 * Before this, 27 surfaces each rolled their own toast with a hardcoded dismiss
 * time — seven different durations across the app (3.5s to 8s). The same kind of
 * confirmation vanished at a different speed depending on which page you were on,
 * which is exactly the sort of thing that makes software feel assembled rather
 * than designed.
 *
 * Duration is now proportional to reading time: a four-word confirmation clears
 * quickly, a sentence explaining what was skipped and why stays long enough to
 * actually read. Two surfaces already hand-rolled a `long` flag for results worth
 * dwelling on; that's preserved as an explicit argument.
 *
 * Each persona keeps its own toast styling — the palettes are meant to differ.
 * What's shared is the timing and the behaviour.
 */

const MIN_MS = 2_800;
const PER_CHAR_MS = 45;
const MAX_MS = 9_000;
const LONG_MS = 15_000;

export function toastDuration(message: string, long = false): number {
  if (long) return LONG_MS;
  return Math.min(MAX_MS, MIN_MS + message.length * PER_CHAR_MS);
}

export function useToast() {
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((raw: string, long = false) => {
    // A server reply without a message must not crash the toast.
    const message = typeof raw === "string" && raw.trim() ? raw : "Done.";
    // A second message replaces the first cleanly instead of racing it — the
    // older timer would otherwise clear the newer message early.
    if (timer.current) clearTimeout(timer.current);
    setToast(message);
    timer.current = setTimeout(() => setToast(null), toastDuration(message, long));
  }, []);

  const dismiss = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setToast(null);
  }, []);

  // Don't fire a state update after the page has gone.
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return { toast, flash, dismiss, setToast };
}
