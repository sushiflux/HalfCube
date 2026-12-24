// Where the bytes of a video go: the small contract between the video run (run.ts) and whatever writes the file (the desktop
// bridge; a memory buffer in the tests). Free of DOM and Node types, so both sides can import it.
//
// One sink is one target file the user has already chosen. The video is written while it is encoded, so the file never has to
// fit into memory. The rules both sides rely on:
//
// - The calls never overlap: the next one starts only when the previous promise has settled. A resolved write is the
//   acknowledgement the encoder waits for (back pressure), so it must not resolve before the piece is taken over.
// - Positions are absolute byte positions in the file. A position may lie before the end of what was written: the header is
//   completed at the end, and a video that starts again with another encoder is written over the first attempt from 0.
// - A piece is never larger than MAX_VIDEO_PIECE_BYTES, and its array owns its whole buffer (byteOffset 0, nothing else in
//   it), so it can be sent on as it is. The caller does not change it afterwards.
// - finish ends a good video, abort ends everything else. After either of them there are no further writes.

/** The largest single piece handed to VideoSink.write (8 MiB; larger pictures are split into several writes). */
export const MAX_VIDEO_PIECE_BYTES = 8 * 1024 * 1024;

export interface VideoSink {
  /** Writes `data` at the byte position `position` (a safe integer, so files over 4 GiB work). Rejects when it cannot. */
  write(position: number, data: Uint8Array): Promise<void>;
  /**
   * The file is complete and exactly `size` bytes long: anything beyond is cut off (it can be left over from a first
   * attempt), then the file takes the place of the target. Rejects when it cannot; the run then calls abort.
   */
  finish(size: number): Promise<void>;
  /** Removes the unfinished file and leaves an existing target untouched. Also called after a failed write or finish. */
  abort(): Promise<void>;
}

/**
 * The rejection of a sink that knows why it failed (disk full, no permission, ...). The code is the writer's own; the run
 * passes the whole object on as the cause of a "write_failed" result and does not look into it.
 */
export class VideoSinkError extends Error {
  readonly code: string;
  /** Operating system error code such as "ENOSPC", "" when there is none. */
  readonly systemCode: string;

  constructor(code: string, systemCode: string, systemText: string) {
    super(systemText);
    this.name = "VideoSinkError";
    this.code = code;
    this.systemCode = systemCode;
  }
}
