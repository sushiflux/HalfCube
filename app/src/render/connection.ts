// The page's end of the picture program: starts it through the desktop bridge and speaks its messages over the MessagePort the preload script hands over.
import { getDesktopBridge } from "../platform.ts";
import type { FromRenderHost, RenderBridge, RenderEnd, RenderPortEnvelope, ToRenderHost } from "./bridge.ts";
import type { CancelMessage, FromProgram, RenderMessage, SceneMessage } from "./generated/protocol.ts";

export interface RenderConnection {
  send(message: SceneMessage | RenderMessage | CancelMessage, payload?: ArrayBuffer): void;
  /** Ends the program. */
  close(): void;
}

export interface RenderEvents {
  message(message: FromProgram, payload: ArrayBuffer | null): void;
  /** It ended without being asked to; nothing comes after this. */
  end(end: RenderEnd): void;
  sandbox?(level: string): void;
}

export type RenderConnectResult = { ok: true; connection: RenderConnection } | { ok: false; reason: "missing" | "failed"; message: string; details?: string };

export type RenderConnect = (events: RenderEvents) => Promise<RenderConnectResult>;

/** How long the port may take after the main process said that the program runs. */
const PORT_LIMIT_MS = 10_000;

/** The port of the start with a number. Listens before the start is asked for: the port may come before the answer. */
function listenForPort(): { port(generation: number): Promise<MessagePort>; stop(): void } {
  const arrived = new Map<number, MessagePort>();
  let waiting: { generation: number; take: (port: MessagePort) => void } | null = null;
  const listener = (event: MessageEvent): void => {
    const data = event.data as Partial<RenderPortEnvelope> | null;
    // Only the preload script of this very window may hand over a port.
    if (event.source !== window || data?.halfcube !== "render-port" || typeof data.generation !== "number" || !event.ports[0]) return;
    if (waiting?.generation === data.generation) waiting.take(event.ports[0]);
    else arrived.set(data.generation, event.ports[0]);
  };
  window.addEventListener("message", listener);
  return {
    port: (generation) =>
      new Promise((resolve, reject) => {
        const here = arrived.get(generation);
        if (here) {
          resolve(here);
          return;
        }
        const timer = setTimeout(() => reject(new Error(`The main process did not hand over the connection to the picture program within ${PORT_LIMIT_MS} ms.`)), PORT_LIMIT_MS);
        waiting = {
          generation,
          take: (port) => {
            clearTimeout(timer);
            resolve(port);
          },
        };
      }),
    stop: () => window.removeEventListener("message", listener),
  };
}

export function connectTo(bridge: RenderBridge): RenderConnect {
  return async (events) => {
    const ports = listenForPort();
    try {
      const started = await bridge.start();
      if (!started.ok) return started;
      return { ok: true, connection: speak(await ports.port(started.generation), events) };
    } catch (error) {
      return { ok: false, reason: "failed", message: error instanceof Error ? error.message : String(error) };
    } finally {
      ports.stop();
    }
  };
}

/** The connection over a port that is there. */
export function speak(port: MessagePort, events: RenderEvents): RenderConnection {
  let open = true;
  port.onmessage = ({ data }: MessageEvent) => {
    if (!open) return;
    const message = data as FromRenderHost;
    // The main process has read every message with the strict reader of the protocol.
    if (message.kind === "msg") events.message(JSON.parse(message.header) as FromProgram, message.payload);
    else if (message.kind === "sandbox") events.sandbox?.(message.level);
    else if (message.kind === "end") {
      open = false;
      port.close();
      events.end(message.end);
    }
  };
  port.start();
  const post = (message: ToRenderHost): void => {
    // Copied and not transferred: the main process can only take ports out of a transfer list.
    if (open) port.postMessage(message);
  };
  return {
    send: (message, payload) => post({ kind: "msg", header: JSON.stringify(message), payload: payload ?? null }),
    close: () => {
      post({ kind: "close" });
      open = false;
      port.close();
    },
  };
}

/** Null where there is no picture program: a page without the desktop program (the browser demo). */
export function desktopRenderConnect(): RenderConnect | null {
  const bridge = getDesktopBridge()?.render;
  return bridge ? connectTo(bridge) : null;
}
