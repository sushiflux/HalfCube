// The mesh files of the open document (app/src/model/meshes.ts): the engine gets each once and before the document that names it, again after a restart
// or when it dropped it, and the memory they take is bounded. A scripted link plays the engine.
import { describe, expect, it, vi } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { ModelMeshes } from "../../../app/src/model/meshes.ts";
import { ModelSync } from "../../../app/src/model/model-sync.ts";
import { meshDocument, meshStep, sum } from "./mesh-fixture.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** An engine that keeps the meshes it is given and answers model.sync with mesh_missing for the ones it has not. */
function engine() {
  const has = new Set<string>();
  const log: string[] = [];
  const ready = new Set<() => void>();
  const buffers: ArrayBuffer[] = [];
  let refuse: Error | null = null;
  let deaf = false;
  let revision = 0;
  const link: EngineLink = {
    isReady: () => true,
    onReady: (listener) => {
      ready.add(listener);
      return () => ready.delete(listener);
    },
    request: ((command: { type: string; format: string; checksum?: string; document: HalfCubeDocument; purpose: string; revision: number }, options: { payload?: ArrayBuffer }) => {
      if (command.type === "mesh.load") {
        buffers.push(options.payload!);
        const name = String.fromCharCode(new Uint8Array(options.payload!)[0]!);
        log.push(`load ${name} ${command.format}`);
        if (refuse) return { id: 1, reply: Promise.reject(refuse) };
        const checksum = command.checksum ?? sum(name);
        if (!deaf) has.add(`${checksum} ${command.format}`);
        return { id: 1, reply: Promise.resolve({ message: { type: "meshLoadResult", checksum, format: command.format, triangleCount: 12, vertexCount: 8, bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }, closed: true, timeMs: 1 }, payload: null }) };
      }
      log.push(`sync ${command.purpose}`);
      revision = command.revision;
      const steps = command.document.timeline.map((f) => {
        const missing = f.type === "meshImport" && !has.has(`${f.checksum} ${f.format}`);
        return { featureId: f.id, state: missing ? "error" : "ok", cached: false, ms: 0, ...(missing ? { problem: { code: "mesh_missing", message: "", refs: [f.id, f.checksum] } } : {}) };
      });
      return { id: 2, reply: Promise.resolve({ message: { type: "modelResult", replyTo: 2, revision, purpose: command.purpose, outcome: "ok", steps, bodies: [], timings: { rebuildMs: 0, meshMs: 0, encodeMs: 0, totalMs: 0 } }, payload: null }) };
    }) as unknown as EngineLink["request"],
    cancel: () => undefined,
  };
  return {
    link,
    log,
    has,
    buffers,
    refuseWith: (error: Error | null) => (refuse = error),
    /** Takes meshes and forgets them at once. */
    beDeaf: () => (deaf = true),
    restart: () => {
      has.clear();
      ready.forEach((l) => l());
    },
  };
}

const file = (letter: string, size = 4): Uint8Array => {
  const bytes = new Uint8Array(size);
  bytes[0] = letter.charCodeAt(0);
  return bytes;
};

function rig(doc: HalfCubeDocument, keepForUndoBytes?: number) {
  const e = engine();
  const store = new DocumentStore(meshDocument([]));
  const lines: string[] = [];
  const meshes = new ModelMeshes(e.link, store, { ...(keepForUndoBytes !== undefined ? { keepForUndoBytes } : {}), log: (l) => lines.push(l) });
  const sync = new ModelSync(e.link, store, { meshes });
  return { ...e, store, meshes, sync, lines, doc };
}

