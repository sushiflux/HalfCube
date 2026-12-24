// The model of the export dialog: the rows of the body choice (components with their bodies), the sketches a DXF file can hold, what is chosen,
// the options of the format (CSV separator, mesh quality), the parameters of export.run, and the words for a failure. Pure, so it runs in the unit tests; ExportDialog.tsx only draws and holds the state.
import type { CommandError } from "../../commands/registry.ts";
import { bodiesNotShown } from "../../assembly/placed-bodies.ts";
import { inTreeOrder } from "../../document/components.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { defaultSeparator, type CsvSeparator } from "../../export/csv-text.ts";
import type { EngineFailureCause, ExportSketch } from "../../export/engine-export.ts";
import { existingBodyIds } from "../../export/export-file.ts";
import { EXPORT_FORMAT_IDS, EXPORT_FORMATS, isExportFormat, type ExportError, type ExportErrorCode, type ExportFormatId, type MeshQuality } from "../../files/export-types.ts";
import { formatBytes } from "../../files/when.ts";
import type { Translate } from "../../i18n/core.ts";
import type { Language, MessageKey } from "../../i18n/types.ts";
import type { ModelView } from "../../model/editors.ts";
import type { ErrorBlock } from "../../ui/errorText.ts";

export interface ExportBodyRow {
  id: string;
  name: string;
  /** The body is switched off in the view. A geometry export does not start with it chosen (what goes to the printer is what is shown); the bill of materials does (a list states what is built, not what is visible). */
  hidden: boolean;
}

export interface ExportComponentRow {
  id: string;
  name: string;
  /** How many of the listed components lie around it. */
  level: number;
  /** The bodies in the component itself. */
  bodies: ExportBodyRow[];
  /** The ids of all the bodies in it: its own and those of every component below. Its checkbox stands for these. */
  within: string[];
}

/** The body choice as rows: the components in the order of the tree with the bodies the model has now; a component without such a body, in itself and below, is left out. */
export function exportRows(doc: Pick<HalfCubeDocument, "components" | "occurrences">, view: Pick<ModelView, "bodies">): ExportComponentRow[] {
  const exist = new Set(existingBodyIds(doc, view));
  const hidden = new Set(bodiesNotShown(doc));
  const rows = new Map<string, ExportComponentRow>();
  for (const { component: c, level, above } of inTreeOrder(doc)) {
    const bodies = c.bodies.filter((b) => exist.has(b.id)).map((b) => ({ id: b.id, name: b.name, hidden: hidden.has(b.id) }));
    rows.set(c.id, { id: c.id, name: c.name, level, bodies, within: [] });
    for (const id of [...above, c.id]) rows.get(id)!.within.push(...bodies.map((b) => b.id));
  }
  return [...rows.values()].filter((c) => c.within.length > 0);
}

export const allBodyIds = (rows: readonly ExportComponentRow[]): string[] => rows.flatMap((c) => c.bodies.map((b) => b.id));

/** What the dialog holds while it is open. */
export interface ExportDraft {
  format: ExportFormatId;
  selected: ReadonlySet<string>;
  separator: CsvSeparator;
  /** A UTF-8 byte order mark at the start of a CSV file. */
  bom: boolean;
  /** How finely STL, 3MF and OBJ cut curved faces into triangles. */
  quality: MeshQuality;
  /** The sketch of a DXF file (its step id), or null when no sketch worked. */
  sketch: string | null;
}

/** What a request to open the dialog may preselect. */
export interface ExportPreset {
  format?: ExportFormatId | undefined;
  bodies?: readonly string[] | undefined;
}

/** The format the dialog falls back to: the first one of the table (3MF). */
export const DEFAULT_EXPORT_FORMAT: ExportFormatId = EXPORT_FORMAT_IDS[0]!;

/**
 * Whether a format can be written from the document as it is now: a sketch format needs a sketch that worked, every other format needs a body.
 * (A document of mesh bodies only still counts as usable for STEP and IGES: the page cannot tell, and the export names that case itself.)
 */
export const formatUsable = (format: ExportFormatId, rows: readonly ExportComponentRow[], sketches: readonly ExportSketch[]): boolean =>
  isSketchFormat(format) ? sketches.length > 0 : rows.some((c) => c.bodies.length > 0);

/**
 * The format the dialog starts with. A format the opening request names wins (the bill of materials asks for CSV); otherwise the format of the
 * last successful export, if it is a known one and the document can write it; in every other case (nothing stored, a stored text that is no
 * format, a sketch format without a sketch, a body format without a body) the first format, 3MF.
 */
export function startFormat(preset: ExportPreset, last: string | null | undefined, rows: readonly ExportComponentRow[], sketches: readonly ExportSketch[]): ExportFormatId {
  if (preset.format !== undefined && isExportFormat(preset.format)) return preset.format;
  if (isExportFormat(last) && formatUsable(last, rows, sketches)) return last;
  return DEFAULT_EXPORT_FORMAT;
}

/**
 * The dialog as it opens: the format (see startFormat), the bodies of the request; without a request, for the bill of materials every body, for a
 * geometry format the shown ones (all of them when every body is hidden). The separator of the language, normal mesh quality, the first sketch.
 * `last` is the format of the last successful export as the preferences hold it (any text, checked here).
 */
