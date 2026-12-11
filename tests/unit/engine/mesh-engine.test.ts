// A mesh file on its whole way through the program against the real engine (the build named by HC_ENGINE_TESTING_EXE): read, inserted, shown with the size of
// its unit, moved, undone, packed into a project file and opened again by another engine, and divided into its faces. What the readers do with damaged files
// is tested in engine/tests/unit/mesh; here only that the reason arrives. Skipped, with the reason in the name, when the engine build is missing.
import { afterEach, beforeEach, expect, it } from "vitest";
import { meshGroups } from "../../../app/src/analyses/meshFaceGroups/content.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { boxTriangles, binaryStl, meshDocument, objText } from "../model/mesh-fixture.ts";
import { describeUnless, nativeTestingExe, skipUnlessNativeTesting } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";
import { testLink, until } from "./helpers/model-contract.ts";

const SLOW = 30_000;

describeUnless(skipUnlessNativeTesting, "a mesh file against the real engine", () => {
  const engines: TestEngine[] = [];
  let engine: TestEngine;
  const another = async () => {
    const e = await startEngine({ kind: "native", path: nativeTestingExe });
    engines.push(e);
    return e;
  };
  beforeEach(async () => {
    engine = await another();
  });
  afterEach(async () => {
    await Promise.all(engines.splice(0).map((e) => e.client.stop()));
  });

  const modelOn = (e: TestEngine) => new HalfCubeModelImpl(testLink(e), meshDocument([]), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  type Model = ReturnType<typeof modelOn>;
  const shown = (m: Model, when: (bodies: ReturnType<Model["getModelView"]>["bodies"]) => boolean, what: string) => until(m.subscribeModel, () => m.getModelView(), (v) => !v.pending && v.outcome !== null && when(v.bodies), what, SLOW);
  const box = boxTriangles(1, 2, 3);

  /** Reads the file and inserts it; gives the new step. */
  async function insert(m: Model, format: "stl" | "obj", bytes: Uint8Array, params: Record<string, unknown>) {
    const facts = await m.meshes.read(format, bytes);
    const release = m.meshes.hold(facts.checksum);
    const answer = await m.commands.run("meshImport.create", { checksum: facts.checksum, format, ...params });
    release();
    expect(answer).toMatchObject({ ok: true });
    return { facts, step: (answer as unknown as { result: { feature: string; body: string } }).result };
  }

  it("is a body with the size of its unit at its place, moves by its step, and goes and comes with undo and redo", async () => {
    const m = modelOn(engine);
    const { facts, step } = await insert(m, "stl", binaryStl(box), { unit: "cm", x: "5 mm" });
    expect(facts).toMatchObject({ format: "stl", triangleCount: 12, closed: true, bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 2, z: 3 } } });
    const body = (await shown(m, (b) => b.length === 1, "the mesh body")).bodies[0]!;
    expect([body.id, body.kind, body.mesh.indices.length]).toEqual([step.body, "mesh", 36]);
    expect(body.volume).toBeCloseTo(6000, 6);
    expect([body.bbox.min.x, body.bbox.max.x, body.bbox.max.y, body.bbox.max.z]).toEqual([5, 15, 20, 30]);
    expect(await m.commands.run("meshImport.edit", { feature: step.feature, x: "-5 mm", unit: "mm" })).toMatchObject({ ok: true });
    await shown(m, (b) => b[0]?.bbox.min.x === -5 && b[0].bbox.max.z === 3, "the moved body");
    m.document.undo();
    await shown(m, (b) => b[0]?.bbox.min.x === 5, "the first place");
    m.document.undo();
    await shown(m, (b) => b.length === 0, "no body");
    m.document.redo();
    await shown(m, (b) => b[0]?.bbox.min.x === 5, "the body again");
    expect(engine.schemaErrors).toEqual([]);
  }, SLOW);

  it("is inside the project file and comes back in an engine that has never seen it", async () => {
    const m = modelOn(engine);
    const files = [binaryStl(box), objText(boxTriangles(4, 5, 6))];
    await insert(m, "stl", files[0]!, { unit: "mm" });
    await insert(m, "obj", files[1]!, { unit: "in" });
    const bytes = await createFileEngine(() => engine.client, (c) => m.meshes.bytesOf(c)).pack(m.document.getSnapshot());

    const second = await another();
    const read = await createFileEngine(() => second.client).unpack(bytes);
    expect(read.doc.timeline).toEqual(m.document.getSnapshot().timeline);
    expect(read.meshes!.map((f) => Buffer.from(f.bytes).toString("hex")).sort()).toEqual(files.map((f) => Buffer.from(f).toString("hex")).sort());
    const reopened = modelOn(second);
    for (const f of read.meshes!) reopened.meshes.add(f.checksum, f.bytes);
    reopened.document.load(read.doc);
    const view = await shown(reopened, (b) => b.length === 2, "both mesh bodies");
    expect(view.steps.map((s) => s.state)).toEqual(["ok", "ok"]);
    expect(view.bodies[1]!.bbox.max.x).toBeCloseTo(4 * 25.4, 9);
    expect(second.schemaErrors).toEqual([]);
  }, SLOW);

  it("has the faces a crease separates as groups, with their areas, and one group when the angle is larger", async () => {
    const m = modelOn(engine);
    const { step } = await insert(m, "stl", binaryStl(box), { unit: "mm" });
    const body = (await shown(m, (b) => b.length === 1, "the mesh body")).bodies[0]!;
    const ask = async (creaseDeg: number) => {
      const { message, payload } = await engine.client.request({ type: "analysis.meshFaceGroups", body: step.body, creaseDeg }).reply;
      return meshGroups(message, payload);
    };
    const six = await ask(30);
    expect(six.meshKey).toBe(body.meshKey);
    expect(Array.from(six.areas).sort((a, b) => a - b)).toEqual([2, 2, 3, 3, 6, 6]);
    // The triangles of the box come in pairs, one pair per side.
    expect(Array.from(six.groups)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
    expect(Array.from((await ask(120)).areas)).toEqual([22]);
  }, SLOW);

  it("that is damaged is refused with its reason, and an operation on a mesh body with the body", async () => {
    const m = modelOn(engine);
    const good = binaryStl(box);
    await expect(m.meshes.read("stl", good.slice(0, good.length - 7))).rejects.toMatchObject({ code: "mesh_unreadable", reason: "truncated" });
    await expect(m.meshes.read("obj", new TextEncoder().encode("v 0 0 0\nf 1 2 3\n"))).rejects.toMatchObject({ code: "mesh_unreadable", reason: "badIndex" });
    const { step } = await insert(m, "stl", good, { unit: "mm" });
    const doc = m.document.getSnapshot();
    const scale = { id: "f900", type: "scale", name: "Skalieren1", component: "root", bodies: [step.body], point: { kind: "originPoint" }, factor: { value: 2 } };
    const { message } = await engine.client.request({ type: "model.sync", revision: 900, document: { ...doc, nextId: 2000, timeline: [...doc.timeline, scale] } as never, purpose: "commit" }).reply;
    expect(message.steps.find((s) => s.featureId === "f900")?.problem).toMatchObject({ code: "reference_unsuitable", refs: [step.body] });
  }, SLOW);
});
