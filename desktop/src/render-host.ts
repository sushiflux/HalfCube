// The picture program of one window: starts it, watches it and ends it. It is a program of its own beside the engine, so whatever happens to it, the engine,
// the document and the window go on.
//
// - It is started when the page asks and ended when the page is done with it, closes its port or goes away.
// - The host says hello and pings; "ready" is the first thing the page hears. A program that does not answer a ping in time is ended.
// - A picture that is cancelled has RENDER_CANCEL_GRACE_MS to stop; then the program is ended.
// - Both directions go through the strict readers of the protocol: the page cannot send what is no scene, picture or cancel, and what the program says is
//   checked before the page sees it. A program that says something else is ended.
// - Whatever a foreign file made of the program, it cannot keep this process or the page busy: its messages have small limits, a picture has the size that was
//   asked for, and neither pictures nor messages come faster than an honest program sends them.
// - Nothing is started again by itself: the page does that with the next picture.
//
// No Electron imports: the channel to the page is injected (render-ipc.ts), as for the engine (engine-host.ts).
import { ENGINE_START_LIMIT_MS } from "../../app/src/engine/bridge.ts";
import type { ExitInfo } from "../../app/src/engine/transport.ts";
import type { FromRenderHost, RenderEndReason, StartRenderResult, ToRenderHost } from "../../app/src/render/bridge.ts";
import {
  MAX_RENDER_HEADER_BYTES,
  MAX_RENDER_ID,
  MAX_RENDER_PIXELS,
  RENDER_CANCEL_GRACE_MS,
  RENDER_PING_INTERVAL_MS,
  RENDER_PING_TIMEOUT_MS,
  RENDER_PREVIEW_INTERVAL_MS,
  RENDER_PROTOCOL_VERSION,
  readFromProgram,
  readToProgram,
  type FromProgram,
  type RenderSize,
  type ToProgram,
} from "../../app/src/render/generated/protocol.ts";
import { NativeTransport } from "./native-transport.ts";
import type { RenderLocation } from "./render-path.ts";
import type { StayAwake } from "./stay-awake.ts";

/** Main-process end of the channel to the page. */
export interface RenderHostPort {
  postMessage(message: FromRenderHost): void;
  onMessage(handler: (message: unknown) => void): void;
  onClose(handler: () => void): void;
  start(): void;
  close(): void;
}

export interface RenderHostOptions {
  /** Finds the program (render-path.ts); called at every start. */
  locate: () => RenderLocation;
  createChannel: () => { host: RenderHostPort; deliver(generation: number): void };
  /** An installed program takes no stand-in. */
  packaged: boolean;
  /** Says that another part of the program calculates already: then no picture is begun. */
  occupied?: () => boolean;
  /** Keeps the computer awake while a picture is being calculated. */
  awake?: StayAwake;
  log?: (line: string) => void;
  pingIntervalMs?: number;
  pingTimeoutMs?: number;
  cancelGraceMs?: number;
  startLimitMs?: number;
  /** Delay before the port closes after its last message, so that one can leave first (ms). */
  closeDelayMs?: number;
}

/** Exit code of a program that had no memory left where it could not answer any more (engine/src/render/shell.hpp). */
const EXIT_OUT_OF_MEMORY = 20;
/** The largest answer: 32 devices with their names or two texts of 2000 characters, each character at most 6 bytes in JSON; and one picture. */
const ANSWER_LIMITS = { headerBytes: 262_144, payloadBytes: MAX_RENDER_PIXELS * 4 };
/** An honest program sends a handful of messages a second; room for what piles up while this process is busy with something else. */
const MOST_ANSWERS_PER_SECOND = 1000;
/** How much of stderr goes into a report. */
const DIAGNOSTICS_CHARS = 4000;

interface Running {
  transport: NativeTransport;
  port: RenderHostPort;
  ended: boolean;
  ready: boolean;
  /** Ends a program that never gets ready. */
  startTimer: NodeJS.Timeout | null;
  pingTimer: NodeJS.Timeout | null;
  ping: { id: number; sentAt: number } | null;
  nextPing: number;
  /** Pictures that were asked for and are not done, with the size they get. */
  jobs: Map<number, RenderSize>;
  /** The last preview the page got (performance.now()). */
  preview: { job: number; at: number } | null;
  /** The messages of the program since the last full second. */
  answers: { since: number; count: number };
  /** Cancelled pictures that have not stopped yet. */
  stopping: Map<number, NodeJS.Timeout>;
}

export class RenderHost {
  private readonly opts: RenderHostOptions;
  private running: Running | null = null;
  private generation = 0;

  constructor(opts: RenderHostOptions) {
    this.opts = opts;
  }

  /** Process id of the program itself (tests). */
  get pid(): number | undefined {
    return this.running?.transport.enginePid;
  }

