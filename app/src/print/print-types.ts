// The contract of "3D drucken" between the desktop main process (desktop/src/print/) and the page (app/src/print/).
//
// The page builds the 3MF file (through the engine, like the export) and hands the bytes over; the main process writes them into its own
// cache folder and starts the slicer. The page never names a program to run and never names a path: it names a slicer by its id (one of
// the programs the main process found, or the program the user chose in the native file dialog, which only the main process knows), and
// it suggests a file name without a folder. Everything shown to the user about a program (its name, its path) is for display only.
import { branding } from "../branding.ts";
import { MAX_GEOMETRY_EXPORT_BYTES } from "../files/export-types.ts";
import type { DialogLabels } from "../files/types.ts";

export const IPC_PRINT_STATE = `${branding.slug}:print-state`;
export const IPC_PRINT_CHOOSE = `${branding.slug}:print-choose`;
export const IPC_PRINT_PICK = `${branding.slug}:print-pick-program`;
export const IPC_PRINT_RESCAN = `${branding.slug}:print-rescan`;
export const IPC_PRINT_SEND = `${branding.slug}:print-send`;
export const IPC_PRINT_REVEAL = `${branding.slug}:print-reveal`;
export const IPC_PRINT_CLEAR = `${branding.slug}:print-clear`;

/** The slicers the program looks for by itself, in the order they are listed. */
export const KNOWN_SLICERS = ["bambu", "orca", "prusa"] as const;
export type KnownSlicerId = (typeof KNOWN_SLICERS)[number];
/** A known slicer, or the program the user chose with "Anderes Programm wählen…" ("custom"). */
export type SlicerId = KnownSlicerId | "custom";

/** The product names of the known slicers (names of other products, never translated). */
export const SLICER_NAMES: Readonly<Record<KnownSlicerId, string>> = { bambu: "Bambu Studio", orca: "OrcaSlicer", prusa: "PrusaSlicer" };

export function isSlicerId(value: unknown): value is SlicerId {
  return value === "custom" || (typeof value === "string" && (KNOWN_SLICERS as readonly string[]).includes(value));
}

/** The largest 3MF the page may hand over (the limit of the geometry export). */
export const MAX_PRINT_BYTES = MAX_GEOMETRY_EXPORT_BYTES;
/** The longest document name the page may send for the file name. */
export const MAX_PRINT_NAME = 200;

/** One program "3D drucken" can open the file in. */
export interface SlicerInfo {
  id: SlicerId;
  /** The product name, or for "custom" the file name of the program without its extension. */
  name: string;
  /** Where the program is; for display only, the page can never ask to run a path. */
  path: string;
}

export interface PrintState {
  /** False where the program does not look for slicers by itself (today everything but Windows); another program can still be chosen. */
  detection: boolean;
  /** The programs found, in the order of KNOWN_SLICERS, and the program the user chose last. Empty when nothing was found and nothing was chosen. */
  slicers: SlicerInfo[];
  /** The program "3D drucken" opens the file in; null until the user chose one (the first click asks). */
  chosen: SlicerId | null;
  /** The folder the files for the slicer are written to, for display. */
  cacheDir: string;
}

export type PrintErrorCode =
  /** Writing the file into the cache folder failed: no space left on the drive. */
  | "HC-PRINT-001"
  /** Writing failed: no permission. */
  | "HC-PRINT-002"
  /** Writing failed: the name or the path is not valid (the cache folder cannot be made). */
  | "HC-PRINT-003"
  /** Writing failed: the file is in use by another program (the slicer still holds the file of the last print). */
  | "HC-PRINT-004"
  /** Writing failed for another system reason. */
  | "HC-PRINT-005"
  /** The slicer could not be started: the program is gone, or the system refused to start it. The file is written. */
  | "HC-PRINT-006"
  /** The file could not be built (the engine built no 3MF, it is too large, or the main process refused the request). Nothing was written. */
  | "HC-PRINT-007"
  /** The cache folder could not be emptied (a file is in use or protected). */
  | "HC-PRINT-008";

export interface PrintError {
  code: PrintErrorCode;
  /** Operating system error code when there is one ("ENOENT"); "" otherwise. */
  systemCode: string;
  /** The raw system text, untranslated: shown under the details and copied. */
  systemText: string;
  /** The file (written or about to be) or, for HC-PRINT-006, the program; for display only. */
  path: string;
  /** HC-PRINT-006: the program that did not start. */
  slicer?: SlicerInfo;
  /** HC-PRINT-006: the file that is written and waits in the cache folder. */
  filePath?: string;
}

export interface PrintSendRequest {
  /** The 3MF file (a ZIP package). */
  bytes: Uint8Array;
  /** The name of the document; the file in the cache folder is named after it (cleaned up by the main process). */
  documentName: string;
  /** Open in this program and remember it as the chosen one; absent: the chosen one. */
  slicer?: SlicerId;
}

export type PrintSendResult =
  | { kind: "sent"; slicer: SlicerInfo; /** File name with extension. */ fileName: string; /** Full path, for display only. */ displayPath: string }
  /** No program is chosen yet (the first click): the page asks which of state.slicers to use. Nothing was written. */
  | { kind: "choose"; state: PrintState }
  /** No slicer was found and no other program chosen. Nothing was written. */
  | { kind: "none"; state: PrintState }
  | { kind: "error"; error: PrintError };

export type PrintPickResult =
  | { kind: "picked"; state: PrintState }
  | { kind: "cancelled"; state: PrintState }
  /** The file the user picked cannot be started as a program (not an .exe on Windows, not a file). */
  | { kind: "refused"; path: string; state: PrintState };

export type PrintRevealRequest = { target: "folder" } | { target: "file"; fileName: string };

/** Result of opening something outside the window; `message` is the complete cause. */
export type PrintRevealResult = { ok: true } | { ok: false; message: string };

export type PrintClearResult = { kind: "cleared"; removed: number } | { kind: "error"; error: PrintError };

/** The calls of the desktop bridge for "3D drucken". */
export interface PrintBridge {
  /** The programs found (the first call looks for them and remembers what it found), the chosen one and the cache folder. */
  state(): Promise<PrintState>;
  /** Remembers one of state().slicers as the program to open the file in. */
  choose(slicer: SlicerId): Promise<PrintState>;
  /** Lets the user choose a program in the system's file dialog and remembers it as the chosen one. */
  pickProgram(labels?: DialogLabels): Promise<PrintPickResult>;
  /** Looks for the known slicers again (the user installed one). */
  rescan(): Promise<PrintState>;
  /** Writes the file into the cache folder and starts the chosen program with it. */
  send(request: PrintSendRequest): Promise<PrintSendResult>;
  /** Shows a file of the cache folder, or the folder, in the system's file manager. */
  reveal(request: PrintRevealRequest): Promise<PrintRevealResult>;
  /** Deletes the files of the cache folder. */
  clear(): Promise<PrintClearResult>;
}
