// Engine client: the only part of the UI that talks to the engine. Request/reply correlation, cancel,
// interim (progress) messages, dropping of superseded answers, per-command time limits (hang watchdog) and the
// bookkeeping of one engine connection. Starting after a crash is the caller's decision (see session.ts), the client
// only guarantees that every open request ends with an answer or a clear error when the engine goes away.
//
// Hanging work: when the engine ends or hangs, the client names the request it was working on (the
// "culprit": the request the main process reports as stuck after a cancel, the request whose time limit expired, or the
// oldest open request of the serial lane) and counts a strike for its content in the hang guard (hang-guard.ts; none when the
// user had cancelled it, that cause is only noted). Work that stopped the engine twice is refused from then on without being
// sent, so a document that never finishes cannot restart the engine in a loop. Requests sent with a busy context feed the "still computing" notice (getBusy,
// cancelBusy); a cancel by the user is also announced to the main process, which restarts the engine when the request
// does not stop within CANCEL_GRACE_MS.
//
// Long work: a time limit never bounds how long a command may take in all, only how long the engine may go without finishing a piece of it.
// A command that works through many pieces (the steps of a rebuild, the bodies of an export) says before each one how far it is (message
// progress); every such message starts the limit over, and the last one is part of the busy state and of the report of a hang.
import {
  CLIENT_MAX_ID,
} from "./ids.ts";
import {
  DOCUMENT_FORMAT,
  IMMEDIATE_COMMAND_TYPES,
  PING_TIMEOUT_MS,
  PROTOCOL_ID,
  PROTOCOL_VERSION,
  REPLY_TYPES,
  type Command,
  type CommandReplies,
  type CommandType,
  type EngineMessage,
  type HelloResult,
  type Progress,
} from "./generated/protocol.ts";
import {
  EngineCommandError,
  EngineCrashedError,
  EngineNotRunningError,
  EngineRefusedError,
  EngineRequestTooLargeError,
  EngineSupersededError,
  EngineUserCancelledError,
} from "./errors.ts";
import { parseCrashNote } from "./crash-note.ts";
import { jsonText } from "../document/text.ts";
import { checkFrameSize, FrameTooLargeError } from "./frame.ts";
import { fingerprint, HangGuard } from "./hang-guard.ts";
import type { EngineCulprit, EngineTransport, ExitInfo, TransportKind } from "./transport.ts";
import { CommandWatchdog, realClock, type ExpiredCommand, type WatchdogClock, type WatchdogLane } from "./watchdog.ts";
import { branding } from "../branding.ts";
import { ENGINE_START_LIMIT_MS } from "./bridge.ts";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A command as the caller writes it: everything except the request id, which the client assigns. */
export type CommandInput = DistributiveOmit<Command, "id">;

/** Message type of the successful answer of each command (null: the command never answers on success). */
export const REPLY_TYPE = REPLY_TYPES;

export interface Reply<T extends CommandType = CommandType> {
  message: CommandReplies[T];
  payload: ArrayBuffer | null;
}

export interface RequestHandle<T extends CommandType = CommandType> {
  /** The request id; pass it to cancel(). */
  id: number;
  /**
   * Resolves with the answer. Rejects with EngineCommandError (the engine answered with an error, also
   * cancelled), EngineCrashedError (the engine ended, hung or was restarted), EngineSupersededError (a newer request
   * with the same key replaced this one), EngineUserCancelledError (the user cancelled it), EngineRefusedError (the same
   * work stopped the engine twice before, nothing was sent) or EngineNotRunningError.
   */
  reply: Promise<Reply<T>>;
}

export type ProgressHandler = (message: EngineMessage, payload: ArrayBuffer | null) => void;

