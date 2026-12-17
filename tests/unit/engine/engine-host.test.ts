// The Electron engine host (supervision, forwarding, cleanup) against the real native engine, with the page side
// played by the real DesktopTransport, client and session. Only the Electron MessageChannelMain is replaced by a
// Node MessageChannel (see engine-ipc.ts for the Electron adapter).
import { spawnSync } from "node:child_process";
import { MessageChannel, type MessagePort as NodeMessagePort } from "node:worker_threads";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EngineBridge, FromMain } from "../../../app/src/engine/bridge.ts";
import { EngineCrashedError, EngineUserCancelledError } from "../../../app/src/engine/errors.ts";
import { MAX_HEADER_BYTES } from "../../../app/src/engine/generated/protocol.ts";
import { createSandboxLevelStore } from "../../../app/src/engine/sandbox-level.ts";
import { EngineSession } from "../../../app/src/engine/session.ts";
import { DesktopTransport } from "../../../app/src/engine/transports/desktop-transport.ts";
import { EngineHost, type EngineHostOptions, type UiChannel } from "../../../desktop/src/engine-host.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";
import { describeUnless, launcherFor, nativeTestingExe, skipUnlessNativeTesting, skipUnlessSandbox } from "./helpers/builds.ts";
import { delay, processAlive } from "./helpers/harness.ts";

interface Rig {
  host: EngineHost;
  bridge: EngineBridge;
  /** Page ends of every channel the host opened, by generation. */
  pagePorts: Map<number, NodeMessagePort>;
  logs: string[];
  session(options?: Partial<ConstructorParameters<typeof EngineSession>[0]>): EngineSession;
}

const rigs: Rig[] = [];
const sessions: EngineSession[] = [];

function rig(options: Partial<EngineHostOptions> = {}, exe: string = nativeTestingExe): Rig {
  const pagePorts = new Map<number, NodeMessagePort>();
  const logs: string[] = [];
  const createChannel = (): UiChannel => {
    const { port1, port2 } = new MessageChannel();
    return {
      host: {
        postMessage: (m: FromMain) => port1.postMessage(m),
        onMessage: (h) => port1.on("message", h),
        onClose: (h) => port1.on("close", h),
        start: () => {},
        close: () => port1.close(),
      },
      deliver: (generation) => {
        pagePorts.set(generation, port2);
      },
    };
  };
  const host = new EngineHost({
    // Through the sandbox launcher when the build has one, as the program starts the engine.
    locate: () => {
      const launcher = launcherFor(exe);
      return { ok: true, exe, ...(launcher ? { sandbox: { kind: "on" as const, launcher: launcher.exe, args: launcher.args } } : {}) };
    },
    createChannel,
    log: (l) => logs.push(l),
    closeDelayMs: 20,
    ...options,
  });
  const bridge: EngineBridge = { startEngine: () => host.start() };
  const r: Rig = {
    host,
    bridge,
    pagePorts,
    logs,
    session: (o = {}) => {
      const s = new EngineSession({
        createTransport: () => new DesktopTransport(bridge, async (g) => pagePorts.get(g) as unknown as MessagePort),
        restartDelayMs: 10,
        ...o,
      });
      sessions.push(s);
      return s;
    },
  };
  rigs.push(r);
  return r;
}

afterEach(async () => {
  for (const s of sessions.splice(0)) await s.stop().catch(() => {});
  for (const r of rigs.splice(0)) r.host.kill();
});

