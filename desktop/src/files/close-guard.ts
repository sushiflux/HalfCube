// The close guard: before a window closes, the main process asks its page "may I close?" (unsaved changes), and the page
// answers allow or deny. No Electron import here, so the rules are unit-testable; files-ipc.ts wires it to the window.
//
// A plain close must never hang, so the guard fails open:
//  - the page has to pick the question up within `timeoutMs` ("ack"); a page without a handler (or a page that is still
//    loading, hung or crashed) does not, and the window closes anyway. A page without a handler answers "allow" at once.
//  - once the page acknowledged, there is no short limit: its handler may be waiting for the user ("Save changes?"). Three
//    things still end the wait so a later close can never be blocked for good: a navigation of the page (a reload throws
//    its handler away), the page hanging ("unresponsive"), and a long fallback timer. All three DROP the question without
//    closing the window: the user's close intent is stale, nothing is lost, and the next close asks again. Only a page
//    that is gone for good (process died) lets the window close, because nobody is left who could hold unsaved work.
//
// "Keep the backups": a window that closes without the page having decided about its unsaved work (page gone, page did not
// answer in time, question not sendable, or the page says so itself) must not lose its autosave entries, they are what the
// next start offers. The guard reports such a close through `onKeepBackups` before the window is closed. A close the page
// agreed to (the user chose Save or Discard) and a close during app.quit() (the update warning asked) do not report it.
//
// Cooperation with app.quit(): the updater's restart calls app.quit(), which fires "before-quit" before it closes the
// windows. From that moment the guard never vetoes: the engine is already stopped and an update may be scheduled, so a
// denied window would leave a half-ended program. The restart warning of the update window has asked the user before.
import { randomUUID } from "node:crypto";
import { IPC_FILES_CLOSE_QUERY } from "../../../app/src/files/types.ts";

/** How long the page has to pick up the question before the window closes anyway. */
export const CLOSE_ACK_TIMEOUT_MS = 3000;
/**
 * How long an acknowledged question may stay open before it is dropped. A user can leave a "Save changes?" dialog for a
 * coffee break or a meeting, so the value is far above that; it is only the last resort for a page that neither answers
 * nor navigates nor reports "unresponsive" (an event loop stuck in a way Chromium does not notice).
 */
export const CLOSE_ANSWER_TIMEOUT_MS = 30 * 60 * 1000;

export interface GuardTarget {
  /** The window's own id. */
  id: number;
  close(): void;
  isDestroyed(): boolean;
  webContents: {
    /** The web contents' id: only its page may answer. */
    id: number;
    isDestroyed(): boolean;
    /** True after the page's process died. */
    isGone(): boolean;
    send(channel: string, requestId: string): void;
  };
}

interface Pending {
  target: GuardTarget;
  requestId: string;
  acked: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
}

export interface CloseGuardOptions {
  timeoutMs?: number;
  /** Fallback for an acknowledged question (default CLOSE_ANSWER_TIMEOUT_MS). */
  answerTimeoutMs?: number;
  log: (line: string) => void;
  newRequestId?: () => string;
  /** The window of this web contents is about to close without the page's decision: its autosave entries must stay. */
  onKeepBackups?: (webContentsId: number) => void;
}

export class CloseGuard {
  private readonly options: CloseGuardOptions;
  private readonly pending = new Map<number, Pending>();
  /** Windows the page agreed to close; their next close event passes. */
  private readonly allowed = new Set<number>();
  private quitting = false;

  constructor(options: CloseGuardOptions) {
    this.options = options;
  }

  /** Called from the window's "close" event; `preventDefault` stops that close until the page has answered. */
  onWindowClose(target: GuardTarget, preventDefault: () => void): void {
    if (this.quitting || this.allowed.has(target.id)) return;
    if (target.webContents.isDestroyed()) return;
    if (target.webContents.isGone()) {
      // Nobody is left to ask; the unsaved work of a crashed page lives on in its autosave entries.
      this.options.onKeepBackups?.(target.webContents.id);
      return;
    }
    // A second click on the close button while the page still decides: keep waiting for that answer.
    if (this.pending.has(target.id)) {
      preventDefault();
      return;
    }
    const requestId = (this.options.newRequestId ?? randomUUID)();
    const entry: Pending = { target, requestId, acked: false, timer: undefined };
    preventDefault();
    this.pending.set(target.id, entry);
    entry.timer = setTimeout(() => {
      this.options.log("Schließen: Die Seite hat die Frage nicht angenommen, das Fenster wird trotzdem geschlossen.");
      this.finish(target.id, true, true);
    }, this.options.timeoutMs ?? CLOSE_ACK_TIMEOUT_MS);
    try {
      target.webContents.send(IPC_FILES_CLOSE_QUERY, requestId);
    } catch (error) {
      this.options.log(`Schließen: Die Frage konnte nicht gesendet werden (${error instanceof Error ? error.message : String(error)}).`);
      this.finish(target.id, true, true);
    }
  }

  private find(webContentsId: number, requestId: string): Pending | undefined {
    for (const entry of this.pending.values()) {
      if (entry.requestId === requestId && entry.target.webContents.id === webContentsId) return entry;
    }
    return undefined;
  }

  /** The page got the question and is deciding: from here on there is no time limit. */
  onAck(webContentsId: number, requestId: string): void {
    const entry = this.find(webContentsId, requestId);
    if (!entry) return;
    const target = entry.target;
    entry.acked = true;
    if (entry.timer !== undefined) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      this.options.log("Schließen: Die Seite hat die Frage nicht beantwortet, die Frage wird verworfen; das Fenster bleibt offen.");
      this.drop(target.id);
    }, this.options.answerTimeoutMs ?? CLOSE_ANSWER_TIMEOUT_MS);
  }

  /**
   * The page's decision. Answers for an unknown request, or from another window's page, are ignored. `keepBackups` is the
   * page saying "close, but nobody decided about my unsaved work" (a page without a handler, a crashed page).
   */
  onAnswer(webContentsId: number, requestId: string, allow: boolean, keepBackups = false): void {
    const entry = this.find(webContentsId, requestId);
    if (entry) this.finish(entry.target.id, allow, keepBackups);
  }

  /**
   * The question is dead without the window closing: the page navigated (its answer handler is gone) or hangs. The close
   * button works again at once; a late answer to the dropped question is ignored.
   */
  drop(windowId: number): void {
    const entry = this.pending.get(windowId);
    if (!entry) return;
    if (entry.timer !== undefined) clearTimeout(entry.timer);
    this.pending.delete(windowId);
  }

  /** The page's process died while it was asked: nobody is left to answer. */
  abandon(windowId: number): void {
    if (this.pending.has(windowId)) this.finish(windowId, true, true);
  }

  /** The program is quitting (app "before-quit"): nothing may veto from now on. */
  onBeforeQuit(): void {
    this.quitting = true;
    for (const id of [...this.pending.keys()]) this.finish(id, true, false);
  }

  /** The window is gone. */
  forget(windowId: number): void {
    const entry = this.pending.get(windowId);
    if (entry?.timer !== undefined) clearTimeout(entry.timer);
    this.pending.delete(windowId);
    this.allowed.delete(windowId);
  }

  private finish(windowId: number, allow: boolean, keepBackups: boolean): void {
    const entry = this.pending.get(windowId);
    if (!entry) return;
    if (entry.timer !== undefined) clearTimeout(entry.timer);
    this.pending.delete(windowId);
    if (!allow || entry.target.isDestroyed()) return;
    if (keepBackups) this.options.onKeepBackups?.(entry.target.webContents.id);
    this.allowed.add(windowId);
    entry.target.close();
  }
}