/** What a request computes, for the "still computing" notice. */
export interface BusyContext {
  /**
   * model: a change of the model; open: a document that was just opened; restored: a state of the model that was brought back after a
   * cancel (cancelling it leaves it as it is); sketch: solving a sketch; other: anything else.
   */
  kind: "model" | "open" | "restored" | "sketch" | "other";
  /** File name (open) or sketch name (sketch), when known. */
  name?: string;
}

/** How far the engine is with a request: the pieces that are finished and how many there are (message progress). */
export type EngineProgress = Pick<Progress, "phase" | "done" | "total">;

/** The engine works on a request the user may cancel (EngineClient.getBusy). */
export interface BusyState {
  /** The request the notice is about. */
  id: number;
  /** The request the engine works on now: the same, or an abandoned one it still finishes first. */
  runningId: number;
  context: BusyContext;
  /** When the engine started on runningId (clock of the client, ms). */
  since: number;
  /** The user already cancelled it; the answer or the restart is still to come. */
  cancelling: boolean;
  /** How far the engine is with request id, as it said last; absent until it says so, and while it still finishes an abandoned one. */
  progress?: EngineProgress;
}

export interface RequestOptions {
  /**
   * How long the engine may work on this command without a sign of progress, in ms (0 = no limit). It starts when the engine
   * starts working on the command, not while the command waits in the queue, and starts over with every interim message. On expiry
   * the engine is stopped and counted as hung. For a command without interim messages this bounds the whole command.
   */
  timeoutMs?: number;
  /**
   * Requests with the same key replace each other: when a newer one is sent, the older one is rejected with
   * EngineSupersededError, its answer is dropped, and the engine is told to cancel it (unless the newer request sets
   * cancelSuperseded to false).
   * Use it for work that is redone on every change, such as a parameter drag.
   */
  supersedeKey?: string;
  /** Whether replacing older requests with the same key also cancels them in the engine. Default true. */
  cancelSuperseded?: boolean;
  /** Called for every message the engine sends for this request before its final answer. Also restarts the time limit. */
  onProgress?: ProgressHandler;
  /**
   * What the request computes. Only requests with a busy context get the "still computing" notice and can be cancelled
   * through it (cancelBusy). Callers that set it must handle EngineUserCancelledError.
   */
  busy?: BusyContext;
  /**
   * The binary payload of a command that carries one (PAYLOAD_COMMAND_TYPES, e.g. document.unpack). The buffer is
   * transferred to the transport, so the caller must not use it afterwards.
   */
  payload?: ArrayBuffer;
}

export interface EngineClientOptions {
  createTransport: () => EngineTransport;
  /** Names the client in the hello command (diagnostics only). */
  clientName?: string;
  /**
   * Time limit in ms for commands that have no entry in commandTimeoutsMs (0 = none). Default: none, the main process
   * pings the engine.
   */
  defaultTimeoutMs?: number;
  commandTimeoutsMs?: Partial<Record<CommandType, number>>;
  /** Largest JSON header of a request in bytes. Default: the limit of the protocol (tests set a smaller one). */
  maxHeaderBytes?: number;
  /** Called with every message from the engine before it is dispatched (tests use it for schema checks). */
  onMessage?: (message: EngineMessage, payload: ArrayBuffer | null) => void;
  /** Messages that belong to no open request (errors about unreadable messages, late answers of unknown ids). */
  onUnsolicited?: (message: EngineMessage, payload: ArrayBuffer | null) => void;
  /** The engine died or hung; open requests are rejected with EngineCrashedError first. Not called for deliberate stops. */
  onExit?: (info: ExitInfo) => void;
  /** Clock and timers of the hang watchdog (tests inject a fake one). */
  clock?: WatchdogClock;
  /** Counts work that stopped the engine; it outlives engine restarts. Default: a new guard for this client. */
  hangGuard?: HangGuard;
}

export type ClientState = "idle" | "starting" | "running" | "down";

