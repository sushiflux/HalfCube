// The page's side of a video file (app/src/files/video-file.ts): the sink over the desktop bridge, and the one kind of rejection it promises.
import { describe, expect, it } from "vitest";
import { chooseVideoTarget, VideoFileError } from "../../../app/src/files/video-file.ts";
import type { VideoBridge, VideoError } from "../../../app/src/files/video-types.ts";
import { VideoSinkError } from "../../../app/src/video/sink.ts";

const full: VideoError = { code: "HC-VIDEO-001", systemCode: "ENOSPC", systemText: "no space left on device", name: "a.mp4" };

function bridgeWith(changes: Partial<VideoBridge> = {}) {
  const calls: unknown[] = [];
  const bridge: VideoBridge = {
    begin: async (request) => (calls.push(["begin", request]), { kind: "ready", id: "id1", name: "a.mp4" }),
    write: async (request) => (calls.push(["write", request]), { kind: "written" }),
    finish: async (request) => (calls.push(["finish", request]), { kind: "saved", name: "a.mp4" }),
    abort: async (id) => void calls.push(["abort", id]),
    reveal: async (id) => (calls.push(["reveal", id]), { ok: true }),
    ...changes,
  };
  return { bridge, calls };
}

async function ready(bridge: VideoBridge) {
  const chosen = await chooseVideoTarget({ suggestedName: "a" }, bridge);
  if (chosen.kind !== "ready") throw new Error(`answered ${chosen.kind}`);
  return chosen.target;
}
const rejection = (promise: Promise<unknown>) => promise.then(() => undefined, (error: unknown) => error);

describe("the video sink of the page", () => {
  it("passes the pieces, the end, the abort and the reveal on with the id", async () => {
    const { bridge, calls } = bridgeWith();
    const chosen = await ready(bridge);
    const { name, sink } = chosen;
    const bytes = new Uint8Array([1, 2]);
    expect(name).toBe("a.mp4");
    await sink.write(5_000_000_000, bytes);
    await sink.finish(5_000_000_002);
    await sink.abort();
    expect(await chosen.reveal()).toEqual({ ok: true });
    expect(calls).toEqual([
      ["begin", { suggestedName: "a" }],
      ["write", { id: "id1", position: 5_000_000_000, bytes }],
      ["finish", { id: "id1", size: 5_000_000_002 }],
      ["abort", "id1"],
      ["reveal", "id1"],
    ]);
  });

  it("rejects with the code of the main process, and with HC-VIDEO-007 when a call was refused", async () => {
    const { bridge } = bridgeWith({ write: async () => ({ kind: "error", error: full }), finish: async () => Promise.reject(new TypeError("video.finish.size")) });
    const { sink } = await ready(bridge);
    const failed = await rejection(sink.write(0, new Uint8Array([1])));
    expect(failed).toBeInstanceOf(VideoSinkError);
    expect(failed).toMatchObject({ code: "HC-VIDEO-001", systemCode: "ENOSPC", message: "no space left on device", error: full });
    const refused = await rejection(sink.finish(1));
    expect(refused).toBeInstanceOf(VideoFileError);
    expect(refused).toMatchObject({ code: "HC-VIDEO-007", error: { name: "a.mp4", systemText: "video.finish.size" } });
  });

  it("hands on a cancelled dialog and a target that cannot be written, and answers a refused begin with HC-VIDEO-007", async () => {
    expect(await chooseVideoTarget({}, bridgeWith({ begin: async () => ({ kind: "cancelled" }) }).bridge)).toEqual({ kind: "cancelled" });
    expect(await chooseVideoTarget({}, bridgeWith({ begin: async () => ({ kind: "error", error: full }) }).bridge)).toEqual({ kind: "error", error: full });
    expect(await chooseVideoTarget({}, bridgeWith({ begin: async () => Promise.reject(new Error("Another video")) }).bridge)).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-007", systemText: "Another video" } });
  });

  it("a page without the desktop program cannot write videos", async () => {
    expect(await chooseVideoTarget()).toMatchObject({ kind: "error", error: { code: "HC-VIDEO-007", name: "" } });
  });
});
