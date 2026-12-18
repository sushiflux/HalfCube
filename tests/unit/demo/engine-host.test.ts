// The host of the demo's engine against a worker the test plays: one request at a time, ping and cancel beside the work, the two time limits, crashes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserEngineHost, type EngineHostOptions, type WorkerPort } from "../../../app/src/demo/engine-host.ts";
import type { FromWorker, ToWorker } from "../../../app/src/demo/worker-protocol.ts";
import type { FromMain, ToMain } from "../../../app/src/engine/bridge.ts";

interface FakeWorker extends WorkerPort {
  got: ToWorker[];
  ended: boolean;
}

const tick = () => new Promise<void>((done) => setImmediate(done));
/** Lets messages pass through the channel; the test's clock is stopped, the channel is not. */
const pass = async () => {
  for (let i = 0; i < 5; i++) await tick();
};

describe("the engine host of the demo", () => {
  const workers: FakeWorker[] = [];
  const ports: MessagePort[] = [];
  let onInit: (w: FakeWorker) => void;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onInit = (w) => w.onmessage?.({ kind: "ready" });
  });
  afterEach(() => {
    vi.useRealTimers();
    for (const p of ports.splice(0)) p.close();
    workers.length = 0;
  });

  function hostWith(options: Partial<EngineHostOptions> = {}): BrowserEngineHost {
    return new BrowserEngineHost({
      moduleUrl: "https://demo.test/engine.mjs",
      loadModule: () => Promise.resolve(null),
      createWorker: () => {
        const w: FakeWorker = {
          got: [],
          ended: false,
          onmessage: null,
          onerror: null,
          postMessage: (m) => {
            w.got.push(m);
            if (m.kind === "init") queueMicrotask(() => onInit(w));
          },
          terminate: () => {
            w.ended = true;
          },
        };
        workers.push(w);
        return w;
      },
      deliver: (_generation, port) => ports.push(port),
      ...options,
    });
  }

  async function started(options: Partial<EngineHostOptions> = {}) {
    const host = hostWith(options);
    expect(await host.start()).toEqual({ ok: true, generation: 1 });
    const got: FromMain[] = [];
    const port = ports[0]!;
    port.onmessage = (e: MessageEvent<FromMain>) => got.push(e.data);
    const worker = workers[0]!;
    const commands = () => worker.got.flatMap((m) => (m.kind === "msg" ? [JSON.parse(m.header) as { id: number; type: string }] : []));
    const send = async (...messages: ToMain[]) => {
      for (const m of messages) port.postMessage(m);
      await pass();
    };
    const engine = async (message: FromWorker) => {
      worker.onmessage?.(message);
      await pass();
    };
    const headers = () => got.flatMap((m) => (m.kind === "msg" ? [JSON.parse(m.header) as Record<string, unknown>] : []));
    const exits = () => got.flatMap((m) => (m.kind === "exit" ? [m.info] : []));
    return { host, worker, commands, send, engine, headers, exits };
  }
  const command = (id: number, type = "model.sync"): ToMain => ({ kind: "msg", header: JSON.stringify({ type, id }), payload: null });
  const cancel = (id: number, target: number): ToMain => ({ kind: "msg", header: JSON.stringify({ type: "cancel", id, target }), payload: null });
  const reply = (replyTo: number, type = "modelResult"): FromWorker => ({ kind: "msg", header: JSON.stringify({ type, replyTo }), payload: null });

  it("gives the engine one request at a time and passes the answers on", async () => {
    const t = await started();
    await t.send(command(1), command(2));
    expect(t.commands().map((c) => c.id)).toEqual([1]);
    await t.engine(reply(1, "progress"));
    expect(t.commands()).toHaveLength(1);
    await t.engine(reply(1));
    expect(t.commands().map((c) => c.id)).toEqual([1, 2]);
    expect(t.headers().map((h) => h.type)).toEqual(["progress", "modelResult"]);
  });

  it("answers a ping while the engine works", async () => {
    const t = await started();
    await t.send(command(1), command(2), command(3, "ping"));
    expect(t.headers()).toEqual([{ type: "pong", replyTo: 3, busyWith: 1, queued: 1 }]);
  });

  it("takes a cancelled request out of the queue, so the engine never computes it", async () => {
    const t = await started();
    await t.send(command(1), command(2), command(3), cancel(4, 2), cancel(5, 1), cancel(6, 99));
    expect(t.headers()).toEqual([
      { type: "cancelResult", replyTo: 4, target: 2, state: "queued" },
      { type: "error", replyTo: 2, code: "cancelled", message: 'Command "model.sync" (id 2) was cancelled before it started.', command: "model.sync" },
      { type: "cancelResult", replyTo: 5, target: 1, state: "running" },
      { type: "cancelResult", replyTo: 6, target: 99, state: "notFound" },
    ]);
    await t.engine(reply(1));
    expect(t.commands().map((c) => c.id)).toEqual([1, 3]);
  });

  it("ends the engine when a request the user cancelled runs on after the grace time, and not when it ends in time", async () => {
    const t = await started({ cancelGraceMs: 1000 });
    await t.send(command(1), { kind: "watchCancel", target: 1 });
    vi.advanceTimersByTime(999);
    await t.engine(reply(1));
    vi.advanceTimersByTime(5000);
    expect(t.worker.ended).toBe(false);
    await t.send(command(2), { kind: "watchCancel", target: 2 });
    vi.advanceTimersByTime(1000);
    await pass();
    expect(t.worker.ended).toBe(true);
    expect(t.exits()).toEqual([{ kind: "hang", message: "Request 2 was cancelled and did not end within 1000 ms. The engine worker was ended.", stuckRequest: 2 }]);
  });

  it("ends an engine that is silent about its work, but never an idle one", async () => {
    const t = await started({ silenceMs: 1000 });
    vi.advanceTimersByTime(60_000);
    expect(t.worker.ended).toBe(false);
    await t.send(command(1));
    vi.advanceTimersByTime(900);
    await t.engine(reply(1, "progress"));
    vi.advanceTimersByTime(900);
    expect(t.worker.ended).toBe(false);
    vi.advanceTimersByTime(100);
    await pass();
    expect(t.exits()).toEqual([{ kind: "hang", message: "The engine gave no sign of life for 1 s. The engine worker was ended." }]);
  });

  it("reports a crash with the last output of the engine, and starts a new engine afterwards", async () => {
    const t = await started();
    await t.send(command(1));
    await t.engine({ kind: "log", text: "crash note" });
    await t.engine({ kind: "fatal", message: "The WebAssembly engine crashed: RuntimeError: unreachable" });
    expect(t.worker.ended).toBe(true);
    expect(t.exits()).toEqual([{ kind: "error", message: "The WebAssembly engine crashed: RuntimeError: unreachable", diagnostics: "crash note\n" }]);
    expect(await t.host.start()).toEqual({ ok: true, generation: 2 });
    expect(workers).toHaveLength(2);
  });

  it("is told by the page to stop, without a report", async () => {
    const t = await started();
    await t.send({ kind: "kill" });
    expect(t.worker.ended).toBe(true);
    expect(t.exits()).toEqual([]);
  });

  it("gives the reason when the engine cannot be loaded or started, and a later try can succeed", async () => {
    let fail = true;
    const host = hostWith({ loadModule: () => (fail ? Promise.reject(new Error("no connection")) : Promise.resolve(null)), readyMs: 500 });
    expect(await host.start()).toEqual({ ok: false, message: "no connection", details: "Engine: https://demo.test/engine.mjs" });
    fail = false;
    onInit = (w) => {
      w.onmessage?.({ kind: "log", text: "a hint" });
      w.onmessage?.({ kind: "fatal", message: "other version" });
    };
    expect(await host.start()).toEqual({ ok: false, message: "other version", details: "Engine: https://demo.test/engine.mjs\na hint\n" });
    onInit = () => undefined;
    const silent = host.start();
    await pass();
    vi.advanceTimersByTime(500);
    expect(await silent).toMatchObject({ ok: false, message: "The engine did not become ready within 0.5 s." });
    expect(workers.every((w) => w.ended)).toBe(true);
    onInit = (w) => w.onmessage?.({ kind: "ready" });
    expect(await host.start()).toEqual({ ok: true, generation: 4 });
  });
});