interface Pending {
  type: CommandType;
  label: string;
  resolve: (reply: Reply) => void;
  reject: (error: Error) => void;
  onProgress: ProgressHandler | undefined;
  key: string | undefined;
  /**
   * The caller no longer waits (superseded, or an internal cancel): the engine's answer is still expected and
   * consumed here, but dropped.
   */
  abandoned: boolean;
  /** The command as sent (a reference, for the hang guard's fingerprint) and its payload. */
  command: CommandInput;
  payload: ArrayBuffer | null;
  /** The engine works the command off in order (not hello, ping or cancel). */
  serial: boolean;
  busy: BusyContext | undefined;
  /** The user cancelled it (cancel with user: true). */
  userCancelled: boolean;
  /** The last progress message of the engine for it. */
  progress?: EngineProgress;
}

/** Commands whose content can never be what hangs, so they never count towards the hang guard. */
const UNGUARDED: ReadonlySet<CommandType> = new Set<CommandType>(["shutdown"]);

/**
 * True when a crash that names `step` can be answered by leaving that step out of the next rebuild: the command is a model.sync, the
 * step is one of its document and it did not list the step in crashedSteps yet. The application then sends the same document with the
 * step listed, which is another command (another fingerprint); a command that already listed it and still ended the engine is no such
 * case, so the work is counted as before and cannot restart the engine in a loop.
 */
function canLeaveOut(command: CommandInput, step: string): boolean {
  if (command.type !== "model.sync") return false;
  return command.document.timeline.some((f) => f.id === step) && !(command.crashedSteps ?? []).includes(step);
}

/** Built-in limits of the quick commands, in ms. */
const QUICK_TIMEOUT_MS: Partial<Record<CommandType, number>> = {
  // The main process gives up first (its report knows more); this is the limit when the main process itself says nothing any more.
  "hello": ENGINE_START_LIMIT_MS + 10_000,
  "ping": PING_TIMEOUT_MS,
  "cancel": PING_TIMEOUT_MS,
  "shutdown": PING_TIMEOUT_MS,
};

/**
 * The complete reason when the engine's hello answer names another protocol than this program speaks, or an engine that does not read the document format
 * this program writes (an engine built before parts at several places, say); otherwise undefined. Names what was expected and what was received.
 */
export function protocolRefusal(hello: Pick<HelloResult, "protocol" | "protocolId"> & Partial<Pick<HelloResult, "documentFormat">>): string | undefined {
  if (hello.protocolId === PROTOCOL_ID && hello.protocol === PROTOCOL_VERSION) {
    if (hello.documentFormat === undefined || hello.documentFormat >= DOCUMENT_FORMAT) return undefined;
    return (
      `This program writes documents of format version ${DOCUMENT_FORMAT}, the engine reads them only up to version ${hello.documentFormat}. ` +
      `User interface and engine come from different builds; reinstall ${branding.name}.`
    );
  }
  const received = typeof hello.protocolId === "string" ? `"${hello.protocolId}"` : "nothing (no protocolId in the answer)";
  return (
    `This program speaks protocol "${PROTOCOL_ID}" (version ${PROTOCOL_VERSION}), the engine answered with protocol ${received} ` +
    `(version ${String(hello.protocol)}). User interface and engine come from different builds; reinstall ${branding.name}.`
  );
}

export class EngineClient {
  /** Result of the last successful handshake; null while no engine is running. */
  hello: HelloResult | null = null;
  private transport: EngineTransport | null = null;
  private _state: ClientState = "idle";
  private lastKind: TransportKind | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly opts: EngineClientOptions;
  private readonly watchdog: CommandWatchdog;
  private readonly clock: WatchdogClock;
  /** Work that stopped the engine in this program run (outlives restarts of the engine). */
  readonly hangGuard: HangGuard;
  private readonly busyListeners = new Set<() => void>();
  private _cancelRestarts = 0;

