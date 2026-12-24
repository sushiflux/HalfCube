// Engine host of the Electron main process: starts the native engine as a child process for one window, forwards its
// frames to the page over a MessagePort and supervises it (exit detection and a liveness watchdog).
//
// Supervision: after the page's hello has been answered, the host pings the engine every PING_INTERVAL_MS and expects
// the pong within PING_TIMEOUT_MS. The native engine answers pings while it computes (reader thread, capability
// pingWhileBusy), so a long rebuild does not trip the watchdog; a frozen engine does. The host's ping ids count down
// from MAX_REQUEST_ID, the page's count up from 1 (ids.ts), and pongs for the host's ids are consumed here and never
// reach the page.
//
// Start: from the spawn to the answered handshake the engine has ENGINE_START_LIMIT_MS (bridge.ts says why it is that long). The pings begin only after
// it, so this limit is what ends an engine that never gets that far; its report says how far it came.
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
// Saved steps: before the first rebuild of a document the page names it ({ kind: "loadSteps" }), and the host gives the engine what an
// earlier run computed for it (steps/steps-store.ts), ahead of everything the page sends after that. When the page finds a moment without work
// ({ kind: "saveSteps" }), the host asks the engine for its steps and keeps them. The page never sees these bytes. A file counts as good only
// when the engine has answered the request after it: one the engine refuses or ends on is deleted, so it cannot stop the engine twice.
//
// Large answers: the answer to a rebuild names every face and edge of the model and may have a header of MAX_HEADER_BYTES. The host does not parse such a
// header, it reads the type and the request from its first characters: parsing would hold up this process, and with it every window, for as long as the text
// likes. What the host has to read in full is small, so anything else that is large ends the engine.
//
// This file has no Electron imports: the channel to the page is injected (engine-ipc.ts supplies the Electron one,
// the tests a Node one).
import { CONTAINED_SANDBOX_LEVELS, ENGINE_START_LIMIT_MS, type FromMain, type StartEngineResult, type ToMain } from "../../app/src/engine/bridge.ts";
import { FrameTooLargeError } from "../../app/src/engine/frame.ts";
import { CANCEL_GRACE_MS, MAX_REQUEST_ID, PING_INTERVAL_MS, PING_TIMEOUT_MS, type ErrorMessage } from "../../app/src/engine/generated/protocol.ts";
import { HOST_ID_FLOOR } from "../../app/src/engine/ids.ts";
import type { ExitInfo } from "../../app/src/engine/transport.ts";
import type { EngineSandbox } from "./engine-path.ts";
import { NativeTransport } from "./native-transport.ts";
import type { LoadedSteps, StepsStore } from "./steps/steps-store.ts";

/** A longer header is not parsed here. The answers the host reads itself have a few hundred characters. */
const MAX_READ_CHARS = 1_048_576;
/** How the engine begins every answer (messageJson in engine/src/generated/protocol.hpp). */
const ANSWER_START = /^\{"type":"([A-Za-z.]{1,64})","replyTo":(\d{1,16})[,}]/;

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
  /** Where the computed steps of documents are kept; without it nothing is loaded or saved. */
  steps?: Pick<StepsStore, "load" | "save">;
  /** Pause before the engine is asked again for steps it was too busy to give (default 3 s). */
  saveAgainMs?: number;
  log?: (line: string) => void;
  pingIntervalMs?: number;
  pingTimeoutMs?: number;
  /** Time a request cancelled by the user has to answer after the engine reported it running (ms). Default CANCEL_GRACE_MS. */
  cancelGraceMs?: number;
  /** Time from the spawn to the answered handshake (ms). Default ENGINE_START_LIMIT_MS. */
  startLimitMs?: number;
  /** Tests: the first messages of the page reach the engine only after this time, as with an engine that Windows still checks (ms). */
  slowStartMs?: number;
  /** Delay before the port closes after an exit report, so the report can leave first (ms). */
  closeDelayMs?: number;
}

/** The document the steps belong to, as the page names it. */
interface StepsOf {
  document: string;
  accuracy: string;
}