export function initialDraft(
  rows: readonly ExportComponentRow[],
  language: Language,
  preset: ExportPreset = {},
  sketches: readonly ExportSketch[] = [],
  last?: string | null,
): ExportDraft {
  const all = allBodyIds(rows);
  const format = startFormat(preset, last, rows, sketches);
  const shown = rows.flatMap((c) => c.bodies.filter((b) => !b.hidden).map((b) => b.id));
  const wanted = preset.bodies !== undefined ? all.filter((id) => preset.bodies?.includes(id)) : format === "bom-csv" || shown.length === 0 ? all : shown;
  return {
    format,
    selected: new Set(wanted),
    separator: defaultSeparator(language),
    bom: true,
    quality: "normal",
    sketch: sketches[0]?.id ?? null,
  };
}

/** The draft with its sketch still one the model has (the first one otherwise, or none). */
export function withSketch(draft: ExportDraft, sketches: readonly ExportSketch[]): ExportDraft {
  if (draft.sketch !== null && sketches.some((s) => s.id === draft.sketch)) return draft;
  const first = sketches[0]?.id ?? null;
  return first === draft.sketch ? draft : { ...draft, sketch: first };
}

/** The format holds the curves of one sketch instead of bodies. */
export const isSketchFormat = (format: ExportFormatId): boolean => EXPORT_FORMATS[format].kind === "sketch";
/** The format is a mesh (the quality applies). */
export const isMeshFormat = (format: ExportFormatId): boolean => EXPORT_FORMATS[format].kind === "mesh";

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
  const n = row.within.filter((id) => selected.has(id)).length;
  return n === row.within.length ? "on" : n === 0 ? "off" : "mixed";
}

/** A component whose bodies (with those of the components in it) are all chosen takes them all out; otherwise (none or some chosen) all of them are chosen. */
export function toggleComponent(draft: ExportDraft, row: ExportComponentRow): ExportDraft {
  const next = new Set(draft.selected);
  const takeOut = componentState(row, draft.selected) === "on";
  for (const id of row.within) {
    if (takeOut) next.delete(id);
    else next.add(id);
  }
  return { ...draft, selected: next };
}

export const chooseAll = (draft: ExportDraft, rows: readonly ExportComponentRow[]): ExportDraft => ({ ...draft, selected: new Set(allBodyIds(rows)) });
export const chooseNone = (draft: ExportDraft): ExportDraft => ({ ...draft, selected: new Set() });

/** The chosen bodies in the order of the rows. */
export const chosenBodies = (draft: ExportDraft, rows: readonly ExportComponentRow[]): string[] => allBodyIds(rows).filter((id) => draft.selected.has(id));

export const canExport = (draft: ExportDraft, rows: readonly ExportComponentRow[]): boolean =>
  isSketchFormat(draft.format) ? draft.sketch !== null : chosenBodies(draft, rows).length > 0;

/** The parameters of the command export.run for the draft. */
export function runParams(draft: ExportDraft, rows: readonly ExportComponentRow[], fileName: string): Record<string, unknown> {
  if (isSketchFormat(draft.format)) return { format: draft.format, sketch: draft.sketch, fileName };
  const params: Record<string, unknown> = { format: draft.format, bodies: chosenBodies(draft, rows), fileName };
  if (draft.format === "bom-csv") {
    params.separator = draft.separator;
    params.bom = draft.bom;
  }
  if (isMeshFormat(draft.format)) params.quality = draft.quality;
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
  /** For HC-EXPORT-006: why (too large or another refusal); for HC-EXPORT-007: why the engine built no file. message: the complete English text of the command's answer. */
  cause?: "tooLarge" | "other" | Exclude<EngineFailureCause, "other"> | undefined;
  /** For HC-EXPORT-007: the error code and the raw text of the engine, for the technical details. */
  engineCode?: string | undefined;
  detail?: string | undefined;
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
  if (reason === "engine_failed" || reason === "unknown_sketch" || reason === "no_sketch") {
    const cause = reason === "engine_failed" ? error.details?.["cause"] : "sketch_failed";
    const engineCode = error.details?.["engineCode"];
    const detail = error.details?.["detail"];
    return {
      code: "HC-EXPORT-007",
      cause: cause === "no_engine" || cause === "only_meshes" || cause === "model_changed" || cause === "sketch_failed" ? cause : "other",
      engineCode: typeof engineCode === "string" ? engineCode : undefined,
      detail: typeof detail === "string" ? detail : undefined,
      message: error.message,
    };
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
  if (failure.code === "HC-EXPORT-007") {
    const cause = failure.cause === "no_engine" || failure.cause === "only_meshes" || failure.cause === "model_changed" || failure.cause === "sketch_failed" ? failure.cause : "other";
    details.push({ kind: "text", text: t(`steps.export.error.e007.${cause}` as MessageKey) });
    if (failure.message) details.push({ kind: "code", text: `${t("steps.export.error.messageLabel")}: ${failure.message}` });
    if (failure.engineCode) details.push({ kind: "code", text: `${t("steps.export.error.engineLabel")}: ${failure.engineCode}${failure.detail ? ` – ${failure.detail}` : ""}` });
    return { code: failure.code, headline: t("steps.export.error.e007.headline"), details };
  }
  details.push({ kind: "text", text: t(`${key}.text` as MessageKey) });
  if (failure.path !== undefined) details.push({ kind: "code", text: `${t("steps.export.error.fileLabel")}: ${failure.path}` });
  if (failure.systemText) {
    details.push({ kind: "code", text: `${t("steps.export.error.systemLabel")}: ${failure.systemCode ? `${failure.systemCode} – ` : ""}${failure.systemText}` });
  }
  return { code: failure.code, headline: t(`${key}.headline` as MessageKey, { name }), details };
}
