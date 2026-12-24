// Components at several places, from the document to the engine and back (release build): the gap and the overlap of two moved cubes, a section through turned
// places, the mass and the inertia of a turned part beside the same part really turned by a step, and the files: a STEP file holds a part once with its twenty
// places, and reading it with places gives the same component at the same places; a 3MF file names each object once and the program's own reader finds it where it
// belongs. The geometry itself is tested in engine/tests/unit/inspect/placed_bodies_test.cpp and engine/tests/unit/export/placed_export_test.cpp.
import { afterAll, beforeAll, expect, it } from "vitest";
import { placedBox, placesOfTarget } from "../../../app/src/assembly/placed-bodies.ts";
import { placementsClose } from "../../../app/src/assembly/placement.ts";
import { massFacts } from "../../../app/src/analyses/centerOfMass/content.ts";
import type { InterferenceFacts, InterferenceReply, InterferenceWant } from "../../../app/src/analyses/interference/content.ts";
import { BuildMemo } from "../../../app/src/analyses/content.ts";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { expandPlaces, placementOf } from "../../../app/src/document/occurrences.ts";
import type { Analysis, Component, Feature, HalfCubeDocument, Occurrence } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { buildEngineExport, type ExportRequester } from "../../../app/src/export/engine-export.ts";
import type { BodyExportFormat } from "../../../app/src/files/export-types.ts";
import { buildImport, readImport, withPlaces } from "../../../app/src/files/import-model.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { AnalysisStore, buildAnalysisContent, planRequests } from "../../../app/src/screens/main/analysis-content.ts";
import { worldOf } from "../../../app/src/steps/measure/pick.ts";
import { MeasureSession } from "../../../app/src/steps/measure/session.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

const mm = (value: number) => ({ value, unit: "mm" as const });
const turnZ = (deg: number) => ({ x: 0, y: 0, z: Math.sin((deg * Math.PI) / 360), w: Math.cos((deg * Math.PI) / 360) });
const boxStep = (n: number, component: string, size: [number, number, number], x = 0): Feature =>
  ({ id: `f${n}`, type: "box", name: `f${n}`, component, plane: { kind: "originPlane", plane: "xy" }, center: { x, y: 0 }, width: mm(size[0]), depth: mm(size[1]), height: mm(size[2]), operation: "newBody", body: `b${n}` });
const component = (id: string, name: string, ...bodies: number[]): Component => ({ id, name, bodies: bodies.map((n) => ({ id: `b${n}`, name: `Körper ${n}`, createdBy: `f${n}`, visible: true })) });

function documentOf(components: Component[], occurrences: Occurrence[], timeline: Feature[], analyses: Analysis[] = []): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Gestell", documentId: "placed" });
  const doc = withCurrentFormat({ ...base, nextId: 1000, components: [{ ...base.components[0]!, ...component("root", "Gestell") }, ...components], timeline, analyses, occurrences });
  expect(documentProblems(doc)).toEqual([]);
  return doc;
}

