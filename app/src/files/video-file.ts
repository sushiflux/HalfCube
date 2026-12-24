// The page's side of a video file: asks for the target in the system's save dialog and gives back the sink the video is written into
// (app/src/video/sink.ts), with the calls of the desktop bridge behind it. A page without the desktop program (the browser demo) cannot write videos.
import { getDesktopBridge } from "../platform.ts";
import { VideoSinkError, type VideoSink } from "../video/sink.ts";
import type { VideoBeginRequest, VideoBridge, VideoError, VideoRevealResult } from "./video-types.ts";

/** The rejection of the sink below: a VideoSinkError with everything the error notice shows (video-failure.ts). */
export class VideoFileError extends VideoSinkError {
  readonly error: VideoError;

  constructor(error: VideoError) {
    super(error.code, error.systemCode, error.systemText);
    this.name = "VideoFileError";
    this.error = error;
  }
}

export interface VideoTarget {
  /** File name with extension, for display. */
  name: string;
  sink: VideoSink;
  /** Shows the file in the system's file manager; only after sink.finish, and until the next video is begun. */
  reveal(): Promise<VideoRevealResult>;
}

export type VideoTargetResult = { kind: "ready"; target: VideoTarget } | { kind: "cancelled" } | { kind: "error"; error: VideoError };

/** A call the main process refused, or that never reached it. */
const refused = (name: string, cause: unknown): VideoError => ({ code: "HC-VIDEO-007", systemCode: "", systemText: cause instanceof Error ? cause.message : String(cause), name });

/** Lets the user choose where the video goes. The place is taken from then on: end it with sink.finish or sink.abort. */
export async function chooseVideoTarget(request: VideoBeginRequest = {}, bridge: VideoBridge | undefined = getDesktopBridge()?.video): Promise<VideoTargetResult> {
  if (!bridge) return { kind: "error", error: refused("", "This page runs without the desktop program, so it cannot write a video file.") };
  let begun;
  try {
    begun = await bridge.begin(request);
  } catch (error) {
    return { kind: "error", error: refused("", error) };
  }
  if (begun.kind !== "ready") return begun;
  const { id, name } = begun;
  /** Turns every failure of a call, answered or refused, into the one rejection the sink promises. */
  const settle = async (call: Promise<{ kind: string } | { kind: "error"; error: VideoError }>): Promise<void> => {
    let answer;
    try {
      answer = await call;
    } catch (error) {
      throw new VideoFileError(refused(name, error));
    }
    if ("error" in answer) throw new VideoFileError(answer.error);
  };
  return {
    kind: "ready",
    target: {
      name,
      sink: {
        write: (position, data) => settle(bridge.write({ id, position, bytes: data })),
        finish: (size) => settle(bridge.finish({ id, size })),
        abort: () => bridge.abort(id),
      },
      reveal: () => bridge.reveal(id),
    },
  };
}
