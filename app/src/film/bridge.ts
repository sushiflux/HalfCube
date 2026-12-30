// The film contract between the desktop main process (desktop/src/films/) and the page (film-store.ts). Types, channel names and limits only.
//
// The page works out the scene and where everything is in each picture, and hands both over in pieces: begin -> write (each answered before the next) -> commit, or
// discard. From then on the main process has everything it needs: it calculates the pictures, stores them, and tells every page change through the state event. The page
// never sees or names a path: a film is an id the main process made. A call that breaks the rules rejects; what can happen to a user is an answer with a reason.
import { branding } from "../branding.ts";
import { MAX_ANIMATION_MOVES, MAX_ANIMATION_TEXT_CHARS } from "../engine/generated/protocol.ts";
import type { RenderFailureReason } from "../render/codes.ts";
import { MAX_RENDER_HEADER_BYTES, MAX_RENDER_PAYLOAD_BYTES } from "../render/generated/protocol.ts";
import type { RenderQuality } from "../render/output.ts";
import type { FilmFailureReason } from "./codes.ts";
import type { FilmKind, FilmSizeName } from "./settings.ts";

export const IPC_FILM_LIST = `${branding.slug}:film-list`;
export const IPC_FILM_BEGIN = `${branding.slug}:film-begin`;
export const IPC_FILM_WRITE = `${branding.slug}:film-write`;
export const IPC_FILM_COMMIT = `${branding.slug}:film-commit`;
export const IPC_FILM_DISCARD = `${branding.slug}:film-discard`;
export const IPC_FILM_PAUSE = `${branding.slug}:film-pause`;
export const IPC_FILM_RESUME = `${branding.slug}:film-resume`;
export const IPC_FILM_DELETE = `${branding.slug}:film-delete`;
export const IPC_FILM_PICTURE = `${branding.slug}:film-picture`;
export const IPC_FILM_STATE = `${branding.slug}:film-state`;

/** The largest piece of one write. */
export const MAX_FILM_PIECE_BYTES = 8 * 1024 * 1024;
/** The scene as it is stored: the length of its message, the message, its payload (scene-file.ts). */
export const MAX_FILM_SCENE_BYTES = 16 + MAX_RENDER_HEADER_BYTES + MAX_RENDER_PAYLOAD_BYTES;
/** Where everything is in every picture (motion-file.ts). */
export const MAX_FILM_MOTION_BYTES = 1024 * 1024 * 1024;
export const MAX_FILM_NAME = 200;
export const MAX_FILM_TEXTS = MAX_ANIMATION_MOVES;
/** In UTF-16 units: a character takes up to two. */
export const MAX_FILM_TEXT = 2 * MAX_ANIMATION_TEXT_CHARS;
/** What the main process makes the ids of. */
export const FILM_ID = /^[0-9a-f]{32}$/;

export interface FilmProblem {
  reason: FilmFailureReason;
  detail: string;
  /** Of the picture it was about: the first is 1. */
  picture?: number;
  render?: { reason: RenderFailureReason; detail: string };
  bytes?: { needed: number; free: number };
}

/** What a film is, as the page says it at the start and the main process keeps it. */
export interface FilmFacts {
  kind: FilmKind;
  name: string;
  project: string;
  quality: RenderQuality;
  size: FilmSizeName;
  count: number;
}

export interface FilmBeginRequest extends FilmFacts {
  /** Calculate on the processor even when something faster is there. */
  cpu: boolean;
  /** The texts of an animation; the motion names them by their place in here. */
  texts: string[];
  sceneBytes: number;
  motionBytes: number;
}

export interface FilmWriteRequest {
  id: string;
  part: "scene" | "motion";
  /** The length of the part so far: the pieces follow each other without gaps. */
  position: number;
  bytes: Uint8Array;
}

export interface FilmRecord extends FilmFacts {
  id: string;
  width: number;
  height: number;
  done: number;
  createdAt: string;
  bytes: number;
  phase: "running" | "paused" | "finished" | "elsewhere";
  part: number | null;
  secondsPerPicture: number | null;
  rest: "possible" | "other_program" | "damaged";
  failure: FilmProblem | null;
}

export interface FilmListing {
  films: FilmRecord[];
  broken: { id: string; bytes: number }[];
  freeBytes: number | null;
}

/** busy: another picture or film is being calculated, by this window or another part of the program. */
export type FilmAnswer = { ok: true } | { ok: false; reason: "busy" } | { ok: false; reason: "failed"; problem: FilmProblem };
export type FilmBeginAnswer = { ok: true; id: string } | Exclude<FilmAnswer, { ok: true }>;
/** `text`: what an animation shows over the picture. */
export type FilmPictureAnswer = { ok: true; bytes: Uint8Array<ArrayBuffer>; text: { text: string; opacity: number } | null } | { ok: false; problem: FilmProblem };

export interface FilmBridge {
  list(): Promise<FilmListing>;
  /** Makes room for a film. One at a time; an unfinished one before it is given up. */
  begin(request: FilmBeginRequest): Promise<FilmBeginAnswer>;
  write(request: FilmWriteRequest): Promise<FilmAnswer>;
  /** Checks what was written and begins to calculate. */
  commit(id: string): Promise<FilmAnswer>;
  /** Gives up a film that is not committed yet; nothing of it stays. */
  discard(id: string): Promise<void>;
  pause(id: string): Promise<FilmAnswer>;
  resume(id: string): Promise<FilmAnswer>;
  delete(id: string): Promise<FilmAnswer>;
  /** A finished picture as PNG. */
  picture(id: string, index: number): Promise<FilmPictureAnswer>;
  /** Told the whole list whenever something of it changes. Returns the function that ends it. */
  onState(listener: (listing: FilmListing) => void): () => void;
}
