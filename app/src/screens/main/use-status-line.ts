// The short line the status bar shows for a few seconds: a confirmation of something that happened (a view saved) or a hint about
// something the user asked for that did not happen (an empty key). One owner, so a new line replaces the old one and its timer.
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
}

export function useStatusLine(): StatusLine {
  const [message, setMessage] = useState<StatusMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((next: StatusMessage) => {
    if (timer.current) clearTimeout(timer.current);
    setMessage(next);
    timer.current = setTimeout(() => setMessage(null), next.tone === "info" ? CONFIRM_MS : WARNING_MS);
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return { message, show };
}
