// The asking for a dialog of the main window, shared by every dialog that is opened through a window event (the toolbar entry, the context menu and the
// command that opens it all send the same event). The window that opens the dialog sets handled; the window that cannot sets refused (why, in English, for
// commands and the AI interface) and refusedBy (what kept it, so the interface can say it in its own words). One shape, so the answers read the same.
import type { ClaimBlock } from "./workspace.ts";

/** What travels with the event of a dialog. */
export interface DialogRequest {
  /** Set by the window that opened the dialog (also when it was open already: nothing is left to do). */
  handled: boolean;
  /** Set by the window that cannot open it: the reason, in English. */
  refused?: string;
  /** Set with refused when the model preview or the window's tools are taken: what kept the dialog from opening. */
  refusedBy?: ClaimBlock["kind"];
}

/** The answer to a request: opened, or why not (reason in English, by: what kept it; absent: no window listened). */
export type DialogAnswer = { ok: true } | { ok: false; reason: string; by?: ClaimBlock["kind"] };

const NO_WINDOW = "No main window is listening.";

/** The reason a dialog cannot open now, in English: names what is in the way, and what to do about it. */
export function claimBlockText(block: ClaimBlock): string {
  switch (block.kind) {
    case "dialog":
      return `The ${block.dialog} dialog is open: confirm or close it first.`;
    case "sketch":
      return "A sketch is open: finish it first.";
    case "gesture":
      return "Another change is in progress: try again in a moment.";
  }
}

/** Marks the request as refused because of what is in the way. */
export function refuse(request: DialogRequest, block: ClaimBlock): void {
  request.refused = claimBlockText(block);
  request.refusedBy = block.kind;
}

/** Sends the event of a dialog with the request and reads the window's answer. Without a window (a test, a server) nothing listens. */
export function askForDialog<R extends DialogRequest>(eventName: string, detail: R): DialogAnswer {
  if (typeof window === "undefined") return { ok: false, reason: NO_WINDOW };
  window.dispatchEvent(new CustomEvent<R>(eventName, { detail }));
  if (detail.handled) return { ok: true };
  return { ok: false, reason: detail.refused ?? NO_WINDOW, ...(detail.refusedBy !== undefined ? { by: detail.refusedBy } : {}) };
}

/**
 * A dialog that takes the model preview for as long as it is open (material, appearance) answers a request: it opens when the claim succeeds
 * (claim takes it and keeps the release), otherwise the request is refused with what is in the way. Returns whether the dialog is to open now.
 */
export function answerClaiming(request: DialogRequest, workspace: { readonly claimBlock: ClaimBlock | null }, claim: () => boolean): boolean {
  const block = workspace.claimBlock;
  if (block !== null || !claim()) {
    refuse(request, block ?? { kind: "gesture" });
    return false;
  }
  request.handled = true;
  return true;
}

/**
 * A dialog that only reads the model and changes it as steps of its own (the bill of materials, the lists, the export, the parameters) answers a request:
 * it opens unless another dialog or function holds the preview (the list would show the preview). An open sketch or a gesture does not keep it from
 * opening. Returns whether the dialog is to open now.
 */
export function answerReading(request: DialogRequest, workspace: { readonly claimBlock: ClaimBlock | null }): boolean {
  const block = workspace.claimBlock;
  if (block?.kind === "dialog") {
    refuse(request, block);
    return false;
  }
  request.handled = true;
  return true;
}
