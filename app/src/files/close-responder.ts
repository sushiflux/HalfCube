// The page side of the close question ("may this window close?"), kept free of Electron so the rules are unit-testable; the
// preload script wires `send` to ipcRenderer.
//
// Rules:
// - A handler decides; while it runs the main process waits (it was told with an "ack"). A handler that throws, or answers
//   anything but `false`, lets the window close: a bug must not trap the user.
// - Without a handler nobody can have decided about unsaved work (the page is still loading, or no file functions exist), so the
//   window may close, but its autosave entries stay (`keepBackups`): they are what the next start offers.
// - A crashed page (the React error boundary) answers like a page without a handler, whatever handler is registered: its
//   "Save changes?" dialog is gone with the crash, a question to it could never be answered.
import type { CloseHandler } from "./types.ts";

export interface CloseResponderPorts {
  /** Tells the main process the question arrived, so it stops its timeout while the user decides. */
  ack(requestId: string): void;
  /** The decision. `keepBackups` true: close, but nobody decided about the unsaved work. */
  answer(requestId: string, allow: boolean, keepBackups: boolean): void;
}

export interface CloseResponder {
  /** Registers the page's handler (a new one replaces the old); returns the function that removes it. */
  setHandler(handler: CloseHandler): () => void;
  /** The page crashed: from now on every question is answered "close, keep the backups". */
  markCrashed(): void;
  /** The main process asks. */
  onQuery(requestId: string): void;
}

export function createCloseResponder(ports: CloseResponderPorts): CloseResponder {
  let handler: CloseHandler | undefined;
  let crashed = false;
  return {
    setHandler(next) {
      handler = next;
      return () => {
        if (handler === next) handler = undefined;
      };
    },
    markCrashed() {
      crashed = true;
    },
    onQuery(requestId) {
      const current = handler;
      if (crashed || !current) {
        ports.answer(requestId, true, true);
        return;
      }
      ports.ack(requestId);
      void Promise.resolve()
        .then(current)
        .then((allow) => allow !== false, () => true)
        .then((allow) => ports.answer(requestId, allow, false));
    },
  };
}