  constructor(opts: EngineClientOptions) {
    this.opts = opts;
    this.clock = opts.clock ?? realClock;
    this.hangGuard = opts.hangGuard ?? new HangGuard();
    this.watchdog = new CommandWatchdog(this.clock, (c) => this.onHang(c));
  }

  /**
   * How often the engine was stopped because a request the user cancelled did not stop in time (counts up; the busy listeners are
   * called when it changes). The UI says once that the engine was restarted.
   */
  get cancelRestarts(): number {
    return this._cancelRestarts;
  }

  /** Current time of the client's clock (ms), the time base of BusyState.since. */
  now(): number {
    return this.clock.now();
  }

  get state(): ClientState {
    return this._state;
  }

  /** Kind of the current engine connection, null when there is none. */
  get transportKind(): TransportKind | null {
    return this.transport?.kind ?? null;
  }

  /** Kind of the most recent connection, also after it ended (for problem reports). */
  get lastTransportKind(): TransportKind | null {
    return this.lastKind;
  }

  /** Requests still waiting for the engine (abandoned ones included, they are still expected to be answered). */
  get pendingCount(): number {
    return this.pending.size;
  }

  /**
   * Starts an engine and performs the hello handshake. Only allowed while no engine is running; use restart() to
   * replace a running one. Rejects with the complete cause when the engine cannot be started, dies during the
   * handshake or refuses it (EngineCommandError with the engine's own text).
   */
  async start(): Promise<HelloResult> {
    if (this._state === "starting" || this._state === "running") {
      throw new Error("The engine client is already started; call restart() to replace the engine.");
    }
    const transport = this.opts.createTransport();
    this.transport = transport;
    this.lastKind = transport.kind;
    this._state = "starting";
    this.hello = null;
    this.nextId = 1;
    this.watchdog.clear();
    transport.onMessage = (header, payload) => {
      if (this.transport === transport) this.dispatch(header, payload);
    };
    transport.onExit = (info) => {
      if (this.transport === transport) this.fail(info);
    };
    try {
      await transport.start();
      const handshake = this.request({ type: "hello", protocol: PROTOCOL_VERSION, protocolId: PROTOCOL_ID, client: this.opts.clientName ?? branding.slug });
      const reply = await handshake.reply;
      if (this.transport !== transport) throw new EngineNotRunningError("The engine was stopped during the handshake.");
      // The engine checks our protocol id; this is the same check the other way round, so that neither side talks to
      // a peer whose messages mean something else.
      const refusal = protocolRefusal(reply.message);
      if (refusal) throw new EngineCommandError({ type: "error", replyTo: handshake.id, code: "protocol_mismatch", message: refusal, command: "hello" }, handshake.id);
      this.hello = reply.message;
      this._state = "running";
      return reply.message;
    } catch (e) {
      if (this.transport === transport) {
        // A refused handshake leaves the engine alive; a failed start may have left a half-started one.
        this.transport = null;
        this._state = "down";
        this.watchdog.clear();
        transport.onMessage = null;
        transport.onExit = null;
        transport.kill();
        this.rejectAll(new EngineCrashedError({ kind: "error", message: "The engine start was aborted." }));
      }
      throw e;
    }
  }

  /** Stops the current engine (if any) without a report, then starts a new one. */
  async restart(): Promise<HelloResult> {
    this.kill("The engine was restarted.");
    return this.start();
  }

