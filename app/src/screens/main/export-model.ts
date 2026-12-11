// The model of the export dialog: the rows of the body choice (components with their bodies), what is chosen, the options of the format,
// the parameters of export.run, and the words for a failure. Pure, so it runs in the unit tests; ExportDialog.tsx only draws and holds the state.
import type { CommandError } from "../../commands/registry.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { defaultSeparator, type CsvSeparator } from "../../export/csv-text.ts";
import { existingBodyIds } from "../../export/export-file.ts";
import { EXPORT_FORMAT_IDS, EXPORT_FORMATS, isExportFormat, type ExportError, type ExportErrorCode, type ExportFormatId } from "../../files/export-types.ts";
import { formatBytes } from "../../files/when.ts";
import type { Translate } from "../../i18n/core.ts";
import type { Language, MessageKey } from "../../i18n/types.ts";
import type { ModelView } from "../../model/editors.ts";
import type { ErrorBlock } from "../../ui/errorText.ts";

export interface ExportBodyRow {
  id: string;
  name: string;
  /** The body is switched off in the view; it is exported all the same (a list states what is built, not what is visible). */
  hidden: boolean;
}

export interface ExportComponentRow {
  id: string;
  name: string;
  bodies: ExportBodyRow[];
}

/** The body choice as rows: the components of the document with the bodies the model has now; a component without such a body is left out. */
export function exportRows(doc: Pick<HalfCubeDocument, "components">, view: Pick<ModelView, "bodies">): ExportComponentRow[] {
  const exist = new Set(existingBodyIds(doc, view));
  return doc.components
    .map((c) => ({ id: c.id, name: c.name, bodies: c.bodies.filter((b) => exist.has(b.id)).map((b) => ({ id: b.id, name: b.name, hidden: !b.visible })) }))
    .filter((c) => c.bodies.length > 0);
}

export const allBodyIds = (rows: readonly ExportComponentRow[]): string[] => rows.flatMap((c) => c.bodies.map((b) => b.id));

/** What the dialog holds while it is open. */
export interface ExportDraft {
  format: ExportFormatId;
  selected: ReadonlySet<string>;
  separator: CsvSeparator;
  /** A UTF-8 byte order mark at the start of a CSV file. */
  bom: boolean;
}

/** What a request to open the dialog may preselect. */
export interface ExportPreset {
  format?: ExportFormatId | undefined;
  bodies?: readonly string[] | undefined;
}

/** The dialog as it opens: the chosen or the first format, the bodies of the request or all of them, the separator of the language. */
export function initialDraft(rows: readonly ExportComponentRow[], language: Language, preset: ExportPreset = {}): ExportDraft {
  const all = allBodyIds(rows);
  const wanted = preset.bodies === undefined ? all : all.filter((id) => preset.bodies?.includes(id));
  return {
    format: preset.format !== undefined && isExportFormat(preset.format) ? preset.format : EXPORT_FORMAT_IDS[0]!,
    selected: new Set(wanted),
    separator: defaultSeparator(language),
    bom: true,
  };
}

/** The draft without the bodies that are not in the rows any more (a body that was used up while the dialog was open). */
export function withoutMissing(draft: ExportDraft, rows: readonly ExportComponentRow[]): ExportDraft {
  const exist = new Set(allBodyIds(rows));
  const kept = [...draft.selected].filter((id) => exist.has(id));
  return kept.length === draft.selected.size ? draft : { ...draft, selected: new Set(kept) };
}

export function toggleBody(draft: ExportDraft, id: string): ExportDraft {
  const next = new Set(draft.selected);
  if (!next.delete(id)) next.add(id);
  return { ...draft, selected: next };
}

export type CheckState = "on" | "off" | "mixed";

export function componentState(row: ExportComponentRow, selected: ReadonlySet<string>): CheckState {
  const n = row.bodies.filter((b) => selected.has(b.id)).length;
  return n === row.bodies.length ? "on" : n === 0 ? "off" : "mixed";
}

/** A component whose bodies are all chosen takes them all out; otherwise (none or some chosen) all of them are chosen. */
export function toggleComponent(draft: ExportDraft, row: ExportComponentRow): ExportDraft {
  const next = new Set(draft.selected);
  const takeOut = componentState(row, draft.selected) === "on";
  for (const b of row.bodies) {
    if (takeOut) next.delete(b.id);
    else next.add(b.id);
  }
  return { ...draft, selected: next };
}

