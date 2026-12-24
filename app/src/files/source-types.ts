// The contract between the page and the desktop main process about the files that linked parts come from (document/links.ts FileLink): where such a file is, whether it
// changed, and what may be written into the project about its place.
//
// The page never names a full path and never learns one. It names a file by what the project says about it (SourceLink), or by a key the main process gave out for a
// file it has just seen ("source key": 32 hex digits, valid in this window until it closes). A key stands for one observation of the file, with the size and the time
// it had then; every answer brings a new one.
//
// What a project says about a place is only a hint from a file that may come from anybody. Nothing on a drive is touched because of it until the user asks
// (`asked`). Without that only files are looked at that the user chose or confirmed on this computer, that lie on a drive of its own, and that no link of the file
// system leads to.
//
// The places are remembered in the user's local folder of this computer and nowhere else; no answer of this contract is meant to leave the computer.
import { branding } from "../branding.ts";
import type { FileError, FileOpenResult } from "./types.ts";

export const IPC_SOURCES_LOOK = `${branding.slug}:sources-look`;
export const IPC_SOURCES_REMEMBER = `${branding.slug}:sources-remember`;
export const IPC_SOURCES_FOLDERS = `${branding.slug}:sources-folders`;
export const IPC_SOURCES_READ = `${branding.slug}:sources-read`;
export const IPC_SOURCES_OPEN = `${branding.slug}:sources-open`;

/** What a project says about the file of a linked part: these fields of its FileLink, unchanged. */
export interface SourceLink {
  document: string;
  file: string;
  folder?: string;
}

// ------------------------------------------------------------------------------------------------ looking

export interface SourceLookRequest {
  /** The token of the open project's file; null for a project that was never saved. */
  token: string | null;
  links: readonly SourceLink[];
  /**
   * True only as the direct answer to the user's click on "look": it confirms the places of all these links. False for every look the program makes by itself. The main process
   * counts it as false when it saw no click or key in the window just before.
   */
  asked: boolean;
}

interface Seen {
  /** The key of what was seen, for `remember`, `folders` and `read`. */
  source: string;
  /** Size in bytes and time of the last change (milliseconds since 1970). */
  size: number;
  modifiedAt: number;
  /** "remembered": a place the user chose or confirmed on this computer. "near": the place the project names, looked at because the user asked. */
  place: "remembered" | "near";
}

export type SourceLook =
  /** Size and time are those of the remembered state, so nothing was read. `digest` is the historyDigest of that state; it can still differ from the link's. */
  | (Seen & { state: "unchanged"; digest: string })
  /** Another size or time, or a file not remembered yet. `head` is the start of the file, with the whole manifest.json in it. Whether it is another state, the page finds out from there. */
  | (Seen & { state: "head"; head: Uint8Array })
  /** Changed, but the content is not on this computer (a cloud folder). It was not read, so that nothing is downloaded. */
  | (Seen & { state: "onlineOnly" })
  | { state: "missing" }
  /** No answer within the time limit, or the drive is not there. */
  | { state: "unreachable" }
  /** The file is there and cannot be read. `systemCode` is the system's code, for example "EACCES". */
  | { state: "unreadable"; systemCode: string }
  | { state: "notLooked"; why: NotLooked }
  /** The user asked and it is refused all the same: a link of the file system on the way, a name that is none of a project file, or something that is no file. The way out is the file dialog. */
  | { state: "refused"; why: "link" | "name" | "notAFile" };

/**
 * Why a file was not looked at.
 * - unconfirmed: this computer does not know the place the project names; the user has to ask once.
 * - network, drive, cloud, link: the place is known, but on a network drive, on a drive that cannot be told to be one of this computer, in the folder of a cloud
 *   service, or behind a link of the file system; the program does not go there by itself.
 * - busy: other places do not answer, and no more of them are asked at once.
 * - nowhere: the user asked, but neither this computer nor the project knows a place. Only the file dialog helps.
 */
export type NotLooked = "unconfirmed" | "network" | "drive" | "cloud" | "link" | "busy" | "nowhere";

// ------------------------------------------------------------------------------------------------ remembering

export interface SourceRememberRequest {
  source: string;
  /** documentId and historyDigest of the state that was seen under this key, as its manifest says. */
  document: string;
  digest: string;
}

/** False: it could not be written and is forgotten when the program ends. No reason to bother the user. */
export interface SourceRemembered {
  kept: boolean;
}

// ------------------------------------------------------------------------------------------------ what the project says

export interface SourceFoldersRequest {
  /** The token of the project's file the answer is for; null when it was never saved. */
  token: string | null;
  /** The token of the file the links were written for, when that is another one ("save as"); null when it was never saved. Absent: the same file. */
  from?: string | null;
  /** Each a link of the project, or a file by its key (one that is just being linked). */
  files: readonly (SourceLink | { source: string })[];
}

/** What to write into FileLink.folder. Nothing on a drive is touched to find out. */
export type SourceFolder =
  | { kind: "folder"; folder: string }
  /** The file lies next to the project: no `folder`. */
  | { kind: "same" }
  /** Only the name of the file is written, no `folder`. */
  | { kind: "nameOnly"; why: "unsaved" | "elsewhere" | "tooFar" | "private" }
  /** This computer does not know where the file is. While the project stays in its folder its `folder` stays too; saved elsewhere it goes. */
  | { kind: "unknown" };

// ------------------------------------------------------------------------------------------------ reading

export type SourceRead =
  /** The whole file, like a file chosen in the dialog. `source` is the key of the state that was read. */
  | { kind: "read"; source: string; displayName: string; bytes: Uint8Array }
  /** The error names no path and no file (`path` is empty). */
  | { kind: "error"; error: FileError };

export interface SourcesBridge {
  /** One answer per link, in their order. Never rejects because of a file. */
  look(request: SourceLookRequest): Promise<SourceLook[]>;
  /** Keeps where the file is and which state was seen there. Only for a file whose manifest names this very `document`. */
  remember(request: SourceRememberRequest): Promise<SourceRemembered>;
  folders(request: SourceFoldersRequest): Promise<SourceFolder[]>;
  /** Reads the whole file behind a key. Only after a click of the user: once for a key of a look he asked for, else just after a click or a key (error with ECANCELED). */
  read(source: string): Promise<SourceRead>;
  /**
   * Opens the file behind a key as the project of the window, with a token and its lock file like one chosen in the dialog. Only after a click of the user, as in `read`, and one file for each click. "locked" goes on with the
   * token of the answer, as after the dialog (FilesBridge.open with `force`, or release). The path is looked at like in `read`, then and whenever the token is opened
   * again. For this file every answer names the file where another one names its path.
   */
  open(source: string): Promise<FileOpenResult>;
}