  /**
   * Sends a command. Never throws; every failure arrives through the promise. Request ids are assigned here.
   */
  request<C extends CommandInput>(command: C, options: RequestOptions = {}): RequestHandle<C["type"]> {
    const transport = this.transport;
    if (!transport || (this._state !== "starting" && this._state !== "running")) {
      return { id: 0, reply: Promise.reject(new EngineNotRunningError()) };
    }
    if (this.nextId > CLIENT_MAX_ID) {
      return {
        id: 0,
        reply: Promise.reject(new EngineNotRunningError("The request ids of this engine connection are used up; restart the engine.")),
      };
    }
    const type: CommandType = command.type;
    const serial = !(IMMEDIATE_COMMAND_TYPES as readonly string[]).includes(type);
    if (options.supersedeKey !== undefined) this.supersede(options.supersedeKey, options.cancelSuperseded ?? true);
    // Fingerprints are only computed once something has struck, so normal work costs nothing.
    const refused = this.refusal(command, options.payload);
    if (refused) return { id: 0, reply: Promise.reject(refused) };
    const id = this.nextId++;
    const label = `${type} (request ${id})`;

    const reply = new Promise<Reply>((resolve, reject) => {
      this.pending.set(id, {
        type,
        label,
        resolve,
        reject,
        onProgress: options.onProgress,
        key: options.supersedeKey,
        abandoned: false,
        command,
        payload: options.payload ?? null,
        serial,
        busy: options.busy,
        userCancelled: false,
      });
    });
    this.watch(id, type, label, options.timeoutMs);
    try {
      // The id comes last: the engine answers a header it cannot read by the id at its end.
      const header = jsonText({ ...command, id });
      // Checked here, not only where the frame is written: a message beyond the limit must not cost the connection.
      checkFrameSize(header, options.payload?.byteLength ?? 0, this.opts.maxHeaderBytes);
      transport.send(header, options.payload ?? null);
    } catch (e) {
      if (e instanceof FrameTooLargeError) {
        this.settleLocal(id, new EngineRequestTooLargeError(label, e.part, e.bytes, e.allowed));
        return { id, reply };
      }
      this.settleLocal(id, new EngineNotRunningError(`Sending ${label} to the engine failed: ${(e as Error).message}`));
    }
    if (serial) this.notifyBusy();
    return { id, reply };
  }

  /**
   * Cancels a queued or running command. The cancelled command itself answers with the error code "cancelled"
   * (its own request rejects with it). The engine reads the cancel message while it computes.
   *
   * user: the user asked for it. The request then rejects with EngineUserCancelledError, and the main process restarts
   * the engine when the request does not stop within CANCEL_GRACE_MS after the engine reported it running (some work,
   * such as one phase of the sketch solver, cannot be interrupted). Internal cancels (superseded work) are never
   * watched like that.
   */
  cancel(target: number, options: { user?: boolean } = {}): RequestHandle<"cancel"> {
    if (options.user) {
      const p = this.pending.get(target);
      if (p && !p.userCancelled) {
        p.userCancelled = true;
        // Before the cancel itself, on the same port: the supervisor must know the target when the cancelResult passes.
        try {
          this.transport?.watchCancel?.(target);
        } catch {
          // The exit report follows.
        }
        this.notifyBusy();
      }
    }
    return this.request({ type: "cancel", target });
  }

  /** See EngineTransport.loadSteps. Nothing to wait for: the rebuild that follows is right with and without them. */
  loadSteps(document: string, accuracy: string): void {
    this.transport?.loadSteps?.(document, accuracy);
  }

  /** See EngineTransport.saveSteps. */
  saveSteps(document: string, accuracy: string): void {
    this.transport?.saveSteps?.(document, accuracy);
  }

  /**
   * The request the "still computing" notice is about, or null. Only requests with a busy context count, and only while
   * the engine works on them or on an abandoned request in front of them. Whether the notice is shown yet (after 2 s)
   * is the UI's decision, from since.
   */
  getBusy(): BusyState | null {
    const running = this.watchdog.runningSerial();
    if (!running) return null;
    const first = this.pending.get(running.id);
    if (!first) return null;
    let subject: [number, Pending] | undefined;
    if (!first.abandoned) {
      // Work the user did not ask to watch (a save, an analysis) is never cancelled through the notice.
      if (first.busy) subject = [running.id, first];
    } else {
      for (const entry of this.pending) {
        if (entry[1].serial && !entry[1].abandoned && entry[1].busy) {
          subject = entry;
          break;
        }
      }
    }
    if (!subject) return null;
    const [id, p] = subject;
    return {
      id,
      runningId: running.id,
      context: p.busy as BusyContext,
      since: running.startedAt,
      cancelling: p.userCancelled,
      ...(p.progress ? { progress: p.progress } : {}),
    };
  }