interface Running {
  generation: number;
  exe: string;
  /** Messages of the page that wait until the saved steps in front of them are with the engine; null: nothing waits. */
  held: Partial<ToMain>[] | null;
  /** The host's own requests for steps, by id: what the engine is reading, and what it is asked for (stale: for a document that is not the last one any more). */
  loading: Map<number, LoadedSteps>;
  saving: { id: number; of: StepsOf; stale: boolean } | null;
  /** The engine had something better to do than saving: asked again later. */
  saveAgain: NodeJS.Timeout | null;
  /** Steps the engine took; their file is put back after its next answer. */
  loaded: LoadedSteps | null;
  transport: NativeTransport;
  port: HostPort;
  timer: NodeJS.Timeout | null;
  /** Ends an engine that does not answer the handshake. */
  startTimer: NodeJS.Timeout | null;
  helloDone: boolean;
  /** Writes to the log how long the start took. */
  answeredHello?: () => void;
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

/** Ids and levels are short words; anything else is no message of our page. */
const isWord = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;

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
  private readonly startLimitMs: number;

  constructor(opts: EngineHostOptions) {
    this.opts = opts;
    this.pingIntervalMs = opts.pingIntervalMs ?? PING_INTERVAL_MS;
    this.pingTimeoutMs = opts.pingTimeoutMs ?? PING_TIMEOUT_MS;
    this.cancelGraceMs = opts.cancelGraceMs ?? CANCEL_GRACE_MS;
    this.startLimitMs = opts.startLimitMs ?? ENGINE_START_LIMIT_MS;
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
    const begin = performance.now();
    const since = () => Math.round(performance.now() - begin);
    let levelAfter: number | null = null;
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
      levelAfter ??= since();
      const line = `engine ${generation} runs in the sandbox at level ${report.level} (engine pid ${report.enginePid}) after ${since()} ms`;
      this.opts.log?.(CONTAINED_LEVELS.has(report.level) ? line : `${line}; WARNING: weaker than an AppContainer, see its stderr for why`);
      tellPage(report.level);
    };
    try {
      await transport.start();
    } catch (e) {
      this.opts.log?.(`engine ${generation} could not be started: ${(e as Error).message}`);
      return { ok: false, message: (e as Error).message, details: `Engine program: ${where.exe}` };
    }
    const spawnedAfter = since();
    // A newer start() may have run while this one waited for the process to spawn.
    if (generation !== this.generation) {
      transport.kill();
      return { ok: false, message: "A newer engine start replaced this one." };
    }
    const channel = this.opts.createChannel();
    const r: Running = {
      generation,
      exe: where.exe,
      held: null,
      loading: new Map(),
      saving: null,
      saveAgain: null,
      loaded: null,
      transport,
      port: channel.host,
      timer: null,
      startTimer: null,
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
    r.startTimer = setTimeout(() => {
      const reached =
        sandbox?.kind !== "on"
          ? "The engine process runs, but it said nothing"
          : levelAfter === null
            ? "Its sandbox program was still waiting for Windows to load the engine"
            : `Its sandbox program had started it after ${(levelAfter / 1000).toFixed(1)} s, but the engine itself said nothing`;
      this.end(r, {
        kind: "hang",
        message: `The engine did not answer the handshake within ${this.startLimitMs / 1000} s of its start and was stopped. ${reached}. Its process id was ${transport.enginePid ?? "unknown"}.`,
        diagnostics: transport.diagnostics,
      });
    }, this.startLimitMs);
    r.answeredHello = () => this.opts.log?.(`engine ${generation} answered the handshake after ${since()} ms`);
    if (this.opts.slowStartMs) this.holdFor(r, this.opts.slowStartMs);
    channel.host.start();
    channel.deliver(generation);
    page = { port: channel.host, running: r };
    if (transport.sandbox) tellPage(transport.sandbox.level);
    const how = sandbox === undefined ? "" : sandbox.kind === "on" ? ", through the sandbox launcher" : `, without sandbox: ${sandbox.reason}`;
    this.opts.log?.(`engine ${generation} started in ${spawnedAfter} ms (pid ${transport.pid}, ${where.exe}${how})`);
    return { ok: true, generation };
  }

