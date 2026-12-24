// A project file inserted into the open document, against the real engine: the inserted part is built to the same geometry as the file it comes from, with the
// same topological names but for the ids in them, next to whatever the document holds already, and it stays parametric. The parts of the collection, one
// sample of every kind of step, the kept files of the older formats and a shelf with formulas. Skipped, with the reason in the name, without an engine build.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { subtreeIds } from "../../../app/src/document/components.ts";
import { documentScope } from "../../../app/src/document/expression-bindings.ts";
import { parseValueInput } from "../../../app/src/document/expression-input.ts";
import type { Feature, HalfCubeDocument, Quantity } from "../../../app/src/document/types.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { projectToInsert } from "../../../app/src/files/insert-project.ts";
import { insertProject, type ReadProject } from "../../../app/src/files/insert-project-run.ts";
import { setParameterValue } from "../../../app/src/document/parameters.ts";
import { markOf } from "../../../app/src/document/id-number.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { document, faceBoundSketch, faceDisc, faceSketchDocument, faceSplitSketch, rectangle } from "../../fixtures/engine/cases.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { okResult } from "../commands/helpers.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

const SLOW = 300_000;
const mm = (value: number): Quantity => ({ value, unit: "mm" });
const PARTS = join(repoRoot, "website", "assets", "parts");
const bytesOf = (...path: string[]): Uint8Array => new Uint8Array(readFileSync(join(repoRoot, ...path)));

/** What a body is, with the mark of an inserted project taken out of the names again. */
function look(body: BodyView, mark: string | null) {
  const plain = (name: string): string => (mark === null ? name : name.replace(new RegExp(`([a-z])${mark}(?=\\d|[a-y]*z)`, "g"), "$1"));
  const at = (k: number): number[] => [0, 1, 2].map((i) => Math.round(body.mesh.edgePoints[k * 3 + i]! * 1e4) / 1e4 + 0);
  return {
    volume: Number(body.volume.toPrecision(9)),
    area: Number(body.area.toPrecision(9)),
    faces: body.faces.map((f) => plain(f.name)).sort(),
    // The name of an edge and the point it starts at: an edge that ran the other way round would show here.
    edges: body.edges.map((e) => `${plain(e.name)} ${at(e.pointStart).join()}`).sort(),
    vertices: (body.vertices ?? []).map((v) => plain(v.name)).sort(),
  };
}
type Look = ReturnType<typeof look>;

