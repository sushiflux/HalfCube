// What the Electron preload script exposes for the picture program, and the messages on the MessagePort between the page and the main process. Types and
// channel names only; shared by the page, the preload script and the main process.
import { branding } from "../branding.ts";

/** IPC channel: the page asks the main process to (re)start its picture program. */
export const IPC_START_RENDER = `${branding.slug}:start-render`;
/** Channel on which the preload script receives the MessagePort of the picture program. */
export const IPC_RENDER_PORT = `${branding.slug}:render-port`;

export type StartRenderResult =
  | { ok: true; generation: number }
  /** missing: there is no picture program. failed: it did not start. message: the cause; details: paths and the like, for the report. */
  | { ok: false; reason: "missing" | "failed"; message: string; details?: string };

export interface RenderBridge {
  /**
   * Starts the picture program of this window; one that runs is ended first. The page then gets its MessagePort through
   * window.postMessage({ halfcube: "render-port", generation }, origin, [port]). It runs until the page sends "close", closes the port or goes away.
   */
  start(): Promise<StartRenderResult>;
}

/** Message the preload script posts to the page together with the transferred MessagePort. */
export interface RenderPortEnvelope {
  halfcube: "render-port";
  generation: number;
}

/** Page -> main process. The header is a message of render-protocol.json: scene, render or cancel; the main process speaks hello and ping itself. */
export type ToRenderHost = { kind: "msg"; header: string; payload: ArrayBuffer | null } | { kind: "close" };

/**
 * Why the picture program ended without being asked to. crashed: it went away. memory: it had none left. hang: it did not answer, or did not stop in time.
 * protocol: it said something it must not say, or is one this program does not take.
 */
export type RenderEndReason = "crashed" | "memory" | "hang" | "protocol";

export interface RenderEnd {
  reason: RenderEndReason;
  /** The cause in one sentence, for the report. */
  message: string;
  /** What the program wrote to stderr last. */
  diagnostics?: string;
}

/** Main process -> page. The first message is always "ready"; after "end" the port is closed. */
export type FromRenderHost =
  | { kind: "msg"; header: string; payload: ArrayBuffer | null }
  /** The sandbox level it runs at (engine/bridge.ts, FromMain "sandbox"). */
  | { kind: "sandbox"; level: string }
  | { kind: "end"; end: RenderEnd };