  /**
   * "Cancel" of the notice: cancels the request of getBusy() and, when the engine still finishes an abandoned request in
   * front of it, that one too, both as user cancels. Returns false when there is nothing to cancel or the cancel runs
   * already.
   */
  cancelBusy(): boolean {
    const busy = this.getBusy();
    if (!busy || busy.cancelling) return false;
    if (busy.runningId !== busy.id) this.cancel(busy.runningId, { user: true }).reply.catch(() => undefined);
    this.cancel(busy.id, { user: true }).reply.catch(() => undefined);
    return true;
  }

  /** Called when getBusy() may have changed (a request started, went on, ended or was cancelled). Returns the remover. */
  subscribeBusy(listener: () => void): () => void {
    this.busyListeners.add(listener);
    return () => {
      this.busyListeners.delete(listener);
    };
  }

  /**
   * The refusal request() would answer this command with: the same work stopped the engine HANG_GUARD_THRESHOLD times in this
   * program run. Null when it would be sent.
   */
  refusal(command: CommandInput, payload?: ArrayBuffer | null): EngineRefusedError | null {
    const type: CommandType = command.type;
    if ((IMMEDIATE_COMMAND_TYPES as readonly string[]).includes(type) || UNGUARDED.has(type) || this.hangGuard.empty) return null;
    const locked = this.hangGuard.locked(fingerprint(command, payload ?? null));
    return locked ? new EngineRefusedError(locked) : null;
  }

  /** Sends a header exactly as given, for protocol tests (wrong ids, broken JSON). */
  sendRaw(header: string, payload?: ArrayBuffer | null): void {
    if (!this.transport) throw new EngineNotRunningError();
    this.transport.send(header, payload);
  }

