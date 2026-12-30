// A picture program that a foreign file took over cannot keep the main process or the page busy, fill their memory or pass off another picture.
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FromRenderHost } from "../../../app/src/render/bridge.ts";
import { RENDER_PROTOCOL_VERSION, readFromProgram } from "../../../app/src/render/generated/protocol.ts";
import { RenderHost } from "../../../desktop/src/render-host.ts";

const script = join(import.meta.dirname, "../../fixtures/render/hostile-program.mjs");
let host: RenderHost | null = null;
afterEach(() => host?.kill());

async function asked(mode: string) {
  let fromPage: (message: unknown) => void = () => {};
  const heard: FromRenderHost[] = [];
  host = new RenderHost({
    locate: () => ({ ok: true, exe: process.execPath, source: "test", launcher: { exe: process.execPath, args: [script, mode] } }),
    packaged: false,
    closeDelayMs: 0,
    createChannel: () => ({ host: { postMessage: (m) => heard.push(m), onMessage: (h) => (fromPage = h), onClose: () => {}, start: () => {}, close: () => {} }, deliver: () => {} }),
  });
  expect(await host.start()).toMatchObject({ ok: true });
  const types = () => heard.flatMap((m) => (m.kind === "msg" ? [JSON.parse(m.header).type as string] : []));
  await vi.waitFor(() => expect(types()).toContain("ready"), { timeout: 10_000 });
  fromPage({ kind: "msg", header: JSON.stringify({ type: "render", job: 1, scene: 1, size: { width: 64, height: 48 }, samples: 4, noiseThreshold: 0, seconds: 0, denoise: false }), payload: null });
  return { heard, types };
}

describe("a hostile picture program", () => {
  it.each([
    ["header", "header; the limit is 262144"],
    ["payload", "payload; the limit is 134217728"],
    ["messages", "more than 1000 messages in a second"],
    ["size", "not 64 x 48 pixels"],
  ])("%s: is ended", async (mode, why) => {
    const { heard, types } = await asked(mode);
    await vi.waitFor(() => expect(heard.at(-1)).toMatchObject({ kind: "end", end: { reason: "protocol", message: expect.stringContaining(why) } }), { timeout: 10_000 });
    expect(host!.pid).toBeUndefined();
    expect(types()).not.toContain("result");
  }, 30_000);

  it.each([["previews", ["preview", "result"]], ["stranger", ["result"]]])("%s: the page gets no more than it can use", async (mode, wanted) => {
    const { types } = await asked(mode);
    await vi.waitFor(() => expect(types()).toContain("result"), { timeout: 10_000 });
    const pictures = types().filter((t) => t !== "ready");
    // A slow machine may take longer than the pause between two previews to read them all.
    expect(pictures.length).toBeLessThan(10);
    expect([...new Set(pictures)]).toEqual(wanted);
  }, 30_000);

  it("the longest honest answers fit into the limit for a header", () => {
    const longest = (n: number): string => "\u0001".repeat(n);
    const device = { id: longest(200), kind: "cpu", name: longest(200), usable: false, minDriver: longest(100) };
    for (const message of [
      { type: "ready", program: "cycles", version: longest(200), revision: longest(64), protocolVersion: RENDER_PROTOCOL_VERSION, devices: Array.from({ length: 32 }, () => device) },
      { type: "error", code: "internal", message: longest(2000), detail: longest(2000) },
    ])
      expect(JSON.stringify(readFromProgram(message, 0)).length).toBeLessThan(262_144);
  });
});
