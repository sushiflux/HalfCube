// The video run with a scripted encoder and a sink in memory: the file, the choice of encoder, the one restart, back
// pressure, cancelling and every way it can fail.
import { describe, expect, it } from "vitest";
import { encodeVideo, MAX_QUEUED_PICTURES, type VideoResult, type VideoRunInput } from "../../../app/src/video/run.ts";
import { Mp4Writer } from "../../../app/src/video/mp4.ts";
import { MAX_VIDEO_PIECE_BYTES, VideoSinkError } from "../../../app/src/video/sink.ts";
import { avcC, BT709, FakeEncoders, Frame, MemorySink, picture, sps, toHex, type Script } from "./helpers.ts";

const format = { width: 1920, height: 1080, fps: 30 } as const;

function setup(scripts: { hardware?: Script; software?: Script } = {}, frames = 20) {
  const encoders = new FakeEncoders(scripts);
  const sink = new MemorySink();
  const rendered: Frame[] = [];
  const input: VideoRunInput<Frame> = {
    format,
    frames,
    frame: (index, timestampUs) => {
      const made = new Frame(index, timestampUs);
      rendered.push(made);
      return made;
    },
    sink,
    encoders: encoders.factory,
    timing: { stallMs: 5, hangMs: 40 },
  };
  return { encoders, sink, rendered, input };
}

