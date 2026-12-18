// Which of the dialogs the manual has a section for are open right now. The windows that keep their own open state (the import and export dialogs, the parameters window)
// report it here, so the help can pick the section of the thing the reader is looking at without those windows knowing about the help.
import { useSyncExternalStore } from "react";

export type HelpDialog = "parameters" | "importing" | "exporting";

type Open = Readonly<Record<HelpDialog, boolean>>;

let state: Open = { parameters: false, importing: false, exporting: false };
const listeners = new Set<() => void>();

/** Called by a window when it opens or closes. */
export function setHelpDialogOpen(dialog: HelpDialog, open: boolean): void {
  if (state[dialog] === open) return;
  state = { ...state, [dialog]: open };
  for (const listener of listeners) listener();
}

export function useHelpDialogs(): Open {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
}
