// Builds the bytes of an export file from the document: which bodies are part of it, the CSV text of the bill of materials with the chosen
// separator, the byte order mark and the size check, and the file name the save dialog starts with. Pure, so it runs in the unit tests;
// the commands and the export dialog call it and hand the result to the desktop bridge.
import { componentsHolding } from "../document/components.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import { isBidiControl, MAX_TABLE_EXPORT_BYTES } from "../files/export-types.ts";
import type { Language } from "../i18n/types.ts";
import type { ModelView } from "../model/editors.ts";
import type { bomCsv } from "../materials/bom-csv.ts";
import { defaultSeparator, encodeText, SEPARATOR_CHAR, withBom, type CsvSeparator } from "./csv-text.ts";

/** The bill of materials as CSV text: bomCsv(doc, model, language) of materials/bom-csv.ts. A test hands in its own. */
export type BomCsvFunction = typeof bomCsv;

/** The ids of the bodies of the document that exist in the model now, in document order (a body a step used up or a switched-off step has none). */
export function existingBodyIds(doc: Pick<HalfCubeDocument, "components">, view: Pick<ModelView, "bodies">): string[] {
  const built = new Set(view.bodies.filter((b) => !b.preview).map((b) => b.id));
  return doc.components.flatMap((c) => c.bodies.filter((b) => built.has(b.id)).map((b) => b.id));
}

/** The document with only the bodies of `ids` in its components; a component without one, in itself and below, is dropped. Everything else stays as it is. */
export function onlyBodies(doc: HalfCubeDocument, ids: ReadonlySet<string>): HalfCubeDocument {
  const holding = componentsHolding(doc, (b) => ids.has(b.id));
  const components = doc.components.filter((c) => holding.has(c.id)).map((c) => ({ ...c, bodies: c.bodies.filter((b) => ids.has(b.id)) }));
  const { occurrences, ...rest } = doc;
  const placed = occurrences?.filter((o) => holding.has(o.component) && holding.has(o.in));
  return { ...rest, components, ...(placed && placed.length > 0 ? { occurrences: placed } : {}) };
}

const FILE_NAME_FORBIDDEN = /[\\/:*?"<>|]/g;
const FILE_NAME_FALLBACK = "export";
const FILE_NAME_BASE_MAX = 100;

/**
 * A name safe to suggest as a file name: no folder part, none of the characters Windows refuses, no control characters and no bidirectional controls (the
 * desktop program refuses a suggested name that holds one, so a body named with one would otherwise make the export fail), no trailing dots or blanks.
 */
export function sanitizeFileName(name: string): string {
  const printable = Array.from(name).map((ch) => (ch.charCodeAt(0) < 0x20 || ch === "\u007f" || isBidiControl(ch.codePointAt(0) ?? 0) ? "_" : ch)).join("");
  // Cut by characters (code points), never by UTF-16 units: a cut between the two halves of an emoji would leave half of it, which is no text.
  const cleaned = Array.from(printable.replace(FILE_NAME_FORBIDDEN, "_").replace(/\s+/g, " ").trim()).slice(0, FILE_NAME_BASE_MAX).join("").replace(/[. ]+$/, "");
  return cleaned === "" || /^_+$/.test(cleaned) ? FILE_NAME_FALLBACK : cleaned;
}

/** The file name the dialog starts with: the name of the top component, the kind of content, and the extension of the format ("Gehaeuse-Stueckliste.csv"). */
export function suggestedFileName(doc: Pick<HalfCubeDocument, "components">, kind: string, extension: string): string {
  const base = sanitizeFileName(doc.components[0]?.name ?? "");
  const suffix = sanitizeFileName(kind);
  return `${base}-${suffix}${extension}`;
}

export interface ExportFileInput {
  /** The formats built on the page; the geometry formats are built by the engine (engine-export.ts). */
  format: "bom-csv";
  doc: HalfCubeDocument;
  view: ModelView;
  language: Language;
  /** The ids of the bodies to export; absent: every body of the model. */
  bodies?: readonly string[] | undefined;
  /** Absent: the separator of the language. */
  separator?: CsvSeparator | undefined;
  /** A UTF-8 byte order mark at the start (default true). */
  bom?: boolean | undefined;
  /** The source of the bill of materials. */
  bomCsv: BomCsvFunction;
}

export type ExportFileResult =
  | { ok: true; bytes: Uint8Array; text: string; bodies: string[] }
  | { ok: false; reason: "no_bodies" }
  | { ok: false; reason: "unknown_body"; id: string }
  | { ok: false; reason: "too_large"; size: number; maxSize: number };

/** The bytes of an export in its format, for the chosen bodies. Nothing is written; the caller hands the bytes to the main process. */
export function buildExportFile(input: ExportFileInput): ExportFileResult {
  const available = existingBodyIds(input.doc, input.view);
  const chosen = input.bodies ?? available;
  const known = new Set(available);
  for (const id of chosen) if (!known.has(id)) return { ok: false, reason: "unknown_body", id };
  if (chosen.length === 0) return { ok: false, reason: "no_bodies" };
  // The source writes the table with the chosen separator (the one of the language when none is chosen) and quotes the fields that hold it.
  const separator = SEPARATOR_CHAR[input.separator ?? defaultSeparator(input.language)];
  const text = withBom(input.bomCsv(onlyBodies(input.doc, new Set(chosen)), input.view, input.language, { separator }), input.bom ?? true);
  const bytes = encodeText(text);
  if (bytes.byteLength > MAX_TABLE_EXPORT_BYTES) return { ok: false, reason: "too_large", size: bytes.byteLength, maxSize: MAX_TABLE_EXPORT_BYTES };
  return { ok: true, bytes, text, bodies: [...chosen] };
}
