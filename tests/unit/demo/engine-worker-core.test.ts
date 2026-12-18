// The logic of the engine worker against a stand-in for the WebAssembly module. The real module runs through the same code in wasm-engine.test.ts.
import { describe, expect, it } from "vitest";
import { createEngineWorkerCore, type EngineModule, type ModuleOverrides } from "../../../app/src/demo/engine-worker-core.ts";
import type { FromWorker } from "../../../app/src/demo/worker-protocol.ts";
import { PROTOCOL_VERSION } from "../../../app/src/engine/generated/protocol.ts";

const tick = () => new Promise((done) => setTimeout(done, 0));

async function started(behaviour: { version?: number; trap?: unknown; noMemory?: boolean; loadFails?: Error } = {}) {
  const posted: { message: FromWorker; transfer: Transferable[] }[] = [];
  const heap = new Uint8Array(4096);
  const freed: number[] = [];
  const handled: { header: string; payload: number[] }[] = [];
  let top = 16;
  const module = (overrides: ModuleOverrides): EngineModule => ({
    HEAPU8: heap,
    _hc_init: () => behaviour.version ?? PROTOCOL_VERSION,
    _malloc(bytes) {
      const at = top;
      top += bytes;
      return behaviour.noMemory ? 0 : at;
    },
    _free: (pointer) => void freed.push(pointer),
    _hc_handle(header, headerBytes, payload, payloadBytes) {
      if (behaviour.trap !== undefined) throw behaviour.trap;
      handled.push({ header: new TextDecoder().decode(heap.subarray(header, header + headerBytes)), payload: [...heap.subarray(payload, payload + payloadBytes)] });
      overrides.onEngineMessage('{"type":"pong"}', new Uint8Array([9]).buffer);
    },
  });
  const core = createEngineWorkerCore(
    (message, transfer = []) => posted.push({ message, transfer }),
    (_url, overrides) => (behaviour.loadFails ? Promise.reject(behaviour.loadFails) : Promise.resolve(module(overrides))),
  );
  core.handle({ kind: "init", moduleUrl: "https://demo.test/engine.mjs", module: null });
  await tick();
  return { core, posted, freed, handled, messages: () => posted.map((p) => p.message) };
}

describe("the engine worker", () => {
  it("hands a command with its payload to the module, frees the memory and transfers the answer", async () => {
    const t = await started();
    t.core.handle({ kind: "msg", header: '{"type":"ping","id":1,"x":"ä"}', payload: new Uint8Array([1, 2, 3]).buffer });
    expect(t.handled).toEqual([{ header: '{"type":"ping","id":1,"x":"ä"}', payload: [1, 2, 3] }]);
    expect(t.freed).toHaveLength(2);
    expect(t.messages().map((m) => m.kind)).toEqual(["ready", "msg"]);
    expect(t.posted[1]!.transfer).toHaveLength(1);
  });

  it("says where a module that cannot be loaded was, and why", async () => {
    const t = await started({ loadFails: new Error("Failed to fetch") });
    expect(t.messages()).toEqual([{ kind: "fatal", message: expect.stringMatching(/^The WebAssembly engine could not be started from https:\/\/demo\.test\/engine\.mjs: Error: Failed to fetch/) as unknown }]);
  });

  it("refuses a module of another protocol version", async () => {
    const t = await started({ version: PROTOCOL_VERSION + 1 });
    expect(t.messages()).toEqual([{ kind: "fatal", message: expect.stringContaining(`speaks protocol version ${PROTOCOL_VERSION + 1}, this page expects ${PROTOCOL_VERSION}`) as unknown }]);
  });

  it("reports a trap once and is silent afterwards", async () => {
    const t = await started({ trap: new WebAssembly.RuntimeError("unreachable") });
    t.core.handle({ kind: "msg", header: "{}", payload: null });
    t.core.handle({ kind: "msg", header: "{}", payload: null });
    expect(t.messages().slice(1)).toEqual([{ kind: "fatal", message: expect.stringMatching(/^The WebAssembly engine crashed: RuntimeError: unreachable/) as unknown }]);
  });

  it("says which message did not fit when a C++ exception leaves the module", async () => {
    const t = await started({ trap: "[object WebAssembly.Exception]" });
    t.core.handle({ kind: "msg", header: "{}", payload: new ArrayBuffer(8) });
    expect(t.messages()[1]).toEqual({
      kind: "fatal",
      message: "The WebAssembly engine crashed: A message of 10 bytes could not be taken in ([object WebAssembly.Exception]).\nMemory in use: 0 MB",
    });
  });

  it("reports that the memory is used up instead of writing to address 0", async () => {
    const t = await started({ noMemory: true });
    t.core.handle({ kind: "msg", header: "{}", payload: null });
    expect(t.messages()[1]).toMatchObject({ kind: "fatal", message: expect.stringContaining("Out of memory: 2 bytes for a message header.") as unknown });
  });
});
