// The short line the status bar shows for a few seconds: a confirmation of something that happened (a view saved) or a hint about
// something the user asked for that did not happen (an empty key). One owner, so a new line replaces the old one and its timer.
// While the pointer or the keyboard focus is on the line (to read it, to select it, to press "Copy") the timer stands still.
import { useCallback, useEffect, useRef, useState } from "react";

/** One line the status bar shows for a few seconds. */
export interface StatusMessage {
  text: string;
  /** "info" for a confirmation, "warning" for something the user asked for that did not happen. */
  tone: "info" | "warning";
}

const CONFIRM_MS = 4000;
const WARNING_MS = 6000;

export interface StatusLine {
  /** The line to show, or null when there is none. */
  message: StatusMessage | null;
  show: (next: StatusMessage) => void;
  /** Takes this line away before its time, if it is still the one shown. */
  drop: (said: StatusMessage) => void;
  /** True while the user is on the line: it stays; false: it runs out its time again. */
  hold: (held: boolean) => void;
}

export function useStatusLine(): StatusLine {
  const [message, setMessage] = useState<StatusMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = useRef<StatusMessage | null>(null);

  const arm = useCallback((next: StatusMessage) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(
      () => {
        current.current = null;
        setMessage(null);
      },
      next.tone === "info" ? CONFIRM_MS : WARNING_MS,
    );
  }, []);

  const show = useCallback(
    (next: StatusMessage) => {
      current.current = next;
      setMessage(next);
      arm(next);
    },
    [arm],
  );

  const drop = useCallback((said: StatusMessage) => {
    if (current.current !== said) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    current.current = null;
    setMessage(null);
  }, []);

  const hold = useCallback(
    (held: boolean) => {
      if (held) {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
      } else if (current.current) arm(current.current);
    },
    [arm],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return { message, show, drop, hold };
}
