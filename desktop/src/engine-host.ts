// Engine host of the Electron main process: starts the native engine as a child process for one window, forwards its
// frames to the page over a MessagePort and supervises it (exit detection and a liveness watchdog).
//
// Supervision: after the page's hello has been answered, the host pings the engine every PING_INTERVAL_MS and expects
// the pong within PING_TIMEOUT_MS. The native engine answers pings while it computes (reader thread, capability
// pingWhileBusy), so a long rebuild does not trip the watchdog; a frozen engine does. The host's ping ids count down
// from MAX_REQUEST_ID, the page's count up from 1 (ids.ts), and pongs for the host's ids are consumed here and never
// reach the page.
//
// Cancel watch: pings cannot see an engine that is stuck in work it cannot interrupt (one phase of the sketch solver, one
// kernel operation): its reader thread still answers. When the user cancels a request, the page first says so
// ({ kind: "watchCancel", target }) and then sends the cancel. As soon as the engine answers that cancel with state
// "running", the request has CANCEL_GRACE_MS to answer; otherwise the engine is stopped and reported as a hang with
// stuckRequest = target. The answer to the request can arrive before the cancelResult (the engine's reader and compute
// threads write independently), so the ids answered last are remembered and such a cancel arms nothing. Cancels the page
// makes on its own (a superseded request) are not watched: fast dragging in a large sketch would restart the engine again and
// again.
//
// Restart: the host never restarts the engine on its own, because the page has to repeat its handshake and decide what
// to redo. After a crash or hang the page gets an "exit" message and the port closes; the page's session (session.ts)
// asks for a new engine through start(), which kills a previous one of the same host first.
//
// Sandbox (Windows): the locator says whether the engine starts through the sandbox launcher (engine-path.ts). The host
// logs how it started, and the level the launcher reports; a level weaker than an AppContainer is logged as a warning. The
// level also goes to the page ({ kind: "sandbox" }), which shows a weaker one to the user (status bar, About).
//
// This file has no Electron imports: the channel to the page is injected (engine-ipc.ts supplies the Electron one,
// the tests a Node one).
import { CONTAINED_SANDBOX_LEVELS, type FromMain, type StartEngineResult, type ToMain } from "../../app/src/engine/bridge.ts";
import { CANCEL_GRACE_MS, MAX_REQUEST_ID, PING_INTERVAL_MS, PING_TIMEOUT_MS } from "../../app/src/engine/generated/protocol.ts";
import { HOST_ID_FLOOR } from "../../app/src/engine/ids.ts";
import type { ExitInfo } from "../../app/src/engine/transport.ts";
import type { EngineSandbox } from "./engine-path.ts";
import { NativeTransport } from "./native-transport.ts";

/** Main-process end of the channel to the page. */
export interface HostPort {
  postMessage(message: FromMain): void;
  /** Messages of the page; anything that is not a ToMain message must be handed over as is, the host checks it. */
  onMessage(handler: (message: unknown) => void): void;
  /** The page closed its end (reload, window closed). */
  onClose(handler: () => void): void;
  start(): void;
  close(): void;
}

export interface UiChannel {
  host: HostPort;
  /** Gives the page its end of the channel; generation names this engine start. */
  deliver(generation: number): void;
}

export type EngineLocation = { ok: true; exe: string; sandbox?: EngineSandbox } | { ok: false; message: string; details?: string };

/** Sandbox levels that keep the user's files away from the engine (engine/src/sandbox/sandbox_policy.hpp). */
const CONTAINED_LEVELS = new Set(CONTAINED_SANDBOX_LEVELS);

export interface EngineHostOptions {
  /** Finds the engine program (engine-path.ts); called at every start. */
  locate: () => EngineLocation;
  createChannel: () => UiChannel;
  log?: (line: string) => void;
  pingIntervalMs?: number;
  pingTimeoutMs?: number;
  /** Time a request cancelled by the user has to answer after the engine reported it running (ms). Default CANCEL_GRACE_MS. */
  cancelGraceMs?: number;
  /** Delay before the port closes after an exit report, so the report can leave first (ms). */
  closeDelayMs?: number;
}

