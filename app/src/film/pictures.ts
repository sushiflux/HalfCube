// The finished pictures of a film in the page: read from the main process, decoded, and with the text an animation shows at that moment laid over them. For playing,
// where a few are fetched ahead, and for the video, which takes them one after the other.
import { TextPainter, loadTextFont } from "../screens/main/animation/text-painter.ts";
import { PICTURE_VIEW_HEIGHT } from "../viewport/picture-view.ts";
import type { FilmBridge, FilmProblem } from "./bridge.ts";
import type { FilmPlayback } from "./types.ts";

export class FilmPictureError extends Error {
  readonly problem: FilmProblem;
  constructor(problem: FilmProblem) {
    super(problem.detail === "" ? problem.reason : problem.detail);
    this.problem = problem;
  }
}

/** Reads and decodes pictures of one film. `width`: how wide they are at most. */
export class FilmPictures {
  private readonly bridge: Pick<FilmBridge, "picture">;
  private readonly film: { readonly id: string; readonly width: number; readonly height: number };
  private readonly width: number;
  private readonly height: number;
  private painter: TextPainter | null = null;

  constructor(bridge: Pick<FilmBridge, "picture">, film: { readonly id: string; readonly width: number; readonly height: number }, width = film.width) {
    this.bridge = bridge;
    this.film = film;
    this.width = Math.max(1, Math.min(film.width, Math.ceil(width)));
    this.height = Math.max(1, Math.round((film.height * this.width) / film.width));
  }

  /** Rejects with FilmPictureError. Whoever gets it closes it. */
  async load(index: number): Promise<ImageBitmap> {
    const { width, height } = this;
    const answer = await this.bridge.picture(this.film.id, index);
    if (!answer.ok) throw new FilmPictureError(answer.problem);
    let bitmap: ImageBitmap;
    try {
      const small = width < this.film.width ? { resizeWidth: width, resizeHeight: height, resizeQuality: "medium" as const } : {};
      bitmap = await createImageBitmap(new Blob([answer.bytes], { type: "image/png" }), { colorSpaceConversion: "none", ...small });
    } catch (error) {
      throw new FilmPictureError({ reason: "picture_lost", detail: error instanceof Error ? error.message : String(error), picture: index + 1 });
    }
    if (!answer.text) return bitmap;
    await loadTextFont([answer.text.text]);
    const paper = new OffscreenCanvas(width, height);
    const context = paper.getContext("2d", { alpha: false })!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    this.painter ??= new TextPainter(width, height, PICTURE_VIEW_HEIGHT);
    this.painter.draw(context, { move: "", ...answer.text });
    return paper.transferToImageBitmap();
  }
}

/** Pictures fetched ahead of the one that is asked for, and how many are kept: a 4K picture takes 33 MB. */
const AHEAD = 6;
const KEPT = 12;
/** Decoded at the same time. */
const AT_ONCE = 3;

/** `done`: how many pictures are finished by now. */
export function playbackOf(pictures: Pick<FilmPictures, "load">, done: () => number): FilmPlayback {
  /** The one used last is the last. */
  const there = new Map<number, ImageBitmap>();
  const coming = new Map<number, Promise<ImageBitmap>>();
  let wanted: number[] = [];
  let closed = false;

  const fetchOne = (index: number): Promise<ImageBitmap> => {
    const under = coming.get(index);
    if (under) return under;
    const loading = pictures.load(index).then(
      (bitmap) => {
        coming.delete(index);
        if (closed) {
          bitmap.close();
          throw new Error("The film is not played any more.");
        }
        there.set(index, bitmap);
        while (there.size > KEPT) {
          const [oldest, old] = there.entries().next().value!;
          there.delete(oldest);
          old.close();
        }
        next();
        return bitmap;
      },
      (error: unknown) => {
        coming.delete(index);
        next();
        throw error;
      },
    );
    coming.set(index, loading);
    // Whoever wants it asks again and hears it then.
    loading.catch(() => undefined);
    return loading;
  };
  const next = (): void => {
    while (!closed && coming.size < AT_ONCE && wanted.length > 0) {
      const index = wanted.shift()!;
      if (!there.has(index)) void fetchOne(index);
    }
  };
  const ahead = (index: number): void => {
    const count = done();
    if (count === 0) return;
    // Round and round: after the last comes the first.
    wanted = Array.from({ length: Math.min(AHEAD, count) }, (_, i) => (index + i) % count).filter((i) => !there.has(i) && !coming.has(i));
    next();
  };
  const used = (index: number): ImageBitmap | null => {
    const bitmap = there.get(index);
    if (!bitmap) return null;
    there.delete(index);
    there.set(index, bitmap);
    return bitmap;
  };
  return {
    load: async (index) => {
      if (closed) throw new Error("The film is not played any more.");
      return used(index) ?? fetchOne(index);
    },
    peek: (index) => {
      const bitmap = closed ? null : used(index);
      if (!closed) ahead(bitmap ? index + 1 : index);
      return bitmap;
    },
    close: () => {
      closed = true;
      wanted = [];
      for (const bitmap of there.values()) bitmap.close();
      there.clear();
    },
  };
}
