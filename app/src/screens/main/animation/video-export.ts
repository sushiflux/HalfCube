// Makes the video of one or several animations: everything it shows is taken at one moment (takeVideoSource), then every picture is worked out, drawn by a 3D view of
// its own that is never shown, given its text and handed to the encoder. Picture by picture and not in real time: a slow computer takes longer, the video is as smooth.
// What it holds on the graphics card and in memory is freed when it ends, however it ends, and no half file stays.
import { AnimationPlayer, filmOf, type AnimationClock, type AnimationInput, type FilmPart, type Picture } from "../../../animation/index.ts";
import type { DocumentView } from "../../../viewport/document-view.ts";
import { createPictureViewport, GraphicsLostError } from "../../../viewport/index.ts";
import { openPictureView, PICTURE_VIEW_HEIGHT, pictureSourceOf, type PictureSource, type PictureView } from "../../../viewport/picture-view.ts";
import { encodeVideo, type VideoFailure, type VideoProgress } from "../../../video/run.ts";
import type { VideoFormat } from "../../../video/format.ts";
import type { VideoSink } from "../../../video/sink.ts";
import { canvasFrameOf } from "../../../video/video-picture.ts";
import { webCodecsEncoders } from "../../../video/webcodecs.ts";
import type { AnimationController } from "./controller.ts";
import { loadTextFont, TextPainter } from "./text-painter.ts";

/** The document and the view at the moment the video was asked for. What changes afterwards is not in the video. */
export interface VideoSource {
  readonly input: Pick<AnimationInput, "doc" | "frames" | "boxOf" | "link">;
  readonly view: PictureSource;
}

export function takeVideoSource(controller: Pick<AnimationController, "source">, view: DocumentView): VideoSource | null {
  const input = controller.source();
  return input && { input, view: pictureSourceOf(view) };
}

export type VideoExportFailure =
  | VideoFailure
  /** The graphics device was lost: the pictures of this video cannot be drawn any more. */
  | { reason: "graphics_lost"; detail: string }
  /** The engine did not say how the parts of a closed chain move. */
  | { reason: "motion_failed"; detail: string };

export type VideoExportResult =
  | { kind: "saved"; frames: number; bytes: number }
  | { kind: "cancelled" }
  | { kind: "error"; error: VideoExportFailure };

export interface VideoExportOptions {
  source: VideoSource;
  /** The animations by id, in the order in which they are shown. */
  animations: readonly string[];
  format: VideoFormat;
  /** An opened target; it is ended in every case. */
  sink: VideoSink;
  signal: AbortSignal;
  onProgress: (progress: VideoProgress) => void;
  /** Tests: is handed the view that draws the pictures. */
  onView?: ((view: PictureView) => void) | undefined;
}

/** Nothing is played here: the pictures are asked for by their time. */
const noClock: AnimationClock = { now: () => 0, frame: () => 0, cancel: () => undefined };

class Cancelled extends Error {}
class MotionFailed extends Error {}

const textOf = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error));

/** The promise, or the end of the export when that comes first. */
function orCancelled<T>(signal: AbortSignal, promise: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const cancel = (): void => reject(new Cancelled());
    if (signal.aborted) cancel();
    signal.addEventListener("abort", cancel, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", cancel));
  });
}

/** Resolves when the ways of all closed chains of the animation are known. */
function motionKnown(player: AnimationPlayer): Promise<void> {
  return new Promise((resolve, reject) => {
    const look = (): boolean => {
      const { computing, failed } = player.get();
      if (computing !== null) return false;
      if (failed) reject(new MotionFailed("The engine gave no answer for the parts of a closed chain."));
      else resolve();
      return true;
    };
    if (look()) return;
    const off = player.subscribe(() => {
      if (look()) off();
    });
  });
}

/** Never rejects for what can go wrong while a video is made: the result says how it ended. */
export async function exportVideo(options: VideoExportOptions): Promise<VideoExportResult> {
  const { source, animations, format, sink, signal, onProgress } = options;
  const { width, height, fps } = format;
  const players: AnimationPlayer[] = [];
  let view: PictureView | null = null;
  let handedOver = false;
  /** The picture that is being drawn: the view is not freed under it. */
  let drawing: Promise<void> = Promise.resolve();
  try {
    const parts: FilmPart[] = [];
    for (const animation of animations) {
      const player = new AnimationPlayer(noClock);
      players.push(player);
      player.update({ ...source.input, animation, target: null });
      await orCancelled(signal, motionKnown(player));
      parts.push({ end: player.get().end, pictureAt: (time) => player.pictureAt(time)! });
    }
    const film = filmOf(parts, fps);
    const wanted = new Set(animations);
    await loadTextFont((source.input.doc.animations ?? []).filter((a) => wanted.has(a.id)).flatMap((a) => a.moves.flatMap((m) => (m.kind === "text" ? [m.text] : []))));

    // Waited for even when the export is cancelled meanwhile: a view that turns up later has to be freed.
    view = await openPictureView(source.view, width, height, createPictureViewport, options.onView !== undefined);
    options.onView?.(view);
    if (signal.aborted) throw new Cancelled();
    const paper = new OffscreenCanvas(width, height).getContext("2d", { alpha: false });
    if (!paper) throw new Error("No 2D canvas for the pictures.");
    paper.imageSmoothingQuality = "high";
    const texts = new TextPainter(width, height, PICTURE_VIEW_HEIGHT);
    const pictures = view;
    let lost: GraphicsLostError | null = null;

    handedOver = true;
    const result = await encodeVideo({
      format,
      frames: film.count,
      frame: async (index, timestamp, duration) => {
        const { part, time } = film.at(index);
        const picture: Picture = parts[part]!.pictureAt(time);
        try {
          await (drawing = pictures.draw(picture, (canvas) => {
            paper.drawImage(canvas, 0, 0, width, height);
            texts.draw(paper, picture.text);
          }));
        } catch (error) {
          if (error instanceof GraphicsLostError) lost = error;
          throw error;
        }
        return canvasFrameOf(paper, timestamp, duration);
      },
      sink,
      encoders: webCodecsEncoders(),
      signal,
      onProgress,
    });
    if (result.kind === "saved") return { kind: "saved", frames: result.frames, bytes: result.bytes };
    if (result.kind === "cancelled") return result;
    const gone = lost as GraphicsLostError | null;
    return { kind: "error", error: gone && result.error.reason === "render_failed" ? { reason: "graphics_lost", detail: gone.message } : result.error };
  } catch (error) {
    if (error instanceof Cancelled) return { kind: "cancelled" };
    if (error instanceof MotionFailed) return { kind: "error", error: { reason: "motion_failed", detail: error.message } };
    if (error instanceof GraphicsLostError) return { kind: "error", error: { reason: "graphics_lost", detail: error.message } };
    return { kind: "error", error: { reason: "render_failed", detail: textOf(error), cause: error } };
  } finally {
    // encodeVideo ends the target itself; before that it is ended here.
    if (!handedOver) await sink.abort().catch(() => undefined);
    await drawing.catch(() => undefined);
    view?.dispose();
    for (const player of players) player.dispose();
  }
}