  /** Keeps what the page sends back for a while (slowStartMs). */
  private holdFor(r: Running, ms: number): void {
    r.held = [];
    setTimeout(() => {
      const held = r.held ?? [];
      r.held = null;
      for (const message of held) this.fromUi(r, message);
    }, ms).unref();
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
    if (m && (m.kind === "loadSteps" || m.kind === "saveSteps")) {
      const { document, accuracy } = m as { document?: unknown; accuracy?: unknown };
      if (!isWord(document) || !isWord(accuracy)) {
        this.opts.log?.(`engine ${r.generation}: ignored a request for saved steps without a document`);
        return;
      }
      if (r.held) r.held.push(m);
      else if (m.kind === "loadSteps") void this.loadSteps(r, { document, accuracy });
      else this.saveSteps(r, { document, accuracy });
      return;
    }
    // Everything else keeps its place behind the steps that are on their way.
    if (r.held && m) {
      r.held.push(m);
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
      if (e instanceof FrameTooLargeError) {
        // Nothing was written and the engine goes on; only this request fails. The page checks the size itself, so this is the second line.
        this.refuseRequest(r, m.header, e);
        return;
      }
      this.end(r, { kind: "error", message: `Sending to the engine failed: ${(e as Error).message}`, diagnostics: r.transport.diagnostics });
    }
  }

  /** Gives the engine the saved steps of a document; what the page sends meanwhile follows behind them. */
  private async loadSteps(r: Running, of: StepsOf): Promise<void> {
    if (!this.opts.steps) return;
    this.stopSaving(r);
    if (r.saving) r.saving.stale = true;
    r.held = [];
    const steps = await this.opts.steps.load(of.document, of.accuracy, r.exe);
    const held = r.held;
    r.held = null;
    if (r.ended) {
      await steps?.done(true);
      return;
    }
    if (steps) {
      const id = this.takePingId();
      try {
        r.transport.send(JSON.stringify({ type: "model.loadSteps", id, file: { offset: 0, byteLength: steps.bytes.byteLength } }), steps.bytes);
        r.loading.set(id, steps);
      } catch (e) {
        this.opts.log?.(`engine ${r.generation}: saved steps were not sent: ${(e as Error).message}`);
        void steps.done(true);
      }
    }
    for (const message of held) this.fromUi(r, message);
  }

  private saveSteps(r: Running, of: StepsOf): void {
    if (!this.opts.steps || r.saving) return;
    this.stopSaving(r);
    const id = this.takePingId();
    try {
      r.transport.send(JSON.stringify({ type: "model.saveSteps", id }));
      r.saving = { id, of, stale: false };
    } catch {
      // The exit event reports the cause.
    }
  }

  /** An answer to a request of the host's own that is no ping. */
  private stepsAnswered(r: Running, replyTo: number, header: string, payload: ArrayBuffer | null): void {
    const h = JSON.parse(header) as { type?: string; message?: string; code?: string; steps?: number; timeMs?: number };
    const steps = r.loading.get(replyTo);
    if (steps) {
      r.loading.delete(replyTo);
      if (h.type === "loadStepsResult") {
        this.settleSteps(r, true);
        r.loaded = steps;
        this.opts.log?.(`engine ${r.generation}: ${h.steps ?? 0} saved steps loaded in ${Math.round(h.timeMs ?? 0)} ms`);
      } else {
        this.opts.log?.(`engine ${r.generation}: saved steps were refused: ${h.message ?? "no reason"}`);
        void steps.done(false);
      }
    } else if (r.saving?.id === replyTo) {
      const { of, stale } = r.saving;
      r.saving = null;
      if (h.code === "cancelled") {
        // The engine now holds another document's steps: those must not be kept under this one's name.
        if (!stale) r.saveAgain = setTimeout(() => this.saveSteps(r, of), this.opts.saveAgainMs ?? 3_000);
        return;
      }
      if (h.type === "saveStepsResult") this.opts.log?.(`engine ${r.generation}: ${h.steps ?? 0} steps saved (${payload?.byteLength ?? 0} bytes)`);
      if (h.type === "saveStepsResult" && payload && (h.steps ?? 0) > 0) void this.opts.steps?.save(of.document, of.accuracy, r.exe, payload);
      else if (h.code !== undefined) this.opts.log?.(`engine ${r.generation}: no steps to save: ${h.message ?? h.code}`);
    }
  }