describeUnless(skipUnlessNativeRelease, "placed components against the real engine", () => {
  let engine: TestEngine;
  let m: HalfCubeModelImpl;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    m = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-insert" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
  });
  afterAll(async () => {
    m.dispose();
    await engine.client.stop();
  });

  const build = async (doc: HalfCubeDocument) => {
    m.document.load(doc);
    const done = await m.sync.refresh();
    if (done.kind !== "done") throw new Error(JSON.stringify(done));
    expect(done.value.message.steps.map((s) => s.state)).toEqual(doc.timeline.map(() => "ok"));
    expect(engine.schemaErrors).toEqual([]);
    return m.getModelView();
  };
  const request: ExportRequester = async (command) => engine.client.request(command as never).reply;
  const write = async (doc: HalfCubeDocument, format: BodyExportFormat, nested = true): Promise<Uint8Array> => {
    const made = await buildEngineExport({ format, doc, view: m.getModelView(), nested, request });
    if (!made.ok) throw new Error(JSON.stringify(made));
    expect(engine.schemaErrors).toEqual([]);
    return made.bytes;
  };

  it("finds the overlap of two places of one cube, and the gap between them", async () => {
    const entry = { id: "a1", kind: "interference", name: "A", visible: true, target: { kind: "allBodies" }, showTouching: false } as Analysis;
    // Three places of a cube of 10 mm: at 0, 6 mm along x (4 x 10 x 10 shared), and in an assembly 30 mm away, where it is moved by another 5.
    const doc = documentOf(
      [component("h1", "Würfel", 1), component("h2", "Paar")],
      [
        { id: "i1", component: "h1", in: "root" },
        { id: "i2", component: "h1", in: "root", place: { move: { x: 6, y: 0, z: 0 }, turn: turnZ(90) } },
        { id: "i3", component: "h2", in: "root", place: { move: { x: 30, y: 0, z: 0 }, turn: turnZ(0) } },
        { id: "i4", component: "h1", in: "h2", place: { move: { x: 5, y: 0, z: 0 }, turn: turnZ(0) } },
      ],
      [boxStep(1, "h1", [10, 10, 10])],
      [entry],
    );
    const view = await build(doc);
    const want = planRequests(doc, view).others[0]! as InterferenceWant;
    const reply: InterferenceReply = await want.ask({ request: (c: never) => engine.client.request(c).reply } as never);
    const store = new AnalysisStore();
    store.set(want.channel, want.key, { state: "ready", value: reply });
    const locale = { t: (key: never, params: never) => formatMessage(lookup(catalogues.de, key), params), decimalComma: true } as never;
    const facts = buildAnalysisContent(doc, view, store, { shaded: true, locale }, new BuildMemo()).statuses.get("a1")!.facts as InterferenceFacts;
    expect(facts.pairs.map((p) => [p.a, p.b, p.aName, p.bName])).toEqual([["b1@i1", "b1@i2", "Körper 1 (Würfel:1)", "Körper 1 (Würfel:2)"]]);
    expect(facts.pairs[0]!.volume).toBeCloseTo(400, 6);

    const session = new MeasureSession(async (a, b, places) => (await engine.client.request({ type: "inspect.measure", a, ...(b ? { b } : {}), ...places }).reply).message);
    const places = new Map(expandPlaces(doc).map((p) => [p.path, p.at]));
    session.begin({ world: worldOf(view, [], (path) => places.get(path)), unsettled: false, engineReady: true });
    const distance = async (a: string, b: string): Promise<number> => {
      session.clear();
      session.click({ kind: "body", bodyId: "b1" }, true, a);
      session.click({ kind: "body", bodyId: "b1" }, true, b);
      await expect.poll(() => session.getState().result.kind, { timeout: 10_000 }).toBe("ready");
      const { result } = session.getState();
      if (result.kind !== "ready") throw new Error(result.kind);
      return result.answer.pair!.distance!;
    };
    // From 11 (the second cube's far side) to 30 + 5 - 5; from 5 to 30.
    expect(await distance("i2", "i3/i4")).toBeCloseTo(19, 9);
    expect(await distance("i1", "i3/i4")).toBeCloseTo(25, 9);
  }, 60_000);

  it("turns the inertia of a place as the engine has it of the part really turned by a step", async () => {
    const turn = 37;
    const entry = { id: "a1", kind: "centerOfMass", name: "S", visible: true, target: { kind: "allBodies" }, showValues: true, showInertia: true } as Analysis;
    // An L of two bodies, so the tensor has products before it is turned as well.
    const steps = (): Feature[] => [boxStep(1, "h1", [10, 30, 5]), boxStep(2, "h1", [40, 6, 12], 22)];
    const placed = documentOf([component("h1", "Winkel", 1, 2)], [{ id: "i1", component: "h1", in: "root", place: { move: { x: 7, y: -3, z: 11 }, turn: turnZ(turn) } }], steps(), [entry]);
    const ofPlace = massFacts({ doc: placed, view: await build(placed) }, entry as never);

    const move = (id: string, transform: object): Feature => ({ id, type: "move", name: id, component: "h1", objects: ["b1", "b2"], transform, copy: false }) as Feature;
    const turned = [
      ...steps(),
      move("f8", { kind: "rotate", axis: { kind: "originAxis", axis: "z" }, angle: { value: turn, unit: "deg" } }),
      move("f9", { kind: "translate", vector: { x: mm(7), y: mm(-3), z: mm(11) } }),
    ];
    const really = { ...documentOf([component("h1", "Winkel", 1, 2)], [{ id: "i1", component: "h1", in: "root" }], turned, [entry]) };
    const ofStep = massFacts({ doc: really, view: await build(really) }, entry as never);
    expect(ofPlace.bodies).toHaveLength(2);
    const size = Math.max(ofStep.total!.inertia.xx, ofStep.total!.inertia.yy, ofStep.total!.inertia.zz);
    for (const k of ["xx", "yy", "zz", "xy", "xz", "yz"] as const) expect(Math.abs(ofPlace.total!.inertia[k] - ofStep.total!.inertia[k]) / size).toBeLessThan(1e-9);
    for (const k of ["x", "y", "z"] as const) expect(ofPlace.total!.centre[k]).toBeCloseTo(ofStep.total!.centre[k], 8);
    expect(Math.abs(ofStep.total!.inertia.xy) / size).toBeGreaterThan(0.01);
  }, 60_000);

  const COUNT = 20;
  const bracket = (): HalfCubeDocument =>
    documentOf(
      [component("h1", "Halter", 1, 2)],
      Array.from({ length: COUNT }, (_, n): Occurrence => ({ id: `i${n + 1}`, component: "h1", in: "root", ...(n === 0 ? {} : { place: { move: { x: 60 * n, y: 3 * n, z: -2 * n }, turn: turnZ(17 * n) } }), ...(n === 4 ? { name: "Ecke" } : {}) })),
      [boxStep(1, "h1", [10, 30, 5]), boxStep(2, "h1", [40, 6, 12], 22)],
    );
  const labels = { bodyName: (n: number) => `Körper ${n}`, colourName: (hex: string) => hex, componentName: "Komponente" };
  const fresh = (): HalfCubeDocument => createEmptyDocument({ rootName: "Teil", documentId: "fresh" });

  it("writes twenty places of a part into a STEP file that holds it once, and reads the same places back", async () => {
    const doc = bracket();
    await build(doc);
    const bytes = await write(doc, "step");
    const text = new TextDecoder().decode(bytes);
    expect(text.match(/= ?NEXT_ASSEMBLY_USAGE_OCCURRENCE\(/g)).toHaveLength(COUNT + 2);
    expect(text.match(/= ?MANIFOLD_SOLID_BREP\(/g)).toHaveLength(2);

    const before = await readImport(m.meshes, "step", bytes);
    expect(await withPlaces(m.meshes, before, bytes, "flat")).toBe(before);
    const read = await withPlaces(m.meshes, before, bytes, "keep");
    const { doc: back, files } = buildImport(read, "Gestell.step", bytes, fresh(), { meshUnit: "mm", fresh: true }, labels);
    expect(documentProblems(back)).toEqual([]);
    expect(back.components.map((c) => [c.name, c.bodies.map((b) => b.name)])).toEqual([["Gestell", []], ["Halter", ["Körper 1", "Körper 2"]]]);
    expect(back.timeline).toHaveLength(1);
    expect(files).toHaveLength(1);
    expect(back.occurrences!.map((o) => o.name)).toEqual(doc.occurrences!.map((o) => o.name));
    back.occurrences!.forEach((o, n) => {
      expect(placementsClose(placementOf(o), placementOf(doc.occurrences![n]!), { distance: 1e-9, angle: 1e-7 })).toBe(true);
      expect([o.component, o.in]).toEqual([back.components[1]!.id, "root"]);
    });
    // It builds, with the shape file the read has kept.
    const view = await build(back);
    expect(view.bodies.map((b) => Math.round(b.volume))).toEqual([1500, 2880]);
    // As ever without it: every place a component with bodies of its own.
    const old = buildImport(before, "Gestell.step", bytes, fresh(), { meshUnit: "mm", fresh: true }, labels).doc;
    expect(old.components).toHaveLength(COUNT + 1);
    expect(old).not.toHaveProperty("occurrences");
  }, 120_000);

  it("keeps nested assemblies: what lies in a part that is there twice is written and read once", async () => {
    const doc = documentOf(
      [component("h1", "Schraube", 1), component("h2", "Flansch", 2)],
      [
        { id: "i1", component: "h1", in: "h2", place: { move: { x: 8, y: 0, z: 12 }, turn: turnZ(0) } },
        { id: "i2", component: "h1", in: "h2", place: { move: { x: -8, y: 0, z: 12 }, turn: turnZ(45) } },
        { id: "i3", component: "h2", in: "root" },
        { id: "i4", component: "h2", in: "root", place: { move: { x: 0, y: 90, z: 0 }, turn: turnZ(180) } },
      ],
      [boxStep(1, "h1", [4, 4, 9]), boxStep(2, "h2", [40, 40, 12])],
    );
    const view = await build(doc);
    const bytes = await write(doc, "step");
    expect(new TextDecoder().decode(bytes).match(/= ?MANIFOLD_SOLID_BREP\(/g)).toHaveLength(2);
    const read = await withPlaces(m.meshes, await readImport(m.meshes, "step", bytes), bytes, "keep");
    const { doc: back } = buildImport(read, "G.step", bytes, fresh(), { meshUnit: "mm", fresh: true }, labels);
    expect(documentProblems(back)).toEqual([]);
    expect(back.timeline).toHaveLength(2);
    const boxes = (d: HalfCubeDocument, v: typeof view) =>
      placesOfTarget(d, { kind: "allBodies" })
        .map((p) => placedBox(v.bodies.find((b) => b.id === p.body)!.bbox, p.at))
        .map((b) => [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((n) => Math.round(n * 1e4) / 1e4 + 0).join(" "))
        .sort();
    expect(boxes(back, await build(back))).toEqual(boxes(doc, view));
  }, 60_000);

  it("writes a 3MF file with each object once and its places as transforms, for a slicer too; an STL file has a copy per place", async () => {
    const doc = bracket();
    await build(doc);
    const triangles = 24;
    for (const nested of [true, false]) {
      const facts = await m.meshes.readParts(await write(doc, "3mf", nested));
      // The reader counts the triangles of every place, so each of the twenty brackets is there with its two boxes.
      expect(facts.triangleCount).toBe(triangles * COUNT);
      expect(facts.bbox.max.x).toBeGreaterThan(60 * (COUNT - 1));
    }
    const stl = await write(doc, "stl");
    expect(new DataView(stl.buffer, stl.byteOffset).getUint32(80, true)).toBe(triangles * COUNT);
  }, 60_000);
});