describe("the engine and the mesh files", () => {
  it("a loaded document: each file goes out once, before the model, and stays usable here", async () => {
    const doc = meshDocument([meshStep("f1", sum("a")), meshStep("f2", sum("b"), { format: "obj" }), meshStep("f3", sum("a"))]);
    const r = rig(doc);
    r.log.length = 0;
    const a = file("a");
    r.meshes.add(sum("a"), a);
    r.meshes.add(sum("b"), file("b"));
    r.store.load(doc);
    await flush();
    expect(r.log).toEqual(["load a stl", "load b obj", "sync commit"]);
    expect(r.buffers[0]).not.toBe(a.buffer);
    expect(r.sync.getView().steps.every((s) => s.state === "ok")).toBe(true);
    expect(r.meshes.factsOf(sum("b"), "obj")?.triangleCount).toBe(12);
    // A change sends the model only.
    r.log.length = 0;
    r.store.commit((d) => ({ ...d, timeline: d.timeline.map((f) => (f.id === "f3" ? { ...f, unit: "cm" as const } : f)) as typeof d.timeline }));
    await flush();
    expect(r.log).toEqual(["sync commit"]);
  });

  it("a restarted engine gets the files again before the model", async () => {
    const doc = meshDocument([meshStep("f1", sum("a"))]);
    const r = rig(doc);
    r.meshes.add(sum("a"), file("a"));
    r.store.load(doc);
    await flush();
    r.log.length = 0;
    r.restart();
    await flush();
    expect(r.log).toEqual(["load a stl", "sync commit"]);
    expect(r.sync.getView().steps[0]?.state).toBe("ok");
  });

  it("a mesh the engine dropped is sent again although another change went out before its answer was looked at", async () => {
    const doc = meshDocument([meshStep("f1", sum("a"))]);
    const r = rig(doc);
    r.meshes.add(sum("a"), file("a"));
    r.store.load(doc);
    await flush();
    r.has.clear();
    r.log.length = 0;
    // The window changes the document the moment it sees the answer, so the next state is on its way without the mesh.
    let changed = false;
    r.sync.subscribe(() => {
      if (changed || r.sync.getView().steps[0]?.problem?.code !== "mesh_missing") return;
      changed = true;
      r.store.commit((d) => ({ ...d, timeline: d.timeline.map((f) => ({ ...f, unit: "cm" as const })) as typeof d.timeline }));
    });
    void r.sync.refresh();
    await flush();
    await flush();
    expect(r.log).toEqual(["sync commit", "sync commit", "load a stl", "sync commit"]);
    expect(r.sync.getView().steps[0]?.state).toBe("ok");
  });

  it("a mesh the engine dropped is sent again once; an engine that never keeps it is not asked for ever", async () => {
    const doc = meshDocument([meshStep("f1", sum("a"))]);
    const r = rig(doc);
    r.meshes.add(sum("a"), file("a"));
    r.store.load(doc);
    await flush();
    r.has.clear();
    r.log.length = 0;
    void r.sync.refresh();
    await flush();
    await flush();
    expect(r.log).toEqual(["sync commit", "load a stl", "sync commit"]);
    expect(r.sync.getView().steps[0]?.state).toBe("ok");
    // It may be dropped again later.
    r.has.clear();
    r.log.length = 0;
    void r.sync.refresh();
    await flush();
    await flush();
    expect(r.log).toEqual(["sync commit", "load a stl", "sync commit"]);

    r.beDeaf();
    r.has.clear();
    r.log.length = 0;
    void r.sync.refresh();
    for (let i = 0; i < 10; i++) await flush();
    expect(r.log).toEqual(["sync commit", "load a stl", "sync commit"]);
    expect(r.sync.getView().steps[0]?.problem?.code).toBe("mesh_missing");
  });

  it("a file nobody has is not waited for; a file the engine refuses goes to the log and the step fails", async () => {
    const doc = meshDocument([meshStep("f1", sum("a")), meshStep("f2", sum("b"))]);
    const r = rig(doc);
    r.refuseWith(new Error("broken in line 7"));
    r.meshes.add(sum("b"), file("b"));
    r.store.load(doc);
    for (let i = 0; i < 6; i++) await flush();
    expect(r.meshes.missingOf(r.store.getSnapshot())).toEqual([sum("a")]);
    expect(r.sync.getView().steps.map((s) => s.problem?.code)).toEqual(["mesh_missing", "mesh_missing"]);
    expect(r.lines.some((l) => l.includes("broken in line 7"))).toBe(true);
    expect(r.log.filter((l) => l.startsWith("load")).length).toBeLessThanOrEqual(2);
  });

  it("reading a chosen file gives what is in it; a refused one is kept nowhere", async () => {
    const r = rig(meshDocument([]));
    const facts = await r.meshes.read("stl", file("c"));
    expect(facts).toEqual({ checksum: sum("c"), format: "stl", triangleCount: 12, vertexCount: 8, bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }, closed: true });
    expect(r.meshes.bytesOf(sum("c"))?.byteLength).toBe(4);
    r.log.length = 0;
    r.store.commit(() => meshDocument([meshStep("f1", sum("c"))]));
    await flush();
    expect(r.log).toEqual(["sync commit"]);
    r.refuseWith(new Error("no"));
    await expect(r.meshes.read("obj", file("d"))).rejects.toThrow("no");
    expect(r.meshes.kept.files).toBe(1);
  });
});

