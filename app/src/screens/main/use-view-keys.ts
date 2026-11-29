// The digit keys as saved camera views, wired to the window: listens for Ctrl + digit and the digit alone and hands them to the view
// actions (use-view-actions.ts), which run the commands and tell the status bar what happened.
import { useEffect } from "react";
import { keysBelongToTarget } from "../../ui/typing-target.ts";
import type { ViewActions } from "./use-view-actions.ts";
import { viewKeyAction } from "./view-keys.ts";

export type { StatusMessage } from "./use-status-line.ts";

export interface ViewKeysOptions {
  actions: Pick<ViewActions, "saveOnKey" | "recallKey">;
  /** True while a sketch tool is under way (its digits are typed values). Read when a key arrives. */
  sketchToolRunning: () => boolean;
}

export function useViewKeys({ actions, sketchToolRunning }: ViewKeysOptions): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const action = viewKeyAction(event, {
        keysBelongToTarget: keysBelongToTarget(event.target),
        inert: document.getElementById("root")?.hasAttribute("inert") ?? false,
        sketchToolRunning: sketchToolRunning(),
      });
      if (!action) return;
      // Ours: keep Chromium from using the key (Ctrl + 0 resets the page zoom there) and anything behind this handler from seeing it.
      event.preventDefault();
      void (action.kind === "save" ? actions.saveOnKey(action.key, "shortcut") : actions.recallKey(action.key, "shortcut"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions, sketchToolRunning]);
}
