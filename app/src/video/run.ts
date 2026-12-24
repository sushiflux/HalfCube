// One video from the first picture to the finished file: the caller renders, the encoder compresses, the MP4 writer places
// the bytes and the sink stores them. Pure apart from what is handed in, so it runs in the unit tests.
//
// - The encoder of the graphics card comes first. If there is none, or it fails at any point, the video starts again from the
//   first picture with the software encoder, once, over the same file.
// - At most MAX_QUEUED_PICTURES pictures are under way (handed to the encoder, not yet stored). Rendering waits for the
//   encoder and the disk, so the memory use does not grow with the length of the video.
// - Whatever ends a run without a finished file (cancel, failure) calls abort on the sink, so no half file stays behind.
import type { EncodedPicture, EncoderFactory, EncoderKind, PictureEncoder } from "./encoder.ts";
import { frameTimestampUs, KEY_PICTURE_SECONDS, MAX_VIDEO_FRAMES, videoBitrate, videoCodec, videoFormatProblem, type VideoFormat } from "./format.ts";
import { tagAvcConfiguration, tagPicture } from "./h264.ts";
import { Mp4Writer } from "./mp4.ts";
import { MAX_VIDEO_PIECE_BYTES, type VideoSink } from "./sink.ts";

export const MAX_QUEUED_PICTURES = 5;
/** No picture stored for this long although the queue is full: the encoder may be holding pictures back, so it is flushed. */
const STALL_MS = 1000;
/** A flush that takes longer than this counts as a dead encoder. */
const HANG_MS = 30_000;

export interface VideoFrameHandle {
  close(): void;
}

export interface VideoProgress {
  /** Pictures stored so far, in this attempt. */
  done: number;
  total: number;
  encoder: EncoderKind;
}

export interface VideoRunInput<F extends VideoFrameHandle> {
  format: VideoFormat;
  /** The number of pictures; the video lasts frames / fps seconds. */
  frames: number;
  /**
   * Renders one picture. Its frame must carry exactly the given time and duration. After a failed graphics card encoder it is
   * asked for every picture a second time, from 0.
   */
  frame: (index: number, timestampUs: number, durationUs: number) => F | Promise<F>;
  /** An opened target. The run ends it: finish for a saved video, abort otherwise. */
  sink: VideoSink;
  encoders: EncoderFactory<F>;
  signal?: AbortSignal | undefined;
  onProgress?: ((progress: VideoProgress) => void) | undefined;
  /** Waiting times in milliseconds; only tests change them. */
  timing?: { stallMs?: number; hangMs?: number } | undefined;
}

export type VideoFailureReason =
  /** The size, frame rate or number of pictures is not offered. */
  | "format"
  /** This computer has no H.264 encoder for the format. */
  | "no_encoder"
  /** Every encoder that was there failed. */
  | "encoder_failed"
  /** Rendering a picture failed. */
  | "render_failed"
  /** Storing the file failed; `cause` is what the sink rejected with. */
  | "write_failed";

export interface VideoFailure {
  reason: VideoFailureReason;
  /** The raw technical text, for "details"; not translated. */
  detail: string;
  cause?: unknown;
}

export type VideoResult =
  | {
      kind: "saved";
      frames: number;
      bytes: number;
      encoder: EncoderKind;
      /** Why the graphics card encoder was given up, when the video was made again in software. */
      hardwareFailure?: string | undefined;
    }
  | { kind: "cancelled" }
  | { kind: "error"; error: VideoFailure };

const text = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error));

type StopReason = "encoder" | "render" | "write" | "cancelled";

/** What ends an attempt. */
class Stop extends Error {
  readonly reason: StopReason;

  constructor(reason: StopReason, cause?: unknown) {
    super(cause === undefined ? reason : text(cause), { cause });
    this.reason = reason;
  }
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** One pass over all pictures with one kind of encoder. */
class Attempt<F extends VideoFrameHandle> {
  private readonly input: VideoRunInput<F>;
  private readonly kind: EncoderKind;
  private readonly writer: Mp4Writer;
  private failure: Stop | null = null;
  private submitted = 0;
  private received = 0;
  private stored = 0;
  private configuration: { record: Uint8Array; lengthSize: number } | null = null;
  /** The writes one after the other. It never rejects; a failed write becomes the failure of the attempt. */
  private writes: Promise<void> = Promise.resolve();
  /** Called when the attempt fails, to end whatever it is waiting for. */
  private readonly interrupts = new Set<(failure: Stop) => void>();
  /** Called when a picture arrives or is stored. */
  private changed: (() => void) | null = null;

  constructor(input: VideoRunInput<F>, kind: EncoderKind) {
    this.input = input;
    this.kind = kind;
    this.writer = new Mp4Writer(input.format);
  }

