// What a video can be: the offered sizes and frame rates, the data rate, the H.264 level that goes with them and the
// expected file size. Pure numbers, shared by the dialog, the video run and the tests.

export const VIDEO_SIZES = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
  { width: 3840, height: 2160 },
] as const;

export const VIDEO_FPS = [30, 60] as const;
export type VideoFps = (typeof VIDEO_FPS)[number];

export interface VideoFormat {
  width: number;
  height: number;
  fps: VideoFps;
}

/** Bits per pixel and picture: about 7.5 Mbit/s for 1080p at 30 pictures, 30 Mbit/s for 4K. */
const BITS_PER_PIXEL = 0.12;
/** A key picture (a place a player can jump to) every two seconds. */
export const KEY_PICTURE_SECONDS = 2;
/** The most pictures of one video: the durations in the file are 32-bit numbers of 1000 units per picture (over 19 hours at 60 per second). */
export const MAX_VIDEO_FRAMES = 4_294_967;

/**
 * The H.264 levels that are needed (ITU-T H.264, table A-1): macroblocks per second, macroblocks per picture and the data
 * rate in kbit/s of the High profile. 5.1 is the highest one the decoder of Windows promises to play.
 */
const LEVELS = [
  { level: 31, perSecond: 108_000, perPicture: 3_600, kbit: 17_500 },
  { level: 32, perSecond: 216_000, perPicture: 5_120, kbit: 25_000 },
  { level: 40, perSecond: 245_760, perPicture: 8_192, kbit: 25_000 },
  { level: 42, perSecond: 522_240, perPicture: 8_704, kbit: 62_500 },
  { level: 51, perSecond: 983_040, perPicture: 36_864, kbit: 300_000 },
] as const;

export function videoBitrate(format: VideoFormat): number {
  return Math.round(format.width * format.height * format.fps * BITS_PER_PIXEL);
}

function levelOf(format: VideoFormat): number | null {
  const perPicture = Math.ceil(format.width / 16) * Math.ceil(format.height / 16);
  const kbit = videoBitrate(format) / 1000;
  const found = LEVELS.find((l) => perPicture <= l.perPicture && perPicture * format.fps <= l.perSecond && kbit <= l.kbit);
  return found?.level ?? null;
}

/** Why a format is not offered: a size that is none of the list, or a frame rate the size cannot be written with (4K only with 30). */
export function videoFormatProblem(format: { width: number; height: number; fps: number }): "size" | "fps" | null {
  if (!VIDEO_SIZES.some((s) => s.width === format.width && s.height === format.height)) return "size";
  if (!VIDEO_FPS.some((f) => f === format.fps)) return "fps";
  return levelOf(format as VideoFormat) === null ? "fps" : null;
}

/** The codec name for the encoder: H.264 High profile with the level of the format, e.g. "avc1.640028". */
export function videoCodec(format: VideoFormat): string {
  const level = levelOf(format);
  if (level === null) throw new RangeError(`No H.264 level for ${format.width} x ${format.height} at ${format.fps}.`);
  return `avc1.6400${level.toString(16).padStart(2, "0")}`;
}

/** The time of a picture in microseconds, the unit of the encoder. */
export function frameTimestampUs(index: number, fps: number): number {
  return Math.round((index * 1_000_000) / fps);
}

/** The expected file size for the dialog; the real one depends on the content. */
export function estimateVideoBytes(format: VideoFormat, frames: number): number {
  return Math.round((videoBitrate(format) * frames) / format.fps / 8);
}