/** The file the run has to produce, put together with the writer on its own. */
function expectedFile(frames: number, size = 8): Uint8Array {
  const writer = new Mp4Writer(format);
  const head = writer.head();
  const placed = Array.from({ length: frames }, (_, i) => {
    const data = picture(i, i % 60 === 0, size);
    return { data, at: writer.addSample(data.length, i % 60 === 0) };
  });
  const ending = writer.finish(avcC(sps({ signal: BT709 })));
  const out = new Uint8Array(ending.fileSize);
  out.set(head);
  for (const p of placed) out.set(p.data, p.at);
  out.set(ending.index, ending.indexPosition);
  out.set(ending.header, ending.headerPosition);
  return out;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function failure(result: VideoResult) {
  if (result.kind !== "error") throw new Error(`expected an error, got ${result.kind}`);
  return result.error;
}

describe("encodeVideo", () => {
  it("writes the file with the hardware encoder, a key picture every two seconds", async () => {
    const { input, sink, encoders, rendered } = setup({}, 130);
    const progress: number[] = [];
    const result = await encodeVideo({ ...input, onProgress: (p) => progress.push(p.done) });
    const file = expectedFile(130);
    expect(result).toEqual({ kind: "saved", frames: 130, bytes: file.length, encoder: "hardware", hardwareFailure: undefined });
    expect(toHex(sink.finished!)).toBe(toHex(file));
    expect(sink.aborted).toBe(0);
    expect(encoders.log).toEqual(["hardware"]);
    expect(encoders.closed).toBe(1);
    expect(encoders.settings[0]).toEqual({ width: 1920, height: 1080, fps: 30, bitrate: 7_464_960, codec: "avc1.640028" });
    expect(rendered.map((f) => f.closed)).toEqual(Array.from({ length: 130 }, () => 1));
    expect(progress).toEqual(Array.from({ length: 130 }, (_, i) => i + 1));
  });

  it("gives each picture its time and duration", async () => {
    const { input } = setup({}, 4);
    const asked: number[][] = [];
    await encodeVideo({
      ...input,
      frame: (index, time, duration) => {
        asked.push([index, time, duration]);
        return new Frame(index, time);
      },
    });
    expect(asked).toEqual([
      [0, 0, 33_333],
      [1, 33_333, 33_334],
      [2, 66_667, 33_333],
      [3, 100_000, 33_333],
    ]);
  });

  it("renders no further ahead than five pictures when the disk is slow", async () => {
    const { input, sink, rendered, encoders } = setup();
    sink.blocked = true;
    const running = encodeVideo(input);
    await wait(30);
    expect(rendered).toHaveLength(MAX_QUEUED_PICTURES);
    // A slow disk is waited out; the encoder is not flushed for it.
    expect(encoders.flushes).toBe(0);
    sink.release();
    expect((await running).kind).toBe("saved");
    expect(rendered).toHaveLength(20);
  });

  it("never has more than five pictures under way", async () => {
    const { input, sink } = setup();
    let stored = 0;
    let most = 0;
    let rendered = 0;
    await encodeVideo({
      ...input,
      frame: async (index, time) => {
        rendered++;
        most = Math.max(most, rendered - stored);
        return new Frame(index, time);
      },
      onProgress: (p) => (stored = p.done),
      sink: {
        write: async (position, data) => {
          await tick();
          await sink.write(position, data);
        },
        finish: (size) => sink.finish(size),
        abort: () => sink.abort(),
      },
    });
    expect(most).toBe(MAX_QUEUED_PICTURES);
  });

  it("flushes an encoder that holds pictures back, instead of waiting for ever", async () => {
    const { input, sink, encoders } = setup({ hardware: { holds: 8 } });
    const result = await encodeVideo(input);
    expect(result).toMatchObject({ kind: "saved", encoder: "hardware" });
    expect(toHex(sink.finished!)).toBe(toHex(expectedFile(20)));
    expect(encoders.flushes).toBeGreaterThan(1);
  });

  it("splits a very large picture into pieces the sink accepts", async () => {
    const { input, sink } = setup({ hardware: { size: MAX_VIDEO_PIECE_BYTES + 10 } }, 2);
    await encodeVideo(input);
    expect(Math.max(...sink.pieces.map((p) => p.length))).toBe(MAX_VIDEO_PIECE_BYTES);
    expect(Buffer.from(sink.finished!).equals(Buffer.from(expectedFile(2, MAX_VIDEO_PIECE_BYTES + 10)))).toBe(true);
  });
});

describe("choice of the encoder", () => {
  it("takes software when there is no hardware encoder", async () => {
    const { input, encoders } = setup({ hardware: { unsupported: true } });
    const result = await encodeVideo(input);
    expect(result).toMatchObject({ kind: "saved", encoder: "software", hardwareFailure: undefined });
    expect(encoders.log).toEqual(["hardware", "software"]);
  });

  it.each<[string, Script]>([
    ["cannot be set up", { refuses: true }],
    ["is lost in the middle", { failsAt: 13 }],
    ["emits B pictures", { reorders: true }],
    ["drops a picture", { drops: 7 }],
    ["loses the last picture", { drops: 19 }],
    ["writes full range", { sps: sps({ signal: { fullRange: 1, colour: [1, 1, 1] } }) }],
    ["does not answer", { flushHangs: true }],
  ])("starts again in software when the graphics card encoder %s", async (_name, hardware) => {
    // Larger pictures in the first attempt, so that more is left over than the second one writes.
    const { input, sink, encoders, rendered } = setup({ hardware: { size: 500, ...hardware } });
    const result = await encodeVideo(input);
    expect(result).toMatchObject({ kind: "saved", encoder: "software" });
    expect((result as { hardwareFailure?: string }).hardwareFailure).toBeTruthy();
    expect(encoders.log).toEqual(["hardware", "software"]);
    expect(toHex(sink.finished!)).toBe(toHex(expectedFile(20)));
    expect(sink.aborted).toBe(0);
    expect(rendered.every((f) => f.closed === 1)).toBe(true);
    expect(encoders.closed).toBe(hardware.refuses ? 1 : 2);
  });

  it("starts again only once", async () => {
    const { input, sink, encoders } = setup({ hardware: { failsAt: 3 }, software: { failsAt: 5 } });
    const error = failure(await encodeVideo(input));
    expect(error.reason).toBe("encoder_failed");
    expect(error.detail).toBe("hardware: Error: device lost; software: Error: device lost");
    expect(encoders.log).toEqual(["hardware", "software"]);
    expect(sink.aborted).toBe(1);
    expect(sink.finished).toBeNull();
  });

  it("refuses B pictures from the software encoder too", async () => {
    const { input } = setup({ hardware: { unsupported: true }, software: { reorders: true } });
    const error = failure(await encodeVideo(input));
    expect(error.reason).toBe("encoder_failed");
    expect(error.detail).toContain("reordered");
  });

  it("says when there is no encoder at all", async () => {
    const { input, sink, rendered } = setup({ hardware: { unsupported: true }, software: { unsupported: true } });
    expect(failure(await encodeVideo(input)).reason).toBe("no_encoder");
    expect(rendered).toHaveLength(0);
    expect(sink.calls).toEqual(["abort"]);
  });

  it.each([
    [{ width: 3840, height: 2160, fps: 60 as const }, 10],
    [format, 0],
    [format, 1.5],
  ])("refuses %o with %d pictures", async (asked, frames) => {
    const { input, sink, encoders } = setup();
    expect(failure(await encodeVideo({ ...input, format: asked, frames })).reason).toBe("format");
    expect(encoders.log).toEqual([]);
    expect(sink.calls).toEqual(["abort"]);
  });
});

describe("failures", () => {
  it("does not start again when the disk is full, and hands on the cause", async () => {
    const { input, sink, encoders, rendered } = setup();
    sink.failWriteAt = 4;
    sink.failWith = new VideoSinkError("disk", "ENOSPC", "no space left on device");
    const error = failure(await encodeVideo(input));
    expect(error.reason).toBe("write_failed");
    expect(error.cause).toBe(sink.failWith);
    expect((error.cause as VideoSinkError).systemCode).toBe("ENOSPC");
    expect(encoders.log).toEqual(["hardware"]);
    expect(sink.calls.at(-1)).toBe("abort");
    expect(rendered.every((f) => f.closed === 1)).toBe(true);
    expect(encoders.closed).toBe(1);
  });

  it("aborts when the file cannot be completed", async () => {
    const { input, sink } = setup();
    sink.failFinish = true;
    expect(failure(await encodeVideo(input)).reason).toBe("write_failed");
    expect(sink.calls.slice(-2)).toEqual(["finish", "abort"]);
  });

  it("aborts when a picture cannot be rendered", async () => {
    const { input, sink, encoders } = setup();
    const error = failure(
      await encodeVideo({
        ...input,
        frame: (index, time) => {
          if (index === 6) throw new Error("context lost");
          return new Frame(index, time);
        },
      }),
    );
    expect(error).toMatchObject({ reason: "render_failed", detail: "Error: context lost" });
    expect(encoders.log).toEqual(["hardware"]);
    expect(sink.aborted).toBe(1);
  });
});

describe("cancelling", () => {
  it("does nothing but abort when cancelled before the start", async () => {
    const { input, sink, rendered, encoders } = setup();
    const result = await encodeVideo({ ...input, signal: AbortSignal.abort() });
    expect(result).toEqual({ kind: "cancelled" });
    expect(sink.calls).toEqual(["abort"]);
    expect(rendered).toHaveLength(0);
    expect(encoders.log).toEqual([]);
  });

  it("stops in the middle and writes nothing more", async () => {
    const { input, sink, rendered, encoders } = setup({}, 1000);
    const cancel = new AbortController();
    const result = await encodeVideo({ ...input, signal: cancel.signal, onProgress: (p) => p.done === 10 && cancel.abort() });
    expect(result).toEqual({ kind: "cancelled" });
    expect(rendered.length).toBeLessThanOrEqual(10 + MAX_QUEUED_PICTURES);
    expect(rendered.every((f) => f.closed === 1)).toBe(true);
    expect(sink.calls.at(-1)).toBe("abort");
    expect(sink.calls).not.toContain("finish");
    expect(encoders.log).toEqual(["hardware"]);
    expect(encoders.closed).toBe(1);
  });

  it("does not wait for a picture that takes long, and releases it when it arrives", async () => {
    const { input, sink } = setup();
    const cancel = new AbortController();
    let late: Frame | undefined;
    let deliver: (() => void) | undefined;
    const running = encodeVideo({
      ...input,
      signal: cancel.signal,
      frame: (index, time) =>
        new Promise<Frame>((resolve) => {
          late = new Frame(index, time);
          deliver = () => resolve(late!);
        }),
    });
    await tick();
    cancel.abort();
    expect(await running).toEqual({ kind: "cancelled" });
    expect(sink.aborted).toBe(1);
    deliver!();
    await tick();
    expect(late!.closed).toBe(1);
  });

  it("waits for the running write before it aborts the sink", async () => {
    const { input, sink } = setup();
    const cancel = new AbortController();
    sink.blocked = true;
    const running = encodeVideo({ ...input, signal: cancel.signal });
    await tick();
    cancel.abort();
    await tick();
    expect(sink.aborted).toBe(0);
    sink.release();
    expect(await running).toEqual({ kind: "cancelled" });
    expect(sink.calls).toEqual(["write", "abort"]);
  });

  it("ends a wait for an encoder that does not answer", async () => {
    const { input, sink } = setup({ hardware: { flushHangs: true } });
    const cancel = new AbortController();
    const running = encodeVideo({ ...input, signal: cancel.signal, timing: { stallMs: 5, hangMs: 60_000 } });
    await wait(20);
    cancel.abort();
    expect(await running).toEqual({ kind: "cancelled" });
    expect(sink.aborted).toBe(1);
  });
});
