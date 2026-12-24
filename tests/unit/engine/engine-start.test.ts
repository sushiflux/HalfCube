// The start of the engine as the host sees it: Windows may check the files for a long time before the engine's first instruction, so a slow start
// is no hang; one that never gets through is ended, and the report says how far it came. The engine is played by a Node script.
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ENGINE_START_LIMIT_MS, type FromMain } from "../../../app/src/engine/bridge.ts";
import type { ExitInfo } from "../../../app/src/engine/transport.ts";
import { repoRoot } from "../../../config/build-info.ts";
import { EngineHost, type EngineHostOptions } from "../../../desktop/src/engine-host.ts";

const script = fileURLToPath(new URL("../../fixtures/engine/slow-launcher.mjs", import.meta.url));
const hosts: EngineHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.kill();
});

async function start(args: string[], options: Partial<EngineHostOptions>) {
  const logs: string[] = [];
  const toPage: FromMain[] = [];
  let say: (message: unknown) => void = () => undefined;
  const host = new EngineHost({
    locate: () => ({ ok: true, exe: "engine", sandbox: { kind: "on", launcher: process.execPath, args: [script, ...args] } }),
    createChannel: () => ({
      host: { postMessage: (m) => toPage.push(m), onMessage: (h) => (say = h), onClose: () => undefined, start: () => undefined, close: () => undefined },
      deliver: () => undefined,
    }),
    log: (line) => logs.push(line),
    ...options,
  });
  hosts.push(host);
  expect(await host.start()).toMatchObject({ ok: true });
  say({ kind: "msg", header: JSON.stringify({ type: "hello", id: 1 }), payload: null });
  const exit = (): ExitInfo | undefined => toPage.flatMap((m) => (m.kind === "exit" ? [m.info] : []))[0];
  const answers = () => toPage.filter((m) => m.kind === "msg").length;
  return { host, logs, exit, answers };
}

describe("EngineHost start", () => {
  it("waits for an engine that answers late, and writes down how long it took", async () => {
    const { host, logs, exit, answers } = await start(["late", "700"], { startLimitMs: 15_000 });
    await vi.waitFor(() => expect(answers()).toBe(1), 10_000);
    expect(exit()).toBeUndefined();
    expect(host.isRunning).toBe(true);
    const text = logs.join("\n");
    expect(text).toMatch(/engine 1 started in \d+ ms \(pid \d+/);
    expect(text).toMatch(/engine 1 runs in the sandbox at level lpac \(engine pid \d+\) after \d+ ms/);
    expect(Number(/answered the handshake after (\d+) ms/.exec(text)?.[1])).toBeGreaterThanOrEqual(700);
  }, 20_000);

  it("ends an engine that never answers the handshake and says that it had been started", async () => {
    const { host, exit } = await start(["launched"], { startLimitMs: 2500 });
    await vi.waitFor(() => expect(exit()).toBeDefined(), 10_000);
    expect(exit()).toMatchObject({ kind: "hang", diagnostics: expect.stringContaining("level lpac") });
    expect(exit()!.message).toMatch(/did not answer the handshake within 2\.5 s of its start and was stopped\. Its sandbox program had started it after \d+\.\d s, but the engine itself said nothing\. Its process id was \d+\./);
    expect(host.isRunning).toBe(false);
  }, 20_000);

  it("says when not even the sandbox program got through", async () => {
    const { exit } = await start(["silent"], { startLimitMs: 400 });
    await vi.waitFor(() => expect(exit()).toBeDefined(), 10_000);
    expect(exit()!.message).toContain("Its sandbox program was still waiting for Windows to load the engine.");
  }, 20_000);

  it("holds back the page's messages for a slow start on request (tests)", async () => {
    const { logs, answers } = await start(["late", "0"], { slowStartMs: 900 });
    await vi.waitFor(() => expect(answers()).toBe(1), 10_000);
    expect(Number(/answered the handshake after (\d+) ms/.exec(logs.join("\n"))?.[1])).toBeGreaterThanOrEqual(890);
  }, 20_000);
});

it("the sandbox program is done with its probe starts after half the time the engine has for the handshake, so the real start has the other half", () => {
  const header = readFileSync(join(repoRoot, "engine", "src", "sandbox", "sandbox_policy.hpp"), "utf8");
  const probe = Number(/kProbeTimeoutMs = (\d+);/.exec(header)?.[1]);
  expect(probe).toBeGreaterThanOrEqual(60_000);
  expect(probe).toBeLessThanOrEqual(ENGINE_START_LIMIT_MS / 2);
});