describe("how long a file is kept", () => {
  const docOf = (...letters: string[]) => meshDocument(letters.map((l, i) => meshStep(`f${i + 1}`, sum(l))));

  it("as long as the document, the undo history or a dialog names it", () => {
    const r = rig(docOf());
    r.meshes.add(sum("a"), file("a"));
    r.store.commit(() => docOf("a"));
    const letGo = r.meshes.hold(sum("b"));
    r.meshes.add(sum("b"), file("b"));
    r.store.commit(() => docOf());
    expect(r.meshes.kept.files).toBe(2);
    letGo();
    letGo();
    expect(r.meshes.bytesOf(sum("b"))).toBeUndefined();
    r.store.undo();
    expect(r.meshes.missingOf(r.store.getSnapshot())).toEqual([]);
    r.store.undo();
    expect(r.meshes.bytesOf(sum("a"))).toBeDefined(); // a redo brings it back
    r.store.load(docOf());
    expect(r.meshes.kept.files).toBe(0);
  });

  it("files only the undo history names are kept up to the limit, the nearest first; the document's own always", () => {
    const r = rig(docOf(), 250);
    for (const l of ["a", "b", "c", "d", "e"]) {
      r.meshes.add(sum(l), file(l, 100));
      r.store.commit(() => docOf(l));
    }
    expect(r.meshes.kept).toEqual({ files: 3, bytes: 300 });
    expect(["a", "b", "c", "d", "e"].filter((l) => r.meshes.bytesOf(sum(l)))).toEqual(["c", "d", "e"]);
    r.store.undo();
    r.store.undo();
    expect(r.meshes.missingOf(r.store.getSnapshot())).toEqual([]);
    r.store.undo();
    expect(r.meshes.missingOf(r.store.getSnapshot())).toEqual([sum("b")]);
  });

  it("a long session with replaced files stays below the limit", () => {
    const r = rig(docOf(), 1000);
    const spy = vi.fn<(bytes: number) => void>();
    for (let i = 0; i < 300; i++) {
      const name = i.toString(16).padStart(64, "0");
      r.meshes.add(name, new Uint8Array(100));
      r.store.commit(() => meshDocument([meshStep("f1", name)]));
      spy(r.meshes.kept.bytes);
    }
    expect(Math.max(...spy.mock.calls.map(([b]) => b))).toBeLessThanOrEqual(1100);
  });

  it("the sizes of a document's files, with and without a step", () => {
    const r = rig(docOf());
    r.meshes.add(sum("a"), file("a", 100));
    r.meshes.add(sum("b"), file("b", 50));
    const doc = docOf("a", "b", "a");
    expect([...r.meshes.bytesIn(doc)]).toEqual([[sum("a"), 100], [sum("b"), 50]]);
    expect([...r.meshes.bytesIn(doc, "f2").keys()]).toEqual([sum("a")]);
  });
});

describe("what an undo or a redo can bring back", () => {
  it("is told by the document store, the nearest states first, without the current one", () => {
    const store = new DocumentStore(meshDocument([]));
    const docs = ["a", "b", "c", "d"].map((letter) => meshDocument([meshStep("f1", sum(letter))]));
    docs.forEach((d) => store.commit(d));
    expect(store.history().flatMap((d) => d.timeline.map((f) => (f.type === "meshImport" ? f.checksum[0] : "")))).toEqual(["c", "b", "a"]);
    store.undo();
    store.undo();
    expect(store.history().map((d) => d.timeline.flatMap((f) => (f.type === "meshImport" ? [f.checksum[0]] : [])).join())).toEqual(["a", "c", "", "d"]);
  });
});