  /**
   * Asks the engine to exit and waits for its goodbye; kills it when it does not answer within timeoutMs.
   * Open requests are rejected. No exit report is made.
   */
  async stop(timeoutMs = 2000): Promise<void> {
    const transport = this.transport;
    if (!transport) return;
    if (this._state === "running") {
      const bye = this.request({ type: "shutdown" }, { timeoutMs: 0 }).reply.catch(() => null);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      });
      await Promise.race([bye, timeout]);
      clearTimeout(timer);
    }
    if (this.transport === transport) this.kill("The engine was stopped.");
  }

  /** Hard stop without a report: kills the engine and rejects every open request. */
  kill(reason = "The engine was stopped."): void {
    const transport = this.transport;
    this.transport = null;
    this._state = "idle";
    this.hello = null;
    this.watchdog.clear();
    if (transport) {
      transport.onMessage = null;
      transport.onExit = null;
      transport.kill();
    }
    this.rejectAll(new EngineCrashedError({ kind: "error", message: reason }));
  }

  // ---------------------------------------------------------------------------------------------------- internals

  private timeoutFor(type: CommandType, requested: number | undefined): number {
    if (requested !== undefined) return requested;
    const own = this.opts.commandTimeoutsMs?.[type];
    if (own !== undefined) return own;
    const quick = QUICK_TIMEOUT_MS[type];
    if (quick !== undefined) return quick;
    return this.opts.defaultTimeoutMs ?? 0;
  }

  private notifyBusy(): void {
    for (const listener of [...this.busyListeners]) {
      try {
        listener();
      } catch {
        // A listener's fault must not break the engine connection.
      }
    }
  }

  private watch(id: number, type: CommandType, label: string, requested: number | undefined): void {
    // The engine answers hello, ping and cancel at once, also while it computes; every other command is worked off in order.
    const direct = (IMMEDIATE_COMMAND_TYPES as readonly string[]).includes(type);
    const lane: WatchdogLane = direct ? "direct" : "serial";
    this.watchdog.add(id, label, this.timeoutFor(type, requested), lane);
  }

  /** Abandons every open request with this key and tells the engine to stop working on it. */
  private supersede(key: string, cancelOld: boolean): void {
    for (const [id, p] of this.pending) {
      if (p.key !== key || p.abandoned) continue;
      p.abandoned = true;
      p.reject(new EngineSupersededError(id, key));
      if (cancelOld && this._state === "running") this.sendInternalCancel(id);
    }
  }

  private sendInternalCancel(target: number): void {
    const transport = this.transport;
    if (!transport || this.nextId > CLIENT_MAX_ID) return;
    const id = this.nextId++;
    const label = `cancel of request ${target} (request ${id})`;
    this.pending.set(id, {
      type: "cancel",
      label,
      resolve: () => {},
      reject: () => {},
      onProgress: undefined,
      key: undefined,
      abandoned: true,
      command: { type: "cancel", target },
      payload: null,
      serial: false,
      busy: undefined,
      userCancelled: false,
    });
    this.watch(id, "cancel", label, undefined);
    try {
      transport.send(JSON.stringify({ type: "cancel", id, target }));
    } catch {
      this.settleLocal(id, undefined);
    }
  }

  /** Ends one request on the client side only (the engine never saw it). */
  private settleLocal(id: number, error: Error | undefined): void {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    this.watchdog.settle(id);
    if (error && !p.abandoned) p.reject(error);
    if (p.serial) this.notifyBusy();
  }

  private dispatch(header: string, payload: ArrayBuffer | null): void {
    let message: EngineMessage;
    try {
      message = JSON.parse(header) as EngineMessage;
      if (typeof message !== "object" || message === null || typeof message.type !== "string") {
        throw new Error("the header is not an object with a type");
      }
    } catch (e) {
      this.breakConnection({
        kind: "error",
        message: `The engine sent a message header that cannot be read (${(e as Error).message}). The connection was closed.`,
        diagnostics: header.slice(0, 500),
      });
      return;
    }
    this.opts.onMessage?.(message, payload);
    const id = message.replyTo;
    const entry = typeof id === "number" ? this.pending.get(id) : undefined;
    if (!entry || typeof id !== "number") {
      this.opts.onUnsolicited?.(message, payload);
      return;
    }
    const isError = message.type === "error";
    const isFinal = isError || message.type === REPLY_TYPE[entry.type];
    if (message.type === "progress" || !isFinal) {
      // Interim message of a running command: the engine is alive, so the time limit starts over.
      this.watchdog.touch(id);
      if (message.type === "progress") {
        entry.progress = { phase: message.phase, done: message.done, total: message.total };
        if (entry.busy) this.notifyBusy();
      }
      if (!entry.abandoned) entry.onProgress?.(message, payload);
      return;
    }
    this.pending.delete(id);
    this.watchdog.settle(id);
    if (entry.serial) this.notifyBusy();
    if (entry.abandoned) return; // a superseded answer or the answer of an internal cancel
    if (message.type === "error") {
      // An answer that arrives anyway (finished before the cancel took effect, or failed for its own reason) is used as is.
      if (entry.userCancelled && message.code === "cancelled") entry.reject(new EngineUserCancelledError(id));
      else entry.reject(new EngineCommandError(message, id));
    } else {
      entry.resolve({ message, payload });
    }
  }

  private onHang(command: ExpiredCommand): void {
    const transport = this.transport;
    const seconds = (command.timeoutMs / 1000).toFixed(command.timeoutMs % 1000 === 0 ? 0 : 1);
    const progress = this.pending.get(command.id)?.progress;
    const waited = `waited ${(command.sinceSentMs / 1000).toFixed(1)} s`;
    this.breakConnection(
      {
        kind: "hang",
        // With progress, what hangs is the piece after the finished ones: number done + 1.
        message: progress
          ? `The engine made no progress on ${command.label} for ${seconds} s (last report: ${progress.phase}, ${progress.done} of ${progress.total} finished; ${waited} in all) and was stopped.`
          : `The engine did not answer ${command.label} within ${seconds} s (${waited}) and was stopped.`,
        diagnostics: transport?.diagnostics,
      },
      command.id,
    );
  }

  /** The connection is unusable (hang, broken stream): stop the engine and report like a crash. */
  private breakConnection(info: ExitInfo, expiredId?: number): void {
    const transport = this.transport;
    if (!transport) return;
    const diagnostics = info.diagnostics ?? transport.diagnostics;
    transport.onMessage = null;
    transport.onExit = null;
    transport.kill();
    this.fail(diagnostics ? { ...info, diagnostics } : info, expiredId);
  }

  /**
   * The request the engine was working on when it went away: the one the main process reports as stuck after a cancel,
   * the serial request whose time limit expired, or else the oldest open request of the serial lane (the engine works
   * them off in order, so that is the one it was on). Commands that cannot be the cause (shutdown) give none.
   */
  private findCulprit(info: ExitInfo, expiredId: number | undefined): [number, Pending] | undefined {
    const pick = (id: number | undefined): [number, Pending] | undefined => {
      if (id === undefined) return undefined;
      const p = this.pending.get(id);
      return p && p.serial ? [id, p] : undefined;
    };
    const found = pick(info.stuckRequest) ?? pick(expiredId) ?? [...this.pending].find(([, p]) => p.serial);
    return found && !UNGUARDED.has(found[1].type) ? found : undefined;
  }

  /** The engine is gone for a reason nobody asked for. */
  private fail(raw: ExitInfo, expiredId?: number): void {
    // The crash note names the step the engine was on; the report and ModelSync read it from the exit info.
    const note = parseCrashNote(raw.diagnostics);
    let info: ExitInfo = note ? { ...raw, crashedStep: note } : raw;
    const found = this.findCulprit(raw, expiredId);
    if (found) {
      const [id, p] = found;
      const fp = fingerprint(p.command, p.payload);
      // A stop after a cancel by the user is named in the report but is no strike (see hang-guard.ts); neither is a crash that names a step
      // the application leaves out of the next rebuild: that state is not computed again as it is, so it must not be locked either.
      const leftOut = !p.userCancelled && note !== null && canLeaveOut(p.command, note.id);
      const cause = { kind: raw.kind, userCancelled: p.userCancelled, message: raw.message };
      const record = p.userCancelled || leftOut ? this.hangGuard.note(fp, p.type, cause) : this.hangGuard.strike(fp, p.type, cause);
      const culprit: EngineCulprit = { id, type: p.type, fingerprint: fp, strikes: record.strikes, userCancelled: p.userCancelled, ...(leftOut ? { stepLeftOut: true as const } : {}) };
      info = { ...info, culprit };
    }
    // The engine went away while the user waited for a cancel: the UI says that it was restarted.
    if ([...this.pending.values()].some((p) => p.userCancelled)) this._cancelRestarts++;
    this.transport = null;
    this._state = "down";
    this.hello = null;
    this.watchdog.clear();
    const all = [...this.pending];
    this.pending.clear();
    const crashed = new EngineCrashedError(info);
    for (const [id, p] of all) {
      if (p.abandoned) continue;
      p.reject(p.userCancelled ? new EngineUserCancelledError(id, info) : crashed);
    }
    this.notifyBusy();
    this.opts.onExit?.(info);
  }

  private rejectAll(error: Error): void {
    const all = [...this.pending.values()];
    this.pending.clear();
    for (const p of all) if (!p.abandoned) p.reject(error);
    if (all.length > 0) this.notifyBusy();
  }
}