describeUnless(skipUnlessNativeRelease, "a project inserted into the open document against the real engine", () => {
  let engine: TestEngine;
  let m: HalfCubeModelImpl;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    m = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-insert" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
  }, SLOW);
  afterAll(async () => {
    await engine.client.stop();
  });

  let count = 0;
  const load = (doc: HalfCubeDocument): void => m.document.load({ ...doc, documentId: `doc-insert-${count++}` });
  const empty = (): HalfCubeDocument => createEmptyDocument({ rootName: "Teil", documentId: "doc" });
  async function built(): Promise<{ states: string[] }> {
    const done = await m.sync.refresh();
    if (done.kind !== "done") throw new Error(`The model was not built: ${JSON.stringify(done)} ${done.kind === "failed" ? String(done.error) : ""}`);
    expect(engine.schemaErrors).toEqual([]);
    return { states: done.value.message.steps.map((s) => `${s.state} ${s.problem?.code ?? ""}`) };
  }
  async function read(bytes: Uint8Array): Promise<ReadProject> {
    const { doc, meshes } = await createFileEngine(() => engine.client).unpack(bytes);
    return { doc: projectToInsert(doc), files: meshes ?? [] };
  }
  /** The file on its own, as it is when it is opened. */
  async function alone(project: ReadProject): Promise<{ looks: Map<string, Look>; states: string[] }> {
    load(project.doc);
    for (const f of project.files) m.meshes.add(f.checksum, f.bytes);
    const { states } = await built();
    return { looks: new Map(m.getModelView().bodies.map((b) => [b.id, look(b, null)])), states };
  }
  let names = 0;
  async function insert(project: ReadProject, parent = "root"): Promise<string> {
    const before = m.document.getSnapshot();
    const outcome = await insertProject({ document: m.document, meshes: m.meshes, sync: m.sync }, project, { name: `Teil ${names++}`, parent });
    if (outcome.kind !== "done") throw new Error(JSON.stringify(outcome) + (outcome.kind === "failed" ? String(outcome.error) : ""));
    closed(outcome.component, before);
    return outcome.component;
  }
  /** No step in the new component names anything outside it, and nothing outside names anything in it. */
  function closed(component: string, before: HalfCubeDocument): void {
    const mark = markOf(Number(component.slice(1)));
    const doc = m.document.getSnapshot();
    const inside = new Set(subtreeIds(doc, component));
    const marked = new RegExp(`(?<![a-z])[a-z]${mark}`);
    expect(doc.components.filter((c) => !before.components.some((b) => b.id === c.id)).map((c) => c.id).sort()).toEqual([...inside].sort());
    for (const f of doc.timeline) {
      const { component: home, ...rest } = f;
      const text = JSON.stringify(rest);
      if (!inside.has(home)) {
        expect(text).not.toMatch(marked);
        continue;
      }
      // Every id in the text of an inserted step has the mark.
      expect(text.match(/(?<=[":,|@~./[])[bf]\d+(?=[":,|@~./\]])/g) ?? []).toEqual([]);
    }
  }
  /** The bodies of an inserted part, by the ids of the file. */
  function partLooks(component: string): Map<string, Look> {
    const mark = markOf(Number(component.slice(1)));
    const doc = m.document.getSnapshot();
    const inside = new Set(subtreeIds(doc, component));
    const ids = new Set(doc.components.filter((c) => inside.has(c.id)).flatMap((c) => c.bodies.map((b) => b.id)));
    return new Map(m.getModelView().bodies.filter((b) => ids.has(b.id)).map((b) => [b.id.replace(mark, ""), look(b, mark)]));
  }

  /** Inserts the project everywhere and compares; gives how many steps were compared. */
  async function check(project: ReadProject): Promise<number> {
    const original = await alone(project);
    expect(project.doc.timeline).not.toHaveLength(0);
    // Into an empty document, twice: the second one meets every name of the first.
    load(empty());
    const first = await insert(project);
    expect((await built()).states).toEqual(original.states);
    expect(partLooks(first)).toEqual(original.looks);
    const second = await insert(project, first);
    expect((await built()).states).toEqual([...original.states, ...original.states]);
    expect(partLooks(second)).toEqual(original.looks);
    expect(partLooks(first).size).toBe(2 * original.looks.size);
    // Into a document that holds the file itself.
    load(project.doc);
    const own = await insert(project);
    expect((await built()).states).toEqual([...original.states, ...original.states]);
    expect(partLooks(own)).toEqual(original.looks);
    const others = new Map(m.getModelView().bodies.filter((b) => original.looks.has(b.id)).map((b) => [b.id, look(b, null)]));
    expect(others).toEqual(original.looks);
    // One undo takes everything back, one redo brings it again.
    const after = m.document.getSnapshot();
    m.document.undo();
    expect(m.document.getSnapshot().timeline).toEqual(project.doc.timeline);
    m.document.redo();
    expect(m.document.getSnapshot()).toBe(after);
    return original.states.length;
  }

  it.each(readdirSync(PARTS).filter((n) => n.endsWith(".hcube")))("%s", async (name) => {
    expect(await check(await read(new Uint8Array(readFileSync(join(PARTS, name)))))).toBeGreaterThan(0);
  }, SLOW);

  it.each(["format-1-box.hcube", "format-2-face-sketch.hcube", "format-3-pattern.hcube"])("the kept file %s of an older format", async (name) => {
    expect(await check(await read(bytesOf("tests", "fixtures", "files", name)))).toBeGreaterThan(0);
  }, SLOW);

  // The two kinds that name a kept file have a test of their own below.
  const kinds = Object.entries(KIND_SAMPLES).filter(([kind]) => kind !== "cadImport" && kind !== "meshImport");
  it.each(kinds)("a step of the kind %s", async (_kind, sample) => {
    expect(await check({ doc: projectToInsert(withCurrentFormat(sample())), files: [] })).toBeGreaterThan(0);
  }, SLOW);

  /** The sample sketch on the top face of the box, tied to projected edges of that face, with a dimension and a region that names them. */
  it("a sketch bound to projected edges, cut by one of them", async () => {
    for (const sketch of [faceBoundSketch(), faceSplitSketch()]) {
      const doc = projectToInsert(faceSketchDocument(sketch));
      expect(await check({ doc, files: [] })).toBe(doc.timeline.length);
    }
  }, SLOW);

  it("a pipe with corners, whose own names look like the ids of points", async () => {
    const base = KIND_SAMPLES.pipe();
    for (const section of ["square", "triangular"] as const) {
      const pipe = { ...base.timeline.at(-1)!, section, hollow: true, wall: { value: 0.5, unit: "mm" } } as Feature;
      // l1 and p1 are elements of the sketch, p1 and o1 are parts of the section too.
      const fillet = { id: "f20", name: "Rundung", component: "root", type: "fillet", sets: [{ edges: [{ body: "b2", edge: "f10:lateral:p1:l1" }], radius: { value: 0.1, unit: "mm" } }] } as Feature;
      const doc = projectToInsert(withCurrentFormat({ ...base, timeline: [...base.timeline.slice(0, -1), pipe, fillet] }));
      await check({ doc, files: [] });
      expect((await built()).states.filter((s) => !s.startsWith("ok"))).toEqual([]);
    }
  }, SLOW);

  it("bodies from a mesh file and from a STEP file: the files come along, once however often the project is inserted", async () => {
    const mesh = new TextEncoder().encode("v 0 0 0\nv 10 0 0\nv 0 10 0\nv 0 0 10\nf 1 3 2\nf 1 2 4\nf 2 3 4\nf 1 4 3\n");
    load(empty());
    const facts = await m.meshes.read("obj", mesh);
    const step = { id: "f5", name: "Netz", component: "root", type: "meshImport", checksum: facts.checksum, format: "obj", unit: "mm", placement: { x: mm(0), y: mm(0), z: mm(0) }, body: "b6" } as Feature;
    const doc = { ...empty(), nextId: 10, timeline: [step], components: [{ id: "root", name: "Teil", bodies: [{ id: "b6", name: "Netz", createdBy: "f5", visible: true }] }] };
    const files = [{ checksum: facts.checksum, bytes: mesh }];
    const packed = await createFileEngine(() => engine.client, () => mesh).pack(doc);
    const project = await read(packed);
    expect(project.files).toHaveLength(1);
    await check(project);
    expect(m.meshes.kept.files).toBe(1);
    await check({ doc: projectToInsert(doc), files });
    // The shapes of a STEP file, made from the box of the samples.
    load(document(rectangle(3)));
    await built();
    const { message, payload } = await engine.client.request({ type: "export.bodies", format: "step", bodies: [{ body: "b1", name: "Quader" }], quality: "fine" }).reply;
    const { facts: cad, shapeFile } = await m.meshes.readCad(new Uint8Array(payload!.slice(message.file.offset, message.file.offset + message.file.byteLength)));
    const base = { id: "f7", name: "Quader", component: "root", type: "cadImport", checksum: cad.checksum, source: "step", bodies: ["b8"] } as Feature;
    const shapes = { ...empty(), nextId: 10, timeline: [base], components: [{ id: "root", name: "Teil", bodies: [{ id: "b8", name: "Quader", createdBy: "f7", visible: true }] }] };
    await check({ doc: projectToInsert(shapes), files: [{ checksum: cad.checksum, bytes: shapeFile }] });
    expect(partLooks(m.document.getSnapshot().components.at(-1)!.id).get("b8")?.volume).toBeCloseTo(60 * 40 * 10, 3);
  }, SLOW);

  it("stays parametric: the shelf with if() and count formulas follows its own parameters, the shelf beside it does not", async () => {
    const run = async <R = unknown>(id: string, params: unknown) => okResult<R>(await m.commands.run(id, params));
    const doc = () => m.document.getSnapshot();
    const parameter = (name: string, value: string, kind?: string) => run("parameter.add", { name, value, ...(kind ? { kind } : {}) });
    const q = (text: string): Quantity => {
      const r = parseValueInput(text, { kind: "length", scope: documentScope(doc()) });
      if (!r.ok) throw new Error(`"${text}": ${r.error}`);
      return r.value;
    };
    load(empty());
    await parameter("Breite", "100 mm");
    await parameter("Spalten", "if(Breite >= 200 mm; 2; 1)", "number");
    await parameter("Fach", "(Breite - 20 mm - (Spalten - 1) * 4 mm) / Spalten");
    const editor = await m.startSketch("xy");
    const rectangleOf = async (x: number, width: string): Promise<string[]> => {
      const old = new Set(editor.getView().lines.map((l) => l.id));
      expect(await editor.addRectangle({ x, y: 1 }, { x: x + 60, y: 41 })).toEqual({ ok: true });
      const lines = editor.getView().lines.filter((l) => !old.has(l.id));
      const at = (id: string) => editor.getView().points.find((p) => p.id === id)!;
      const flat = lines.find((l) => Math.abs(at(l.p1).y - at(l.p2).y) < 1e-6)!;
      expect(await editor.addDimension("distance", [flat.id], q(width), { x: 0, y: 0 })).toEqual({ ok: true });
      return lines.map((l) => l.id);
    };
    const cell = await rectangleOf(1, "Fach");
    expect(await editor.addShape("pattern", { kind: "rectangular", sources: cell, count1: { value: 1, expression: "Spalten" }, direction1: { value: 0, unit: "deg" }, spacing1: q("Fach + 4 mm") })).toEqual({ ok: true });
    await editor.finish();
    const sketch = doc().timeline.at(-1)!.id;
    await run("extrude.create", { sketch, distance: "if(Breite > 150 mm; 30 mm; 10 mm)", operation: "newBody" });
    const project: ReadProject = { doc: projectToInsert(doc()), files: [] };
    await check(project);

    // The document now holds the shelf itself and one inserted: every name is there twice.
    expect(doc().parameters.map((p) => p.name)).toEqual(["Breite", "Spalten", "Fach", "Breite_2", "Spalten_2", "Fach_2"]);
    expect(doc().parameters.at(-1)!.expression).toBe("(Breite_2 - 20 mm - (Spalten_2 - 1) * 4 mm) / Spalten_2");
    const volumes = async (): Promise<number[]> => {
      expect((await built()).states.filter((s) => !s.startsWith("ok"))).toEqual([]);
      return m.getModelView().bodies.map((b) => Math.round(b.volume)).sort((a, b) => a - b);
    };
    expect(await volumes()).toEqual([80 * 40 * 10, 80 * 40 * 10]);
    const set = (name: string, text: string) => expect(setParameterValue(m.document, doc().parameters.find((p) => p.name === name)!.id, text)).toMatchObject({ ok: true });
    set("Breite_2", "204 mm");
    // Two compartments of 90 mm in one body, 30 mm deep; the other shelf is as it was.
    expect(await volumes()).toEqual([80 * 40 * 10, 2 * 90 * 40 * 30]);
    set("Breite", "204 mm");
    set("Breite_2", "100 mm");
    expect(await volumes()).toEqual([80 * 40 * 10, 2 * 90 * 40 * 30]);
  }, SLOW);

  it("a file the engine does not accept changes nothing: the document stays as it is and is still built", async () => {
    const part = faceSketchDocument(faceDisc());
    load(part);
    await built();
    const before = m.document.getSnapshot();
    const bad = document(rectangle(3));
    // The same elements in two sketches: the document's own check lets it pass, the engine does not.
    const twice = { ...bad, timeline: [...bad.timeline, { ...bad.timeline[0]!, id: "f30", name: "Skizze 30" }] };
    const outcome = await insertProject({ document: m.document, meshes: m.meshes, sync: m.sync }, { doc: twice, files: [] }, { name: "Teil", parent: "root" });
    expect(outcome).toMatchObject({ kind: "refused", refusal: { reason: "invalid" } });
    expect(m.document.getSnapshot()).toBe(before);
    expect((await built()).states.every((s) => s.startsWith("ok"))).toBe(true);
  }, SLOW);
});