  /** The length of the finished file, or null when there is no encoder of this kind. Throws a Stop otherwise. */
  async run(): Promise<number | null> {
    const cancel = () => this.fail(new Stop("cancelled"));
    const { signal, format } = this.input;
    signal?.addEventListener("abort", cancel);
    let encoder: PictureEncoder<F> | null = null;
    try {
      if (signal?.aborted) throw new Stop("cancelled");
      const settings = { width: format.width, height: format.height, fps: format.fps, bitrate: videoBitrate(format), codec: videoCodec(format) };
      const starting = this.input.encoders(this.kind, settings, {
        picture: (picture) => this.take(picture),
        error: (error) => this.fail(new Stop("encoder", error)),
      });
      try {
        encoder = await this.guard(starting);
      } catch (error) {
        // An encoder that turns up after the attempt was given up is closed again.
        void starting.then((late) => late?.close()).catch(() => {});
        throw this.asStop("encoder", error);
      }
      if (encoder === null) return null;

      this.store(0, this.writer.head());
      for (let index = 0; index < this.input.frames; index++) await this.submit(encoder, index);
      await this.flush(encoder);
      await this.guard(this.writes);
      if (this.received !== this.input.frames) throw new Stop("encoder", new Error(`${this.received} of ${this.input.frames} pictures came out of the encoder.`));

      if (this.configuration === null) throw new Stop("encoder", new Error("The encoder gave no decoder configuration."));
      const ending = this.writer.finish(this.configuration.record);
      this.store(ending.indexPosition, ending.index);
      this.store(ending.headerPosition, ending.header);
      await this.guard(this.writes);
      return ending.fileSize;
    } catch (error) {
      const stop = this.asStop("encoder", error);
      // Makes the writes that are still waiting do nothing.
      this.fail(stop);
      throw this.failure ?? stop;
    } finally {
      signal?.removeEventListener("abort", cancel);
      try {
        encoder?.close();
      } catch {
        // A dead encoder may refuse to close; there is nothing left to release then.
      }
      // No write is under way when the next attempt or the abort of the sink starts.
      await this.writes;
    }
  }

  private async submit(encoder: PictureEncoder<F>, index: number): Promise<void> {
    await this.room(encoder);
    const { fps } = this.input.format;
    const time = frameTimestampUs(index, fps);
    const duration = frameTimestampUs(index + 1, fps) - time;
    const rendering = new Promise<F>((resolve) => resolve(this.input.frame(index, time, duration)));
    let frame: F;
    try {
      frame = await this.guard(rendering);
    } catch (error) {
      // A frame that is finished after the attempt ended still has to be released.
      void rendering.then((late) => late.close()).catch(() => {});
      throw this.asStop("render", error);
    }
    try {
      if (this.failure) throw this.failure;
      this.submitted++;
      encoder.encode(frame, index % (fps * KEY_PICTURE_SECONDS) === 0);
    } finally {
      frame.close();
    }
    if (this.failure) throw this.failure;
  }

  /** Waits until another picture may be handed to the encoder. */
  private async room(encoder: PictureEncoder<F>): Promise<void> {
    while (this.submitted - this.stored >= MAX_QUEUED_PICTURES) {
      if (this.failure) throw this.failure;
      if (await this.nextChange()) continue;
      // Nothing moved. If everything the encoder emitted is stored, it is the encoder that holds the pictures; otherwise the
      // disk is slow, and that is simply waited out (cancelling still works).
      if (this.received === this.stored && this.submitted > this.received) {
        await this.flush(encoder);
        if (this.received < this.submitted) throw new Stop("encoder", new Error("The encoder holds pictures back."));
      }
    }
    if (this.failure) throw this.failure;
  }

