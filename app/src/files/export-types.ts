// The export contract between the desktop main process (desktop/src/files/export-ipc.ts) and the page (app/src/export/).
//
// The page builds the file content and hands the bytes over; the main process shows the system's save dialog, writes the
// file and answers. The page never names a path: the only thing it can say about the target is a file name to suggest.
// The extension of the file comes from the table below on the main process side, never from the page.
import { branding } from "../branding.ts";
import type { DialogLabels } from "./types.ts";

export const IPC_EXPORT_SAVE = `${branding.slug}:export-save`;

/** The formats the export can write, with the one extension each is written with (with the dot, lower case). Geometry formats join here. */
export const EXPORT_FORMATS = {
  "bom-csv": { extension: ".csv" },
} as const satisfies Record<string, { extension: string }>;

export type ExportFormatId = keyof typeof EXPORT_FORMATS;

/** The ids of the formats in the order of the table. */
export const EXPORT_FORMAT_IDS = Object.keys(EXPORT_FORMATS) as readonly ExportFormatId[];

/** True for the id of a known format; an inherited name such as "toString" is not one. */
export function isExportFormat(value: unknown): value is ExportFormatId {
  return typeof value === "string" && Object.hasOwn(EXPORT_FORMATS, value);
}

/**
 * Bidirectional controls: U+200E and U+200F, U+202A to U+202E, U+2066 to U+2069. They make a file name read differently from what it is (a right-to-left override
 * can hide the extension). The page replaces them in the name it suggests and the main process refuses a name that holds one: one list, so the two cannot differ.
 */
export const isBidiControl = (code: number): boolean => code === 0x200e || code === 0x200f || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);

/** The largest file the export writes (16 MiB; a bill of materials is a few kilobytes). */
export const MAX_EXPORT_BYTES = 16 * 1024 * 1024;

export type ExportErrorCode =
  /** Writing failed: no space left on the target drive (or the quota is used up). */
  | "HC-EXPORT-001"
  /** Writing failed: no permission (also a read-only file, folder or drive). */
  | "HC-EXPORT-002"
  /** Writing failed: the file name or path is not valid or too long, or the folder does not exist. */
  | "HC-EXPORT-003"
  /** Writing failed: the file is in use by another program (also after the retries). */
  | "HC-EXPORT-004"
  /** Writing failed for another system reason; systemCode and systemText name it. */
  | "HC-EXPORT-005"
  /** The export could not be prepared: no content source, a result over the size limit, or the main process refused the request. Nothing was written. */
  | "HC-EXPORT-006";

export interface ExportError {
  code: ExportErrorCode;
  /** Operating system error code when there is one, e.g. "ENOSPC"; "" otherwise. */
  systemCode: string;
  /** The raw system text, untranslated: shown under "Details" and copied with the message. */
  systemText: string;
  /** The file that was about to be written, for display only. */
  path: string;
}

export interface ExportSaveRequest {
  format: ExportFormatId;
  bytes: Uint8Array;
  /** A file name (no folder) the dialog starts with; the extension of the format is added when it is missing. */
  suggestedName?: string;
  labels?: DialogLabels;
}

export type ExportSaveResult =
  | { kind: "saved"; /** File name with extension. */ displayName: string; /** Full path, for display only. */ displayPath: string }
  /** The user closed the dialog without choosing a target. */
  | { kind: "cancelled" }
  | { kind: "error"; error: ExportError };

/** The export call of the desktop bridge. */
export interface ExportBridge {
  /** Asks for the target in the system's save dialog (filtered to the format) and writes the bytes there. The page gets a name and a path to show, never a handle. */
  save(request: ExportSaveRequest): Promise<ExportSaveResult>;
}