  /** Whether it calculates a picture right now. */
  get rendering(): boolean {
    return (this.running?.jobs.size ?? 0) > 0;
  }

  async start(): Promise<StartRenderResult> {
    this.kill();
    const generation = ++this.generation;
    const found = this.opts.locate();
    if (!found.ok) {
      this.log(`picture program not found: ${found.message}`);
      return { ok: false, reason: "missing", message: found.message, details: found.details };
    }
    const transport = new NativeTransport({ exe: found.exe, what: "render", limits: ANSWER_LIMITS, ...(found.launcher ? { launcher: found.launcher } : {}) });
    try {
      await transport.start();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.log(message);
      return { ok: false, reason: "failed", message, details: `${found.exe} (${found.source})` };
    }
    if (generation !== this.generation) {
      // Asked to start again, or to end, while this one was starting.
      transport.kill();
      return { ok: false, reason: "failed", message: "Another start took the place of this one." };
    }
    this.log(`picture program started: ${found.exe} (${found.source}), pid ${transport.pid ?? "?"}${found.launcher ? "" : ", without the sandbox"}`);
    const channel = this.opts.createChannel();
    const run: Running = { transport, port: channel.host, ended: false, ready: false, startTimer: null, pingTimer: null, ping: null, nextPing: 1, jobs: new Map(), preview: null, answers: { since: performance.now(), count: 0 }, stopping: new Map() };
    this.running = run;
    transport.onMessage = (header, payload) => this.fromProgram(run, header, payload);
    transport.onExit = (info) => this.exited(run, info);
    transport.onSandbox = ({ level }) => {
      this.log(`picture program: sandbox level ${level}`);
      this.post(run, { kind: "sandbox", level });
    };
    channel.host.onMessage((message) => this.fromPage(run, message));
    channel.host.onClose(() => this.stop(run));
    channel.host.start();
    run.startTimer = setTimeout(() => this.end(run, "hang", "The picture program did not get ready in time."), this.opts.startLimitMs ?? ENGINE_START_LIMIT_MS);
    this.send(run, { type: "hello", protocolVersion: RENDER_PROTOCOL_VERSION }, null);
    if (!run.ended) channel.deliver(generation);
    return { ok: true, generation };
  }

  /** Ends the program at once and says nothing to the page. */
  kill(): void {
    this.generation++;
    if (this.running) this.stop(this.running);
  }

  private log(line: string): void {
    this.opts.log?.(line);
  }

  private post(run: Running, message: FromRenderHost): void {
    if (!run.ended) run.port.postMessage(message);
  }

