// Changing the sheet: a view taken off and the alignment of views, what picked edges measure, where a dimension goes for a click and where a dragged line snaps.
import { describe, expect, it } from "vitest";
import { alignedAxis } from "../../../app/src/drawing/layout.ts";
import { paperView, touchPoint } from "../../../app/src/drawing/dimension.ts";
import { rowOffset } from "../../../app/src/drawing/paper.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import type { MeasuredGeometry } from "../../../app/src/drawing/viewspace.ts";
import type { DrawingDimension, DrawingSheet } from "../../../app/src/document/types.ts";
import type { SheetScene } from "../../../app/src/drawing/types.ts";
import {
  draggedLine,
  keyedPlace,
  edgesOfScene,
  keepsOrigin,
  measuredBy,
  reattachedBy,
  movedView,
  placeAt,
  sheetWithViewMoved,
  sidedAnchor,
  viewsWithoutDimensions,
  type PaperEdge,
  type PickContext,
} from "../../../app/src/screens/main/drawing/edit/sheet-geometry.ts";
import { inputFor, storedSheet } from "../drawing/sheet-helpers.ts";

const worktop = storedSheet("worktop");
const viewOfKind = (sheet: DrawingSheet, kind: string) => sheet.views.find((v) => v.kind === kind)!;
const withViews = (change: (view: DrawingSheet["views"][number]) => DrawingSheet["views"][number]): DrawingSheet => ({ ...worktop.sheet, views: worktop.sheet.views.map(change) });

describe("a view taken off the sheet", () => {
  const front = viewOfKind(worktop.sheet, "front");
  const off = withViews((v) => (v.id === front.id ? { ...v, off: true as const } : v));
  const before = buildScene(worktop.input);
  const after = buildScene(inputFor("worktop", off));

  it("is not drawn with its dimensions, and nothing else moves", () => {
    expect(after.views.has(front.id)).toBe(false);
    for (const d of worktop.sheet.dimensions) expect(after.dimensions.has(d.id)).toBe(d.view !== front.id);
    for (const [id, box] of after.views) expect(box).toEqual(before.views.get(id));
    expect(after.scale).toEqual(before.scale);
  });
});

describe("views beside each other", () => {
  const front = viewOfKind(worktop.sheet, "front");
  const top = viewOfKind(worktop.sheet, "top");
  const scene = buildScene(worktop.input);

  it("keep their alignment when one of them is moved", () => {
    expect(top.from).toBe(front.id);
    expect(alignedAxis("front", "top", "first")).toBe("y");
    const move = movedView(worktop.sheet, scene, "first", top.id, { x: 25, y: 9 })!;
    const moved = buildScene(inputFor("worktop", sheetWithViewMoved(worktop.sheet, move)));
    expect(moved.views.get(top.id)!.x).toBeCloseTo(scene.views.get(top.id)!.x, 1);
    expect(moved.views.get(top.id)!.y).toBeCloseTo(scene.views.get(top.id)!.y + 9, 1);
    expect(moved.views.get(front.id)).toEqual(scene.views.get(front.id));
  });

  it("go along with the one they stand beside", () => {
    const move = movedView(worktop.sheet, scene, "first", front.id, { x: 12, y: -4 })!;
    const moved = buildScene(inputFor("worktop", sheetWithViewMoved(worktop.sheet, move)));
    for (const id of [front.id, top.id]) {
      expect(moved.views.get(id)!.x).toBeCloseTo(scene.views.get(id)!.x + 12, 0);
      expect(moved.views.get(id)!.y).toBeCloseTo(scene.views.get(id)!.y - 4, 0);
    }
  });
});

