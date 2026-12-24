// The file contract between the desktop main process (desktop/src/files/) and the page (app/src/files/).
//
// The main process only moves bytes: it shows the native dialogs, reads and writes the project file, and keeps the lock
// file next to it. It never interprets the bytes; packing and unpacking the .hcube container is the engine's job. The
// page never names a file path. After a native dialog the main process hands out an opaque token, and the page names
// that token whenever it wants to save to, or let go of, the same file.
//
// A token belongs to the window (web contents) it was issued to and stays valid across a reload of the page, so the page
// may keep it (for example in its URL) to find its file again. Tokens are released with `release`, or all at once when
// the window closes.
import { branding } from "../branding.ts";
import type { SourcesBridge } from "./source-types.ts";

export const IPC_FILES_OPEN = `${branding.slug}:files-open`;
/** Choosing a mesh file to insert (STL, OBJ): reads it and nothing more; no token, no lock. */
export const IPC_FILES_OPEN_MESH = `${branding.slug}:files-open-mesh`;
export const IPC_FILES_SAVE = `${branding.slug}:files-save`;
export const IPC_FILES_RELEASE = `${branding.slug}:files-release`;
/** Main process to page: "may this window close?" (carries a request id). */
export const IPC_FILES_CLOSE_QUERY = `${branding.slug}:files-close-query`;
/** Page to main process: "I got the question and my handler is deciding" (carries the request id). Stops the timeout. */
export const IPC_FILES_CLOSE_ACK = `${branding.slug}:files-close-ack`;
/** Page to main process: the decision (request id, allow). */
export const IPC_FILES_CLOSE_ANSWER = `${branding.slug}:files-close-answer`;
/** Crash recovery (autosave entries): list, write, restore, discard. */
export const IPC_RECOVERY_LIST = `${branding.slug}:recovery-list`;
export const IPC_RECOVERY_WRITE = `${branding.slug}:recovery-write`;
export const IPC_RECOVERY_RESTORE = `${branding.slug}:recovery-restore`;
export const IPC_RECOVERY_DISCARD = `${branding.slug}:recovery-discard`;

/** File extension of a project file, with the dot. */
export const PROJECT_FILE_EXTENSION = ".hcube";

export type FileErrorCode =
  /** The file could not be read (no permission, not found, in use, I/O error); systemCode tells which. */
  | "HC-FILE-001"
  /** The file is larger than the engine opens (size and maxSize are set). */
  | "HC-FILE-002"
  /** The file is no HalfCube project (engine: not_a_project_file): no ZIP container, no manifest, or the format identifier is missing or differs. */
  | "HC-FILE-003"
  /** The file is a HalfCube project but damaged (engine: damaged_project_file, also a history that does not pass the document check). */
  | "HC-FILE-004"
  /** The file was written by a newer HalfCube (engine: newer_format); there is no read-only mode. */
  | "HC-FILE-005"
  /** The container is built in a way HalfCube refuses (engine: refused_structure) or exceeds a size limit (engine: limit_exceeded). */
  | "HC-FILE-006"
  /**
   * The model of the document does not finish: computing exactly this document stopped the engine twice in this program run, so it
   * is not computed again (engine hang guard). Not opened, closed again, or (a restored backup) kept open without bodies.
   */
  | "HC-FILE-007"
  /** The chosen mesh file is neither an STL nor an OBJ file by its extension; nothing was read. */
  | "HC-FILE-008"
  /** The file chosen to import is none the program imports by its content (whatever its extension says); nothing was imported. */
  | "HC-FILE-009"
  /**
   * The engine could not read the file chosen to import (engine: cad_unreadable or mesh_unreadable with the reason, limit_exceeded, the engine not
   * running); systemCode carries the engine's code and reason, systemText its message. Nothing was imported.
   */
  | "HC-FILE-017"
  /** The import window refuses a file: together with the document's mesh files the project file would become too large. Nothing was imported. */
  | "HC-FILE-018"
  /** A project could not be inserted into the open document (a limit of the document, or the engine does not accept the result). Nothing was changed. */
  | "HC-FILE-019"
  /** Saving failed: no space left on the target drive (or the quota is used up). */
  | "HC-FILE-010"
  /** Saving failed: no permission to write (also a read-only file, folder or drive). */
  | "HC-FILE-011"
  /** Saving failed: the file name or path is not valid or too long, or the folder does not exist any more. */
  | "HC-FILE-012"
  /** Saving failed: the file is in use by another program (also after the retries). */
  | "HC-FILE-013"
  /** Saving failed for another system reason (I/O error and the like); systemCode and systemText name it. */
  | "HC-FILE-014"
  /** Saving failed before anything was written: the engine could not pack the document (not running, refused, a limit exceeded). */
  | "HC-FILE-015"
  /** Opening failed because the engine could not be asked to read the file (not running, crashed, answered unreadably). */
  | "HC-FILE-016"
  /**
   * The autosave of a document failed (no space, no permission, entry too large or too many documents, entry of another
   * running instance); systemCode and systemText name the cause. The document itself is untouched.
   */
  | "HC-FILE-020"
  /**
   * Crash recovery failed: the recovery folder could not be read, an entry is damaged or gone, belongs to a running
   * instance, or could not be restored or discarded; systemCode and systemText name the cause.
   */
  | "HC-FILE-021"
  /** No lock file could be created next to the project (read-only folder or share): a notice, never an error; others are not warned. */
  | "HC-FILE-030";

