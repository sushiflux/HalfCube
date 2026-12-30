// Test material for the video output: a bit writer of its own for sequence parameter sets, a scripted encoder and a sink
// that keeps the file in memory.
import type { EncodedPicture, EncoderEvents, EncoderFactory, EncoderKind, EncoderSettings } from "../../../app/src/video/encoder.ts";
import { frameTimestampUs } from "../../../app/src/video/format.ts";
import type { VideoSink } from "../../../app/src/video/sink.ts";

export const hex = (text: string): Uint8Array => Uint8Array.from(text.replace(/\s+/g, "").match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
export const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

// ------------------------------------------------------------------------------------------------ sequence parameter sets

export class Bits {
  private readonly list: number[] = [];

  u(count: number, value: number): this {
    for (let i = count - 1; i >= 0; i--) this.list.push(Math.floor(value / 2 ** i) % 2);
    return this;
  }

  ue(value: number): this {
    const code = value + 1;
    const length = code.toString(2).length;
    return this.u(length - 1, 0).u(length, code);
  }

  se(value: number): this {
    return this.ue(value > 0 ? value * 2 - 1 : -value * 2);
  }

  /** The unit: header byte, stop bit, alignment and the 03 bytes against start codes. */
  unit(header = 0x67): Uint8Array {
    const bits = [...this.list, 1];
    while (bits.length % 8 !== 0) bits.push(0);
    const out = [header];
    let zeros = 0;
    for (let i = 0; i < bits.length; i += 8) {
      const byte = Number.parseInt(bits.slice(i, i + 8).join(""), 2);
      if (zeros >= 2 && byte <= 3) {
        out.push(3);
        zeros = 0;
      }
      zeros = byte === 0 ? zeros + 1 : 0;
      out.push(byte);
    }
    return Uint8Array.from(out);
  }
}

export interface SpsOptions {
  profile?: number;
  level?: number;
  /** null: no usability information at all. */
  signal?: null | { fullRange: number; colour: null | [number, number, number] };
  vui?: boolean;
  /** Extended aspect ratio and timing information, whose long runs of zeros need the 03 bytes. */
  timing?: boolean;
  scaling?: boolean;
}

/** A sequence parameter set for 1920 x 1088 pictures with 8 lines cropped. */
export function sps(options: SpsOptions = {}): Uint8Array {
  const { profile = 100, level = 40, signal = null, vui = true, timing = false, scaling = false } = options;
  const b = new Bits().u(8, profile).u(8, 0).u(8, level).ue(0);
  if (profile === 100) {
    b.ue(1).ue(0).ue(0).u(1, 0).u(1, scaling ? 1 : 0);
    if (scaling) {
      // One flat list given by a single "stop" delta, the other seven absent.
      b.u(1, 1).se(-8).u(7, 0);
    }
  }
  b.ue(0).ue(0).ue(2); // frame number, count type 0 with its length
  b.ue(1).u(1, 0).ue(119).ue(67).u(1, 1).u(1, 1);
  b.u(1, 1).ue(0).ue(0).ue(0).ue(4); // cropping
  b.u(1, vui ? 1 : 0);
  if (!vui) return b.unit();
  if (timing) b.u(1, 1).u(8, 255).u(16, 1).u(16, 1);
  else b.u(1, 0);
  b.u(1, 0); // overscan
  b.u(1, signal ? 1 : 0);
  if (signal) {
    b.u(3, 5).u(1, signal.fullRange).u(1, signal.colour ? 1 : 0);
    if (signal.colour) b.u(8, signal.colour[0]).u(8, signal.colour[1]).u(8, signal.colour[2]);
  }
  b.u(1, 0); // chroma location
  b.u(1, timing ? 1 : 0);
  if (timing) b.u(32, 1).u(32, 60).u(1, 1);
  b.u(1, 0).u(1, 0).u(1, 0).u(1, 0); // no buffer models, picture structure, restrictions
  return b.unit();
}

export const BT709 = { fullRange: 0, colour: [1, 1, 1] as [number, number, number] };

export function avcC(set: Uint8Array): Uint8Array {
  const pps = hex("68ebe3cb");
  return Uint8Array.from([1, set[1] ?? 0, 0, 40, 0xff, 0xe1, set.length >> 8, set.length & 0xff, ...set, 1, 0, pps.length, ...pps]);
}

// ------------------------------------------------------------------------------------------------ pictures and encoder

/** A picture of one unit with a 4-byte length, whose content says which picture it is. */
export function picture(index: number, key: boolean, size = 8): Uint8Array {
  const out = new Uint8Array(size + 4);
  new DataView(out.buffer).setUint32(0, size);
  out[4] = key ? 0x65 : 0x41;
  out[5] = index & 0xff;
  out[6] = index >> 8;
  return out;
}

export class Frame {
  closed = 0;
  readonly index: number;
  readonly timestampUs: number;

  constructor(index: number, timestampUs: number) {
    this.index = index;
    this.timestampUs = timestampUs;
  }

  close(): void {
    this.closed++;
  }
}

export interface Script {
  /** No encoder of this kind. */
  unsupported?: boolean;
  /** Setting it up throws. */
  refuses?: boolean;
  /** Fails when this picture is handed in. */
  failsAt?: number;
  /** Keeps back this many pictures until more arrive or it is flushed. */
  holds?: number;
  /** flush never answers. */
  flushHangs?: boolean;
  /** Emits pictures in pairs, the second first, as with B pictures. */
  reorders?: boolean;
  drops?: number;
  sps?: Uint8Array;
  size?: number;
}

export class FakeEncoders {
  readonly log: string[] = [];
  readonly settings: EncoderSettings[] = [];
  closed = 0;
  flushes = 0;
  private readonly scripts: Partial<Record<EncoderKind, Script>>;

  constructor(scripts: Partial<Record<EncoderKind, Script>> = {}) {
    this.scripts = scripts;
  }

  readonly factory: EncoderFactory<Frame> = async (kind, settings, events: EncoderEvents) => {
    const script = this.scripts[kind] ?? {};
    this.log.push(kind);
    this.settings.push(settings);
    if (script.refuses) throw new Error("configure refused");
    if (script.unsupported) return null;
    const waiting: EncodedPicture[] = [];
    let first = true;
    const emit = (p: EncodedPicture) => {
      if (first) p.configuration = avcC(script.sps ?? sps());
      first = false;
      events.picture(p);
    };
    const release = (keep: number) => {
      while (waiting.length > keep) emit(waiting.shift()!);
    };
    return {
      encode: (frame, key) => {
        const index = frame.index;
        if (script.failsAt === index) {
          queueMicrotask(() => events.error(new Error("device lost")));
          return;
        }
        if (script.drops === index) return;
        waiting.push({ data: picture(index, key, script.size), timestampUs: frame.timestampUs, key });
        if (script.reorders) {
          if (index % 2 === 0 && index > 0) queueMicrotask(() => {
            const [a, b] = [waiting.shift()!, waiting.shift()!];
            if (a && b) {
              emit(b);
              emit(a);
            }
          });
          else if (index === 0) queueMicrotask(() => release(0));
          return;
        }
        queueMicrotask(() => release(script.holds ?? 0));
      },
      flush: async () => {
        this.flushes++;
        if (script.flushHangs) await new Promise<never>(() => {});
        await Promise.resolve();
        release(0);
      },
      close: () => {
        this.closed++;
      },
    };
  };
}

/** A canvas of one grey: what is drawn on it is `index`, and it is ten times as bright. */
export class GreyCanvas {
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  getContext() {
    let grey = 0;
    return { canvas: this, drawImage: ({ index }: { index: number }) => void (grey = index * 10), getImageData: () => ({ data: new Uint8ClampedArray(this.width * this.height * 4).fill(grey) }) };
  }
}

// ------------------------------------------------------------------------------------------------ sink

export class MemorySink implements VideoSink {
  bytes = new Uint8Array(0);
  readonly calls: string[] = [];
  readonly pieces: { position: number; length: number }[] = [];
  finished: Uint8Array | null = null;
  aborted = 0;
  /** While set, writes wait until release() is called. */
  blocked = false;
  failWriteAt: number | null = null;
  failWith: Error = new Error("disk full");
  failFinish = false;
  private waiting: (() => void)[] = [];
  private busy = false;

  private enter(call: string): void {
    if (this.busy) throw new Error(`The sink was called while busy: ${call}`);
    this.calls.push(call);
  }

  async write(position: number, data: Uint8Array): Promise<void> {
    this.enter("write");
    if (this.aborted > 0 || this.finished) throw new Error("write after the end");
    if (data.byteOffset !== 0 || data.byteLength !== data.buffer.byteLength) throw new Error("The piece does not own its buffer.");
    if (this.failWriteAt === this.pieces.length) throw this.failWith;
    this.busy = true;
    try {
      if (this.blocked) await new Promise<void>((resolve) => this.waiting.push(resolve));
      this.pieces.push({ position, length: data.length });
      if (position + data.length > this.bytes.length) {
        const grown = new Uint8Array(position + data.length);
        grown.set(this.bytes);
        this.bytes = grown;
      }
      this.bytes.set(data, position);
    } finally {
      this.busy = false;
    }
  }

  release(): void {
    this.blocked = false;
    for (const resolve of this.waiting.splice(0)) resolve();
  }

  async finish(size: number): Promise<void> {
    this.enter("finish");
    if (this.failFinish) throw this.failWith;
    this.finished = this.bytes.slice(0, size);
  }

  async abort(): Promise<void> {
    this.enter("abort");
    this.aborted++;
  }
}

export const frameAt = (index: number, fps = 30): Frame => new Frame(index, frameTimestampUs(index, fps));