describe("dimensions of which nothing is left but their place", () => {
  it("stand below each other, not on each other", () => {
    const top = viewOfKind(worktop.sheet, "top");
    const gone = (id: string): DrawingDimension => ({ id, view: top.id, kind: "diameter", a: { kind: "face", at: { body: "b999" }, face: "f1:side" }, place: { kind: "leader", to: { x: 8, y: -8 } }, was: 20 });
    const sheet = { ...worktop.sheet, dimensions: [gone("z801"), gone("z802"), gone("z803")] };
    const scene = buildScene(inputFor("worktop", sheet));
    const boxes = [...scene.dimensions.values()].map((d) => d.box);
    expect([...scene.dimensions.values()].map((d) => d.state)).toEqual(["lost", "lost", "lost"]);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.y).toBeGreaterThanOrEqual(boxes[i - 1]!.y + boxes[i - 1]!.height);
  });
});

const view = paperView({ minU: 0, minV: 0, maxU: 100, maxV: 50 }, 100, 100, 1);
const width: MeasuredGeometry = { kind: "linear", a: { u: 0, v: 0 }, b: { u: 100, v: 0 }, direction: { u: 1, v: 0 } };
const dimension = (place: DrawingDimension["place"]): DrawingDimension => ({ id: "z1", view: "z2", kind: "distance", a: { kind: "extent", axis: "x", end: "low" }, place, was: 100 });

describe("where a dimension goes", () => {
  it("stays exactly where it is clicked, also inside the view", () => {
    expect(placeAt(width, view, { x: 130, y: 163.7 })).toEqual({ kind: "line", side: "below", offset: 13.7 });
    expect(placeAt(width, view, { x: 130, y: 91.2 })).toEqual({ kind: "line", side: "above", offset: 8.8 });
    expect(placeAt(width, view, { x: 130, y: 140 })).toEqual({ kind: "line", side: "below", offset: -10 });
  });

  it("snaps a dragged line to a fixed row or to another line, wherever it was taken", () => {
    const start = { kind: "row", side: "below", row: 0 } as const;
    const down = (by: number, others: Parameters<typeof draggedLine>[2]["others"] = []) => draggedLine(dimension(start), start, { view, geometry: width, delta: { x: 40, y: by }, others });
    expect(down(rowOffset(2) - rowOffset(0) + 0.9)).toEqual({ kind: "row", side: "below", row: 2 });
    // Halfway between two rows, so only the other line is there to snap to.
    const other = { kind: "line", side: "below", offset: (rowOffset(3) + rowOffset(4)) / 2 } as const;
    expect(down(other.offset - rowOffset(0) - 0.8, [other])).toEqual(other);
    expect(down(other.offset - rowOffset(0) - 2, [other])).not.toEqual(other);
  });

  it("moves by one row with an arrow key and puts the text to an end along the line", () => {
    const start = { kind: "row", side: "below", row: 1 } as const;
    expect(keyedPlace(dimension(start), width, view, "ArrowDown", false)).toEqual({ place: { kind: "row", side: "below", row: 2 } });
    expect(keyedPlace(dimension(start), width, view, "ArrowUp", false)).toEqual({ place: { kind: "row", side: "below", row: 0 } });
    expect(keyedPlace(dimension(start), width, view, "ArrowLeft", false)).toEqual({ textAt: "a" });
    expect(keyedPlace(dimension(start), width, view, "ArrowRight", false)).toEqual({ textAt: "b" });
  });
});

