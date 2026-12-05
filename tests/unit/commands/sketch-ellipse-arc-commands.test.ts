// The radius dimensions of an elliptical arc: the command puts the number at the end of its own semi-axis like that of an ellipse, and the
// label geometry answers the arc as the ellipse it is cut from (so the number has a place and the measured value is the semi-axis).
import { describe, expect, it } from "vitest";
import { geometryOf, labelPlacement, labelPosition } from "../../../app/src/document/dimension-label.ts";
import { withSketch } from "../../../app/src/model/doc-edit.ts";
import type { SketchData, SketchFeature } from "../../../app/src/document/types.ts";
import { okResult, setup } from "./helpers.ts";

const sketchOf = (s: { store: { getSnapshot(): { timeline: unknown[] } } }, id: string) => (s.store.getSnapshot().timeline as SketchFeature[]).find((f) => f.id === id)!.sketch;

/** A sketch with an elliptical arc u910 (centre (0, 50), major end (30, 50), minor end (0, 62)) from t = 0.5 to 2.5, put into the document directly. */
async function withEllipseArc() {
  const s = setup();
  const { sketch } = okResult<{ sketch: string }>(await s.commands.run("sketch.create", { plane: "xy" }));
  okResult(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } }));
  const base = sketchOf(s, sketch);
  const at = (t: number) => ({ x: 30 * Math.cos(t), y: 50 + 12 * Math.sin(t) });
  const next: SketchData = {
    ...base,
    points: [...base.points, { id: "p910", x: 0, y: 50 }, { id: "p911", x: 30, y: 50 }, { id: "p912", x: 0, y: 62 }, { id: "p913", ...at(0.5) }, { id: "p914", ...at(2.5) }],
    ellipseArcs: [{ id: "u910", center: "p910", majorEnd: "p911", minorEnd: "p912", start: "p913", end: "p914", construction: false }],
  };
  s.store.commit((doc) => withSketch(doc, sketch, next));
  return { ...s, sketch };
}

describe("the label geometry and an elliptical arc", () => {
  const sketch = {
    points: [{ id: "c", x: 10, y: 20 }, { id: "m", x: 10, y: 30 }, { id: "n", x: 6, y: 20 }, { id: "s", x: 10, y: 30 }, { id: "e", x: 6, y: 20 }],
    lines: [],
    circles: [],
    ellipseArcs: [{ id: "u1", center: "c", majorEnd: "m", minorEnd: "n", start: "s", end: "e", construction: false }],
  } as unknown as SketchData;
  const g = geometryOf(sketch);

  it("answers as the ellipse it is cut from: centre, major radius with the direction of the major axis, minor radius", () => {
    const e = g.ellipse!("u1")!;
    expect(e.c).toEqual([10, 20]);
    expect(e.a).toBeCloseTo(10, 9);
    expect(e.b).toBeCloseTo(4, 9);
    expect(e.angle).toBeCloseTo(Math.PI / 2, 9);
    expect(g.ellipse!("u99")).toBeNull();
  });

  it("places the number of a radius and takes it back, like that of an ellipse", () => {
    for (const kind of ["majorRadius", "minorRadius"] as const) {
      const point = { x: 14, y: 33 };
      const label = labelPlacement(kind, ["u1"], point, g);
      const back = labelPosition(kind, ["u1"], label, g)!;
      expect(back.x).toBeCloseTo(point.x, 9);
      expect(back.y).toBeCloseTo(point.y, 9);
    }
  });
});

describe("sketch.dimension.add on an elliptical arc", () => {
  it("puts each radius beyond the end of its own semi-axis, as for an ellipse", async () => {
    const s = await withEllipseArc();
    // The editor learns of the arc put into the store with its first edit: an unrelated one comes first.
    okResult(await s.commands.run("sketch.line.add", { start: { x: 0, y: -10 }, end: { x: 10, y: -10 } }));
    okResult(await s.commands.run("sketch.dimension.add", { kind: "minorRadius", refs: ["u910"], value: "12 mm" }));
    okResult(await s.commands.run("sketch.dimension.add", { kind: "majorRadius", refs: ["u910"], value: "30 mm" }));
    const labels = sketchOf(s, s.sketch).constraints.filter((c) => c.kind === "majorRadius" || c.kind === "minorRadius") as unknown as { kind: string; label: { x: number; y: number } }[];
    const at = (kind: string) => labels.find((l) => l.kind === kind)!.label;
    // The major number lies on the major axis beyond its end (x > 1 major radius), the minor one on the minor axis beyond its end.
    expect(at("majorRadius").x).toBeGreaterThan(1);
    expect(at("majorRadius").y).toBeCloseTo(0, 9);
    expect(at("minorRadius").x).toBeCloseTo(0, 9);
    expect(at("minorRadius").y).toBeGreaterThan(12 / 30);
  });
});
