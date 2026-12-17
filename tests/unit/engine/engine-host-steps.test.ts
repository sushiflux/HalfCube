// The engine host and the saved steps of documents, with the real engine: they reach the engine ahead of what the page sends after it, the page
// never sees them, and bytes the engine refuses or ends on are not used a second time.
import { MessageChannel, type MessagePort as NodeMessagePort } from "node:worker_threads";
import { afterEach, expect, it, vi } from "vitest";
import type { FromMain } from "../../../app/src/engine/bridge.ts";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { EngineSession } from "../../../app/src/engine/session.ts";
import { DesktopTransport } from "../../../app/src/engine/transports/desktop-transport.ts";
import { EngineHost } from "../../../desktop/src/engine-host.ts";
import type { LoadedSteps } from "../../../desktop/src/steps/steps-store.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";
import { describeUnless, launcherFor, nativeTestingExe, skipUnlessNativeTesting } from "./helpers/builds.ts";
import { delay } from "./helpers/harness.ts";

const ends: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const end of ends.splice(0)) await end();
});

/** A store in memory, with a delay for the reading and a record of what became of each file. */
function memory(kept = new Map<string, ArrayBuffer>(), readMs = 0) {
  const events: string[] = [];
  return {
    kept,
    events,
    load: async (id: string, accuracy: string): Promise<LoadedSteps | null> => {
      await delay(readMs);
      const bytes = kept.get(`${id} ${accuracy}`);
      events.push(`load ${id}${bytes ? "" : ": nothing"}`);
      return bytes ? { bytes, done: async (ok) => void events.push(ok ? "good" : "bad") } : null;
    },
    save: async (id: string, accuracy: string, _exe: string, bytes: ArrayBuffer) => {
      kept.set(`${id} ${accuracy}`, bytes);
      events.push(`save ${id}`);
      return true;
    },
  };
}

async function start(steps: ReturnType<typeof memory>) {
  const ports = new Map<number, NodeMessagePort>();
  const logs: string[] = [];
  const launcher = launcherFor(nativeTestingExe);
  const host = new EngineHost({
    locate: () => ({ ok: true, exe: nativeTestingExe, ...(launcher ? { sandbox: { kind: "on" as const, launcher: launcher.exe, args: launcher.args } } : {}) }),
    createChannel: () => {
      const { port1, port2 } = new MessageChannel();
      return {
        host: { postMessage: (m: FromMain) => port1.postMessage(m), onMessage: (h) => port1.on("message", h), onClose: (h) => port1.on("close", h), start: () => {}, close: () => port1.close() },
        deliver: (generation) => void ports.set(generation, port2),
      };
    },
    steps,
    saveAgainMs: 50,
    closeDelayMs: 20,
    log: (l) => logs.push(l),
  });
  const unsolicited: unknown[] = [];
  const session = new EngineSession({
    createTransport: () => new DesktopTransport({ startEngine: () => host.start() }, async (g) => ports.get(g) as unknown as MessagePort, { report: () => undefined }),
    restartDelayMs: 10,
    onUnsolicited: (m) => unsolicited.push(m),
  });
  ends.push(
    () => session.stop().catch(() => undefined),
    () => host.kill(),
  );
  await session.start();
  let revision = 0;
  const sync = async () => (await session.client.request({ type: "model.sync", revision: ++revision, document: document(rectangle(3)), purpose: "commit" }).reply).message;
  return { session, host, logs, unsolicited, sync };
}

/** The steps that come from saved steps are those with shapes; sketches are built again. */
const cachedSolids = (steps: StepStatus[]) => steps.filter((_, i) => i > 0).every((s) => s.cached);

