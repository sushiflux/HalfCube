// Edges and faces of another part taken over into a sketch as a copy, against the real engine (release build): the curves lie where the part is seen from the
// sketch, for turned places and sketch planes (measured against points placed by hand), they are own fixed geometry in one undo step, nothing about the source is in the
// document, and the copy stays when the source changes.
import { afterAll, beforeAll, expect, it } from "vitest";
import { applyPlacement, normalisePlacement, relativePlacement, type Placement } from "../../../app/src/assembly/placement.ts";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { placementOf } from "../../../app/src/document/occurrences.ts";
import type { Feature, HalfCubeDocument, SketchData } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import type { SketchEditor } from "../../../app/src/model/editors.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { alreadyThere } from "../../../app/src/model/sketch-foreign.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";

const mm = (value: number) => ({ value, unit: "mm" as const });
/** Seven of the twelve edges of the tilted box cannot be seen in their true length from any origin plane, so a mix-up of the axes shows. */
const TILTED: Placement = normalisePlacement({ move: [60, 10, 20], turn: [0.3, 0.2, 0.5, 0.8] });
const HERE: Placement = normalisePlacement({ move: [-30, 45, 5], turn: [0.1, -0.4, 0.2, 0.88] });
const placeOf = ({ move, turn }: Placement) => ({ move: { x: move[0], y: move[1], z: move[2] }, turn: { x: turn[0], y: turn[1], z: turn[2], w: turn[3] } });

/** A box (40 x 24 x 10) with a hole through it, in h1 at i1; h2 is empty and stands at i2. */
function scene(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Regal", documentId: "foreign" });
  const on = { component: "h1", plane: { kind: "originPlane", plane: "xy" } };
  const timeline = [
    { ...on, id: "f1", type: "box", name: "Platte", center: { x: 0, y: 0 }, width: mm(40), depth: mm(24), height: mm(10), operation: "newBody", body: "b1" },
    { ...on, id: "f2", type: "cylinder", name: "Loch", center: { x: 8, y: 0 }, diameter: mm(6), height: mm(10), operation: "cut", body: "b1" },
  ] as unknown as Feature[];
  return withCurrentFormat({
    ...base, nextId: 100, timeline,
    components: [...base.components, { id: "h1", name: "Halter", bodies: [{ id: "b1", name: "Platte", visible: true, createdBy: "f1" }] }, { id: "h2", name: "Deckel", bodies: [] }],
    occurrences: [{ id: "i1", component: "h1", in: "root", place: placeOf(TILTED) }, { id: "i2", component: "h2", in: "root", place: placeOf(HERE) }],
  });
}

