// A refusal on the status line belongs to the thing that was tried. As soon as the next thing is started it says nothing true any more and goes away, whatever
// time it had left: with the next press of a button or a key anywhere in the window. Reading and copying it, moving the focus and moving the sheet start nothing.
import { useCallback, useEffect, useRef } from "react";
import type { StatusMessage } from "../../use-status-line.ts";

/** Keys that start nothing by themselves. */
const IDLE_KEYS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock", "Tab"]);

/** Whether a press of a button or a key starts something new. `onLine`: it lies on the status line itself. */
export function startsSomething(event: { readonly type: string; readonly button?: number; readonly key?: string; readonly ctrlKey?: boolean; readonly repeat?: boolean }, onLine: boolean): boolean {
  if (onLine) return false;
  // The middle button moves the sheet.
  if (event.type === "pointerdown") return event.button !== 1;
  const key = event.key ?? "";
  return !event.repeat && !IDLE_KEYS.has(key) && !(event.ctrlKey && ["a", "c"].includes(key.toLowerCase()));
}

/** Says something on the status line; a refusal said this way goes away with the next thing that is started. `drop`: takes this line away if it is still the one shown. */
export function useRefusals(show: (message: StatusMessage) => void, drop: (message: StatusMessage) => void): (message: StatusMessage) => void {
  const standing = useRef<StatusMessage | null>(null);
  useEffect(() => {
    const next = (event: PointerEvent | KeyboardEvent) => {
      const said = standing.current;
      if (!said || !startsSomething(event, event.target instanceof Element && event.target.closest("[data-status-line]") !== null)) return;
      standing.current = null;
      drop(said);
    };
    window.addEventListener("pointerdown", next, true);
    window.addEventListener("keydown", next, true);
    return () => {
      window.removeEventListener("pointerdown", next, true);
      window.removeEventListener("keydown", next, true);
    };
  }, [drop]);
  return useCallback(
    (message) => {
      standing.current = message.tone === "warning" ? message : null;
      show(message);
    },
    [show],
  );
}
