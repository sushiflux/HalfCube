// The adapter to WebCodecs against a stand-in for VideoEncoder.
import { describe, expect, it, vi } from "vitest";
import type { EncodedPicture } from "../../../app/src/video/encoder.ts";
import { webCodecsConfig, webCodecsEncoders } from "../../../app/src/video/webcodecs.ts";

const settings = { width: 1920, height: 1080, fps: 30, bitrate: 7_464_960, codec: "avc1.640028" };

interface Init {
  output: (chunk: unknown, metadata?: unknown) => void;
  error: (error: unknown) => void;
}

function standIn(supported: boolean) {
  const made: Encoder[] = [];
  class Encoder {
    static readonly isConfigSupported = vi.fn<(config: unknown) => Promise<{ supported: boolean }>>(async () => ({ supported }));
    state = "unconfigured";
    readonly init: Init;
    readonly configure = vi.fn<(config: unknown) => void>(() => void (this.state = "configured"));
    readonly encode = vi.fn<(frame: unknown, options: unknown) => void>();
    readonly flush = vi.fn<() => Promise<void>>(async () => {});
    readonly close = vi.fn<() => void>(() => {
      if (this.state === "closed") throw new Error("InvalidStateError");
      this.state = "closed";
    });
    constructor(init: Init) {
      this.init = init;
      made.push(this);
    }
  }
  return { api: Encoder as unknown as typeof VideoEncoder, made };
}

describe("webCodecsEncoders", () => {
  it("asks for H.264 with length prefixes, limited to the kind, without dropping pictures", () => {
    expect(webCodecsConfig("hardware", settings)).toEqual({
      codec: "avc1.640028",
      width: 1920,
      height: 1080,
      framerate: 30,
      bitrate: 7_464_960,
      bitrateMode: "variable",
      latencyMode: "quality",
      hardwareAcceleration: "prefer-hardware",
      avc: { format: "avc" },
    });
    expect(webCodecsConfig("software", settings).hardwareAcceleration).toBe("prefer-software");
  });

  it("answers null when the computer has no such encoder", async () => {
    const { api, made } = standIn(false);
    await expect(webCodecsEncoders(api)("hardware", settings, { picture: () => {}, error: () => {} })).resolves.toBeNull();
    expect(made).toHaveLength(0);
  });

  it("fails when the encoder says that it writes full-range pictures: the file would call them limited", async () => {
    const { api, made } = standIn(true);
    const pictures: EncodedPicture[] = [], errors: unknown[] = [];
    await webCodecsEncoders(api)("hardware", settings, { picture: (p) => pictures.push(p), error: (e) => errors.push(e) });
    const output = (fullRange: boolean | null) =>
      made[0]!.init.output({ byteLength: 1, timestamp: 0, type: "key", copyTo: () => undefined }, { decoderConfig: { description: Uint8Array.of(1), colorSpace: { fullRange } } });
    output(false);
    output(null);
    expect([pictures.length, errors.length]).toEqual([2, 0]);
    output(true);
    expect(pictures).toHaveLength(2);
    expect(errors).toMatchObject([{ message: "The encoder writes full-range pictures." }]);
  });

  it("hands on pictures, errors and calls, and closes only once", async () => {
    const { api, made } = standIn(true);
    const pictures: EncodedPicture[] = [];
    const errors: unknown[] = [];
    const encoder = (await webCodecsEncoders(api)("software", settings, { picture: (p) => pictures.push(p), error: (e) => errors.push(e) }))!;
    const stand = made[0]!;
    const frame = {} as VideoFrame;
    encoder.encode(frame, true);
    expect(stand.encode).toHaveBeenCalledWith(frame, { keyFrame: true });

    const record = Uint8Array.of(9, 1, 2, 3, 9);
    stand.init.output(
      { byteLength: 3, timestamp: 33_333, type: "delta", copyTo: (to: Uint8Array) => to.set([7, 8, 9]) },
      { decoderConfig: { description: record.subarray(1, 4) } },
    );
    stand.init.output({ byteLength: 1, timestamp: 66_667, type: "key", copyTo: (to: Uint8Array) => to.set([5]) });
    expect(pictures).toEqual([
      { data: Uint8Array.of(7, 8, 9), timestampUs: 33_333, key: false, configuration: Uint8Array.of(1, 2, 3) },
      { data: Uint8Array.of(5), timestampUs: 66_667, key: true, configuration: undefined },
    ]);

    stand.init.error("lost");
    stand.init.output({ byteLength: 1, timestamp: 0, type: "key", copyTo: () => { throw new Error("gone"); } });
    expect(errors).toEqual(["lost", new Error("gone")]);
    await encoder.flush();
    encoder.close();
    encoder.close();
    expect(stand.close).toHaveBeenCalledTimes(1);
  });
});
