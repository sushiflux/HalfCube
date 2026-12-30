// What the Electron preload script exposes for the engine, and the messages on the MessagePort between the page and the
// Electron main process. Types and channel names only; shared by the page, the preload script and the main process.
import type { ExitInfo } from "./transport.ts";
import { branding } from "../branding.ts";

/** IPC channel: the page asks the main process to (re)start its engine. */
export const IPC_START_ENGINE = `${branding.slug}:start-engine`;
/** Channel on which the preload script receives the engine's MessagePort from the main process. */
export const IPC_ENGINE_PORT = `${branding.slug}:engine-port`;
/** IPC channel (synchronous, preload only): the validated setup choices of the installer. */
export const IPC_SETUP_CHOICES = `${branding.slug}:setup-choices`;

/** IPC channel: the page asks the main process to open an https address in the system browser. */
export const IPC_OPEN_EXTERNAL = `${branding.slug}:open-external`;
/** IPC channel: the page asks the main process to open the Chromium licence file that ships with Electron. */
export const IPC_OPEN_CHROMIUM_LICENCES = `${branding.slug}:open-chromium-licences`;
/** IPC channel: the page asks the main process to open the HTML manual (a section of it) in the system browser. */
export const IPC_OPEN_MANUAL = `${branding.slug}:open-manual`;

/**
 * How long a started engine may take until it answers the handshake. This is no measure of the engine's own speed (it answers within
 * milliseconds once it runs): before its first instruction Windows checks every file of it that it does not know yet, after a
 * restart of the computer, after an update and after the installation. With files never seen before that took 43 s on a fast PC.
 * An engine stopped earlier is not stuck, and stopping it makes the next start begin the check again.
 */
export const ENGINE_START_LIMIT_MS = 120_000;

/** IPC channel (one way): the page says how far the start of the program is, for the log of the main process. */
export const IPC_START_STEP = `${branding.slug}:start-step`;

/**
 * What the start of the window waits for, in this order. page: the page is loaded and drawn for the first time. engine, kernel, solver: the
 * steps of the engine session. handover: the loading screen makes room for the main window.
 */
export const START_STEPS = ["page", "engine", "kernel", "solver", "handover"] as const;
export type StartStepName = (typeof START_STEPS)[number];
export const START_STEP_STATES = ["running", "done", "failed"] as const;
export type StartStepState = (typeof START_STEP_STATES)[number];

export type StartEngineResult =
  | { ok: true; generation: number }
  /** message: complete cause. details: file path, error code and the like, for the copyable report. */
  | { ok: false; message: string; details?: string; /** The browser demo only: what never got done (EngineStalledError). */ stalled?: "download" | "compile" };

export interface EngineBridge {
  /**
   * Asks the main process to (re)start the native engine of this window. A previous engine of the window is killed,
   * a new one spawned, and its MessagePort is then delivered through
   * window.postMessage({ halfcube: "engine-port", generation }, origin, [port]) by the preload script.
   */
  startEngine(): Promise<StartEngineResult>;
}

/** Message the preload script posts to the page together with the transferred MessagePort. */
export interface EnginePortEnvelope {
  halfcube: "engine-port";
  generation: number;
}

/** Page -> main process, on the engine port. */
export type ToMain =
  | { kind: "msg"; header: string; payload: ArrayBuffer | null }
  /** Stop the engine without an exit report. */
  | { kind: "kill" }
  /** The user cancels request `target`: stop the engine when it does not stop in time (EngineTransport.watchCancel). */
  | { kind: "watchCancel"; target: number }
  /** The next rebuild is the first one of this document: give the engine what an earlier run computed for it (EngineTransport.loadSteps). */
  | { kind: "loadSteps"; document: string; accuracy: string }
  /** The engine has nothing to do: keep what it computed for this document (EngineTransport.saveSteps). */
  | { kind: "saveSteps"; document: string; accuracy: string };

/** Main process -> page, on the engine port. */
export type FromMain =
  | { kind: "msg"; header: string; payload: ArrayBuffer | null }
  /** The engine died or stopped answering; the port is closed afterwards. */
  | { kind: "exit"; info: ExitInfo }
  /**
   * The sandbox level the engine runs at, as the Windows sandbox launcher reported it (engine/src/sandbox/sandbox_policy.hpp):
   * "lpac", "appcontainer", "low-integrity", "job-only", or a name the program does not know (counts as weak). Sent once per
   * engine start, and again only when a weaker level turns up. Not sent when the engine runs without the launcher.
   */
  | { kind: "sandbox"; level: string };

/** Sandbox levels that keep the user's files away from the engine; anything else is shown to the user as reduced protection. */
export const CONTAINED_SANDBOX_LEVELS: readonly string[] = ["lpac", "appcontainer"];