  private stopSaving(r: Running): void {
    if (r.saveAgain) clearTimeout(r.saveAgain);
    r.saveAgain = null;
  }

  /** The file of the steps the engine works with: put back (good) or deleted. */
  private settleSteps(r: Running, good: boolean): void {
    const { loaded } = r;
    r.loaded = null;
    void loaded?.done(good);
  }

  /** Answers a request of the page that was too large to be sent, in the form the engine answers with. */
  private refuseRequest(r: Running, header: string, error: FrameTooLargeError): void {
    let id: number | null = null;
    let command: string | undefined;
    try {
      const h = JSON.parse(header) as { id?: unknown; type?: unknown };
      if (typeof h.id === "number") id = h.id;
      if (typeof h.type === "string") command = h.type;
    } catch {
      // Without an id the page can only log it.
    }
    this.opts.log?.(`engine ${r.generation}: a request of the page was not sent: ${error.message}`);
    const answer: ErrorMessage = { type: "error", replyTo: id, code: "bad_message", message: `The command was not sent. ${error.message}`, ...(command === undefined ? {} : { command }) };
    r.port.postMessage({ kind: "msg", header: JSON.stringify(answer), payload: null });
  }

  private fromEngine(r: Running, header: string, payload: ArrayBuffer | null): void {
    if (r.ended) return;
    // Only replyTo and type are needed here.
    let replyTo: number | null = null;
    let type = "";
    if (header.length > MAX_READ_CHARS) {
      const start = ANSWER_START.exec(header.slice(0, 128));
      type = start?.[1] ?? "";
      replyTo = start ? Number(start[2]) : null;
      if (replyTo === null || replyTo >= HOST_ID_FLOOR || type === "cancelResult") {
        this.end(r, {
          kind: "error",
          message: `The engine sent a message with ${header.length} characters of text ${start ? `("${type}")` : "that does not begin like an answer"}; only the answer to a request of the page may be that long.`,
          diagnostics: r.transport.diagnostics,
        });
        return;
      }
    } else {
      try {
        const h = JSON.parse(header) as { replyTo?: number | null; type?: string };
        replyTo = h.replyTo ?? null;
        type = h.type ?? "";
      } catch {
        // Forwarded as is; the page's client reports a header that is not JSON.
      }
    }
    if (replyTo !== null && replyTo >= HOST_ID_FLOOR) {
      if (r.ping && replyTo === r.ping.id) r.ping = null;
      else if (type !== "progress") this.stepsAnswered(r, replyTo, header, payload);
      return;
    }
    if (r.loaded && type === "modelResult") this.settleSteps(r, true);
    if (replyTo !== null) {
      if (type === "cancelResult") {
        this.cancelAnswered(r, header);
      } else if (type !== "progress") {
        // Every other message with replyTo is the final answer to that request. A progress message is not: the request still runs, so a
        // cancel of it has to be watched as before.
        this.rememberAnswer(r, replyTo);
      }
    }
    if (type === "helloResult" && !r.helloDone) {
      r.helloDone = true;
      if (r.startTimer) clearTimeout(r.startTimer);
      r.startTimer = null;
      r.answeredHello?.();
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
    if (r.startTimer) clearTimeout(r.startTimer);
    for (const timer of r.graceTimers.values()) clearTimeout(timer);
    r.graceTimers.clear();
    this.stopSaving(r);
    r.transport.onExit = null;
    r.transport.onMessage = null;
    r.transport.kill();
    // An engine that ended by itself while it read saved steps or worked with them for the first time: they do not come back.
    for (const steps of r.loading.values()) void steps.done(info === null);
    r.loading.clear();
    this.settleSteps(r, info === null);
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