describe("what picked edges measure", () => {
  const edge = (name: string, curves: PaperEdge["curves"], outline = false): PaperEdge => ({ key: name, view: "z2", entry: 0, name, outline, curves });
  const context = (edges: PaperEdge[]): PickContext => ({
    views: [{ id: "z2", kind: "front", shown: [], omitted: [], sight: [] }],
    shown: [{ body: "b1", path: ["i1"], name: "Teil" }],
    bodies: [
      {
        id: "b1",
        edges: [
          { name: "e1", curve: "line", pointStart: 0, pointCount: 2 },
          { name: "e3", curve: "line", pointStart: 2, pointCount: 2 },
        ],
        mesh: { edgePoints: new Float32Array([0, 0, 0, 100, 0, 0, 10, 0, 30, 90, 0, 30]) },
        // Corners behind and before each other: the front view looks along y, so all three at x = 0 lie at one place of the picture.
        vertices: [
          { name: "v-far", point: { x: 0, y: 30, z: 0 } },
          { name: "v-nearer", point: { x: 0, y: -20, z: 0 } },
          { name: "v-left", point: { x: 0, y: 0, z: 0 } },
          { name: "v-right", point: { x: 100, y: 0, z: 0 } },
        ],
      },
    ],
    edges,
    paper: () => view,
  });
  const at = { body: "b1", path: ["i1"] };
  const straight = edge("e1", [{ kind: "line", start: { x: 100, y: 150 }, end: { x: 200, y: 150 } }]);
  const circle = edge("e2", [{ kind: "circle", center: { x: 150, y: 125 }, radius: 10 }]);

  it("is the length of one straight edge, between its own corners and never one of another edge at the same place", () => {
    expect(measuredBy([straight], context([straight]))).toEqual({ kind: "distance", a: { kind: "vertex", at, vertex: "v-left" }, b: { kind: "vertex", at, vertex: "v-right" } });
  });

  it("is the diameter of a circle and the distance between two edges", () => {
    expect(measuredBy([circle], context([circle]))).toEqual({ kind: "diameter", a: { kind: "edge", at, edge: "e2" } });
    expect(measuredBy([straight, circle], context([straight, circle]))).toEqual({ kind: "distance", a: { kind: "edge", at, edge: "e1" }, b: { kind: "edge", at, edge: "e2" } });
  });

  it("is the angle between two straight edges that are not parallel", () => {
    const upright = edge("e3", [{ kind: "line", start: { x: 100, y: 150 }, end: { x: 100, y: 120 } }]);
    expect(measuredBy([straight, upright], context([straight, upright]))).toEqual({ kind: "angle", a: { kind: "edge", at, edge: "e1" }, b: { kind: "edge", at, edge: "e3" } });
  });

  it("attaches a dimension again to as many picks as it needs", () => {
    const corner = { kind: "vertex", at, vertex: "v-left" } as const, ordinate = { id: "z1", view: "z9", kind: "distance", ordinate: true, axis: "horizontal", a: corner, b: { kind: "edge", at, edge: "gone" }, place: { kind: "row", side: "below", row: 0 }, was: 1 } as DrawingDimension;
    const hole = measuredBy([circle], context([circle])) as Extract<ReturnType<typeof measuredBy>, { kind: string }>, line = measuredBy([straight], context([straight])) as typeof hole;
    const { ordinate: _, ...distance } = ordinate, answers = (state: "ok" | "lost") => ({ anchors: new Map([["z1", { a: { state } }]]) }) as unknown as Parameters<typeof keepsOrigin>[1];
    expect([keepsOrigin(ordinate, answers("ok")), keepsOrigin(ordinate, answers("lost")), keepsOrigin(distance, answers("ok"))]).toEqual([true, false, false]);
    // The place it counts from stays; where that is gone as well, two picks say both.
    expect(reattachedBy(ordinate, 1, hole, true)).toEqual({ kind: "distance", a: corner, b: hole.a });
    expect(reattachedBy(ordinate, 1, hole, false)).toBeNull();
    expect(reattachedBy(ordinate, 1, line, true)).toBeNull();
    expect(reattachedBy(ordinate, 2, line, true)).toBe(line);
    // From a corner to a hole: one straight edge gives both ends, one circle does not.
    expect([reattachedBy(distance, 1, hole, false), reattachedBy(distance, 1, line, false)]).toEqual([null, line]);
    expect(reattachedBy({ ...distance, a: { kind: "edge", at, edge: "e1" } }, 1, line, false)).toBeNull();
    const { b: __, ...round } = distance;
    expect(reattachedBy({ ...round, kind: "diameter" }, 1, hole, false)).toBe(hole);
  });

  it("is refused where the corners cannot be told", () => {
    const loose = edge("e3", [{ kind: "line", start: { x: 110, y: 120 }, end: { x: 190, y: 120 } }]);
    expect(measuredBy([loose], context([loose]))).toEqual({ refused: "noCorners" });
  });
});

