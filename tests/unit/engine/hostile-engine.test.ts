// An engine that a foreign file took over cannot hold up the main process with a long text: the host reads a long header at its beginning only.
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FromMain } from "../../../app/src/engine/bridge.ts";
import { EngineHost } from "../../../desktop/src/engine-host.ts";

const script = join(import.meta.dirname, "../../fixtures/engine/hostile-engine.mjs");
let host: EngineHost | null = null;
afterEach(() => {
  host?.kill();
  vi.restoreAllMocks();
});

async function synced(mode: string) {
  let fromPage: (message: unknown) => void = () => {};
  const heard: FromMain[] = [];
  host = new EngineHost({
    locate: () => ({ ok: true, exe: process.execPath, sandbox: { kind: "on", launcher: process.execPath, args: [script, mode, "3"] } }),
    closeDelayMs: 0,
    createChannel: () => ({ host: { postMessage: (m) => heard.push(m), onMessage: (h) => (fromPage = h), onClose: () => {}, start: () => {}, close: () => {} }, deliver: () => {} }),
  });
  expect(await host.start()).toMatchObject({ ok: true });
  const send = (message: object): void => fromPage({ kind: "msg", header: JSON.stringify(message), payload: null });
  send({ type: "hello", id: 1 });
  await vi.waitFor(() => expect(heard.some((m) => m.kind === "msg" && m.header.includes("helloResult"))).toBe(true), { timeout: 10_000 });
  const parse = vi.spyOn(JSON, "parse");
  send({ type: "model.sync", id: 2 });
  return { heard, longestParsed: () => Math.max(0, ...parse.mock.calls.map(([text]) => text.length)) };
}

describe("a hostile engine", () => {
  it("a long answer to a request reaches the page, and the main process does not parse it", async () => {
    const { heard, longestParsed } = await synced("answer");
    await vi.waitFor(() => expect(heard.some((m) => m.kind === "msg" && m.header.length > 3_000_000)).toBe(true), { timeout: 10_000 });
    expect(longestParsed()).toBeLessThan(1_048_577);
    expect(host!.isRunning).toBe(true);
  }, 30_000);

  it.each([["formless", "does not begin like an answer"], ["host", '("loadStepsResult")'], ["cancel", '("cancelResult")']])("%s: any other long message ends the engine with a report", async (mode, why) => {
    const { heard, longestParsed } = await synced(mode);
    await vi.waitFor(() => expect(heard.at(-1)).toMatchObject({ kind: "exit", info: { kind: "error", message: expect.stringContaining(why) } }), { timeout: 10_000 });
    expect(longestParsed()).toBeLessThan(1_048_577);
    expect(host!.isRunning).toBe(false);
  }, 30_000);
});
