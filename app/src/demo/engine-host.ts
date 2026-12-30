// The demo's counterpart of the desktop main process for the engine (desktop/src/engine-host.ts): it starts the engine worker, passes the messages between
// it and the page's MessagePort (engine/bridge.ts) and watches it. So everything above the port (client, session, restart, error texts) is the program's own.
//
// The engine runs on one thread and reads nothing while it computes. So the requests wait here and reach it one by one, and the host does what the
// native engine does beside its work: it answers a ping, and takes a cancelled request out of the queue. The one that runs cannot be told to stop. Two
// rules replace that: a request the user cancelled has CANCEL_GRACE_MS to end, and an engine that says nothing at all about its work (no answer, no
// progress) for SILENCE_MS counts as hung. In both cases the worker is ended and the page starts a new one, which takes no second download.
import type { FromMain, StartEngineResult, ToMain } from "../engine/bridge.ts";
import { EngineStalledError } from "../engine/errors.ts";
import { CANCEL_GRACE_MS, type CancelResult, type ErrorMessage, type Pong } from "../engine/generated/protocol.ts";
import type { ExitInfo } from "../engine/transport.ts";
import type { FromWorker, ToWorker } from "./worker-protocol.ts";

/** How long the engine may work without a sign of life. */
export const SILENCE_MS = 180_000;
const READY_MS = 60_000;
/** How much of the engine's own output a problem report carries. */
const LOG_CHARS = 8_000;

/** What the host needs of a worker; a Node worker thread fits too (tests). */
export interface WorkerPort {
  postMessage(message: ToWorker, transfer?: Transferable[]): void;
  onmessage: ((message: FromWorker) => void) | null;
  onerror: ((error: Error) => void) | null;
  terminate(): void;
}

export interface EngineHostOptions {
  /** The address of halfcube-engine.mjs. */
  moduleUrl: string;
  /** Downloads and compiles the engine (once; a failed try is made again). null: the script loads its .wasm file itself. */
  loadModule: () => Promise<WebAssembly.Module | null>;
  createWorker: () => WorkerPort;
  /** Gives the page its end of the channel. */
  deliver: (generation: number, port: MessagePort) => void;
  cancelGraceMs?: number;
  silenceMs?: number;
  readyMs?: number;
}

interface Log {
  text: string;
}

/** A request of the page; the engine answers each with exactly one final message. */
interface Request {
  id: number;
  type: string;
  header: string;
  payload: ArrayBuffer | null;
}

interface Running {
  worker: WorkerPort;
  port: MessagePort;
  /** The request the engine works on, and those that wait for it. */
  current: Request | null;
  queue: Request[];
  /** Runs since the user cancelled the current request. */
  grace: ReturnType<typeof setTimeout> | null;
  silence: ReturnType<typeof setTimeout> | null;
  log: Log;
}

const textOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function keep(log: Log, line: string): void {
  log.text = `${log.text}${line}\n`.slice(-LOG_CHARS);
}

export class BrowserEngineHost {
  private generation = 0;
  private running: Running | null = null;
  private readonly opts: EngineHostOptions;

  constructor(opts: EngineHostOptions) {
    this.opts = opts;
  }

  /** Starts a fresh engine for the page; one that is still running is ended first. */
  async start(): Promise<StartEngineResult> {
    const generation = ++this.generation;
    if (this.running) this.end(this.running, null);
    const details = `Engine: ${this.opts.moduleUrl}`;
    const replaced = { ok: false, message: "A newer engine start replaced this one." } as const;
    let module: WebAssembly.Module | null;
    try {
      module = await this.opts.loadModule();
    } catch (e) {
      return { ok: false, message: textOf(e), details, ...(e instanceof EngineStalledError ? { stalled: e.stage } : {}) };
    }
    if (generation !== this.generation) return replaced;
    const worker = this.opts.createWorker();
    const log: Log = { text: "" };
    try {
      await this.ready(worker, module, log);
    } catch (e) {
      worker.terminate();
      return { ok: false, message: textOf(e), details: log.text === "" ? details : `${details}\n${log.text}` };
    }
    if (generation !== this.generation) {
      worker.terminate();
      return replaced;
    }
    const channel = new MessageChannel();
    const r: Running = { worker, port: channel.port1, current: null, queue: [], grace: null, silence: null, log };
    this.running = r;
    worker.onmessage = (message) => this.fromWorker(r, message);
    worker.onerror = (error) => this.end(r, { kind: "error", message: `The engine worker failed: ${error.message}` });
    channel.port1.onmessage = (event: MessageEvent<ToMain>) => this.fromPage(r, event.data);
    this.opts.deliver(generation, channel.port2);
    return { ok: true, generation };
  }

