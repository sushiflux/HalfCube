// Films out of calculated pictures: what a view works against. FilmStore is the whole contract; film-store.ts implements it over the main process, which calculates the
// pictures one after the other, keeps each in a folder of the program and goes on where it was after a restart.
//
// Rules a view can rely on:
// - A film is made of what was there when it was started. Whatever happens to the project afterwards does not reach it, and it belongs to the PC, not to the project.
// - Every picture of a film is calculated. The first `done` pictures are finished; only they are played and saved.
// - One calculation at a time, a picture or a film: start() and resume() answer "busy" while another one runs, and so does a new picture.
// - After a restart no film runs by itself: it is there as "paused".
import type { AnimationInput } from "../animation/player.ts";
import type { PlacedBody } from "../assembly/placed-bodies.ts";
import type { RenderQuality, RenderDeviceChoice } from "../render/output.ts";
import type { CameraPose } from "../viewport/types.ts";
import type { VideoTarget } from "../files/video-file.ts";
import type { FilmFailure } from "./failure.ts";
import type { FilmKind, FilmSettings, FilmSizeName } from "./settings.ts";

/** A film on this PC. */
export interface Film {
  /** Means nothing outside of this program; never a path. */
  readonly id: string;
  readonly kind: FilmKind;
  /** Name of the animation; "" for a turntable. */
  readonly name: string;
  /** Name of the project it was made of; "" when that had none yet. */
  readonly project: string;
  readonly quality: RenderQuality;
  readonly size: FilmSizeName;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  /** How many pictures it has when it is finished. */
  readonly count: number;
  /** How many are finished, from the first one on without a gap. */
  readonly done: number;
  /** ISO time. */
  readonly createdAt: string;
  /** What it takes on the disk. */
  readonly bytes: number;
  /** elsewhere: another window of the program has it; nothing can be done with it here. */
  readonly phase: "running" | "paused" | "finished" | "elsewhere";
  /** The picture that is being calculated, 0 to 1; null when none is. */
  readonly part: number | null;
  /** The mean time of its finished pictures; null without one. */
  readonly secondsPerPicture: number | null;
  /** How long the rest takes at that pace; null while that is not known. */
  readonly secondsLeft: number | null;
  /**
   * Whether the rest can still be calculated. other_program: the pictures so far come from another version of the picture program, and a film never mixes two;
   * damaged: what is needed for the rest is broken. In both cases the finished part can be played and saved.
   */
  readonly rest: "possible" | "other_program" | "damaged";
  /** Why it paused by itself; null when the user paused it. */
  readonly failure: FilmFailure | null;
}

/** A folder of a film whose description cannot be read. All that can be done with it is deleting it. */
export interface BrokenFilm {
  readonly id: string;
  readonly bytes: number;
}

export interface FilmState {
  /** false: this page cannot make films (the browser demo). */
  readonly available: boolean;
  /** false: the films on the PC are not known yet. */
  readonly loaded: boolean;
  readonly settings: FilmSettings;
  /** A film is being started: its scene and motion are worked out and stored. It is in `films` as soon as that is done. */
  readonly preparing: { readonly kind: FilmKind; readonly part: number } | null;
  /** The newest first. */
  readonly films: readonly Film[];
  readonly broken: readonly BrokenFilm[];
  /** Free space where films are kept; null when it cannot be told. */
  readonly freeBytes: number | null;
  /** An MP4 is being written. */
  readonly saving: { readonly film: string; readonly done: number; readonly total: number } | null;
  /** Why the last thing the user asked for did not happen, until the next one or dismissFailure(). What paused a film stands at the film. */
  readonly failure: FilmFailure | null;
}

/** What the user looks at, taken when a film is started or a trial picture is asked for. */
export interface FilmView {
  readonly pose: CameraPose;
  /** The part of the height of the 3D view the film shows (the frame in the view); absent: all of it. */
  readonly share?: number;
  /** What the view shows when that is not every visible body at its place (an isolation, the exploded view). Only a turntable takes it. */
  readonly places?: readonly PlacedBody[];
  readonly device?: RenderDeviceChoice;
  /** Where an animation comes from: what AnimationController.source() gives. Needed for a film of the kind "animation". */
  readonly motion?: Pick<AnimationInput, "doc" | "frames" | "boxOf" | "link"> | null;
  readonly project?: string;
}

/** What a film with the present settings would be. */
export interface FilmPlan {
  /** Pictures; for an animation at most one less. 0: there is nothing that moves. */
  readonly count: number;
  readonly seconds: number;
  /** null: this PC has not calculated a picture of this quality and size yet. */
  readonly time: { readonly secondsPerPicture: number; readonly seconds: number } | null;
  readonly bytes: number;
  /** null when the free space cannot be told. */
  readonly fits: boolean | null;
}

export type FilmResult = { readonly ok: true } | { readonly ok: false; readonly reason: "busy" | "cancelled" } | { readonly ok: false; readonly reason: "failed"; readonly failure: FilmFailure };
export type FilmStartResult = { readonly ok: true; readonly film: string } | Exclude<FilmResult, { ok: true }>;
export type FilmSaveResult = { readonly ok: true; readonly name: string; readonly reveal: VideoTarget["reveal"] } | Exclude<FilmResult, { ok: true }>;

export interface FilmSaveOptions {
  /** Without extension. */
  readonly suggestedName: string;
  readonly labels?: { readonly title?: string; readonly filterName?: string };
}

/** Plays the finished pictures of a film: each is read and decoded a little ahead. */
export interface FilmPlayback {
  /** The picture; rejects when it cannot be read. Belongs to the playback: never close it, and take it anew for every drawing. */
  load(index: number): Promise<ImageBitmap>;
  /** The picture when it is there already, else null. Asking for it also fetches the next ones. */
  peek(index: number): ImageBitmap | null;
  close(): void;
}

export interface FilmStore {
  getState(): FilmState;
  subscribe(listener: () => void): () => void;

  choose(patch: Partial<FilmSettings>): void;
  /** What the settings would become; for an animation with its length (the end of its last movement, ms). */
  plan(settings?: FilmSettings, animationEndMs?: number): FilmPlan;
  /** Calculates one picture as the film would have it, only to learn how long it takes. It does not get into the project. */
  trial(view: FilmView): Promise<FilmResult>;

  /** Begins a film of what is there now: everything is taken before this returns to the event loop. Resolves when it is stored and runs. */
  start(view: FilmView): Promise<FilmStartResult>;
  /** Ends the preparation; start() answers "cancelled". Nothing is left of it. */
  cancelStart(): void;
  /** The picture that is being calculated is given up, everything before it is kept. */
  pause(film: string): Promise<FilmResult>;
  resume(film: string): Promise<FilmResult>;
  /** Deletes the film with all its pictures, also a running one. Cannot be undone. */
  delete(film: string): Promise<FilmResult>;

  /** Asks for a place and writes the finished pictures as MP4, all of them or as far as they are. */
  saveVideo(film: string, options: FilmSaveOptions): Promise<FilmSaveResult>;
  cancelSave(): void;
  /** `width`: how wide the pictures are decoded at most, for a small tile or a view smaller than the film. */
  play(film: string, width?: number): FilmPlayback;

  dismissFailure(): void;
  dispose(): void;
}