export const chooseAll = (draft: ExportDraft, rows: readonly ExportComponentRow[]): ExportDraft => ({ ...draft, selected: new Set(allBodyIds(rows)) });
export const chooseNone = (draft: ExportDraft): ExportDraft => ({ ...draft, selected: new Set() });

/** The chosen bodies in the order of the rows. */
export const chosenBodies = (draft: ExportDraft, rows: readonly ExportComponentRow[]): string[] => allBodyIds(rows).filter((id) => draft.selected.has(id));

export const canExport = (draft: ExportDraft, rows: readonly ExportComponentRow[]): boolean => chosenBodies(draft, rows).length > 0;

/** The parameters of the command export.run for the draft. */
export function runParams(draft: ExportDraft, rows: readonly ExportComponentRow[], fileName: string): Record<string, unknown> {
  const params: Record<string, unknown> = { format: draft.format, bodies: chosenBodies(draft, rows), fileName };
  if (draft.format === "bom-csv") {
    params.separator = draft.separator;
    params.bom = draft.bom;
  }
  return params;
}

/** The extension of a format with its dot, as the main process writes it ("`.csv`"). */
export const extensionOf = (format: ExportFormatId): string => EXPORT_FORMATS[format].extension;

// ---- failures -------------------------------------------------------------------------------------------------------------------------

/** What failed, as data: a write that the main process refused (code and system text), or a failure before anything was written. */
export interface ExportFailure {
  code: ExportErrorCode;
  /** The file that was about to be written (full path), when the main process got that far. */
  path?: string | undefined;
  systemCode?: string | undefined;
  systemText?: string | undefined;
  /** For HC-EXPORT-006: why, and the complete English text of the command's answer. */
  cause?: "tooLarge" | "other" | undefined;
  size?: number | undefined;
  maxSize?: number | undefined;
  message?: string | undefined;
}

function isExportError(value: unknown): value is ExportError {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.code === "string" && /^HC-EXPORT-00[1-6]$/.test(v.code) && typeof v.path === "string" && typeof v.systemCode === "string" && typeof v.systemText === "string";
}

/** A failed export.run as data for the dialog. */
export function failureOf(error: CommandError): ExportFailure {
  const reason = error.details?.["reason"];
  const written = error.details?.["exportError"];
  if (reason === "write_failed" && isExportError(written)) {
    return { code: written.code, path: written.path, systemCode: written.systemCode, systemText: written.systemText, message: error.message };
  }
  if (reason === "too_large") {
    const { size, maxSize } = error.details ?? {};
    return { code: "HC-EXPORT-006", cause: "tooLarge", size: typeof size === "number" ? size : undefined, maxSize: typeof maxSize === "number" ? maxSize : undefined, message: error.message };
  }
  return { code: "HC-EXPORT-006", cause: "other", message: error.message };
}

/** The file name of a path, for a headline. */
export const fileNameOf = (path: string): string => path.split(/[\\/]/).pop() ?? path;

export interface ExportFailureText {
  code: string;
  headline: string;
  details: ErrorBlock[];
}

/** The words of a failure: the headline with the file name, what it means, and (folded away) the file, the system's message and the command's text. */
export function failureText(t: Translate, language: Language, failure: ExportFailure): ExportFailureText {
  const key = `steps.export.error.e${failure.code.slice(-3)}` as const;
  const name = failure.path === undefined ? "" : fileNameOf(failure.path);
  const details: ErrorBlock[] = [];
  if (failure.code === "HC-EXPORT-006") {
    if (failure.cause === "tooLarge" && failure.size !== undefined && failure.maxSize !== undefined) {
      details.push({ kind: "text", text: t("steps.export.error.e006.tooLarge", { size: formatBytes(failure.size, language), max: formatBytes(failure.maxSize, language) }) });
    }
    details.push({ kind: "text", text: t("steps.export.error.e006.text") });
    if (failure.message) details.push({ kind: "code", text: `${t("steps.export.error.messageLabel")}: ${failure.message}` });
    return { code: failure.code, headline: t("steps.export.error.e006.headline"), details };
  }
  details.push({ kind: "text", text: t(`${key}.text` as MessageKey) });
  if (failure.path !== undefined) details.push({ kind: "code", text: `${t("steps.export.error.fileLabel")}: ${failure.path}` });
  if (failure.systemText) {
    details.push({ kind: "code", text: `${t("steps.export.error.systemLabel")}: ${failure.systemCode ? `${failure.systemCode} – ` : ""}${failure.systemText}` });
  }
  return { code: failure.code, headline: t(`${key}.headline` as MessageKey, { name }), details };
}
