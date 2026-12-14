// The shape files of base steps in the file store (app/src/model/meshes.ts): cad.read keeps the shape file the engine answers, a document that names
// one sends it with shape.load before the model, and shape_missing sends it again once.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { ModelMeshes } from "../../../app/src/model/meshes.ts";

const CHECKSUM = "c".repeat(64);

function cadDocument(): HalfCubeDocument {
  const doc = createEmptyDocument({ rootName: "Teil", documentId: "00000000-0000-4000-8000-0000000000cc" });
  return {
    ...doc,
    nextId: 3,
    components: [{ id: "root", name: "Teil", bodies: [{ id: "b2", name: "Gehäuse", createdBy: "f1", visible: true }] }],
    timeline: [{ id: "f1", type: "cadImport", name: "Import", component: "root", checksum: CHECKSUM, source: "step", bodies: ["b2"] }],
  };
}

function engine() {
  const sent: { type: string; checksum?: string; bytes: number }[] = [];
  const link: EngineLink = {
    isReady: () => true,
    onReady: () => () => undefined,
    request: ((command: { type: string; checksum?: string }, options: { payload?: ArrayBuffer }) => {
      sent.push({ type: command.type, ...(command.checksum !== undefined ? { checksum: command.checksum } : {}), bytes: options.payload?.byteLength ?? 0 });
      if (command.type === "cad.read") {
        // The answer's payload: four bytes of something, then the shape file.
        const payload = new Uint8Array([0, 0, 0, 0, 7, 8, 9]);
        const message = { type: "cadReadResult", checksum: CHECKSUM, file: { offset: 4, byteLength: 3 }, format: "step", bodies: [], assemblies: 0, skipped: 0 };
        return { id: 1, reply: Promise.resolve({ message, payload: payload.buffer }) };
      }
      return { id: 1, reply: Promise.resolve({ message: { type: "shapeLoadResult", checksum: command.checksum, bodyCount: 1, timeMs: 1 }, payload: null }) };
    }) as unknown as EngineLink["request"],
    cancel: () => undefined,
  };
  return { link, sent };
}

describe("shape files of base steps", () => {
  it("cad.read keeps the shape file of the answer; the engine has it already, so nothing is sent again", async () => {
    const e = engine();
    const store = new DocumentStore(cadDocument());
    const files = new ModelMeshes(e.link, store);
    const { shapeFile, facts } = await files.readCad(new Uint8Array([1, 2, 3]));
    expect([...shapeFile]).toEqual([7, 8, 9]);
    expect(facts.checksum).toBe(CHECKSUM);
    expect(files.bytesOf(CHECKSUM)).toEqual(shapeFile);
    files.sendFor(store.getSnapshot());
    expect(e.sent.map((s) => s.type)).toEqual(["cad.read"]);
  });

  it("a shape file of an opened project goes with shape.load, and once more when the engine says shape_missing", () => {
    const e = engine();
    const store = new DocumentStore(cadDocument());
    const files = new ModelMeshes(e.link, store);
    files.add(CHECKSUM, new Uint8Array([5, 5]));
    files.sendFor(store.getSnapshot());
    expect(e.sent).toEqual([{ type: "shape.load", checksum: CHECKSUM, bytes: 2 }]);
    const missing: StepStatus[] = [{ featureId: "f1", state: "error", cached: false, ms: 0, problem: { code: "shape_missing", message: "", refs: ["f1"] } }];
    expect(files.needsAgain(store.getSnapshot(), missing)).toBe(true);
    files.sendFor(store.getSnapshot());
    expect(e.sent.filter((s) => s.type === "shape.load")).toHaveLength(2);
    // Only once: the next answer that still misses it does not send it a third time.
    expect(files.needsAgain(store.getSnapshot(), missing)).toBe(false);
    expect(files.missingOf(store.getSnapshot())).toEqual([]);
  });
});
