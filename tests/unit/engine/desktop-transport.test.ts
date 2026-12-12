// The page side of the desktop engine connection. Electron's MessagePortMain only accepts transferred ports: a
// transferred ArrayBuffer arrives in the main process as an empty message, so a request with a payload (document.pack,
// document.unpack) would never get an answer. The Node MessageChannel of the other tests transfers buffers fine and
// cannot show this, so the contract is pinned here.
import { describe, expect, it } from "vitest";
import type { EngineBridge } from "../../../app/src/engine/bridge.ts";
import { createSandboxLevelStore } from "../../../app/src/engine/sandbox-level.ts";
import { DesktopTransport } from "../../../app/src/engine/transports/desktop-transport.ts";

interface Posted {
  message: unknown;
  transfer: unknown[] | undefined;
}

function fakePort(posted: Posted[]): MessagePort {
  return {
    onmessage: null,
    start: () => {},
    close: () => {},
    postMessage: (message: unknown, transfer?: unknown[]) => posted.push({ message, transfer }),
  } as unknown as MessagePort;
}

const bridge: EngineBridge = { startEngine: async () => ({ ok: true, generation: 1 }) } as unknown as EngineBridge;

describe("DesktopTransport", () => {
  it("copies a payload instead of transferring it, so the Electron main process receives it", async () => {
    const posted: Posted[] = [];
    const transport = new DesktopTransport(bridge, async () => fakePort(posted));
    await transport.start();
    const payload = new Uint8Array([1, 2, 3, 4]).buffer;
    transport.send('{"type":"document.unpack","id":7}', payload);
    expect(posted).toHaveLength(1);
    expect(posted[0]?.transfer ?? []).toEqual([]);
    expect(posted[0]?.message).toEqual({ kind: "msg", header: '{"type":"document.unpack","id":7}', payload });
    expect(payload.byteLength).toBe(4); // not detached
  });

  it("passes the sandbox level the main process reports to the window's store", async () => {
    let port: MessagePort | null = null;
    const store = createSandboxLevelStore();
    const transport = new DesktopTransport(bridge, async () => (port = fakePort([])), store);
    await transport.start();
    const deliver = (data: unknown) => (port!.onmessage as (e: MessageEvent) => void)({ data } as MessageEvent);
    deliver({ kind: "sandbox", level: "lpac" });
    expect(store.get()).toEqual({ level: "lpac", contained: true });
    deliver({ kind: "sandbox", level: "low-integrity" });
    expect(store.get()).toEqual({ level: "low-integrity", contained: false });
    deliver({ kind: "sandbox", level: 42 });
    expect(store.get()).toEqual({ level: "low-integrity", contained: false });
  });
});