describeUnless(skipUnlessNativeTesting, "EngineHost with the real native engine", () => {
  it("serves the whole startup through the port: hello, kernel and solver self-test, ready", async () => {
    const r = rig();
    const s = r.session();
    const status = await s.start();
    expect(status.phase).toBe("ready");
    expect(status.engine?.engine.platform).toBe("native");
    expect(status.selftests.kernel?.passed && status.selftests.solver?.passed).toBe(true);
    expect(r.host.isRunning).toBe(true);
  }, 20_000);

  it("keeps pongs for its own pings away from the page", async () => {
    const r = rig({ pingIntervalMs: 50, pingTimeoutMs: 1000 });
    const unsolicited: unknown[] = [];
    const s = r.session({ onUnsolicited: (m) => unsolicited.push(m) });
    await s.start();
    await delay(400); // several watchdog rounds
    expect(unsolicited).toEqual([]);
    expect(s.getStatus().phase).toBe("ready");
  }, 20_000);

  it("does not stop an engine that computes for longer than the ping timeout (pings are answered while busy)", async () => {
    const r = rig({ pingIntervalMs: 50, pingTimeoutMs: 300 });
    const s = r.session();
    await s.start();
    const result = await s.client.request({ type: "diagnostics.hang", mode: "busy", ms: 1200 }).reply;
    expect(result.message.ms).toBeGreaterThanOrEqual(1200);
    expect(s.getStatus().phase).toBe("ready");
  }, 20_000);

  it("stops a frozen engine when its liveness pings stay unanswered, reports a hang and the session restarts it", async () => {
    const r = rig({ pingIntervalMs: 100, pingTimeoutMs: 500 });
    const s = r.session();
    await s.start();
    const firstPid = r.host.pid!;
    const frozen = s.client.request({ type: "diagnostics.hang", mode: "frozen" });
    const outcome = frozen.reply.catch((e: unknown) => e);
    const t0 = performance.now();
    const err = (await outcome) as EngineCrashedError;
    const waited = performance.now() - t0;
    expect(err).toBeInstanceOf(EngineCrashedError);
    expect(err.info.kind).toBe("hang");
    expect(err.info.message).toMatch(/did not answer a liveness check \(ping \d+\) within 0\.5 s and was stopped\. Its process id was \d+\./);
    expect(err.info.diagnostics).toContain('diagnostics.hang "frozen"');
    expect(waited).toBeGreaterThan(450);
    expect(waited).toBeLessThan(2500);
    await vi.waitFor(() => expect(processAlive(firstPid)).toBe(false), { timeout: 3000 });
    expect(s.getStatus().history.map((p) => p.code)).toEqual(["engine_hung"]);
    await vi.waitFor(() => expect(s.getStatus().phase).toBe("ready"), { timeout: 10_000 });
    expect(r.host.pid).not.toBe(firstPid);
    expect(s.getStatus().restarts).toBe(1);
  }, 30_000);

  it("uses ping every 1 s and a timeout of 5 s by default", async () => {
    const r = rig();
    const s = r.session({ autoRestart: false, startupSelftests: false });
    await s.start();
    const outcome = s.client.request({ type: "diagnostics.hang", mode: "frozen" }).reply.catch((e: unknown) => e);
    const t0 = performance.now();
    const err = (await outcome) as EngineCrashedError;
    const waited = performance.now() - t0;
    expect(err.info.message).toMatch(/within 5 s/);
    // Next tick at or after the first ping that stays unanswered for more than 5 s: between 5 and 7.5 s.
    expect(waited).toBeGreaterThan(5000);
    expect(waited).toBeLessThan(7500);
  }, 30_000);

  it("reports a crash with exit code and the engine's last words, and the session replaces the engine", async () => {
    const r = rig();
    const s = r.session();
    await s.start();
    const firstPid = r.host.pid!;
    const err = (await s.client.request({ type: "diagnostics.crash", mode: "intdiv" }).reply.catch((e: unknown) => e)) as EngineCrashedError;
    expect(err.info).toMatchObject({ kind: "exit", code: 0xc0000094 });
    expect(err.info.diagnostics).toContain('diagnostics.crash "intdiv" requested');
    const problem = s.getStatus().problem!;
    expect(problem.code).toBe("engine_crashed");
    expect(problem.details).toContain("Exit code: 3221225620 (0xC0000094)");
    await vi.waitFor(() => expect(s.getStatus().phase).toBe("ready"), { timeout: 10_000 });
    expect(r.host.pid).not.toBe(firstPid);
    expect((await s.client.request({ type: "ping" }).reply).message.type).toBe("pong");
  }, 30_000);

  it("hands the crash note of a step that ends the engine through the host to the page", async () => {
    const before = process.env.HALFCUBE_TEST_CRASH_STEP;
    process.env.HALFCUBE_TEST_CRASH_STEP = "f2";
    try {
      const r = rig();
      const s = r.session({ startupSelftests: false });
      await s.start();
      const err = (await s.client.request({ type: "model.sync", revision: 1, document: document(rectangle(3)), purpose: "commit" }).reply.catch((e: unknown) => e)) as EngineCrashedError;
      expect(err.info).toMatchObject({ kind: "exit", code: 0xc0000005, crashedStep: { id: "f2", body: null } });
      expect(err.info.diagnostics).toContain("halfcube-engine: crashed in step f2 (building it)");
      expect(err.info.culprit).toMatchObject({ strikes: 0, stepLeftOut: true });
      expect(s.getStatus().problem).toMatchObject({ code: "engine_crashed", crashedStep: { id: "f2", body: null } });
      await vi.waitFor(() => expect(s.getStatus().phase).toBe("ready"), { timeout: 10_000 });
    } finally {
      if (before === undefined) delete process.env.HALFCUBE_TEST_CRASH_STEP;
      else process.env.HALFCUBE_TEST_CRASH_STEP = before;
    }
  }, 30_000);

  it("kills the engine when the page goes away (reload, window closed)", async () => {
    const r = rig();
    const s = r.session();
    await s.start();
    const pid = r.host.pid!;
    r.pagePorts.get(1)!.close();
    await vi.waitFor(() => expect(processAlive(pid)).toBe(false), { timeout: 3000 });
    expect(r.host.isRunning).toBe(false);
    // The log says why a deliberate stop happened (a stop without a restart in the log is otherwise a puzzle).
    expect(r.logs).toContain("engine 1 stopped (the page closed its end of the channel (reload or window closed))");
  }, 20_000);

  it("kills the previous engine when the page asks for a new one", async () => {
    const r = rig();
    const first = await r.bridge.startEngine();
    expect(first).toEqual({ ok: true, generation: 1 });
    const pid1 = r.host.pid!;
    const second = await r.bridge.startEngine();
    expect(second).toEqual({ ok: true, generation: 2 });
    await vi.waitFor(() => expect(processAlive(pid1)).toBe(false), { timeout: 3000 });
    expect(r.host.pid).not.toBe(pid1);
  }, 20_000);

  it("ignores garbage from the page and keeps serving", async () => {
    const r = rig();
    const s = r.session();
    await s.start();
    const port = r.pagePorts.get(1)!;
    port.postMessage("not an object");
    port.postMessage({ kind: "msg", header: 42, payload: null });
    port.postMessage({ kind: "msg", header: "{}", payload: "no" });
    await delay(100);
    expect(r.logs.filter((l) => l.includes("ignored a message from the page"))).toHaveLength(3);
    expect((await s.client.request({ type: "ping" }).reply).message.type).toBe("pong");
  }, 20_000);

  it("answers a request that does not fit into a message itself and keeps the engine", async () => {
    const r = rig();
    const s = r.session();
    await s.start();
    const port = [...r.pagePorts.values()].at(-1)!;
    const answer = new Promise<{ type: string; replyTo: number | null; code?: string; message?: string }>((resolve) => {
      port.on("message", (m: FromMain) => {
        if (m.kind === "msg" && m.header.includes('"replyTo":77,')) resolve(JSON.parse(m.header) as never);
      });
    });
    port.postMessage({ kind: "msg", header: `{"type":"model.sync","id":77,"x":"${"x".repeat(MAX_HEADER_BYTES)}"}`, payload: null });
    expect(await answer).toMatchObject({ type: "error", replyTo: 77, code: "bad_message", command: "model.sync", message: expect.stringContaining("too large") });
    expect(r.host.isRunning).toBe(true);
    expect((await s.client.request({ type: "ping" }).reply).message.type).toBe("pong");
  }, 60_000);

  it("graceful stop sends shutdown and the process ends", async () => {
    const r = rig();
    const s = r.session({ startupSelftests: false });
    await s.start();
    const pid = r.host.pid!;
    await r.host.stop();
    expect(processAlive(pid)).toBe(false);
    expect(r.host.isRunning).toBe(false);
    expect(r.logs).toContain("engine 1 stopped (program exit)");
  }, 20_000);
});

