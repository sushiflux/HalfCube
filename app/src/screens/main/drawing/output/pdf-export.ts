// The decisions of the output window that need the state of the drawing: when it may be used and why not, what has to be said before the file is made, and the name it starts with.
import { lockedReason } from "../../../../platform-limits.ts";
import type { DrawingProblem, DrawingState } from "../../../../drawing/service.ts";
import type { SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { sanitizeFileName } from "../../../../export/export-file.ts";
import { drawingFailure, sheetNotices } from "../drawing-words.ts";

/** Why the button does nothing now; undefined: it works. The same sheet that is shown is the one that is written. */
export function pdfBlocked(t: Translate, at: { drawingId: string | null; creating: boolean; state: DrawingState }): string | undefined {
  const locked = lockedReason("workspace", "drawing");
  if (locked !== undefined) return locked;
  if (at.drawingId === null) return t("main.drawingOutput.blocked.noSheet");
  const { state } = at;
  if (at.creating || state.drawing !== at.drawingId) return t("main.drawingOutput.blocked.calculating");
  return sheetBlocked(t, state);
}

/** Why the shown sheet cannot be written into a file yet; undefined: it can. */
export function sheetBlocked(t: Translate, state: DrawingState): string | undefined {
  if (state.phase === "failed") return state.problem?.code === "nothing_shown" ? t("main.drawingOutput.blocked.nothingShown") : t("main.drawingOutput.blocked.failed");
  if (state.phase !== "ready" || state.stale.size > 0 || !state.scene || state.scene.pending) return t("main.drawingOutput.blocked.calculating");
  return undefined;
}

/** Why a sheet is not among the pages of the file. */
export const missingReason = (t: Translate, problem: DrawingProblem): string => drawingFailure(t, problem)?.headline ?? t("main.drawingOutput.blocked.nothingShown");

export interface PdfNote {
  readonly id: string;
  /** "important": something is not in the file or not yet agreed to. */
  readonly tone: "important" | "remark";
  readonly text: string;
}

/** What has to be said before the sheet is handed on, the heavy things first. Saving stays possible. */
export function pdfNotes(t: Translate, scene: SheetScene, viewName: (view: string) => string): PdfNote[] {
  const n = "main.drawingOutput.notes";
  const count = (kind: string) => scene.warnings.filter((w) => w.kind === kind).length;
  const many = (key: "lost" | "notShown" | "changed", value: number): string => (value === 1 ? t(`${n}.${key}One`) : t(`${n}.${key}Many`, { count: value }));
  const out: PdfNote[] = [];
  const notShown = scene.warnings.filter((w) => w.kind === "dimensionLost" && w.notShown).length;
  const lost = count("dimensionLost") - notShown;
  const changed = count("dimensionChanged");
  if (lost > 0) out.push({ id: "lost", tone: "important", text: many("lost", lost) });
  if (notShown > 0) out.push({ id: "notShown", tone: "important", text: many("notShown", notShown) });
  if (changed > 0) out.push({ id: "changed", tone: "important", text: many("changed", changed) });
  for (const notice of sheetNotices(t, scene, viewName)) out.push({ id: notice.id, tone: notice.tone === "error" ? "important" : "remark", text: notice.text });
  // The sheet on screen writes these two itself, the file does not.
  if (count("tooFine") > 0) out.push({ id: "tooFine", tone: "remark", text: t(`${n}.tooFine`) });
  if (count("unexplained") > 0) out.push({ id: "unexplained", tone: "remark", text: t(`${n}.unexplained`) });
  return out;
}

/** The scene as the file shows it: without what is only for the screen, and without the colours of changed values. */
export function paperScene(scene: SheetScene): SheetScene {
  return { ...scene, marks: scene.marks.filter((m) => !m.screenOnly), dimensions: new Map() };
}

/** The name the save dialog starts with: that of the drawing, without characters no file name holds. */
export const pdfFileName = (drawingName: string): string => `${sanitizeFileName(drawingName)}.pdf`;
