// The pure part of "3D drucken" on the page: which bodies a print takes, what the notice after sending says (with the hidden bodies that were
// left out), and the words of a failure (headline with the code, what it means, and the technical lines under the details). Tested without a window.
import { defaultExportBodies } from "../export/engine-export.ts";
import { existingBodyIds } from "../export/export-file.ts";
import { fileNameOf } from "../screens/main/export-model.ts";
import type { CommandError } from "../commands/registry.ts";
import { hiddenBodyIds } from "../document/components.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { MeshQuality } from "../files/export-types.ts";
import { formatBytes } from "../files/when.ts";
import type { Translate } from "../i18n/core.ts";
import type { Language, MessageKey } from "../i18n/types.ts";
import { bodyLookOf } from "../materials/appearance.ts";
import type { ModelView } from "../model/editors.ts";
import type { ErrorBlock } from "../ui/errorText.ts";
import type { PrintError, PrintErrorCode, SlicerId } from "./print-types.ts";

/** One body of the dialog "Körper und Qualität": its name, its colour as it goes into the file (null: none), whether it is hidden. */
export interface PrintBodyRow {
  id: string;
  name: string;
  colour: string | null;
  hidden: boolean;
}

/** The bodies that exist in the model now, in document order, with what the dialog shows of them. */
export function printBodyRows(doc: Pick<HalfCubeDocument, "components" | "materials" | "appearances">, view: Pick<ModelView, "bodies">): PrintBodyRow[] {
  const exist = new Set(existingBodyIds(doc, view));
  const hidden = new Set(hiddenBodyIds(doc));
  return doc.components.flatMap((c) => c.bodies.filter((b) => exist.has(b.id)).map((b) => ({ id: b.id, name: b.name, colour: bodyLookOf(doc, b)?.color ?? null, hidden: hidden.has(b.id) })));
}

/** The bodies a print takes without a choice: the shown ones (every body when all are hidden), as the export does. */
export function defaultPrintBodies(doc: Pick<HalfCubeDocument, "components">, view: Pick<ModelView, "bodies">): string[] {
  return defaultExportBodies(doc, view);
}

/** The names of the hidden bodies that are not in the print, in document order: the notice names them so nobody wonders where they went. */
export function hiddenLeftOut(doc: Pick<HalfCubeDocument, "components">, view: Pick<ModelView, "bodies">, chosen: readonly string[]): string[] {
  const exist = new Set(existingBodyIds(doc, view));
  const taken = new Set(chosen);
  const hidden = new Set(hiddenBodyIds(doc));
  return doc.components.flatMap((c) => c.bodies.filter((b) => exist.has(b.id) && !taken.has(b.id) && hidden.has(b.id)).map((b) => b.name));
}

/** What the notice after sending shows. */
export interface SentNotice {
  headline: string;
  lines: string[];
  fileName: string;
}

/** The words of the notice after the file went to the slicer: what went where, how many bodies, the quality, the hidden ones, and for Bambu Studio its colour question. */
export function sentNotice(
  t: Translate,
  input: { fileName: string; slicer: SlicerId; slicerName: string; chosen: number; total: number; quality: MeshQuality; hidden: readonly string[] },
): SentNotice {
  const lines = [t("steps.print.sent.summary", { selected: input.chosen, total: input.total, quality: t(`steps.export.mesh.${input.quality}` as MessageKey) })];
  if (input.hidden.length > 0) lines.push(t(input.hidden.length === 1 ? "steps.print.sent.hiddenOne" : "steps.print.sent.hiddenMany", { names: input.hidden.map((n) => `„${n}“`).join(", ") }));
  if (input.slicer === "bambu") lines.push(t("steps.print.sent.bambu"));
  return { headline: t("steps.print.sent.headline", { file: input.fileName, slicer: input.slicerName }), lines, fileName: input.fileName };
}

/** A failure of a print as data: the main process's error (write or start), or a failure before anything was written (HC-PRINT-007). */
export interface PrintFailure {
  code: PrintErrorCode;
  path?: string | undefined;
  systemCode?: string | undefined;
  systemText?: string | undefined;
  /** HC-PRINT-006: the program that did not start, and the file that waits in the cache folder. */
  slicerName?: string | undefined;
  filePath?: string | undefined;
  /** HC-PRINT-007: too large, with the sizes. */
  size?: number | undefined;
  maxSize?: number | undefined;
  /** The complete English text of the command's answer, for the details. */
  message?: string | undefined;
}

function isPrintError(value: unknown): value is PrintError {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.code === "string" && /^HC-PRINT-00[1-8]$/.test(v.code) && typeof v.path === "string" && typeof v.systemCode === "string" && typeof v.systemText === "string";
}

/** A failed print.run as data for the notice. */
export function printFailureOf(error: CommandError): PrintFailure {
  const reason = error.details?.["reason"];
  const printError = error.details?.["printError"];
  if ((reason === "write_failed" || reason === "launch_failed") && isPrintError(printError)) {
    return {
      code: printError.code,
      path: printError.path,
      systemCode: printError.systemCode,
      systemText: printError.systemText,
      slicerName: printError.slicer?.name,
      filePath: printError.filePath,
      message: error.message,
    };
  }
  if (reason === "too_large") {
    const { size, maxSize } = error.details ?? {};
    return { code: "HC-PRINT-007", size: typeof size === "number" ? size : undefined, maxSize: typeof maxSize === "number" ? maxSize : undefined, message: error.message };
  }
  return { code: "HC-PRINT-007", message: error.message };
}

/** A failure of "Leeren" (HC-PRINT-008) as data. */
export function clearFailureOf(error: PrintError): PrintFailure {
  return { code: error.code, path: error.path, systemCode: error.systemCode, systemText: error.systemText };
}

export interface PrintFailureText {
  code: string;
  headline: string;
  details: ErrorBlock[];
}

/** The words of a failure: the headline names the file or the program, the first detail says what it means, then file, program and the system's message. */
export function printFailureText(t: Translate, language: Language, failure: PrintFailure): PrintFailureText {
  const key = `steps.print.error.e${failure.code.slice(-3)}`;
  const details: ErrorBlock[] = [];
  const params: Record<string, string> = { name: failure.path ? fileNameOf(failure.path) : "", slicer: failure.slicerName ?? "" };
  if (failure.code === "HC-PRINT-007" && failure.size !== undefined && failure.maxSize !== undefined) {
    details.push({ kind: "text", text: t("steps.print.error.e007.tooLarge", { size: formatBytes(failure.size, language), max: formatBytes(failure.maxSize, language) }) });
  }
  details.push({ kind: "text", text: t(`${key}.text` as MessageKey) });
  if (failure.code === "HC-PRINT-006") {
    if (failure.path) details.push({ kind: "code", text: `${t("steps.print.error.programLabel")}: ${failure.path}` });
    if (failure.filePath) details.push({ kind: "code", text: `${t("steps.print.error.fileLabel")}: ${failure.filePath}` });
  } else if (failure.path) {
    details.push({ kind: "code", text: `${t("steps.print.error.fileLabel")}: ${failure.path}` });
  }
  if (failure.systemText) details.push({ kind: "code", text: `${t("steps.print.error.systemLabel")}: ${failure.systemCode ? `${failure.systemCode} – ` : ""}${failure.systemText}` });
  if (failure.message && failure.code === "HC-PRINT-007") details.push({ kind: "code", text: `${t("steps.print.error.messageLabel")}: ${failure.message}` });
  return { code: failure.code, headline: t(`${key}.headline` as MessageKey, params), details };
}
