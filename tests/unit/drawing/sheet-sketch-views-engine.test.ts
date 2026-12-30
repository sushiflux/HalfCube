// Sketches on a view of a real part: how exactly the lines of the picture lie on the edges the engine measures, and what a sketch tied to such edges does - the edges hold still, the
// sketch follows them, also after the part was changed.
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { drawingReferenceCount, isPlainView, referenceCount } from "../../../app/src/document/drawings.ts";
import { centreOfRef } from "../../../app/src/document/drawing-sketch.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { DrawingAnchor, DrawingSketchPlace, DrawingSketchRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { anchorRequestOf } from "../../../app/src/drawing/requests.ts";
import type { ShownBody } from "../../../app/src/drawing/types.ts";
import { basisOf, geomOf, type ViewGeom } from "../../../app/src/drawing/viewspace.ts";
import { MAX_DRAWING_ANCHORS, MAX_DRAWING_REFERENCES } from "../../../app/src/engine/generated/protocol.ts";
import type { EditOutcome } from "../../../app/src/model/editors.ts";
import { isSheetSketchProblem } from "../../../app/src/model/problem-variants.ts";
import { openSheetSketch, sketchOnSheet } from "../../../app/src/model/sheet-sketch.ts";
import { anchorOfEdge, edgesOfScene, viewOnPaper, type PaperEdge, type PickContext } from "../../../app/src/screens/main/drawing/edit/sheet-geometry.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { realLink } from "../model/real-engine-link.ts";
import { blockDocument, workshop, type Cut, type Finished, type Size, type Workshop } from "./real-parts.ts";

const BODIES: readonly ShownBody[] = [{ body: "b900", path: [], name: "Platte" }];
const mm = (value: number) => ({ value, unit: "mm" as const });

const hole = (side: "top" | "front" | "left", x: number, y: number, r: number, depth?: number): Cut => ({ kind: "hole", side, at: [x, y], r, ...(depth ? { depth } : {}) });
const PARTS: readonly { name: string; size: Size; cuts: readonly Cut[] }[] = [
  { name: "a plate with holes", size: [120, 80, 12], cuts: [hole("top", 20, 20, 5), hole("top", 100, 20, 5), hole("top", 60, 40, 16)] },
  { name: "a block with pockets from three sides", size: [90, 60, 40], cuts: [{ kind: "pocket", side: "top", from: [20, 15], to: [70, 45], depth: 12 }, { kind: "pocket", side: "front", from: [30, 5], to: [50, 18], depth: 9 }, hole("left", 30, 12, 4, 20)] },
  { name: "odd sizes", size: [33.333, 77.7771, 21.123_456], cuts: [hole("top", 11.1117, 40.0001, 3.3333), hole("front", 17.77, 9.9, 2.0502)] },
  { name: "a large board", size: [2400, 1200, 19], cuts: [hole("top", 37, 37, 2.5), hole("top", 2363, 1163, 2.5), { kind: "pocket", side: "top", from: [600, 300], to: [1800, 900] }] },
  { name: "a tiny part", size: [3, 2, 0.5], cuts: [hole("top", 1.5, 1, 0.25), hole("top", 0.6, 0.6, 0.1)] },
];

interface Measured {
  edge: PaperEdge;
  anchor: DrawingAnchor;
  geom: ViewGeom;
}

