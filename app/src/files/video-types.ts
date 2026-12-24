// The video file contract between the desktop main process (desktop/src/files/video-ipc.ts) and the page (video-file.ts here).
//
// A video is written while it is made, so it never has to fit into memory: begin (the system's save dialog) → write, one piece at a time, each
// answered before the next → finish or abort. The page never sees or names a path: it gets an id for the one video being written and the file's
// name to show. The pieces go into a part file beside the target; an existing file is replaced only when the video is complete.
//
// Two kinds of failure. What can happen to a user (no space, no permission, ...) is an answer with a code. A call that breaks the rules below
// (another id, a piece that is too large or out of place, two calls at once) rejects. Either way the video has ended and its part file is gone,
// with one exception: a call with an id that is not the one of the running video changes nothing.
import { branding } from "../branding.ts";
import { MAX_VIDEO_PIECE_BYTES } from "../video/sink.ts";
import type { DialogLabels } from "./types.ts";

export const IPC_VIDEO_BEGIN = `${branding.slug}:video-begin`;
export const IPC_VIDEO_WRITE = `${branding.slug}:video-write`;
export const IPC_VIDEO_FINISH = `${branding.slug}:video-finish`;
export const IPC_VIDEO_ABORT = `${branding.slug}:video-abort`;
export const IPC_VIDEO_REVEAL = `${branding.slug}:video-reveal`;

/** The one extension a video is written with (with the dot, lower case). */
export const VIDEO_FILE_EXTENSION = ".mp4";
export { MAX_VIDEO_PIECE_BYTES };
/** The largest video (64 GiB: more than four hours in 3840 × 2160 at 30 MBit/s). It keeps a run that never ends from filling the drive. */
export const MAX_VIDEO_BYTES = 64 * 1024 * 1024 * 1024;

export type VideoErrorCode =
  /** Writing failed: no space left on the target drive (or the quota is used up, or the drive takes no file this large). */
  | "HC-VIDEO-001"
  /** Writing failed: no permission (also a read-only file, folder or drive). */
  | "HC-VIDEO-002"
  /** Writing failed: the file name or path is not valid or too long, or the folder does not exist. */
  | "HC-VIDEO-003"
  /** The finished video could not take the place of the target: it is in use by another program (also after the retries). */
  | "HC-VIDEO-004"
  /** Writing failed for another system reason; systemCode and systemText name it. */
  | "HC-VIDEO-005"
  /** The video is larger than MAX_VIDEO_BYTES. */
  | "HC-VIDEO-006"
  /** The video could not be handed over: no desktop program behind the page, or the main process refused a call. */
  | "HC-VIDEO-007"
  /** The video ended before it was complete: aborted, or the page or the program went away. */
  | "HC-VIDEO-008";

export interface VideoError {
  code: VideoErrorCode;
  /** Operating system error code when there is one, e.g. "ENOSPC"; "" otherwise. */
  systemCode: string;
  /** The raw system text, untranslated and without the folder: shown under "Details" and copied with the message. */
  systemText: string;
  /** The name of the video file, "" when none was chosen yet. */
  name: string;
  /** HC-VIDEO-006: the largest size. */
  maxSize?: number;
}

export interface VideoBeginRequest {
  /** A file name (no folder) the dialog starts with; the extension is added when it is missing. */
  suggestedName?: string;
  labels?: DialogLabels;
}

export type VideoBeginResult =
  | { kind: "ready"; /** Names this video in every further call; means nothing outside this window. */ id: string; /** File name with extension. */ name: string }
  /** The user closed the dialog without choosing a target. */
  | { kind: "cancelled" }
  | { kind: "error"; error: VideoError };

export interface VideoWriteRequest {
  id: string;
  /** Byte position in the file: at most its length so far (no gaps), so earlier bytes can be written again. */
  position: number;
  /** 1 to MAX_VIDEO_PIECE_BYTES bytes. */
  bytes: Uint8Array;
}

export type VideoWriteResult = { kind: "written" } | { kind: "error"; error: VideoError };

export interface VideoFinishRequest {
  id: string;
  /** The length of the finished file: at most what was written; anything beyond is cut off. */
  size: number;
}

export type VideoFinishResult = { kind: "saved"; /** File name with extension. */ name: string } | { kind: "error"; error: VideoError };

/** Result of showing the file in its folder; `message` is the complete cause. */
export type VideoRevealResult = { ok: true } | { ok: false; message: string };

/** The video calls of the desktop bridge. Only one video at a time, from the open dialog to its end. */
export interface VideoBridge {
  /** Asks for the target in the system's save dialog and makes the part file. */
  begin(request?: VideoBeginRequest): Promise<VideoBeginResult>;
  /** Writes one piece; the next call may start when this one is answered. */
  write(request: VideoWriteRequest): Promise<VideoWriteResult>;
  /** Puts the complete video in the place of the target. */
  finish(request: VideoFinishRequest): Promise<VideoFinishResult>;
  /** Ends the video and removes the part file; allowed at any time, does nothing when the video has already ended. */
  abort(id: string): Promise<void>;
  /** Shows the video saved last in the system's file manager; only with the id of that video. */
  reveal(id: string): Promise<VideoRevealResult>;
}