describeUnless(skipUnlessNativeTesting, "EngineHost cancel watch with the real native engine", () => {
  it("stops an engine that does not stop a request the user cancelled, names it, and the session restarts it", async () => {
    const r = rig({ cancelGraceMs: 600 });
    const s = r.session({ startupSelftests: false });
    await s.start();
    const firstPid = r.host.pid!;
    const stuck = s.client.request({ type: "diagnostics.hang", mode: "ignoreCancel" }, { busy: { kind: "other" } });
    const outcome = stuck.reply.catch((e: unknown) => e);
    await delay(100);
    const t0 = performance.now();
    await expect(s.client.cancel(stuck.id, { user: true }).reply).resolves.toMatchObject({ message: { state: "running" } });
    const err = (await outcome) as EngineUserCancelledError;
    const waited = performance.now() - t0;
    expect(err).toBeInstanceOf(EngineUserCancelledError);
    expect(err.restarted).toBe(true);
    expect(err.info?.kind).toBe("hang");
    expect(err.info?.stuckRequest).toBe(stuck.id);
    expect(err.info?.message).toMatch(new RegExp(`did not stop request ${stuck.id} within 0\\.6 s after it was cancelled and was stopped\\. Its process id was \\d+\\.`));
    expect(err.info?.culprit).toMatchObject({ id: stuck.id, type: "diagnostics.hang", strikes: 0, userCancelled: true });
    expect(err.info?.diagnostics).toContain('cancel requested for command "diagnostics.hang"');
    expect(err.info?.diagnostics ?? "").not.toMatch(/ended .* after its cancel/);
    expect(waited).toBeGreaterThan(550);
    expect(waited).toBeLessThan(2500);
    await vi.waitFor(() => expect(processAlive(firstPid)).toBe(false), { timeout: 3000 });
    const problem = s.getStatus().history.at(-1)!;
    expect(problem.code).toBe("engine_hung");
    expect(problem.details).toContain(`Cancelled request that did not stop: ${stuck.id}`);
    expect(problem.details).toContain(`Request at work: diagnostics.hang (request ${stuck.id}), cancelled by the user`);
    await vi.waitFor(() => expect(s.getStatus().phase).toBe("ready"), { timeout: 10_000 });
    expect(r.host.pid).not.toBe(firstPid);
  }, 30_000);

  it("keeps the engine when a cancelled request stops by itself", async () => {
    const r = rig({ cancelGraceMs: 300 });
    const s = r.session({ startupSelftests: false });
    await s.start();
    const pid = r.host.pid!;
    const busy = s.client.request({ type: "diagnostics.hang", mode: "busy" }, { busy: { kind: "other" } });
    const outcome = busy.reply.catch((e: unknown) => e);
    await delay(100);
    s.client.cancel(busy.id, { user: true }).reply.catch(() => {});
    const err = (await outcome) as EngineUserCancelledError;
    expect(err).toBeInstanceOf(EngineUserCancelledError);
    expect(err.restarted).toBe(false);
    await delay(700);
    expect(r.host.pid).toBe(pid);
    expect(s.getStatus().history).toEqual([]);
  }, 20_000);

  it("ends the grace when the cancelled request answers within it", async () => {
    const r = rig({ cancelGraceMs: 800 });
    const s = r.session({ startupSelftests: false });
    await s.start();
    const pid = r.host.pid!;
    const slow = s.client.request({ type: "diagnostics.hang", mode: "ignoreCancel", ms: 400 }, { busy: { kind: "other" } });
    await delay(100);
    await expect(s.client.cancel(slow.id, { user: true }).reply).resolves.toMatchObject({ message: { state: "running" } });
    await expect(slow.reply).resolves.toMatchObject({ message: { type: "hangResult", mode: "ignoreCancel" } });
    await delay(1000);
    expect(r.host.pid).toBe(pid);
    expect(s.getStatus().history).toEqual([]);
  }, 20_000);

  it("still watches the cancel of a request that has reported progress: a progress message is not its answer", async () => {
    const before = process.env.HALFCUBE_TEST_SLOW_STEPS;
    process.env.HALFCUBE_TEST_SLOW_STEPS = "1500"; // every step waits and never looks at the cancel
    try {
      const r = rig({ cancelGraceMs: 300 });
      const s = r.session({ startupSelftests: false, autoRestart: false });
      await s.start();
      let progressed!: () => void;
      const progress = new Promise<void>((resolve) => (progressed = resolve));
      const sync = s.client.request({ type: "model.sync", revision: 1, document: document(rectangle(3)), purpose: "commit" }, { busy: { kind: "open" }, onProgress: () => progressed() });
      const outcome = sync.reply.catch((e: unknown) => e);
      await progress;
      s.client.cancel(sync.id, { user: true }).reply.catch(() => {});
      const err = (await outcome) as EngineUserCancelledError;
      expect(err).toBeInstanceOf(EngineUserCancelledError);
      expect(err.restarted).toBe(true);
      expect(err.info?.message).toMatch(new RegExp(`did not stop request ${sync.id} within 0\\.3 s after it was cancelled`));
    } finally {
      if (before === undefined) delete process.env.HALFCUBE_TEST_SLOW_STEPS;
      else process.env.HALFCUBE_TEST_SLOW_STEPS = before;
    }
  }, 20_000);

  it("gives internal cancels no grace (superseded work may take its time)", async () => {
    const r = rig({ cancelGraceMs: 300 });
    const s = r.session({ startupSelftests: false });
    await s.start();
    const pid = r.host.pid!;
    const slow = s.client.request({ type: "diagnostics.hang", mode: "ignoreCancel", ms: 1200 });
    await delay(100);
    await expect(s.client.cancel(slow.id).reply).resolves.toMatchObject({ message: { state: "running" } });
    await expect(slow.reply).resolves.toMatchObject({ message: { type: "hangResult" } });
    expect(r.host.pid).toBe(pid);
    expect(s.getStatus().history).toEqual([]);
  }, 20_000);

  it("gives a queued request no grace: the engine drops it when it gets there", async () => {
    const r = rig({ cancelGraceMs: 300 });
    const s = r.session({ startupSelftests: false });
    await s.start();
    const pid = r.host.pid!;
    const front = s.client.request({ type: "diagnostics.hang", mode: "ignoreCancel", ms: 1000 });
    const queued = s.client.request({ type: "diagnostics.hang", mode: "busy", ms: 50 }, { busy: { kind: "other" } });
    const queuedOutcome = queued.reply.catch((e: unknown) => e);
    await delay(100);
    await expect(s.client.cancel(queued.id, { user: true }).reply).resolves.toMatchObject({ message: { state: "queued" } });
    await expect(front.reply).resolves.toMatchObject({ message: { type: "hangResult" } });
    expect(await queuedOutcome).toBeInstanceOf(EngineUserCancelledError);
    expect(r.host.pid).toBe(pid);
  }, 20_000);

  it("ignores a cancel watch without a valid request id", async () => {
    const r = rig();
    const s = r.session({ startupSelftests: false });
    await s.start();
    const port = r.pagePorts.get(1)!;
    port.postMessage({ kind: "watchCancel", target: "7" });
    port.postMessage({ kind: "watchCancel", target: 0 });
    await delay(100);
    expect(r.logs.filter((l) => l.includes("ignored a cancel watch"))).toHaveLength(2);
    expect((await s.client.request({ type: "ping" }).reply).message.type).toBe("pong");
  }, 20_000);
});