  /** True when a picture arrived or was stored, false after STALL_MS without that. */
  private async nextChange(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), this.input.timing?.stallMs ?? STALL_MS);
      this.changed = () => resolve(true);
    });
    try {
      return await this.guard(next);
    } finally {
      clearTimeout(timer);
      this.changed = null;
    }
  }

  private async flush(encoder: PictureEncoder<F>): Promise<void> {
    if (this.failure) throw this.failure;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hang = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("The encoder does not answer.")), this.input.timing?.hangMs ?? HANG_MS);
    });
    try {
      await this.guard(Promise.race([encoder.flush(), hang]));
    } catch (error) {
      throw this.asStop("encoder", error);
    } finally {
      clearTimeout(timer);
    }
  }

  /** A picture from the encoder: checked, tagged, entered into the index and queued for writing. */
  private take(picture: EncodedPicture): void {
    if (this.failure) return;
    try {
      const index = this.received;
      // Pictures come in the order in which they are shown. A later time first would be a B picture, which this file has no
      // display times for; a gap would be a dropped picture.
      const expected = frameTimestampUs(index, this.input.format.fps);
      if (index >= this.submitted || picture.timestampUs !== expected) {
        throw new Error(`Picture ${index} of the encoder has the time ${picture.timestampUs} instead of ${expected} (reordered or dropped pictures).`);
      }
      if (picture.configuration !== undefined) {
        const tagged = tagAvcConfiguration(picture.configuration);
        if (this.configuration !== null && !sameBytes(this.configuration.record, tagged.record)) throw new Error("The encoder changed its configuration in the middle of the video.");
        this.configuration = tagged;
      }
      if (this.configuration === null) throw new Error("The first picture came without a decoder configuration.");
      if (index === 0 && !picture.key) throw new Error("The first picture is not a key picture.");
      const data = tagPicture(picture.data, this.configuration.lengthSize);
      const position = this.writer.addSample(data.length, picture.key);
      this.received++;
      this.store(position, data, true);
      this.changed?.();
    } catch (error) {
      this.fail(new Stop("encoder", error));
    }
  }

  private store(position: number, data: Uint8Array, isPicture = false): void {
    this.writes = this.writes.then(async () => {
      if (this.failure) return;
      try {
        for (let at = 0; at < data.length; at += MAX_VIDEO_PIECE_BYTES) {
          const end = Math.min(data.length, at + MAX_VIDEO_PIECE_BYTES);
          // The sink gets an array that owns its buffer, so sending it on does not copy what lies around it.
          const owns = at === 0 && end === data.length && data.byteOffset === 0 && data.byteLength === data.buffer.byteLength;
          await this.input.sink.write(position + at, owns ? data : data.slice(at, end));
          if (this.failure) return;
        }
      } catch (error) {
        this.fail(new Stop("write", error));
        return;
      }
      if (!isPicture) return;
      this.stored++;
      this.changed?.();
      try {
        this.input.onProgress?.({ done: this.stored, total: this.input.frames, encoder: this.kind });
      } catch {
        // A progress display that throws must not spoil the video.
      }
    });
  }

  private fail(stop: Stop): void {
    if (this.failure) return;
    this.failure = stop;
    for (const interrupt of this.interrupts) interrupt(stop);
    this.interrupts.clear();
  }

  private asStop(reason: StopReason, error: unknown): Stop {
    return this.failure ?? (error instanceof Stop ? error : new Stop(reason, error));
  }

  /** The promise, but rejected as soon as the attempt fails for another reason (cancel, encoder error, write error). */
  private guard<T>(promise: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.failure) {
        reject(this.failure);
        promise.catch(() => {});
        return;
      }
      this.interrupts.add(reject);
      promise.then(
        (value) => {
          this.interrupts.delete(reject);
          resolve(value);
        },
        (error: unknown) => {
          this.interrupts.delete(reject);
          reject(error);
        },
      );
    });
  }
}

async function abortQuietly(sink: VideoSink): Promise<void> {
  try {
    await sink.abort();
  } catch {
    // The result already says why the video was not saved; the writer reports its own trouble with removing the file.
  }
}

const failed = (reason: VideoFailureReason, detail: string, cause?: unknown): VideoResult => ({ kind: "error", error: { reason, detail, cause } });

/** Makes a video. Never rejects for anything that can go wrong while doing so: the result says how it ended. */
export async function encodeVideo<F extends VideoFrameHandle>(input: VideoRunInput<F>): Promise<VideoResult> {
  const { format, frames, sink } = input;
  const problem = videoFormatProblem(format);
  if (problem !== null || !Number.isInteger(frames) || frames < 1 || frames > MAX_VIDEO_FRAMES) {
    await abortQuietly(sink);
    return failed("format", problem === null ? `${frames} pictures` : `${format.width} x ${format.height} at ${format.fps} pictures per second`);
  }

  const encoderFailures: string[] = [];
  let hardwareFailure: string | undefined;
  for (const kind of ["hardware", "software"] as const) {
    let size: number | null;
    try {
      size = await new Attempt(input, kind).run();
    } catch (error) {
      const stop = error instanceof Stop ? error : new Stop("encoder", error);
      if (stop.reason === "encoder") {
        encoderFailures.push(`${kind}: ${stop.message}`);
        if (kind === "hardware") hardwareFailure = stop.message;
        continue;
      }
      await abortQuietly(sink);
      if (stop.reason === "cancelled") return { kind: "cancelled" };
      return failed(stop.reason === "write" ? "write_failed" : "render_failed", stop.message, stop.cause);
    }
    if (size === null) continue;
    try {
      if (input.signal?.aborted) {
        await abortQuietly(sink);
        return { kind: "cancelled" };
      }
      await sink.finish(size);
    } catch (error) {
      await abortQuietly(sink);
      return failed("write_failed", text(error), error);
    }
    return { kind: "saved", frames, bytes: size, encoder: kind, hardwareFailure };
  }
  await abortQuietly(sink);
  if (encoderFailures.length === 0) return failed("no_encoder", `No H.264 encoder for ${format.width} x ${format.height} at ${format.fps} pictures per second.`);
  return failed("encoder_failed", encoderFailures.join("; "));
}
