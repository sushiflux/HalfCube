// What a film would be before it is started: how many pictures, how long this PC needs for them, how much room they take. The time is that of pictures it has
// calculated already in exactly this quality and size, and nothing is guessed from others: without one it is unknown.
import type { RenderQuality } from "../render/output.ts";
import type { PictureTimes } from "../render/times.ts";
import { estimatedPictureBytes, FILM_FPS, FILM_PIXELS, FREE_RESERVE_BYTES, turnPictures, type FilmSettings, type FilmSizeName } from "./settings.ts";
import type { Film, FilmPlan } from "./types.ts";

type Measured = Pick<Film, "quality" | "size" | "secondsPerPicture" | "done" | "bytes" | "phase">;

/** The time of one picture: what a film on this PC needed on average (the newest with pictures), else the last single picture. */
export function secondsPerPicture(quality: RenderQuality, size: FilmSizeName, films: readonly Measured[], times: Pick<PictureTimes, "secondsOf">): number | null {
  const film = films.find((f) => f.quality === quality && f.size === size && f.secondsPerPicture !== null);
  return film?.secondsPerPicture ?? times.secondsOf(quality, FILM_PIXELS[size]);
}

/** The pictures of an animation that ends then, at most: whether the last is needed is only known when its motion is worked out (animation/film.ts). */
const animationPictures = (endMs: number): number => (endMs > 0 ? Math.ceil((endMs * FILM_FPS) / 1000) + 1 : 0);

export function planOf(settings: FilmSettings, animationEndMs: number, films: readonly Measured[], times: Pick<PictureTimes, "secondsOf">, freeBytes: number | null): FilmPlan {
  const count = settings.kind === "turntable" ? turnPictures(settings.seconds) : settings.animation === null ? 0 : animationPictures(animationEndMs);
  const each = secondsPerPicture(settings.quality, settings.size, films, times);
  const bytes = count * estimatedPictureBytes(FILM_PIXELS[settings.size]);
  return {
    count,
    seconds: settings.kind === "turntable" ? settings.seconds : animationEndMs / 1000,
    time: each === null || count === 0 ? null : { secondsPerPicture: each, seconds: each * count },
    bytes,
    fits: freeBytes === null ? null : bytes + FREE_RESERVE_BYTES <= freeBytes,
  };
}
