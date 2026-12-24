// What the window "Video ausgeben" works out: which choices there are, what a video of them would be, and how long it still takes. Pure.
import { filmLength } from "../../../animation/film.ts";
import { animationEnd, animationsOf } from "../../../document/animations.ts";
import type { HalfCubeDocument } from "../../../document/types.ts";
import { estimateVideoBytes, VIDEO_SIZES, videoFormatProblem, type VideoFormat, type VideoFps } from "../../../video/format.ts";
import type { VideoProgress } from "../../../video/run.ts";

export type VideoSizeId = `${(typeof VIDEO_SIZES)[number]["width"]}x${(typeof VIDEO_SIZES)[number]["height"]}`;
export const VIDEO_SIZE_IDS = VIDEO_SIZES.map((s): VideoSizeId => `${s.width}x${s.height}`);
export const videoSizeLabel = (id: VideoSizeId): string => id.replace("x", " × ");

/** What the user chose. A choice that is not possible at the moment is kept and counts again as soon as it is. */
export interface VideoChoice {
  readonly size: VideoSizeId;
  readonly fps: VideoFps;
  readonly content: "this" | "all";
}

export const DEFAULT_VIDEO_CHOICE: VideoChoice = { size: "1920x1080", fps: 30, content: "this" };

const sizeOf = (id: VideoSizeId): { width: number; height: number } => VIDEO_SIZES[VIDEO_SIZE_IDS.indexOf(id)]!;

export const fpsPossible = (size: VideoSizeId, fps: VideoFps): boolean => videoFormatProblem({ ...sizeOf(size), fps }) === null;

/** The format of the choice: 30 pictures per second where 60 cannot be written. */
export const formatOf = (choice: VideoChoice): VideoFormat => ({ ...sizeOf(choice.size), fps: fpsPossible(choice.size, choice.fps) ? choice.fps : 30 });

export interface VideoContent {
  /** The shown animation has a movement. */
  readonly thisPossible: boolean;
  /** There are several to show one after the other, or one although the shown one is empty. */
  readonly allPossible: boolean;
  readonly content: VideoChoice["content"];
  /** The animations of the video by id, in the order of the document; those without a movement are left out. */
  readonly animations: readonly string[];
  /** How many pictures there are at most. */
  frames(fps: number): number;
}

/** What can be shown; no animation at all with a movement leaves `animations` empty. */
export function contentOf(doc: Pick<HalfCubeDocument, "animations">, shown: string | null, wanted: VideoChoice["content"]): VideoContent {
  const moving = animationsOf(doc).filter((a) => animationEnd(a) > 0);
  const thisPossible = moving.some((a) => a.id === shown);
  const allPossible = moving.length > (thisPossible ? 1 : 0);
  const content = wanted === "all" ? (allPossible ? "all" : "this") : thisPossible || !allPossible ? "this" : "all";
  const taken = content === "all" ? moving : moving.filter((a) => a.id === shown);
  return { thisPossible, allPossible, content, animations: taken.map((a) => a.id), frames: (fps) => filmLength(taken.map(animationEnd), fps) };
}

export const estimatedBytes = (choice: VideoChoice, content: VideoContent): number => {
  const format = formatOf(choice);
  return estimateVideoBytes(format, content.frames(format.fps));
};

/** How far a video is, as the window says it. */
export interface VideoState {
  /** Whole percent; 100 only when the last picture is stored. */
  readonly percent: number;
  /** What is left, rounded so that it does not flicker; null while it cannot be told yet. */
  readonly remaining: { readonly unit: "s" | "min"; readonly count: number } | null;
  /** The encoder of the graphics card failed and the video began anew without it. */
  readonly again: boolean;
}

export const VIDEO_BEGINS: VideoState = { percent: 0, remaining: null, again: false };
/** The first pictures say nothing about the pace: everything is being prepared for the first time. */
const PACE_FROM_MS = 1500;

/** Turns the progress of the encoder into what the window says. One for each video. */
export class VideoPace {
  private from: { at: number; done: number; encoder: VideoProgress["encoder"] } | null = null;
  private again = false;

  next({ done, total, encoder }: VideoProgress, now: number): VideoState {
    if (this.from === null || this.from.encoder !== encoder) {
      this.again ||= this.from !== null;
      this.from = { at: now, done, encoder };
    }
    const percent = Math.min(done === total ? 100 : 99, Math.floor((done / total) * 100));
    const spent = now - this.from.at, made = done - this.from.done;
    const left = spent < PACE_FROM_MS || made === 0 ? null : ((spent / made) * (total - done)) / 1000;
    return { percent, remaining: left === null ? null : roundedTime(left), again: this.again };
  }
}

/** Seconds in steps of five from ten on, whole minutes from a minute and a half on, never less than one. */
export function roundedTime(seconds: number): { unit: "s" | "min"; count: number } {
  if (seconds >= 90) return { unit: "min", count: Math.round(seconds / 60) };
  return { unit: "s", count: seconds > 10 ? Math.ceil(seconds / 5) * 5 : Math.max(1, Math.ceil(seconds)) };
}