describeUnless(skipUnlessNativeRelease, "a copy of the shape of another part", () => {
  let engine: TestEngine;
  let model: HalfCubeModelImpl;
  let sketch: SketchEditor;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    model = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "start" }), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
    const doc = scene();
    const problems = documentProblems(doc);
    if (problems.length > 0) throw new Error(`the scene is not valid: ${JSON.stringify(problems)}`);
    model.document.load(doc);
    await model.sync.refresh();
    model.document.activateComponent("h2", "i2");
    sketch = await model.startSketch("xz");
  });
  afterAll(async () => {
    await sketch.finish();
    model.dispose();
    await engine.client.stop();
  });

  const place = (id: string): Placement => placementOf(model.document.getSnapshot().occurrences!.find((o) => o.id === id)!);
  const drawn = (): SketchData => (model.document.getSnapshot().timeline.find((f) => f.id === sketch.sketchId) as { sketch: SketchData }).sketch;
  /** A point of the box as it is seen from the sketch on the XZ plane of h2: along X, and along Z. */
  const seen = (p: readonly [number, number, number]): [number, number] => {
    const q = applyPlacement(relativePlacement(place("i2"), place("i1")), p);
    return [q[0], q[2]];
  };
  const pointsMatch = (sketchPoints: readonly { x: number; y: number }[], wanted: readonly (readonly [number, number])[]) => {
    for (const [x, y] of wanted) expect(Math.min(...sketchPoints.map((p) => Math.hypot(p.x - x, p.y - y))), `a point at ${x}, ${y}`).toBeLessThan(1e-6);
  };
  const body = () => model.getModelView().bodies.find((b) => b.id === "b1")!;
  const at = () => relativePlacement(place("i2"), place("i1"));

  it("brings the outline of a face of a turned part, with its hole, to where it is seen, in one undo step", async () => {
    const top = body().faces.find((f) => f.plane && f.plane.normal.z > 0.99 && f.plane.point.z > 9)!;
    const before = JSON.stringify(model.document.getSnapshot());
    const bodies = body().meshKey;
    expect(await sketch.copyForeign!({ body: "b1", kind: "face", name: top.name, at: at() })).toEqual({ ok: true });
    const made = drawn();
    expect(made.lines).toHaveLength(4);
    pointsMatch(made.points, [[20, 12, 10], [-20, 12, 10], [-20, -12, 10], [20, -12, 10]].map((p) => seen(p as [number, number, number])));
    // The round edge is an ellipse from here, with the long half axis of the circle's radius.
    const [e] = made.ellipses!;
    const point = (id: string) => made.points.find((p) => p.id === id)!;
    const centre = point(e!.center), end = point(e!.majorEnd);
    expect(Math.hypot(end.x - centre.x, end.y - centre.y)).toBeCloseTo(3, 6);
    pointsMatch([centre], [seen([8, 0, 10])]);
    expect(made.constraints.every((c) => c.kind === "fix")).toBe(true);
    // Nothing of the source is stored, and the model has no body and no step more than before.
    const doc = model.document.getSnapshot();
    expect(doc.timeline).toHaveLength(3);
    expect(JSON.stringify(doc.timeline[2])).not.toContain("b1");
    expect("projections" in doc.timeline[2]!).toBe(false);
    expect(documentProblems(doc)).toEqual([]);
    expect(model.getModelView().bodies.map((b) => [b.id, b.meshKey])).toEqual([["b1", bodies]]);
    expect(engine.schemaErrors).toEqual([]);
    model.document.undo();
    expect(JSON.parse(JSON.stringify(model.document.getSnapshot())).timeline).toEqual(JSON.parse(before).timeline);
    model.document.redo();
  });

  it("the same click again changes nothing and says so", async () => {
    const edge = body().edges.find((e) => e.curve === "line")!;
    const source = { body: "b1", kind: "edge" as const, name: edge.name, at: at() };
    const first = await sketch.copyForeign!(source);
    const count = drawn().lines.length;
    expect(await sketch.copyForeign!(source)).toMatchObject({ ok: false, reason: "invalid", code: "projectNothing" });
    expect(drawn().lines).toHaveLength(count);
    expect(first.ok || (first as { code?: string }).code === "projectNothing").toBe(true);
  });

  it("stays when the part moves or changes; taking it over again brings the new state", async () => {
    const still = JSON.stringify(drawn().points);
    const { document } = model;
    document.commit((d) => ({ ...d, occurrences: d.occurrences!.map((o) => (o.id === "i1" ? { ...o, place: placeOf({ ...TILTED, move: [90, 10, 20] }) } : o)), timeline: d.timeline.map((f) => (f.id === "f1" ? { ...f, width: mm(50) } as Feature : f)) }));
    expect(JSON.stringify(drawn().points)).toBe(still);
    const top = body().faces.find((f) => f.plane && f.plane.normal.z > 0.99 && f.plane.point.z > 9)!;
    expect(await sketch.copyForeign!({ body: "b1", kind: "face", name: top.name, at: at() })).toEqual({ ok: true });
    pointsMatch(drawn().points, [seen([25, 12, 10]), seen([-25, -12, 10])]);
    const points = JSON.parse(still) as { id: string; x: number; y: number }[];
    pointsMatch(drawn().points, points.map((p) => [p.x, p.y] as const));
  });

  it("knows what lies on it already, whichever way round it runs", () => {
    const line = { points: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 5, y: 1 }], lines: [{ id: "l", p1: "a", p2: "b" }], circles: [], arcs: [] };
    const back = { points: [{ id: "p1", x: 5, y: 1 }, { id: "p2", x: -0, y: 0 }], lines: [{ id: "l3", p1: "p1", p2: "p2", construction: false }], circles: [], constraints: [] };
    expect(alreadyThere(back, line as never)).toBe(true);
    expect(alreadyThere({ ...back, lines: [] }, line as never)).toBe(false);
    expect(alreadyThere(back, { ...line, splines: [{}] } as never)).toBe(false);
  });
});
