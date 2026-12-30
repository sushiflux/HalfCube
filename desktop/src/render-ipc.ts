// Electron side of the picture program: the IPC handler the preload bridge talks to and the MessageChannelMain to the page. One RenderHost per window.
// All logic is in render-host.ts.
import { ipcMain, MessageChannelMain, type WebContents } from "electron";
import { IPC_RENDER_PORT, IPC_START_RENDER, type StartRenderResult } from "../../app/src/render/bridge.ts";
import { RenderHost, type RenderHostOptions } from "./render-host.ts";
import type { StayAwake } from "./stay-awake.ts";

export interface RenderIpcOptions extends Pick<RenderHostOptions, "locate" | "packaged"> {
  /** True when the frame that sent a request is the main frame of our own page. Everything else is refused. */
  isTrustedFrame: (frame: { url: string; parent: unknown } | null) => boolean;
  log: (line: string) => void;
  /** One for the whole program. */
  awake: StayAwake;
  occupied: () => boolean;
}

function channelTo(target: WebContents): ReturnType<RenderHostOptions["createChannel"]> {
  const { port1, port2 } = new MessageChannelMain();
  return {
    host: {
      postMessage: (message) => port1.postMessage(message),
      onMessage: (handler) => port1.on("message", (event) => handler(event.data)),
      onClose: (handler) => port1.on("close", handler),
      start: () => port1.start(),
      close: () => port1.close(),
    },
    deliver: (generation) => {
      if (!target.isDestroyed()) target.postMessage(IPC_RENDER_PORT, generation, [port2]);
    },
  };
}

export function installRenderIpc(opts: RenderIpcOptions): { killAll(): void; rendering(): boolean } {
  const hosts = new Map<number, RenderHost>();
  ipcMain.handle(IPC_START_RENDER, async (event): Promise<StartRenderResult> => {
    if (!opts.isTrustedFrame(event.senderFrame)) {
      opts.log(`picture program start refused: request from an untrusted frame (${event.senderFrame?.url ?? "unknown"})`);
      return { ok: false, reason: "failed", message: "The picture program can only be started by the program's own page." };
    }
    const target = event.sender;
    let host = hosts.get(target.id);
    if (!host) {
      const owned = new RenderHost({ locate: opts.locate, packaged: opts.packaged, awake: opts.awake, occupied: opts.occupied, createChannel: () => channelTo(target), log: opts.log });
      host = owned;
      hosts.set(target.id, owned);
      target.once("destroyed", () => {
        owned.kill();
        hosts.delete(target.id);
      });
    }
    return host.start();
  });
  return {
    rendering: () => [...hosts.values()].some((host) => host.rendering),
    killAll: () => {
      for (const host of hosts.values()) host.kill();
    },
  };
}