export interface FileError {
  code: FileErrorCode;
  /** Operating system error code when there is one, e.g. "ENOSPC"; "" otherwise. */
  systemCode: string;
  /** The raw system text, untranslated: shown under "Details" and copied with the message. */
  systemText: string;
  /** The file the operation was about (or would have written to). */
  path: string;
  /** HC-FILE-002 only: the size found and the size allowed, in bytes. */
  size?: number;
  maxSize?: number;
}

/**
 * State of the lock file next to the project:
 * "held" = we created it or took it over; "unavailable" = it could not be created (read-only share, no right to write
 * there). A missing lock never blocks opening or saving; the page may tell the user that other people are not warned.
 */
export type LockState = "held" | "unavailable";

/**
 * Who holds a lock of someone else. The lock files of this version name nobody (desktop/src/files/lock-owner.ts):
 * "self" = this user on this computer, in another HalfCube program; "other" = another user or another computer.
 * "named" = a lock file of an older version, which carries the user and computer name; "unknown" = the lock file
 * cannot be read. `user` and `host` are only set for "named".
 */
export interface LockHolder {
  who: "self" | "other" | "named" | "unknown";
  user: string | null;
  host: string | null;
  /** ISO 8601 time since when the lock exists, or null. */
  since: string | null;
}

/** Texts of the native dialogs, in the language of the page (the main process has no translations). All optional. */
export interface DialogLabels {
  /** Window title of the dialog. */
  title?: string;
  /** Name of the file filter, e.g. "HalfCube-Projekt". The extension list is added by the main process. */
  filterName?: string;
  /** Open dialog only: name of the second filter, the files that can be imported (IMPORT_FILE_EXTENSIONS), e.g. "STEP, IGES, 3MF". */
  importFilterName?: string;
}

export interface FileOpenRequest {
  /**
   * Open the file behind this token without a dialog: the token a "locked" answer returned (to continue with `force`),
   * or one that is already held. Without a token a native open dialog asks.
   */
  token?: string;
  /** Take over a lock of someone else. Only sensible after the page showed "Trotzdem öffnen" for a "locked" answer. */
  force?: boolean;
  labels?: DialogLabels;
  /**
   * The command "Importieren…": the native dialog offers only the files that can be imported (IMPORT_FILE_EXTENSIONS) and whatever it chooses is read as a
   * file to import (answer "imported"), never opened as a project. Not together with a token.
   */
  importOnly?: boolean;
  /**
   * Choosing the file of a linked part: the native dialog offers project files only, and what it chooses is read and answered as "imported", never opened as the
   * document. Another file typed in there is refused with HC-FILE-003. Not together with a token or importOnly.
   */
  projectOnly?: boolean;
}

export type FileOpenResult =
  | {
      kind: "opened";
      token: string;
      /** File name with extension, for the title bar and the recent list. */
      displayName: string;
      /** Full path, for display only (the page never sends it back). Only the name for a file opened from a linked part (source-types.ts `open`) or bound by a restore, also in later answers about it. */
      displayPath: string;
      bytes: Uint8Array;
      lock: LockState;
    }
  /**
   * A file to import (one of IMPORT_FILE_EXTENSIONS): its bytes and its name, no token and no lock, because the program never writes it and does not
   * come back to it. The page finds out from the content what it is.
   */
  | {
      kind: "imported";
      displayName: string;
      bytes: Uint8Array;
      /** For a project file: the key of its place (source-types.ts), so it can be remembered as the file of a linked part. Absent where places are not kept. */
      source?: string;
    }
  /** The user closed the dialog without choosing a file. */
  | { kind: "cancelled" }
  /**
   * Someone else holds the lock. Ask "Trotzdem öffnen" / "Abbrechen": continue with open({ token, force: true }), or
   * give up with release(token).
   */
  | { kind: "locked"; token: string; displayName: string; displayPath: string; holder: LockHolder }
  | { kind: "error"; error: FileError };