  private ready(worker: WorkerPort, module: WebAssembly.Module | null, log: Log): Promise<void> {
    const limit = this.opts.readyMs ?? READY_MS;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`The engine did not become ready within ${limit / 1000} s.`)), limit);
      const fail = (message: string) => {
        clearTimeout(timer);
        reject(new Error(message));
      };
      worker.onmessage = (message) => {
        if (message.kind === "log") {
          keep(log, message.text);
        } else if (message.kind === "fatal") {
          fail(message.message);
        } else if (message.kind === "ready") {
          clearTimeout(timer);
          resolve();
        }
      };
      worker.onerror = (error) => fail(`The engine worker could not be started: ${error.message}`);
      worker.postMessage({ kind: "init", moduleUrl: this.opts.moduleUrl, module });
    });
  }

  private fromPage(r: Running, message: ToMain): void {
    if (this.running !== r) return;
    if (message.kind === "kill") this.end(r, null);
    else if (message.kind === "watchCancel") this.watchCancel(r, message.target);
    else if (message.kind === "msg") this.command(r, message.header, message.payload);
    // loadSteps and saveSteps: the demo keeps nothing of what it computed.
  }

  private command(r: Running, header: string, payload: ArrayBuffer | null): void {
    const { id, type, target } = JSON.parse(header) as { id: number; type: string; target?: number };
    if (type === "ping") {
      this.answer(r, { type: "pong", replyTo: id, busyWith: r.current?.id ?? null, queued: r.queue.length } satisfies Pong);
    } else if (type === "cancel" && target !== undefined) {
      this.cancel(r, id, target);
    } else {
      r.queue.push({ id, type, header, payload });
      this.next(r);
    }
  }

  private cancel(r: Running, id: number, target: number): void {
    const at = r.queue.findIndex((q) => q.id === target);
    const state = at >= 0 ? "queued" : r.current?.id === target ? "running" : "notFound";
    this.answer(r, { type: "cancelResult", replyTo: id, target, state } satisfies CancelResult);
    const [waiting] = at >= 0 ? r.queue.splice(at, 1) : [];
    if (!waiting) return;
    const message = `Command "${waiting.type}" (id ${target}) was cancelled before it started.`;
    this.answer(r, { type: "error", replyTo: target, code: "cancelled", message, command: waiting.type } satisfies ErrorMessage);
  }

  private answer(r: Running, message: CancelResult | ErrorMessage | Pong): void {
    r.port.postMessage({ kind: "msg", header: JSON.stringify(message), payload: null } satisfies FromMain);
  }

  /** Gives the engine its next request when it is free. */
  private next(r: Running): void {
    if (r.current) return;
    r.current = r.queue.shift() ?? null;
    this.listen(r);
    if (r.current) r.worker.postMessage({ kind: "msg", header: r.current.header, payload: r.current.payload }, r.current.payload ? [r.current.payload] : []);
  }

  /** The user cancelled this request. One that waits is taken out of the queue by the cancel that follows; the one that runs gets the grace time. */
  private watchCancel(r: Running, target: number): void {
    if (r.current?.id !== target || r.grace !== null) return;
    const grace = this.opts.cancelGraceMs ?? CANCEL_GRACE_MS;
    const message = `Request ${target} was cancelled and did not end within ${grace} ms. The engine worker was ended.`;
    r.grace = setTimeout(() => this.end(r, { kind: "hang", message, stuckRequest: target }), grace);
  }

  private fromWorker(r: Running, message: FromWorker): void {
    if (this.running !== r) return;
    if (message.kind === "fatal") {
      this.end(r, { kind: "error", message: message.message });
    } else if (message.kind === "log") {
      keep(r.log, message.text);
    } else if (message.kind === "msg") {
      const { replyTo, type } = JSON.parse(message.header) as { replyTo?: number | null; type?: string };
      r.port.postMessage(message satisfies FromMain, message.payload ? [message.payload] : []);
      if (type === "progress" || replyTo !== r.current?.id) {
        this.listen(r);
        return;
      }
      if (r.grace !== null) clearTimeout(r.grace);
      r.grace = null;
      r.current = null;
      this.next(r);
    }
  }

  /** Starts the wait for the next sign of life, or ends it when the engine has nothing to do. */
  private listen(r: Running): void {
    if (r.silence !== null) clearTimeout(r.silence);
    r.silence = null;
    if (!r.current) return;
    const limit = this.opts.silenceMs ?? SILENCE_MS;
    const message = `The engine gave no sign of life for ${limit / 1000} s. The engine worker was ended.`;
    r.silence = setTimeout(() => this.end(r, { kind: "hang", message }), limit);
  }

  /** Ends the engine; `info` is what the page is told (nothing when it asked for it). */
  private end(r: Running, info: ExitInfo | null): void {
    if (this.running !== r) return;
    this.running = null;
    r.worker.terminate();
    if (r.silence !== null) clearTimeout(r.silence);
    if (r.grace !== null) clearTimeout(r.grace);
    if (info) {
      const exit: FromMain = { kind: "exit", info: r.log.text === "" ? info : { ...info, diagnostics: r.log.text } };
      r.port.postMessage(exit);
    }
    // What was posted before close() still arrives.
    r.port.close();
  }
}