describeUnless(skipUnlessNativeRelease, "a sketch on a view (real engine)", () => {
  let shop: Workshop;
  beforeAll(async () => {
    shop = await workshop();
  }, 60_000);
  afterAll(() => shop.close());
  afterEach(() => {
    if (shop.engine.schemaErrors.length) throw new Error(shop.engine.schemaErrors.join("\n"));
  });
  const link = () => realLink(shop.engine);
  const ok = async (edit: Promise<EditOutcome>): Promise<void> => {
    const outcome = await edit;
    if (!outcome.ok) throw new Error(JSON.stringify(outcome));
  };

  /** Every edge the sheet shows in full lines, with what the engine measures it to be, in the coordinates of its view. */
  async function measuredEdges({ sheet, input, scene }: Finished): Promise<Measured[]> {
    const edges = edgesOfScene(scene).filter((e) => !e.outline && !e.cut);
    const context: PickContext = { views: sheet.views, shown: BODIES, bodies: [], edges, paper: (view) => viewOnPaper(scene, input, view) };
    const anchors = edges.map((e) => anchorOfEdge(e, context)!);
    const { anchors: found } = (await link().request({ type: "drawing.anchors", bodies: ["b900"], anchors: anchors.map((a) => anchorRequestOf(a, BODIES)!) }).reply).message;
    return edges.flatMap((edge, i) => {
      const view = sheet.views.find((v) => v.id === edge.view)!;
      const answer = found[i]!;
      if (!isPlainView(view) || answer.state !== "ok") return [];
      const geom = geomOf(basisOf(view.kind), answer.shape, anchors[i]!);
      return geom ? [{ edge, anchor: anchors[i]!, geom }] : [];
    });
  }

  /** How far a line of the picture lies from the measured edge, in mm of the part. Null: the two are not of one kind, so nothing was compared. */
  function deviation({ edge, geom }: Measured, { scene, input }: Finished): number | null {
    const paper = viewOnPaper(scene, input, edge.view)!;
    let most: number | null = null;
    const seen = (...values: number[]): void => void (most = Math.max(most ?? 0, ...values));
    for (const c of edge.curves) {
      if (geom.kind === "segment" && c.kind === "line") {
        const du = geom.b.u - geom.a.u, dv = geom.b.v - geom.a.v, length = Math.hypot(du, dv);
        const places = [c.start, c.end].map(paper.from);
        for (const p of places) seen(Math.abs((p.u - geom.a.u) * dv - (p.v - geom.a.v) * du) / length);
        // Its ends too, where nothing hides a part of it.
        if (edge.curves.length === 1 && Math.abs(Math.hypot(places[0]!.u - places[1]!.u, places[0]!.v - places[1]!.v) - length) < 0.1 * length)
          for (const e of [geom.a, geom.b]) seen(Math.min(...places.map((p) => Math.hypot(p.u - e.u, p.v - e.v))));
      } else if (geom.kind === "circle" && geom.flat && (c.kind === "circle" || c.kind === "arc")) {
        const middle = paper.from(c.center);
        seen(Math.hypot(middle.u - geom.u, middle.v - geom.v), Math.abs(c.radius / paper.factor - geom.r));
      }
    }
    return most;
  }

  it.each(PARTS)("the lines of the picture lie on the measured edges: $name", async ({ size, cuts }) => {
    const made = await shop.sheet(size, cuts);
    const measured = await measuredEdges(made);
    const kinds = new Set(measured.map((m) => m.geom.kind));
    expect([...kinds]).toEqual(expect.arrayContaining(["segment", "circle"]));
    const compared = measured.map((m) => deviation(m, made)).filter((d) => d !== null);
    expect(compared).toHaveLength(measured.length);
    const most = Math.max(...compared);
    expect(most).toBeLessThan(1e-9);
  });

  const placeOf = (g: ViewGeom): DrawingSketchPlace =>
    g.kind === "segment" ? { kind: "line", a: g.a, b: g.b } : g.kind === "circle" ? { kind: "circle", centre: { u: g.u, v: g.v }, radius: g.r } : { kind: "point", at: g as { u: number; v: number } };

  /** The drawing of a part as a document, with the edges of its view from above. */
  async function drawn(size: Size, cuts: readonly Cut[]): Promise<{ main: DocumentStore; place: { drawing: string; sheet: string; view: string }; edges: Measured[] }> {
    const made = await shop.sheet(size, cuts);
    const top = made.sheet.views.find((v) => v.kind === "top")!;
    const { materials: _none, ...block } = blockDocument(size, cuts);
    const document: HalfCubeDocument = { ...block, format: 11, drawings: [made.input.drawing] };
    expect(documentProblems(document)).toEqual([]);
    return { main: new DocumentStore(document), place: { drawing: made.input.drawing.id, sheet: made.sheet.id, view: top.id }, edges: (await measuredEdges(made)).filter((m) => m.edge.view === top.id) };
  }
  const refOf = (id: string, m: Measured): DrawingSketchRef => ({ id, anchor: m.anchor as DrawingSketchRef["anchor"], was: placeOf(m.geom) });
  const holes: readonly Cut[] = [hole("top", 30, 30, 8), hole("top", 90, 30, 8)];

  it("lines and circles hold on to edges and round holes, and dragging never moves those", async () => {
    const { main, place, edges } = await drawn([120, 60, 10], holes);
    const left = edges.find((m) => m.geom.kind === "segment" && m.geom.a.u < 1 && m.geom.b.u < 1)!;
    const [one, two] = edges.filter((m) => m.geom.kind === "circle").sort((a, b) => (a.geom as { u: number }).u - (b.geom as { u: number }).u) as [Measured, Measured];
    const c1 = one.geom as Extract<ViewGeom, { kind: "circle" }>, c2 = two.geom as Extract<ViewGeom, { kind: "circle" }>;
    expect(c1.r).toBeCloseTo(8, 9);
    const s = (await openSheetSketch(main, link(), place, { edges: [refOf("@edge:r1", left), refOf("@edge:r2", one), refOf("@edge:r3", two)] }))!;
    const { editor } = s;
    await ok(editor.addLine({ x: c1.u + 2, y: c1.v + 12 }, { x: c2.u - 3, y: c2.v + 11 }));
    const line = editor.getView().lines.at(-1)!;
    // Touches both holes.
    await ok(editor.addConstraint("tangent", [line.id, "@edge:r2"]));
    await ok(editor.addConstraint("tangent", [line.id, "@edge:r3"]));
    // One end on the left edge of the part.
    await ok(editor.addConstraint("pointOnCurve", [line.p1, "@edge:r1"]));
    await ok(editor.addCircle({ snap: centreOfRef("@edge:r2") }, mm(24)));
    // An arc on the sheet that touches the hole.
    await ok(editor.addShape("arc", { center: { x: c2.u, y: c2.v - 14 }, start: { x: c2.u + 5, y: c2.v - 14 }, end: { x: c2.u - 5, y: c2.v - 14 } }));
    await ok(editor.addConstraint("tangent", [editor.getView().arcs.at(-1)!.id, "@edge:r3"]));
    const touches = () => {
      const stored = sketchOnSheet(main.getSnapshot(), place, s.place.id)!;
      const at = (id: string) => stored.sketch.points.find((p) => p.id === id)!;
      const [a, b] = [at(line.p1), at(line.p2)];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const off = (c: { u: number; v: number }) => Math.abs((c.u - a.x) * (b.y - a.y) - (c.v - a.y) * (b.x - a.x)) / length;
      expect(off(c1)).toBeCloseTo(8, 7);
      expect(off(c2)).toBeCloseTo(8, 7);
      expect(a.x).toBeCloseTo((left.geom as { a: { u: number } }).a.u, 7);
      const round = at(stored.sketch.circles[0]!.center);
      expect([round.x, round.y]).toEqual([expect.closeTo(c1.u, 7), expect.closeTo(c1.v, 7)]);
      const arc = stored.sketch.arcs![0]!, middle = at(arc.center), end = at(arc.start);
      const r = Math.hypot(end.x - middle.x, end.y - middle.y), d = Math.hypot(middle.x - c2.u, middle.y - c2.v);
      expect(Math.min(Math.abs(d - r - 8), Math.abs(d - Math.abs(r - 8)))).toBeLessThan(1e-7);
      return stored;
    };
    expect(touches().refs!.map((r) => r.id)).toEqual(["@edge:r1", "@edge:r2", "@edge:r3"]);
    const drag = editor.beginDrag([line.p2]);
    drag.moveTo(c2.u + 20, c2.v + 30);
    await ok(drag.end());
    const after = touches();
    // The edges are where they were.
    expect(after.refs!.map((r) => r.was)).toEqual([left, one, two].map((m) => placeOf(m.geom)));
    await s.finish();
    expect(documentProblems(main.getSnapshot())).toEqual([]);
    // Without its constraints an edge is let go.
    const again = (await openSheetSketch(main, link(), { ...place, id: s.place.id }))!;
    await ok(again.editor.remove(after.sketch.constraints.filter((c) => c.refs.includes("@edge:r1")).map((c) => c.id)));
    expect(sketchOnSheet(main.getSnapshot(), place, s.place.id)!.refs!.map((r) => r.id)).toEqual(["@edge:r2", "@edge:r3"]);
    await again.finish();
  });

  it.each(["sheet", "drawing"] as const)("one edge more than the %s can hold is refused in plain words, and the sketch goes on", async (full) => {
    const { main, place, edges } = await drawn([120, 60, 10], holes);
    const room = (doc: HalfCubeDocument): number => {
      const drawing = doc.drawings![0]!;
      return full === "sheet" ? MAX_DRAWING_ANCHORS - referenceCount(drawing.sheets[0]!) : MAX_DRAWING_REFERENCES - drawingReferenceCount(drawing);
    };
    // Room for one more.
    main.commit((doc) => {
      const bodies = Array.from({ length: room(doc) - 1 }, (_, i) => ({ body: `b${10_000 + i}` }));
      const [drawing, ...others] = doc.drawings!;
      const [first, ...views] = drawing!.sheets[0]!.views;
      const sheets = full === "sheet" ? [{ ...drawing!.sheets[0]!, views: [{ ...first!, omitted: [...first!.omitted, ...bodies.map((at) => ({ kind: "body" as const, at }))] }, ...views] }, ...drawing!.sheets.slice(1)] : drawing!.sheets;
      return { ...doc, drawings: [{ ...drawing!, sheets, ...(full === "drawing" ? { whole: [...(drawing!.whole ?? []), ...bodies] } : {}) }, ...others] };
    });
    expect(room(main.getSnapshot())).toBe(1);
    const [one, two] = edges.filter((m) => m.geom.kind === "circle") as [Measured, Measured];
    const s = (await openSheetSketch(main, link(), place, { edges: [refOf("@edge:r1", one), refOf("@edge:r2", two)] }))!;
    await ok(s.editor.addLine({ x: 32, y: 42 }, { x: 88, y: 42 }));
    const line = s.editor.getView().lines[0]!;
    await ok(s.editor.addConstraint("tangent", [line.id, "@edge:r1"]));
    const before = main.getSnapshot(), refused = await s.editor.addConstraint("tangent", [line.id, "@edge:r2"]);
    if (refused.ok || refused.reason !== "rejected") throw new Error(JSON.stringify(refused));
    expect(isSheetSketchProblem(refused.problem)).toBe(true);
    expect(refused.problem.values).toMatchObject({ allowed: full === "sheet" ? MAX_DRAWING_ANCHORS : MAX_DRAWING_REFERENCES });
    expect(main.getSnapshot()).toBe(before);
    // What needs no further edge still goes.
    await ok(s.editor.addLine({ x: 5, y: 5 }, { x: 9, y: 9 }));
    await s.finish();
    expect(sketchOnSheet(main.getSnapshot(), place, s.place.id)).toMatchObject({ refs: [{ id: "@edge:r1" }] });
  });

  it("the sketch follows an edge that has moved, from the measured places alone", async () => {
    const before = await drawn([120, 60, 10], holes), after = await drawn([120, 60, 10], [hole("top", 30, 30, 11), hole("top", 96, 34, 8)]);
    const round = (m: Measured[]) => m.filter((x) => x.geom.kind === "circle").sort((a, b) => (a.geom as { u: number }).u - (b.geom as { u: number }).u);
    const names = (m: Measured[]) => round(m).map((x) => (x.anchor as { edge: string }).edge);
    expect(names(after.edges)).toEqual(names(before.edges));
    const { main, place } = before;
    const s = (await openSheetSketch(main, link(), place, { edges: round(before.edges).map((m, i) => refOf(`@edge:r${i + 1}`, m)) }))!;
    await ok(s.editor.addLine({ x: 32, y: 42 }, { x: 88, y: 42 }));
    const line = s.editor.getView().lines[0]!;
    await ok(s.editor.addConstraint("tangent", [line.id, "@edge:r1"]));
    await ok(s.editor.addConstraint("tangent", [line.id, "@edge:r2"]));
    await s.finish();
    const stored = sketchOnSheet(main.getSnapshot(), place, s.place.id)!;
    const moved = round(after.edges).map((m) => m.geom as Extract<ViewGeom, { kind: "circle" }>);
    const reply = await shop.engine.client.request({
      type: "sketch.solve",
      sketch: stored.sketch,
      plane: { kind: "originPlane", plane: "xy" },
      projected: { points: moved.map((c, i) => ({ id: centreOfRef(`@edge:r${i + 1}`), x: c.u, y: c.v })), lines: [], circles: moved.map((c, i) => ({ id: `@edge:r${i + 1}`, center: centreOfRef(`@edge:r${i + 1}`), radius: c.r })), arcs: [] },
      diagnose: true,
      profiles: false,
    }).reply;
    expect(reply.message.status).toBe("solved");
    const at = (id: string) => reply.message.points.find((p) => p.id === id)!;
    const [a, b] = [at(line.p1), at(line.p2)];
    for (const c of moved) expect(Math.abs((c.u - a.x) * (b.y - a.y) - (c.v - a.y) * (b.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(c.r, 7);
    // Both on the same side as before.
    expect(Math.min(a.y, b.y)).toBeGreaterThan(Math.min(...moved.map((c) => c.v)));
    // An edge that is gone is named, and the sketch stays as it was.
    const lost = await shop.engine.client.request({ type: "sketch.solve", sketch: stored.sketch, plane: { kind: "originPlane", plane: "xy" }, projected: { points: [], lines: [], circles: [], arcs: [] }, diagnose: true, profiles: false }).reply;
    expect(lost.message.status).toBe("solved");
    expect(Object.values(lost.message.constraints)).toEqual(["lost", "lost"]);
    for (const p of lost.message.points) expect(p).toMatchObject(stored.sketch.points.find((q) => q.id === p.id)!);
  });
});