describe("a pictorial view", () => {
  it("takes no dimensions, every other view does", () => {
    const views = (["front", "top", "left", "right", "back", "bottom", "pictorial"] as const).map((kind) => ({ id: kind, kind, shown: [], omitted: [], sight: [] }));
    expect(viewsWithoutDimensions(views)).toEqual(["pictorial"]);
  });
});

describe("the outlines of a round face", () => {
  // A round boss of 10 mm standing at x = 30, seen from the front: one line at 25 and one at 35.
  const stroke = (x: number) => ({ kind: "stroke" as const, owner: { kind: "line" as const, view: "z2", entry: 0, name: "f5:side", outline: true }, curves: [{ kind: "line" as const, start: { x, y: 150 }, end: { x, y: 120 } }], width: 0.5 });
  const lines = edgesOfScene({ marks: [stroke(125), stroke(135)] } as unknown as SheetScene);
  const context: PickContext = { views: [{ id: "z2", kind: "front", shown: [], omitted: [], sight: [] }], shown: [{ body: "b1", path: [], name: "Teil" }], bodies: [], edges: lines, paper: () => view };
  const at = { body: "b1" };
  const shape = { kind: "cylinder", at: { x: 30, y: 30, z: 0 }, axis: { x: 0, y: 0, z: 1 }, radius: 5 } as const;

  it("are picked one by one, each with its own side", () => {
    expect(lines).toHaveLength(2);
    expect(new Set(lines.map((e) => e.key)).size).toBe(2);
    expect(measuredBy([lines[0]!, lines[1]!], context)).toEqual({ kind: "distance", a: { kind: "face", at, face: "f5:side", side: "low" }, b: { kind: "face", at, face: "f5:side", side: "high" } });
  });

  it("take their side from the axis of the face, also when only one of them is seen", () => {
    const guess = { kind: "face", at, face: "f5:side", side: "low" } as const;
    expect(sidedAnchor(guess, lines[1]!, shape, "front", view)).toEqual({ ...guess, side: "high" });
    expect(sidedAnchor({ ...guess, side: "high" }, lines[0]!, shape, "front", view)).toEqual(guess);
    expect(sidedAnchor(guess, lines[1]!, undefined, "front", view)).toEqual(guess);
  });
});

describe("a leader to something that is seen at two places", () => {
  // On the paper at 110, 110 and 190, 110.
  const pair: MeasuredGeometry = { kind: "spot", u: 10, v: 40, other: { u: 90, v: 40 } };
  const drawn = (p: { x: number; y: number }) => {
    const place = placeAt(pair, view, p);
    if (place.kind !== "leader") throw new Error(place.kind);
    const touch = touchPoint(view, pair, place.to);
    return { touch: touch.x, text: { x: touch.x + place.to.x, y: touch.y + place.to.y } };
  };

  it("touches the one on the side of the text, which stands where the pointer is", () => {
    for (const [x, touch] of [[80, 110], [109, 110], [191, 190], [230, 190]] as const)
      for (const y of [80, 110, 140]) expect(drawn({ x, y })).toEqual({ touch, text: { x: expect.closeTo(x, 6) as number, y: expect.closeTo(y, 6) as number } });
  });

  it("keeps the text beside the nearer one while the pointer is between them", () => {
    for (const [x, touch, text] of [[115, 110, 109.9], [149, 110, 109.9], [151, 190, 190.1], [185, 190, 190.1]] as const)
      expect(drawn({ x, y: 70 })).toEqual({ touch, text: { x: expect.closeTo(text, 6) as number, y: expect.closeTo(70, 6) as number } });
  });
});
