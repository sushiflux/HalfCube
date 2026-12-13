// The contract for table files (CSV) between the desktop main process (desktop/src/files/table-ipc.ts) and the page (app/src/parameters/): the parameter table of the
// parameter dialog is written to and read from a CSV file the user chooses in the system's own dialog. Like the export, the page never names a path: it hands over bytes
// to save, or asks to open one file, and gets bytes and a file name back. Only text files with the extension .csv pass, and never more than MAX_TABLE_BYTES.
import { branding } from "../branding.ts";
import type { ExportSaveResult } from "./export-types.ts";
import type { DialogLabels, FileError } from "./types.ts";

export const IPC_TABLE_SAVE = `${branding.slug}:table-save`;
export const IPC_TABLE_OPEN = `${branding.slug}:table-open`;

/** The one extension of a table file, with the dot (lower case). */
export const TABLE_FILE_EXTENSION = ".csv";

/** The largest table file the program writes or reads (1 MiB; a parameter table is a few kilobytes, a file beyond this is not one). */
export const MAX_TABLE_BYTES = 1024 * 1024;

export interface TableSaveRequest {
  bytes: Uint8Array;
  /** A file name (no folder) the dialog starts with; the extension .csv is added when it is missing. */
  suggestedName?: string;
  labels?: DialogLabels;
}

/** The answer of a save is that of the export: saved (name and path to show), cancelled, or an error with its HC-EXPORT code. */
export type TableSaveResult = ExportSaveResult;

export interface TableOpenRequest {
  labels?: DialogLabels;
}

export type TableOpenResult =
  /** The bytes of the file the user chose. */
  | { kind: "opened"; displayName: string; bytes: Uint8Array }
  /** The user closed the dialog without choosing a file. */
  | { kind: "cancelled" }
  /** The file could not be read (HC-FILE-001), is too large (HC-FILE-002), or does not end in .csv (HC-FILE-008). The error carries the file's name only, never its folder. */
  | { kind: "error"; error: FileError };

/** The table file calls of the desktop bridge. */
export interface TableFileBridge {
  save(request: TableSaveRequest): Promise<TableSaveResult>;
  open(request?: TableOpenRequest): Promise<TableOpenResult>;
}