/** File extensions of the mesh files that can be inserted, without the dot; each is also the name of its format. */
export const MESH_FILE_FORMATS = ["stl", "obj"] as const;

/**
 * Extensions the open dialog offers besides project files: files that are imported into a new document instead of being opened. The extension only
 * decides that the file is read without a token and a lock file (the program never writes it); what the file is, is found from its content.
 */
export const IMPORT_FILE_EXTENSIONS = ["step", "stp", "iges", "igs", "3mf", "stl", "obj"] as const;
export type MeshFileFormat = (typeof MESH_FILE_FORMATS)[number];

export interface MeshOpenRequest {
  labels?: DialogLabels;
}

export type MeshOpenResult =
  /** The bytes of the file the user chose. The format follows its extension; whether the content is that format is for the engine to find out. */
  | { kind: "opened"; displayName: string; format: MeshFileFormat; bytes: Uint8Array }
  /** The user closed the dialog without choosing a file. */
  | { kind: "cancelled" }
  /** The file could not be read (HC-FILE-001), is too large (HC-FILE-002), or has neither extension (HC-FILE-008). */
  | { kind: "error"; error: FileError };

export interface FileSaveRequest {
  /** The token of the file to save to; null for a document that was never saved (a dialog asks for the file). */
  token: string | null;
  /** Ask for a new file even when there is a token ("Speichern unter"). */
  saveAs: boolean;
  bytes: Uint8Array;
  /** Proposed file name for the dialog (a name only, no folder). */
  suggestedName?: string;
  /** Take over a lock of someone else on the target; continue a "locked" answer with the token it returned. */
  force?: boolean;
  labels?: DialogLabels;
}

export type FileSaveResult =
  | {
      kind: "saved";
      token: string;
      displayName: string;
      displayPath: string;
      lock: LockState;
    }
  | { kind: "cancelled" }
  /** The chosen target is locked by someone else; continue with save({ token, saveAs: false, bytes, force: true }). */
  | { kind: "locked"; token: string; displayName: string; displayPath: string; holder: LockHolder }
  /** The original file is untouched, the temporary file is removed. */
  | { kind: "error"; error: FileError };

/** What the page answers when the window is about to close: true lets it close, false keeps it open. */
export type CloseHandler = () => boolean | Promise<boolean>;

// ---- crash recovery (autosave) -------------------------------------------------------------------------------------

/** What the page may know about the original project file of a recovery entry (it never gets the path). */
export type RecoveryOriginal =
  /** The document was never saved or opened from a file: it comes back as "Unbenannt". */
  | "none"
  /** The file the document belongs to exists. */
  | "present"
  /** The document belonged to a file that is gone now: it comes back as "Unbenannt". */
  | "missing";

/** One document that a crashed HalfCube left behind, for the recovery dialog. */
export interface RecoveryEntryInfo {
  /** The document id the page chose when it wrote the entry; names the entry in restore and discard. */
  id: string;
  /** Name of the document as the title bar showed it ("Halter.hcube", "Unbenannt"). */
  displayName: string;
  /** ISO 8601 time of the last autosave. */
  autosavedAt: string;
  original: RecoveryOriginal;
  /**
   * ISO 8601 modification time of the original file: the file's current time when it exists, else the one noted at the
   * last autosave; null when there is no original.
   */
  savedAt: string | null;
  /** True when the original file was changed after the autosave was made (by another program or person). */
  originalChanged: boolean;
  /** Size of the autosaved container in bytes. */
  size: number;
}

export type RecoveryListResult = { kind: "listed"; entries: RecoveryEntryInfo[] } | { kind: "error"; error: FileError };

export interface RecoveryWriteRequest {
  /** Document id: 8 to 64 characters of A-Z, a-z, 0-9, "_" and "-". One entry per id; a later write replaces it. */
  id: string;
  /** Name of the document for the recovery dialog. */
  displayName: string;
  /** The token of the file the document was saved to or opened from; null for a document that was never saved. */
  token: string | null;
  /** The packed .hcube container (document.pack). */
  bytes: Uint8Array;
}

