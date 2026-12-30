// The export contract between the desktop main process (desktop/src/files/export-ipc.ts) and the page (app/src/export/).
//
// The page builds the file content and hands the bytes over; the main process shows the system's save dialog, writes the
// file and answers. The page never names a path: the only thing it can say about the target is a file name to suggest.
// The extension of the file comes from the table below on the main process side, never from the page.
import { branding } from "../branding.ts";
import type { DialogLabels } from "./types.ts";

export const IPC_EXPORT_SAVE = `${branding.slug}:export-save`;
export const IPC_EXPORT_CHOOSE_FOLDER = `${branding.slug}:export-choose-folder`;
export const IPC_EXPORT_SAVE_PART = `${branding.slug}:export-save-part`;
export const IPC_SHEET_PRINT = `${branding.slug}:sheet-print`;

/** What a format holds: triangles of bodies, exact bodies, the curves of one sketch, a table built on the page, or a finished picture. */
export type ExportFormatKind = "mesh" | "cad" | "sketch" | "table" | "image";

/** The largest geometry file (256 MiB, the engine's maxExportBytes; a binary STL of that size holds about 5 million triangles). */
export const MAX_GEOMETRY_EXPORT_BYTES = 256 * 1024 * 1024;
/** The largest table (16 MiB; a bill of materials is a few kilobytes). */
export const MAX_TABLE_EXPORT_BYTES = 16 * 1024 * 1024;

/** The largest picture (96 MiB, what a project takes too). */
export const MAX_PICTURE_EXPORT_BYTES = 96 * 1024 * 1024;

/** The most files that go into one chosen folder at once. */
export const MAX_FOLDER_EXPORT_FILES = 2000;

/** The most pages one print job takes, and the most bytes of all of them together. */
export const MAX_PRINT_PAGES = 500;
export const MAX_PRINT_BYTES = 96 * 1024 * 1024;

/**
 * The formats the export can write, in the order of the dialog (3MF, STL, OBJ, STEP, IGES, DXF for sketches; the bill of materials; last the rendered picture and the sheet of a drawing as SVG, which are saved where they are shown and are no choice of the dialog),
 * with the one extension each is written with (with the dot, lower case), what it holds and the largest file of it.
 */
export const EXPORT_FORMATS = {
  "3mf": { extension: ".3mf", kind: "mesh", maxBytes: MAX_GEOMETRY_EXPORT_BYTES },
  stl: { extension: ".stl", kind: "mesh", maxBytes: MAX_GEOMETRY_EXPORT_BYTES },
  obj: { extension: ".obj", kind: "mesh", maxBytes: MAX_GEOMETRY_EXPORT_BYTES },
  step: { extension: ".step", kind: "cad", maxBytes: MAX_GEOMETRY_EXPORT_BYTES },
  iges: { extension: ".igs", kind: "cad", maxBytes: MAX_GEOMETRY_EXPORT_BYTES },
  dxf: { extension: ".dxf", kind: "sketch", maxBytes: MAX_GEOMETRY_EXPORT_BYTES },
  "bom-csv": { extension: ".csv", kind: "table", maxBytes: MAX_TABLE_EXPORT_BYTES },
  png: { extension: ".png", kind: "image", maxBytes: MAX_PICTURE_EXPORT_BYTES },
  svg: { extension: ".svg", kind: "image", maxBytes: MAX_PICTURE_EXPORT_BYTES },
} as const satisfies Record<string, { extension: string; kind: ExportFormatKind; maxBytes: number }>;

export type ExportFormatId = keyof typeof EXPORT_FORMATS;

/** The formats that can be exported from the document: every one but the pictures. */
export type DocumentExportFormatId = Exclude<ExportFormatId, "png" | "svg">;

/** Their ids in the order of the table: the choices of the dialog and of the command. */
export const EXPORT_FORMAT_IDS = (Object.keys(EXPORT_FORMATS) as readonly ExportFormatId[]).filter((id): id is DocumentExportFormatId => EXPORT_FORMATS[id].kind !== "image");

/** True for the id of a known format; an inherited name such as "toString" is not one. */
export function isExportFormat(value: unknown): value is ExportFormatId {
  return typeof value === "string" && Object.hasOwn(EXPORT_FORMATS, value);
}