interface Running {
  generation: number;
  transport: NativeTransport;
  port: HostPort;
  timer: NodeJS.Timeout | null;
  helloDone: boolean;
  /** Outstanding liveness ping: id and send time (performance.now). */
  ping: { id: number; sentAt: number } | null;
  ended: boolean;
  /** Requests the user cancelled whose cancelResult has not arrived yet. */
  userCancels: Set<number>;
  /** Grace timers of cancelled requests the engine reported running, by request id. */
  graceTimers: Map<number, NodeJS.Timeout>;
  /** The page's request ids answered last (oldest first), so a late cancelResult arms nothing. */
  answered: number[];
  answeredSet: Set<number>;
}

/** How many answered request ids the host remembers for the cancel watch. */
const ANSWERED_MEMORY = 256;

const isPayload = (v: unknown): v is ArrayBuffer | ArrayBufferView | null => v === null || v instanceof ArrayBuffer || ArrayBuffer.isView(v);

function toArrayBuffer(v: ArrayBuffer | ArrayBufferView): ArrayBuffer {
  if (v instanceof ArrayBuffer) return v;
  const copy = new Uint8Array(v.byteLength);
  copy.set(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
  return copy.buffer;
}

export class EngineHost {
  private generation = 0;
  private nextPingId = MAX_REQUEST_ID;
  private running: Running | null = null;
  private readonly opts: EngineHostOptions;
  private readonly pingIntervalMs: number;
  private readonly pingTimeoutMs: number;
  private readonly cancelGraceMs: number;

  constructor(opts: EngineHostOptions) {
    this.opts = opts;
    this.pingIntervalMs = opts.pingIntervalMs ?? PING_INTERVAL_MS;
    this.pingTimeoutMs = opts.pingTimeoutMs ?? PING_TIMEOUT_MS;
    this.cancelGraceMs = opts.cancelGraceMs ?? CANCEL_GRACE_MS;
  }

  /** Process id of the running engine, for tests and diagnostics. */
  get pid(): number | undefined {
    return this.running?.transport.pid;
  }

  get isRunning(): boolean {
    return this.running !== null;
  }

  /** Starts a fresh engine for the page; an engine that is still running is killed first. */
  async start(): Promise<StartEngineResult> {
    this.killCurrent("replaced by a new start");
    const generation = ++this.generation;
    const where = this.opts.locate();
    if (!where.ok) {
      this.opts.log?.(`engine ${generation} not started: ${where.message}`);
      return where.details ? { ok: false, message: where.message, details: where.details } : { ok: false, message: where.message };
    }
    const sandbox = where.sandbox;
    const transport = new NativeTransport({
      exe: where.exe,
      ...(sandbox?.kind === "on" ? { launcher: { exe: sandbox.launcher, args: sandbox.args } } : {}),
    });
    // The page's end of the channel exists only after the process spawned; a level reported before that is sent once it does.
    let page: { port: HostPort; running: Running } | null = null;
    const tellPage = (level: string) => {
      if (!page || page.running.ended) return;
      try {
        page.port.postMessage({ kind: "sandbox", level });
      } catch {
        // page already gone
      }
    };
    transport.onSandbox = (report) => {
      const line = `engine ${generation} runs in the sandbox at level ${report.level} (engine pid ${report.enginePid})`;
      this.opts.log?.(CONTAINED_LEVELS.has(report.level) ? line : `${line}; WARNING: weaker than an AppContainer, see its stderr for why`);
      tellPage(report.level);
    };
    try {
      await transport.start();
    } catch (e) {
      this.opts.log?.(`engine ${generation} could not be started: ${(e as Error).message}`);
      return { ok: false, message: (e as Error).message, details: `Engine program: ${where.exe}` };
    }
    // A newer start() may have run while this one waited for the process to spawn.
    if (generation !== this.generation) {
      transport.kill();
      return { ok: false, message: "A newer engine start replaced this one." };
    }
    const channel = this.opts.createChannel();
    const r: Running = {
      generation,
      transport,
      port: channel.host,
      timer: null,
      helloDone: false,
      ping: null,
      ended: false,
      userCancels: new Set(),
      graceTimers: new Map(),
      answered: [],
      answeredSet: new Set(),
    };
    this.running = r;

    transport.onMessage = (header, payload) => this.fromEngine(r, header, payload);
    transport.onExit = (info) => this.end(r, info);
    channel.host.onMessage((m) => this.fromUi(r, m));
    // The page went away (reload, window closed): the engine has nobody to serve.
    channel.host.onClose(() => this.end(r, null, "the page closed its end of the channel (reload or window closed)"));
    channel.host.start();
    channel.deliver(generation);
    page = { port: channel.host, running: r };
    if (transport.sandbox) tellPage(transport.sandbox.level);
    const how = sandbox === undefined ? "" : sandbox.kind === "on" ? ", through the sandbox launcher" : `, without sandbox: ${sandbox.reason}`;
    this.opts.log?.(`engine ${generation} started (pid ${transport.pid}, ${where.exe}${how})`);
    return { ok: true, generation };
  }

  /** Graceful stop for program exit: shutdown command, then a kill after timeoutMs. */
  async stop(timeoutMs = 1500): Promise<void> {
    const r = this.running;
    if (!r || r.ended) return;
    const exited = new Promise<void>((resolve) => {
      r.transport.onExit = () => resolve();
    });
    try {
      r.transport.send(JSON.stringify({ type: "shutdown", id: this.takePingId() }));
    } catch {
      // already gone
    }
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([exited, new Promise((resolve) => (timer = setTimeout(resolve, timeoutMs)))]);
    clearTimeout(timer);
    this.end(r, null, "program exit");
  }

  /** Kills the engine at once, without a report (program exit, window closed). */
  kill(): void {
    this.killCurrent("killed");
  }

  private takePingId(): number {
    const id = this.nextPingId--;
    if (this.nextPingId < HOST_ID_FLOOR) this.nextPingId = MAX_REQUEST_ID;
    return id;
  }

  private fromUi(r: Running, raw: unknown): void {
    if (r.ended) return;
    const m = raw as Partial<ToMain> | null;
    if (m && m.kind === "kill") {
      this.end(r, null, "the page asked for it");
      return;
    }
    if (m && m.kind === "watchCancel") {
      const target = (m as { target?: unknown }).target;
      if (typeof target === "number" && Number.isInteger(target) && target > 0 && target < HOST_ID_FLOOR) {
        // Already answered: there is nothing left to stop.
        if (!r.answeredSet.has(target)) r.userCancels.add(target);
      } else {
        this.opts.log?.(`engine ${r.generation}: ignored a cancel watch from the page without a valid request id`);
      }
      return;
    }
    if (!m || m.kind !== "msg" || typeof m.header !== "string" || !isPayload(m.payload ?? null)) {
      this.opts.log?.(`engine ${r.generation}: ignored a message from the page that is not a valid engine message`);
      return;
    }
    try {
      r.transport.send(m.header, m.payload ? toArrayBuffer(m.payload) : null);
    } catch (e) {
      this.end(r, { kind: "error", message: `Sending to the engine failed: ${(e as Error).message}`, diagnostics: r.transport.diagnostics });
    }
  }

  private fromEngine(r: Running, header: string, payload: ArrayBuffer | null): void {
    if (r.ended) return;
    // Headers are small JSON; only replyTo and type are needed here.
    let replyTo: number | null = null;
    let type = "";
    try {
      const h = JSON.parse(header) as { replyTo?: number | null; type?: string };
      replyTo = h.replyTo ?? null;
      type = h.type ?? "";
    } catch {
      // Forwarded as is; the page's client reports a header that is not JSON.
    }
    if (replyTo !== null && replyTo >= HOST_ID_FLOOR) {
      if (r.ping && replyTo === r.ping.id) r.ping = null;
      return;
    }
    if (replyTo !== null) {
      if (type === "cancelResult") {
        this.cancelAnswered(r, header);
      } else {
        // Every message with replyTo is the final answer to that request (the protocol has no interim messages).
        this.rememberAnswer(r, replyTo);
      }
    }
    if (type === "helloResult" && !r.helloDone) {
      r.helloDone = true;
      r.timer = setInterval(() => this.watchdog(r), this.pingIntervalMs);
    }
    // MessagePortMain can only transfer ports, so the payload is copied once into the page.
    r.port.postMessage({ kind: "msg", header, payload });
  }

  /** A request was answered: its grace ends, and a cancelResult that arrives later arms nothing. */
  private rememberAnswer(r: Running, id: number): void {
    const timer = r.graceTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      r.graceTimers.delete(id);
    }
    r.userCancels.delete(id);
    if (r.answeredSet.has(id)) return;
    r.answered.push(id);
    r.answeredSet.add(id);
    if (r.answered.length > ANSWERED_MEMORY) r.answeredSet.delete(r.answered.shift() as number);
  }

  /** The engine answered a cancel: when the user cancelled a request that is still running, its grace starts. */
  private cancelAnswered(r: Running, header: string): void {
    let target: unknown;
    let state: unknown;
    try {
      const h = JSON.parse(header) as { target?: unknown; state?: unknown };
      target = h.target;
      state = h.state;
    } catch {
      return;
    }
    if (typeof target !== "number" || !r.userCancels.has(target)) return;
    r.userCancels.delete(target);
    // "queued" and "notFound" end at once inside the engine; only a running request can be stuck.
    if (state !== "running" || r.answeredSet.has(target) || r.graceTimers.has(target)) return;
    const timer = setTimeout(() => {
      r.graceTimers.delete(target);
      this.end(r, {
        kind: "hang",
        message:
          `The engine did not stop request ${target} within ${this.cancelGraceMs / 1000} s after it was cancelled ` +
          `and was stopped. Its process id was ${r.transport.enginePid ?? "unknown"}.`,
        stuckRequest: target,
        diagnostics: r.transport.diagnostics,
      });
    }, this.cancelGraceMs);
    r.graceTimers.set(target, timer);
  }

  private watchdog(r: Running): void {
    if (r.ended) return;
    const t = performance.now();
    if (r.ping) {
      if (t - r.ping.sentAt > this.pingTimeoutMs) {
        this.end(r, {
          kind: "hang",
          message:
            `The engine did not answer a liveness check (ping ${r.ping.id}) within ${this.pingTimeoutMs / 1000} s ` +
            `and was stopped. Its process id was ${r.transport.enginePid ?? "unknown"}.`,
          diagnostics: r.transport.diagnostics,
        });
      }
      return;
    }
    const id = this.takePingId();
    r.ping = { id, sentAt: t };
    try {
      r.transport.send(JSON.stringify({ type: "ping", id }));
    } catch {
      // The exit event reports the cause.
    }
  }

  /** Ends a running engine once. info === null: deliberate stop, no report to the page; stopReason goes to the log. */
  private end(r: Running, info: ExitInfo | null, stopReason?: string): void {
    if (r.ended) return;
    r.ended = true;
    if (r.timer) clearInterval(r.timer);
    for (const timer of r.graceTimers.values()) clearTimeout(timer);
    r.graceTimers.clear();
    r.transport.onExit = null;
    r.transport.onMessage = null;
    r.transport.kill();
    if (this.running === r) this.running = null;
    if (info) {
      this.opts.log?.(`engine ${r.generation} ended: ${info.message}`);
      try {
        r.port.postMessage({ kind: "exit", info });
      } catch {
        // page already gone
      }
      // Give the exit report time to leave before the channel closes.
      setTimeout(() => r.port.close(), this.opts.closeDelayMs ?? 250).unref();
    } else {
      this.opts.log?.(`engine ${r.generation} stopped${stopReason ? ` (${stopReason})` : ""}`);
      r.port.close();
    }
  }

  private killCurrent(reason: string): void {
    const r = this.running;
    if (!r) return;
    this.opts.log?.(`engine ${r.generation}: ${reason}`);
    this.end(r, null, reason);
  }
}