export type RecoveryWriteResult = { kind: "written"; autosavedAt: string } | { kind: "error"; error: FileError };

export interface RecoveryRestoreRequest {
  id: string;
  /** Continues a "locked" answer: the token it returned (with force) lets the main process go on without a new lock check. */
  token?: string;
  /** Take over the lock of someone else on the original file. Needs the token of a "locked" answer. */
  force?: boolean;
  /**
   * Only the bytes of the entry this window wrote itself, after a reload of the page: the files of the document's meshes are in it and nowhere else. Nothing
   * about the entry or the original file changes. Not together with the other fields; the entry of anyone else is refused.
   */
  reread?: boolean;
  /** Restore as "Unbenannt" without touching the original file (the user declined at the lock warning). */
  ignoreOriginal?: boolean;
}

export type RecoveryRestoreResult =
  | {
      kind: "restored";
      id: string;
      displayName: string;
      /** The autosaved container; open it like a file's bytes (document.unpack). The document is unsaved work: mark it dirty. */
      bytes: Uint8Array;
      /** The token of the original file, obtained like an open (lock held); null when the document comes back as "Unbenannt". */
      original: { token: string; displayName: string; displayPath: string; lock: LockState } | null;
      /** True when the document belonged to a file that does not exist any more. */
      originalGone: boolean;
      /** Set when the original exists but could not be bound (no permission, I/O error): the document is restored without it. */
      originalError?: FileError;
    }
  /**
   * Someone else holds the lock of the original file. Ask "Trotzdem öffnen" / "Abbrechen": continue with
   * restore({ id, token, force: true }), or give up the file with restore({ id, ignoreOriginal: true }) after
   * files.release(token).
   */
  | { kind: "locked"; id: string; token: string; displayName: string; displayPath: string; holder: LockHolder }
  | { kind: "error"; error: FileError };

export type RecoveryDiscardResult = { kind: "discarded" } | { kind: "error"; error: FileError };

/** The crash recovery calls of the desktop bridge. */
export interface RecoveryBridge {
  /** The entries of crashed instances (never those of a running one, never our own). */
  list(): Promise<RecoveryListResult>;
  /** Writes (replaces) the autosave entry of one document. */
  write(request: RecoveryWriteRequest): Promise<RecoveryWriteResult>;
  /**
   * Returns the entry's bytes and, when its original file still exists, a token for it. The entry then belongs to this
   * program (it is not offered again) and stays until the document is saved or discarded.
   */
  restore(request: RecoveryRestoreRequest): Promise<RecoveryRestoreResult>;
  /** Deletes an entry: after a save, when the document was closed without saving, or on "Verwerfen". Unknown ids are fine. */
  discard(id: string): Promise<RecoveryDiscardResult>;
}

/** The file calls of the desktop bridge. */
export interface FilesBridge {
  open(request?: FileOpenRequest): Promise<FileOpenResult>;
  /** Asks for a mesh file to insert and reads it. The page gets its bytes and its name, never a path, and nothing keeps hold of the file. */
  openMesh(request?: MeshOpenRequest): Promise<MeshOpenResult>;
  save(request: FileSaveRequest): Promise<FileSaveResult>;
  /** Lets go of a token and removes the lock file when no other token holds it. Unknown tokens are ignored. */
  release(token: string): Promise<void>;
  /**
   * Registers the question "may this window close?" (one handler; a new one replaces the old). It runs when the user
   * closes the window and may ask the user (save changes?). While it runs there is no time limit; a page that does not
   * pick the question up within a few seconds, or has no handler, does not stop the window from closing. A handler that
   * throws lets the window close. Returns a function that removes the handler. The program ending for an update
   * restart does not ask. A window that closes while nobody decided about the unsaved work (no handler yet, the page
   * crashed, no answer in time) keeps its autosave entries for the next start.
   */
  onCloseRequest(handler: CloseHandler): () => void;
  /** The page crashed (error boundary): closing the window no longer asks the page and keeps the autosave entries. */
  markCrashed(): void;
  /** Autosave and crash recovery. */
  recovery: RecoveryBridge;
  /** The files of linked parts: where they are and whether they changed. Absent where there is no drive to look at (the demo). */
  sources?: SourcesBridge;
}
