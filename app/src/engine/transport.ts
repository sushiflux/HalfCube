// The connection to the engine: the native engine process, reached through the Electron main process.

/** The request the engine was working on when it hung or ended (set by the engine client, see client.ts). */
export interface EngineCulprit {
  /** Request id of this engine connection. */
  id: number;
  /** Command type, e.g. "model.sync". */
  type: string;
  /** Checksum of the command's content (hang-guard.ts): the same work gives the same value. */
  fingerprint: string;
  /** How often work with this fingerprint has hung or ended the engine in this program run, this time included. */
  strikes: number;
  /** The user had cancelled this request (the engine did not stop it in time). */
  userCancelled: boolean;
  /**
   * Set when this stop counted as no strike because the crash note names a step of the command that the application leaves out of
   * the next rebuild (model.sync crashedSteps): the next command is another one, so nothing can loop (client.ts).
   */
  stepLeftOut?: true;
}

/** The step model.sync was working on when the engine ended, as its crash note names it (crash-note.ts). */
export interface CrashedStep {
  /** The step id of the document. */
  id: string;
  /** Set when the engine was meshing a body the step left (the body's id), null when it was building the step itself. */
  body: string | null;
}

export interface ExitInfo {
  /**
   * exit: the native process ended. hang: the engine stopped answering and was stopped by a watchdog. error: the
   * connection to the engine broke.
   */
  kind: "exit" | "hang" | "error";
  /** Complete, specific description of what happened. */
  message: string;
  code?: number | null;
  signal?: string | null;
  /** Last part of the engine's diagnostic output (native stderr). */
  diagnostics?: string;
  /**
   * Set by the desktop supervisor when it stopped the engine because a cancelled request did not stop within the grace time
   * (CANCEL_GRACE_MS): the id of that request.
   */
  stuckRequest?: number;
  /** Set by the engine client: the request the engine was working on, when it is known. */
  culprit?: EngineCulprit;
  /** Set by the engine client: the step the crash note in `diagnostics` names, when there is one. */
  crashedStep?: CrashedStep;
}

/** Where the engine runs: its own process of the desktop program, or a worker of the page (the browser demo). */
export type TransportKind = "native" | "browser";

export interface EngineTransport {
  readonly kind: TransportKind;
  /** Starts the engine (spawns the process). Rejects with the complete cause when that fails. */
  start(): Promise<void>;
  /** Throws when the connection is closed. */
  send(header: string, payload?: ArrayBuffer | null): void;
  onMessage: ((header: string, payload: ArrayBuffer | null) => void) | null;
  /** The engine ended or the connection broke. Not called after kill(). */
  onExit: ((info: ExitInfo) => void) | null;
  /** Hard stop: kills the process. onExit is not called for a kill. */
  kill(): void;
  /**
   * The user cancels request `target`: the supervisor stops the engine when that request does not answer within the grace time
   * after the engine reported it running. Sent before the cancel command itself. Optional: a transport without a supervisor
   * ignores it.
   */
  watchCancel?(target: number): void;
  /**
   * The next model.sync is the first one of the document with this id: the supervisor gives the engine the steps an earlier run computed for it,
   * ahead of everything sent after this call. Only the time changes, never a result. Optional: without a supervisor every step is computed.
   */
  loadSteps?(document: string, accuracy: string): void;
  /** The last model.sync was this document's and nothing else is to be done: the supervisor keeps its computed steps for the next opening. */
  saveSteps?(document: string, accuracy: string): void;
  /** Recent diagnostic output of the engine, for problem reports. */
  readonly diagnostics?: string;
}
