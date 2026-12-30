// What a film is made with: a turntable or an animation, how long, how large and how good. Pure numbers, shared by the page, the main process and the tests.
//
// A film always has the shape 16:9 and 30 pictures a second, whatever shape the pictures of the document have: that is what its MP4 is written in.
import { RENDER_QUALITIES, type RenderQuality } from "../render/output.ts";
import type { RenderSize } from "../render/generated/protocol.ts";

export const FILM_KINDS = ["turntable", "animation"] as const;
export type FilmKind = (typeof FILM_KINDS)[number];

export const FILM_SIZES = ["hd", "fullHd", "4k"] as const;
export type FilmSizeName = (typeof FILM_SIZES)[number];

export const FILM_PIXELS: Readonly<Record<FilmSizeName, Readonly<RenderSize>>> = {
  hd: { width: 1280, height: 720 },
  fullHd: { width: 1920, height: 1080 },
  "4k": { width: 3840, height: 2160 },
};

export const FILM_FPS = 30;

/** How long a turn takes, in whole seconds. */
export const MIN_TURN_SECONDS = 3;
export const MAX_TURN_SECONDS = 30;

/** left: the side towards the viewer goes to the left (clockwise seen from above). right: the other way round. */
export const TURN_DIRECTIONS = ["left", "right"] as const;
export type TurnDirection = (typeof TURN_DIRECTIONS)[number];

/** The most pictures of a film: ten minutes, as long as an animation can be, and its end. */
export const MAX_FILM_PICTURES = 10 * 60 * FILM_FPS + 1;

export interface FilmSettings {
  readonly kind: FilmKind;
  readonly quality: RenderQuality;
  readonly size: FilmSizeName;
  /** turntable: how long the turn takes, MIN_TURN_SECONDS to MAX_TURN_SECONDS. */
  readonly seconds: number;
  readonly direction: TurnDirection;
  /** animation: its id in the document; null: none is chosen. */
  readonly animation: string | null;
}

export const DEFAULT_FILM_SETTINGS: FilmSettings = { kind: "turntable", quality: "standard", size: "fullHd", seconds: 8, direction: "left", animation: null };

const oneOf = <T extends string>(list: readonly T[], value: unknown, otherwise: T): T => (list.includes(value as T) ? (value as T) : otherwise);

/** The settings with a change; what is not possible is moved to the nearest possible value or stays as it was. */
export function changeFilmSettings(now: FilmSettings, patch: Partial<FilmSettings>): FilmSettings {
  const next = { ...now, ...patch };
  const seconds = Number.isFinite(next.seconds) ? Math.round(next.seconds) : now.seconds;
  return {
    kind: oneOf(FILM_KINDS, next.kind, now.kind),
    quality: oneOf(RENDER_QUALITIES, next.quality, now.quality),
    size: oneOf(FILM_SIZES, next.size, now.size),
    seconds: Math.min(MAX_TURN_SECONDS, Math.max(MIN_TURN_SECONDS, seconds)),
    direction: oneOf(TURN_DIRECTIONS, next.direction, now.direction),
    animation: typeof next.animation === "string" ? next.animation : null,
  };
}

/** How many pictures a turn has. The last one is a step before the first, so a player that begins anew turns on without a stop. */
export const turnPictures = (seconds: number): number => Math.round(seconds * FILM_FPS);

/**
 * Roughly how many bytes a finished picture takes as a file without loss. Measured: 0.15 to 0.3 per pixel for plain surfaces on a floor, 2.7 for nothing but grain;
 * what is chosen lies between, for a view full of patterns. Only for asking beforehand whether there is room: a film that needs more pauses and loses nothing.
 */
const BYTES_PER_PIXEL = 1;
export const estimatedPictureBytes = ({ width, height }: Readonly<RenderSize>): number => Math.ceil(width * height * BYTES_PER_PIXEL);

/** So much of the drive a film never uses up: the system and the project need room too. */
export const FREE_RESERVE_BYTES = 512 * 1024 * 1024;