describeUnless(skipUnlessNativeTesting, "EngineHost and saved steps with the real native engine", () => {
  it("keeps what one engine computed and gives it to the next, ahead of the request that follows", async () => {
    const steps = memory(new Map(), 100);
    const first = await start(steps);
    first.session.client.loadSteps("doc", "normal");
    const fresh = await first.sync();
    expect(cachedSolids(fresh.steps)).toBe(false);
    first.session.client.saveSteps("doc", "normal");
    await vi.waitFor(() => expect(steps.events).toEqual(["load doc: nothing", "save doc"]), 10_000);

    const second = await start(steps);
    second.session.client.loadSteps("doc", "normal");
    const again = await second.sync();
    expect(cachedSolids(again.steps)).toBe(true);
    expect(again.bodies.map((b) => [b.bodyId, b.volume, b.faces.map((f) => f.name)])).toEqual(fresh.bodies.map((b) => [b.bodyId, b.volume, b.faces.map((f) => f.name)]));
    expect(steps.events.slice(2)).toEqual(["load doc", "good"]);
    expect([...first.unsolicited, ...second.unsolicited]).toEqual([]);
  }, 40_000);

  it("deletes bytes the engine refuses and goes on with the same engine", async () => {
    const steps = memory(new Map([["doc normal", new Uint8Array(5000).fill(7).buffer]]));
    const r = await start(steps);
    const pid = r.host.pid;
    r.session.client.loadSteps("doc", "normal");
    expect((await r.sync()).outcome).toBe("ok");
    expect(steps.events).toEqual(["load doc", "bad"]);
    expect(r.host.pid).toBe(pid);
    expect(r.logs.join("\n")).toContain("saved steps were refused");
  }, 20_000);

  it("deletes bytes the engine had taken when it ends before its first answer, but not when the page stops it", async () => {
    const good = memory();
    const first = await start(good);
    await first.sync();
    first.session.client.saveSteps("doc", "normal");
    await vi.waitFor(() => expect(good.events).toEqual(["save doc"]), 10_000);

    const crash = memory(good.kept);
    const second = await start(crash);
    second.session.client.loadSteps("doc", "normal");
    await second.session.client.request({ type: "diagnostics.crash", mode: "intdiv" }).reply.catch(() => undefined);
    await vi.waitFor(() => expect(crash.events).toEqual(["load doc", "bad"]), 5000);

    const stop = memory(good.kept);
    const third = await start(stop);
    third.session.client.loadSteps("doc", "normal");
    await third.session.client.request({ type: "ping" }).reply;
    await third.session.stop();
    await vi.waitFor(() => expect(stop.events).toEqual(["load doc", "good"]), 5000);
  }, 40_000);

  it("asks again for the steps when the engine had something else to do", async () => {
    const steps = memory();
    const r = await start(steps);
    await r.sync();
    const busy = r.session.client.request({ type: "diagnostics.hang", mode: "busy", ms: 300 });
    r.session.client.saveSteps("doc", "normal");
    // Waits behind the saving: the engine gives way to it.
    const next = r.sync();
    await busy.reply;
    await next;
    await vi.waitFor(() => expect(steps.events).toEqual(["save doc"]), 5000);
  }, 20_000);

  it("another document right after the first: both files are put back, and steps are never kept under the name of the document before", async () => {
    const good = memory();
    const first = await start(good);
    await first.sync();
    first.session.client.saveSteps("a", "normal");
    await vi.waitFor(() => expect(good.events).toEqual(["save a"]), 10_000);

    const steps = memory(new Map([["a normal", good.kept.get("a normal")!], ["b normal", good.kept.get("a normal")!]]), 20);
    const r = await start(steps);
    r.session.client.loadSteps("a", "normal");
    r.session.client.loadSteps("b", "normal");
    await r.sync();
    await vi.waitFor(() => expect(steps.events).toEqual(["load a", "load b", "good", "good"]), 5000);

    // The saving for "a" has to give way to the first request of "b": it is not asked for again.
    const busy = r.session.client.request({ type: "diagnostics.hang", mode: "busy", ms: 200 });
    r.session.client.saveSteps("a", "normal");
    r.session.client.loadSteps("b", "normal");
    await busy.reply;
    await r.sync();
    await delay(400);
    expect(steps.events.filter((e) => e.startsWith("save"))).toEqual([]);
  }, 40_000);

  it("ignores requests without a proper document", async () => {
    const steps = memory();
    const r = await start(steps);
    r.session.client.loadSteps("", "normal");
    r.session.client.saveSteps("x".repeat(1000), "normal");
    r.session.client.loadSteps({ path: "C:/" } as unknown as string, "normal");
    expect((await r.sync()).outcome).toBe("ok");
    expect(steps.events).toEqual([]);
    expect(r.logs.filter((l) => l.includes("without a document"))).toHaveLength(3);
  }, 20_000);
});