/**
 * Bidirectional controls: U+200E and U+200F, U+202A to U+202E, U+2066 to U+2069. They make a file name read differently from what it is (a right-to-left override
 * can hide the extension). The page replaces them in the name it suggests and the main process refuses a name that holds one: one list, so the two cannot differ.
 */
export const isBidiControl = (code: number): boolean => code === 0x200e || code === 0x200f || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);

/** The largest file the export writes in any format; each format has its own limit in EXPORT_FORMATS. */
export const MAX_EXPORT_BYTES = MAX_GEOMETRY_EXPORT_BYTES;

/** The formats whose file the engine builds from bodies, and the mesh qualities of the mesh formats (export.bodies). */
export type BodyExportFormat = "3mf" | "stl" | "obj" | "step" | "iges";
export const isBodyFormat = (format: ExportFormatId): format is BodyExportFormat => EXPORT_FORMATS[format].kind === "mesh" || EXPORT_FORMATS[format].kind === "cad";
export const MESH_QUALITIES = ["coarse", "normal", "fine"] as const;
export type MeshQuality = (typeof MESH_QUALITIES)[number];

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
  | "HC-EXPORT-006"
  /** The engine could not build the file (its writer failed, only mesh bodies for STEP or IGES, a sketch that is not solved, no engine). Nothing was written. */
  | "HC-EXPORT-007";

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

/**
 * Several files of one format for one folder: the page names them all before the user chooses the folder, and only these names can be written there afterwards.
 * File names without a folder, no two alike; the extension of the format is added when it is missing.
 */
export interface ExportFolderRequest {
  format: ExportFormatId;
  names: string[];
  labels?: Pick<DialogLabels, "title">;
}

export type ExportFolderResult =
  | {
      kind: "chosen";
      /** Names this choice in the calls that follow; good for each file once and only until the next choice. */
      ticket: string;
      /** The folder, for display only. */
      displayPath: string;
      /** The places in `names` of the files that are there already. */
      existing: number[];
    }
  | { kind: "cancelled" }
  | { kind: "error"; error: ExportError };

/** One of the files of a chosen folder. `replace`: the user agreed that the file that is there already is replaced. */
export interface ExportPartRequest {
  ticket: string;
  /** Its place in the names. */
  index: number;
  bytes: Uint8Array;
  replace: boolean;
}

/** "exists": nothing was written, because a file of that name is there and the user was not asked about it or did not agree. */
export type ExportPartResult = Exclude<ExportSaveResult, { kind: "cancelled" }> | { kind: "exists"; displayPath: string };

/**
 * Sheets for the printer: every page a finished SVG file of the drawing (app/src/drawing/svg/), in the order they are printed, each on paper of its own size in
 * true size. There is nothing else to say: no printer, no path, no address. The system's print dialog decides the rest.
 */
export interface SheetPrintRequest {
  pages: Uint8Array[];
  /** What the job is called in the printer's queue. */
  title?: string;
}

/**
 * "printed": handed to the printing system; "cancelled": the user closed the dialog. "background": the window runs in the background and no dialog is opened
 * then. "busy": a print of this window is still open. "failed": `message` is the cause as the system names it, for the details.
 */
export type SheetPrintResult = { kind: "printed" } | { kind: "cancelled" } | { kind: "error"; reason: "background" | "busy" | "failed"; message: string };

/** The export call of the desktop bridge. */
export interface ExportBridge {
  /** Asks for the target in the system's save dialog (filtered to the format) and writes the bytes there. The page gets a name and a path to show, never a handle. */
  save(request: ExportSaveRequest): Promise<ExportSaveResult>;
  /** Asks for a folder for several files in the system's dialog. Nothing is written yet. Absent in a page without a main process. */
  readonly chooseFolder?: (request: ExportFolderRequest) => Promise<ExportFolderResult>;
  /** Writes one of the files into the folder the user chose. */
  readonly savePart?: (request: ExportPartRequest) => Promise<ExportPartResult>;
  /** Opens the system's print dialog for finished pages of a drawing. Absent in a page without a main process. */
  printSheets?(request: SheetPrintRequest): Promise<SheetPrintResult>;
}
