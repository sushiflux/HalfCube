// Writes the finished pictures of a film as MP4, all of them or as far as they are. Only stored pictures get into it: nothing is calculated, left out or put in between.
import type { EncoderFactory } from "../video/encoder.ts";
import { encodeVideo, type VideoResult } from "../video/run.ts";
import type { VideoFps } from "../video/format.ts";
import type { VideoSink } from "../video/sink.ts";
import { pixelFrameOf } from "../video/video-picture.ts";
import { webCodecsEncoders } from "../video/webcodecs.ts";
import { FilmPictureError, type FilmPictures } from "./pictures.ts";
import type { FilmProblem } from "./bridge.ts";
import type { Film } from "./types.ts";

export type FilmVideoResult = VideoResult | { kind: "lost"; problem: FilmProblem };

/** Never rejects for what can go wrong; the sink is ended in every case. */
export async function writeFilm(options: {
  film: Pick<Film, "width" | "height" | "fps">;
  /** How many pictures, from the first one. */
  count: number;
  pictures: Pick<FilmPictures, "load">;
  sink: VideoSink;
  signal: AbortSignal;
  onProgress: (done: number, total: number) => void;
  encoders?: EncoderFactory<VideoFrame>;
}): Promise<FilmVideoResult> {
  const { film, count, pictures, sink, signal, onProgress } = options;
  const { width, height } = film;
  let paper: OffscreenCanvasRenderingContext2D | null = null;
  let lost: FilmProblem | null = null;
  const result = await encodeVideo({
    format: { width, height, fps: film.fps as VideoFps },
    frames: count,
    frame: async (index, timestamp, duration) => {
      let bitmap: ImageBitmap;
      try {
        bitmap = await pictures.load(index);
      } catch (error) {
        if (error instanceof FilmPictureError) lost = error.problem;
        throw error;
      }
      try {
        paper ??= new OffscreenCanvas(width, height).getContext("2d", { alpha: false, willReadFrequently: true });
        if (!paper) throw new Error("No 2D canvas for the pictures.");
        paper.drawImage(bitmap, 0, 0);
      } finally {
        bitmap.close();
      }
      return pixelFrameOf(paper, timestamp, duration);
    },
    sink,
    encoders: options.encoders ?? webCodecsEncoders(),
    signal,
    onProgress: ({ done, total }) => onProgress(done, total),
  });
  const problem = lost as FilmProblem | null;
  return result.kind === "error" && problem ? { kind: "lost", problem } : result;
}