describe("EngineHost start failures", () => {
  it("returns the complete cause when the program is missing, and the session reports it", async () => {
    const r = rig({}, "C:\\does-not-exist\\halfcube-engine.exe");
    const s = r.session();
    const status = await s.start();
    expect(status.phase).toBe("failed");
    expect(status.problem?.code).toBe("engine_start_failed");
    expect(status.problem?.message).toMatch(/The engine could not be started \(C:\\does-not-exist\\halfcube-engine\.exe\): spawn .*ENOENT/);
    expect(status.problem?.message).toContain("Engine program: C:\\does-not-exist\\halfcube-engine.exe");
  });

  it("passes on what the locator says when the program cannot be found", async () => {
    const r = rig({ locate: () => ({ ok: false, message: "The engine program is missing from the installation. Reinstall HalfCube.", details: "Looked for: X" }) });
    expect(await r.bridge.startEngine()).toEqual({
      ok: false,
      message: "The engine program is missing from the installation. Reinstall HalfCube.",
      details: "Looked for: X",
    });
  });
});

describeUnless(skipUnlessSandbox, "EngineHost and the sandbox level", () => {
  it("tells the page the level the launcher reports, so the window can show a weaker one (forced to low integrity here)", async () => {
    const launcher = launcherFor(nativeTestingExe)!;
    const r = rig({ locate: () => ({ ok: true, exe: nativeTestingExe, sandbox: { kind: "on", launcher: launcher.exe, args: ["--no-appcontainer"] } }) });
    const store = createSandboxLevelStore();
    const s = new EngineSession({
      createTransport: () => new DesktopTransport(r.bridge, async (g) => r.pagePorts.get(g) as unknown as MessagePort, store),
      restartDelayMs: 10,
    });
    sessions.push(s);
    expect((await s.start()).phase).toBe("ready");
    await vi.waitFor(() => expect(store.get()).toEqual({ level: "low-integrity", contained: false }));
    expect(r.logs.some((l) => l.includes("at level low-integrity") && l.includes("WARNING: weaker than an AppContainer"))).toBe(true);
  }, 20_000);

  // The first start after the AppContainer profile was created (installation, or a profile that was removed) takes about a
  // second longer: the launcher's probe start creates the profile. The start must neither be given up on nor stopped.
  it("reaches ready on the first start with a fresh AppContainer profile, and keeps the engine running", async () => {
    const launcher = launcherFor(nativeTestingExe)!;
    for (let round = 1; round <= 3; round++) {
      const deleted = spawnSync(launcher.exe, ["--delete-profile"], { encoding: "utf8", windowsHide: true });
      expect({ round, status: deleted.status, stderr: deleted.stderr }).toMatchObject({ round, status: 0 });
      const r = rig();
      const s = r.session();
      const status = await s.start();
      expect({ round, phase: status.phase, problem: status.problem?.message }).toEqual({ round, phase: "ready", problem: undefined });
      expect(r.logs.some((l) => l.includes("at level lpac"))).toBe(true);
      // The engine stays up after the slow start: answers a request and shows no stop in the host's log.
      await delay(1500);
      expect((await s.client.request({ type: "ping" }).reply).message.type).toBeDefined();
      expect(s.getStatus().phase).toBe("ready");
      expect(r.host.isRunning).toBe(true);
      expect(r.logs.filter((l) => /stopped|ended|could not be started/.test(l))).toEqual([]);
      await s.stop();
    }
  }, 90_000);
});
