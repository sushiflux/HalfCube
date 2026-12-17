// The words of the "still computing" notice: which work runs, for how long, and what "Abbrechen" does with it. Pure:
// the engine client's busy state and the time in, text out. The notice shows only after BUSY_NOTICE_DELAY_MS, so ordinary work
// (sketches up to about 1,000 constraints take under a second) never makes it flicker.
import type { BusyState, EngineProgress } from "../../engine/client.ts";
import type { Translate } from "../../i18n/core.ts";

export const BUSY_NOTICE_DELAY_MS = 2000;

export interface BusyNoticeText {
  /** "Das Modell wird berechnet … 3 s", with "· Schritt 212 von 545" once the engine says how far it is. */
  title: string;
  /** What "Abbrechen" does; null when there is nothing to add. */
  hint: string | null;
  /** The user already cancelled: the button shows "Wird abgebrochen …" and is disabled. */
  cancelling: boolean;
}

export interface BusyNoticeContext {
  /** Name of the open document ("Halter.hcube", or "Unbenannt"), for a document that was just opened. */
  documentName: string;
  /** The open document has unsaved work (a restored backup): cancelling keeps it open instead of closing it. */
  dirty: boolean;
}

/** "Schritt 212 von 545": the piece the engine works on now (one more than it has finished). */
function progressText(t: Translate, { phase, done, total }: EngineProgress): string {
  const key = phase === "steps" ? "engineWatch.busy.progressSteps" : phase === "bodies" ? "engineWatch.busy.progressBodies" : "engineWatch.busy.progressPairs";
  return t(key, { n: Math.min(done + 1, total), total });
}

/** The notice for the busy state at `now`, or null while there is none or it has run for less than BUSY_NOTICE_DELAY_MS. */
export function busyNoticeText(t: Translate, busy: BusyState | null, now: number, context: BusyNoticeContext): BusyNoticeText | null {
  if (!busy) return null;
  const elapsed = now - busy.since;
  if (elapsed < BUSY_NOTICE_DELAY_MS) return null;
  const s = Math.floor(elapsed / 1000);
  const { kind } = busy.context;
  let title: string;
  let hint: string | null;
  if (kind === "model") {
    title = t("engineWatch.busy.model", { s });
    hint = t("engineWatch.busy.modelHint");
  } else if (kind === "restored") {
    // A state that was brought back after a cancel: cancelling it again does not undo anything, the document stays as it is.
    title = t("engineWatch.busy.model", { s });
    hint = t("engineWatch.busy.restoredHint");
  } else if (kind === "open") {
    title = t("engineWatch.busy.open", { s, name: busy.context.name ?? context.documentName });
    hint = t(context.dirty ? "engineWatch.busy.restoreHint" : "engineWatch.busy.openHint");
  } else if (kind === "sketch") {
    title = t("engineWatch.busy.sketch", { s });
    hint = t("engineWatch.busy.sketchHint");
  } else {
    title = t("engineWatch.busy.other", { s });
    hint = null;
  }
  if (busy.progress) title = `${title} · ${progressText(t, busy.progress)}`;
  return { title, hint, cancelling: busy.cancelling };
}