  private send(run: Running, message: ToProgram, payload: ArrayBuffer | null): void {
    try {
      run.transport.send(JSON.stringify(message), payload);
    } catch (error) {
      // It is going away; its exit reports why.
      this.log(`not sent to the picture program: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private fromPage(run: Running, value: unknown): void {
    if (run.ended) return;
    const message = value as Partial<ToRenderHost> | null;
    if (message?.kind === "close") return this.stop(run);
    const refuse = (why: string): void => this.end(run, "protocol", `The page sent a message the picture program does not take: ${why}`);
    if (message?.kind !== "msg" || typeof message.header !== "string" || message.header.length > MAX_RENDER_HEADER_BYTES) return refuse("not a message");
    const payload = message.payload ?? null;
    if (payload !== null && !(payload instanceof ArrayBuffer)) return refuse("a payload that is no buffer");
    let read: ToProgram;
    try {
      read = readToProgram(JSON.parse(message.header), payload?.byteLength ?? 0);
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error));
    }
    if (read.type === "hello" || read.type === "ping") return refuse(`"${read.type}" is the main process's own`);
    if (read.type === "render" && this.opts.occupied?.()) {
      return this.post(run, { kind: "msg", header: JSON.stringify({ type: "error", code: "busy", message: "Another picture is being calculated.", job: read.job }), payload: null });
    }
    this.send(run, read, payload);
    if (read.type === "render") {
      run.jobs.set(read.job, read.size);
      this.opts.awake?.set(run, true);
    }
    // A cancel can cross the finished picture on its way: then nothing has to stop any more.
    if (read.type === "cancel" && run.jobs.has(read.job) && !run.stopping.has(read.job)) {
      const grace = this.opts.cancelGraceMs ?? RENDER_CANCEL_GRACE_MS;
      run.stopping.set(read.job, setTimeout(() => this.end(run, "hang", `A cancelled picture did not stop within ${grace} ms.`), grace));
    }
  }

  private fromProgram(run: Running, header: string, payload: ArrayBuffer | null): void {
    if (run.ended) return;
    const now = performance.now();
    if (now - run.answers.since > 1000) run.answers = { since: now, count: 0 };
    if (++run.answers.count > MOST_ANSWERS_PER_SECOND) return this.end(run, "protocol", `The picture program sent more than ${MOST_ANSWERS_PER_SECOND} messages in a second.`);
    let read: FromProgram;
    try {
      read = readFromProgram(JSON.parse(header), payload?.byteLength ?? 0);
    } catch (error) {
      return this.end(run, "protocol", `The picture program sent something it must not send: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (read.type === "pong") {
      if (run.ping?.id === read.id) run.ping = null;
      return;
    }
    if (read.type === "ready") {
      if (read.program === "stand-in" && this.opts.packaged) return this.end(run, "protocol", "The picture program of the installation is the stand-in for tests.");
      if (read.protocolVersion !== RENDER_PROTOCOL_VERSION) return this.end(run, "protocol", `The picture program speaks version ${read.protocolVersion} of the protocol, not ${RENDER_PROTOCOL_VERSION}.`);
      if (run.ready) return this.end(run, "protocol", "The picture program got ready twice.");
      run.ready = true;
      if (run.startTimer) clearTimeout(run.startTimer);
      run.pingTimer = setInterval(() => this.watch(run), this.opts.pingIntervalMs ?? RENDER_PING_INTERVAL_MS);
    } else if (!run.ready) {
      return this.end(run, "protocol", `The picture program sent "${read.type}" before it was ready.`);
    }
    if ((read.type === "preview" || read.type === "result" || read.type === "cancelled") && read.pixels) {
      const asked = run.jobs.get(read.job);
      // Nobody waits for it any more.
      if (!asked) return;
      const bytes = asked.width * asked.height * 4;
      if (read.size?.width !== asked.width || read.size.height !== asked.height || read.pixels.byteLength !== bytes || payload?.byteLength !== bytes)
        return this.end(run, "protocol", `The picture program sent a picture that is not ${asked.width} x ${asked.height} pixels as asked for.`);
    }
    if (read.type === "preview") {
      if (run.preview?.job === read.job && now - run.preview.at < RENDER_PREVIEW_INTERVAL_MS / 2) return;
      run.preview = { job: read.job, at: now };
    } else if (read.type === "result" || read.type === "cancelled" || (read.type === "error" && read.job !== undefined)) {
      const timer = run.stopping.get(read.job!);
      if (timer) clearTimeout(timer);
      run.stopping.delete(read.job!);
      run.jobs.delete(read.job!);
    } else if (read.type === "error" && read.scene === undefined) {
      // A message it could not take, so it cannot say which: the page gives up its picture then.
      run.jobs.clear();
    }
    if (run.jobs.size === 0) this.opts.awake?.set(run, false);
    // What the reader made of it and nothing else.
    this.post(run, { kind: "msg", header: JSON.stringify(read), payload });
  }

  private watch(run: Running): void {
    if (run.ended) return;
    const now = performance.now();
    if (run.ping) {
      const waited = now - run.ping.sentAt;
      if (waited > (this.opts.pingTimeoutMs ?? RENDER_PING_TIMEOUT_MS)) this.end(run, "hang", `The picture program has not answered for ${Math.round(waited)} ms.`);
      return;
    }
    const id = run.nextPing;
    run.nextPing = id >= MAX_RENDER_ID ? 1 : id + 1;
    run.ping = { id, sentAt: now };
    this.send(run, { type: "ping", id }, null);
  }

  private exited(run: Running, info: ExitInfo): void {
    // A stream that cannot be read is no crash of the program but nothing it may do either.
    if (info.kind === "error") return this.end(run, "protocol", info.message);
    this.end(run, info.code === EXIT_OUT_OF_MEMORY ? "memory" : "crashed", info.message);
  }

  /** Ends the program for a reason the page is told. */
  private end(run: Running, reason: RenderEndReason, message: string): void {
    if (run.ended) return;
    this.log(`picture program ended (${reason}): ${message}`);
    const diagnostics = run.transport.diagnostics.slice(-DIAGNOSTICS_CHARS);
    this.post(run, { kind: "end", end: { reason, message, ...(diagnostics ? { diagnostics } : {}) } });
    this.finish(run);
    setTimeout(() => run.port.close(), this.opts.closeDelayMs ?? 100);
  }

  private stop(run: Running): void {
    if (run.ended) return;
    this.finish(run);
    run.port.close();
  }

  private finish(run: Running): void {
    run.ended = true;
    if (run.startTimer) clearTimeout(run.startTimer);
    if (run.pingTimer) clearInterval(run.pingTimer);
    for (const timer of run.stopping.values()) clearTimeout(timer);
    run.stopping.clear();
    run.jobs.clear();
    this.opts.awake?.set(run, false);
    run.transport.kill();
    if (this.running === run) this.running = null;
  }
}
