// What the measure tool draws over the view (viewport/measure-view.ts): the line between the foot points with the value on it (ruler), the dimension line
// with extension lines and arrow tips (dimension), the thin line with ring feet and a card on a leader (leader), the arc and the dashed arms of an angle,
// and the cases where nothing can be placed (a point behind the camera, both ends on one place of the screen, an arm along the line of sight).
import { describe, expect, it } from "vitest";
import type { Vec3 } from "../../../app/src/engine/generated/protocol.ts";
import { ARC_PX, CARD_H, CARD_W, DIMENSION_OFFSET_PX, layoutMeasure, type MeasureDrawInput, type Project } from "../../../app/src/viewport/measure-view.ts";

/** A view straight onto the XY plane, 10 px to the mm, the origin at (100, 200), y up: z is the line of sight. */
const project: Project = (p) => ({ x: 100 + p.x * 10, y: 200 - p.y * 10 });
const size = { width: 800, height: 600 };
const v = (x: number, y: number, z = 0): Vec3 => ({ x, y, z });

const input = (over: Partial<MeasureDrawInput> = {}): MeasureDrawInput => ({ look: "ruler", project, size, places: [], pair: { from: v(0, 0), to: v(30, 0), text: "30 mm" }, ...over });

describe("the ruler look", () => {
  it("draws the line between the foot points, a solid dot at each and the value on the middle of the line", () => {
    const d = layoutMeasure(input());
    expect(d.lines).toEqual([{ a: { x: 100, y: 200 }, b: { x: 400, y: 200 }, role: "measure" }]);
    expect(d.feet).toEqual([{ at: { x: 100, y: 200 }, hollow: false }, { at: { x: 400, y: 200 }, hollow: false }]);
    expect(d.chip).toEqual({ at: { x: 250, y: 200 }, text: "30 mm" });
    expect(d.arrows).toEqual([]);
    expect(d.card).toBeNull();
    expect(d.arc).toBeNull();
  });
});

describe("the dimension look", () => {
  it("stands the dimension line off the measured line on the upper side, with extension lines, arrow tips and the value on it", () => {
    const d = layoutMeasure(input({ look: "dimension" }));
    const measure = d.lines.find((l) => l.role === "measure")!;
    expect(measure.a).toEqual({ x: 100, y: 200 - DIMENSION_OFFSET_PX });
    expect(measure.b).toEqual({ x: 400, y: 200 - DIMENSION_OFFSET_PX });
    expect(d.lines.filter((l) => l.role === "extension")).toHaveLength(2);
    expect(d.arrows).toHaveLength(2);
    // The tips touch the ends of the dimension line and point outwards.
    expect(d.arrows[0]).toEqual({ tip: measure.a, dir: { x: -1, y: -0 } });
    expect(d.arrows[1]).toEqual({ tip: measure.b, dir: { x: 1, y: 0 } });
    expect(d.chip).toEqual({ at: { x: 250, y: 200 - DIMENSION_OFFSET_PX }, text: "30 mm" });
    // The foot points stay marked.
    expect(d.feet.map((f) => f.at)).toEqual([{ x: 100, y: 200 }, { x: 400, y: 200 }]);
  });

  it("stands off upwards whichever way the line runs", () => {
    for (const to of [v(30, 0), v(-30, 0), v(0, 20), v(0, -20), v(20, 20)]) {
      const d = layoutMeasure(input({ look: "dimension", pair: { from: v(0, 0), to, text: "x" } }));
      const measure = d.lines.find((l) => l.role === "measure")!;
      const a = project(v(0, 0))!;
      const shift = (measure.a.y - a.y);
      expect(shift).toBeLessThanOrEqual(0);
    }
  });

  it("draws no arrow tips on a dimension line too short for them (10 px: less than two and a half tips)", () => {
    const d = layoutMeasure(input({ look: "dimension", pair: { from: v(0, 0), to: v(1, 0), text: "1 mm" } }));
    expect(d.arrows).toEqual([]);
  });
});

describe("the leader look", () => {
  it("draws hollow foot points and the card on a leader line from the middle, up and to the right", () => {
    const d = layoutMeasure(input({ look: "leader" }));
    expect(d.feet.every((f) => f.hollow)).toBe(true);
    expect(d.chip).toBeNull();
    expect(d.card).toEqual({ x: 250 + 52, y: 200 - 64 });
    const leader = d.lines.find((l) => l.role === "leader")!;
    expect(leader.a).toEqual({ x: 250, y: 200 });
    expect(leader.b).toEqual({ x: d.card!.x, y: d.card!.y + 16 });
  });

  it("keeps the card inside the view", () => {
    const near = layoutMeasure(input({ look: "leader", pair: { from: v(60, 38), to: v(69, 38), text: "9 mm" } }));
    expect(near.card!.x + CARD_W).toBeLessThanOrEqual(size.width);
    expect(near.card!.y).toBeGreaterThanOrEqual(0);
    const low = layoutMeasure(input({ look: "leader", pair: { from: v(0, -39), to: v(5, -39), text: "5 mm" } }));
    expect(low.card!.y + CARD_H).toBeLessThanOrEqual(size.height);
  });
});

describe("the angle", () => {
  const angle = { apex: v(0, 0), a: v(1, 0), b: v(0, 1), text: "90°" };

  it("draws an arc of the set size from arm to arm, the label beside it and the two arms dashed", () => {
    const d = layoutMeasure(input({ pair: { from: v(0, 0), to: v(30, 0), text: "30 mm", angle } }));
    expect(d.arc).not.toBeNull();
    expect(d.arc!.text).toBe("90°");
    expect(d.arc!.d.startsWith(`M${(100 + ARC_PX).toFixed(1)} 200.0`)).toBe(true);
    // It ends on the other arm.
    expect(d.arc!.d.endsWith(`L100.0 ${(200 - ARC_PX).toFixed(1)}`)).toBe(true);
    const legs = d.lines.filter((l) => l.role === "leg");
    expect(legs).toHaveLength(2);
    expect(Math.hypot(legs[0]!.b.x - legs[0]!.a.x, legs[0]!.b.y - legs[0]!.a.y)).toBeCloseTo(ARC_PX * 1.4, 6);
    // The label sits between the arms, off the apex.
    expect(d.arc!.label.x).toBeGreaterThan(100);
    expect(d.arc!.label.y).toBeLessThan(200);
  });

  it("draws no arc where an arm runs along the line of sight (no length on the screen)", () => {
    const d = layoutMeasure(input({ pair: { from: v(0, 0), to: v(30, 0), text: "30 mm", angle: { ...angle, a: v(0, 0, 1) } } }));
    expect(d.arc).toBeNull();
    expect(d.lines.filter((l) => l.role === "leg")).toEqual([]);
    // The distance is still drawn.
    expect(d.lines.filter((l) => l.role === "measure")).toHaveLength(1);
  });
});

describe("the angle in every view", () => {
  /** A view turned by `turn` round the axis y of the screen, 10 px to the mm, with parallel lines of sight or an eye 100 mm away. */
  const turned = (turn: number, perspective: boolean): Project => (p) => {
    const x = p.x * Math.cos(turn) + p.z * Math.sin(turn), z = p.z * Math.cos(turn) - p.x * Math.sin(turn);
    if (perspective && z > 99) return null;
    const scale = perspective ? 1000 / (100 - z) : 10;
    return { x: 400 + x * scale, y: 300 - p.y * scale };
  };
  const pointsOf = (d: string) => d.split(/[ML ]+/).filter(Boolean).map(Number).reduce<{ x: number; y: number }[]>((all, n, i) => (i % 2 === 0 ? [...all, { x: n, y: 0 }] : [...all.slice(0, -1), { x: all.at(-1)!.x, y: n }]), []);
  const draw = (angle: { a: Vec3; b: Vec3 }, project: Project, text = "90°") => layoutMeasure(input({ project, pair: { from: v(0, 0), to: v(30, 0), text: "30 mm", angle: { apex: v(0, 0), text, ...angle } } }));
  const reachOf = (points: { x: number; y: number }[]) => Math.max(...points.map((p) => Math.hypot(p.x - 400, p.y - 300)));

  it("keeps its arc at the set size however short either arm is seen", () => {
    for (const perspective of [false, true]) for (let degrees = 0; degrees <= 88; degrees += 4) for (const swap of [false, true]) {
      const arms = [v(1, 0), v(0, 1)] as const;
      const d = draw(swap ? { a: arms[1], b: arms[0] } : { a: arms[0], b: arms[1] }, turned((degrees * Math.PI) / 180, perspective));
      expect(d.arc, `${degrees}`).not.toBeNull();
      const reach = reachOf(pointsOf(d.arc!.d));
      expect(reach, `${degrees}`).toBeGreaterThan(ARC_PX * 0.9);
      expect(reach, `${degrees}`).toBeLessThan(ARC_PX * 1.1);
      for (const leg of d.lines.filter((l) => l.role === "leg")) expect(Math.hypot(leg.b.x - 400, leg.b.y - 300)).toBeLessThan(ARC_PX * 1.4 * 1.5);
    }
  });

  it("is a half circle between arms that point away from each other", () => {
    for (const turn of [0, 0.5, 1]) {
      const d = draw({ a: v(1, 0), b: v(-1, 0) }, turned(turn, false), "180°");
      const points = pointsOf(d.arc!.d);
      expect(points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
      expect(reachOf(points)).toBeCloseTo(ARC_PX, 0);
      // From one side of the apex to the other, with room between the arc and the arms.
      expect(points[0]!.x - 400).toBeCloseTo(400 - points.at(-1)!.x, 0);
      expect(Math.max(...points.map((p) => Math.abs(p.y - 300)))).toBeGreaterThan(ARC_PX * 0.8);
    }
  });

  it("has its value clear of the arc and of both arms: not a pixel of the text lies on a line", () => {
    for (const open of [8, 20, 45, 90, 120, 170, 180]) for (let turn = 0; turn < 360; turn += 30) for (const text of ["90°", "123.45°"]) {
      const at = (deg: number) => v(Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180));
      const d = draw({ a: at(turn), b: at(turn + open) }, turned(0, false), text);
      const { label } = d.arc!;
      // The text is about 6.6 px wide per character and 9 px high above and below the middle of its line.
      const box = { x: (text.length * 6.6) / 2, y: 6 };
      const points = pointsOf(d.arc!.d);
      const lines = [...points.slice(1).map((p, i) => [points[i]!, p] as const), ...d.lines.filter((l) => l.role === "leg").map((l) => [l.a, l.b] as const)];
      for (const [p, q] of lines) for (let k = 0; k <= 20; k++) {
        const x = p.x + ((q.x - p.x) * k) / 20, y = p.y + ((q.y - p.y) * k) / 20;
        expect(Math.abs(x - label.x) > box.x || Math.abs(y - label.y) > box.y, `${open}° at ${turn}°, ${text}`).toBe(true);
      }
      expect(Math.hypot(label.x - 400, label.y - 300)).toBeLessThan(ARC_PX * 1.4 + 50);
    }
  });
});

describe("what cannot be placed", () => {
  it("draws nothing of a pair whose end is not on the screen, and keeps the single places that are", () => {
    const behind: Project = (p) => (p.x > 20 ? null : project(p));
    const d = layoutMeasure(input({ project: behind, places: [v(1, 1), v(50, 0)] }));
    expect(d.lines).toEqual([]);
    expect(d.feet).toEqual([]);
    expect(d.chip).toBeNull();
    expect(d.places).toEqual([{ x: 110, y: 190 }]);
  });

  it("puts the value next to the feet when both ends are on one place of the screen (a distance along the line of sight)", () => {
    const d = layoutMeasure(input({ pair: { from: v(5, 5, 0), to: v(5, 5, 40), text: "40 mm" } }));
    expect(d.lines).toEqual([]);
    expect(d.feet).toHaveLength(2);
    expect(d.chip?.text).toBe("40 mm");
    const leader = layoutMeasure(input({ look: "leader", pair: { from: v(5, 5, 0), to: v(5, 5, 40), text: "40 mm" } }));
    expect(leader.card).not.toBeNull();
    // The card says the value: it is not there twice.
    expect(leader.chip).toBeNull();
  });

  it("draws only the places of a single pick", () => {
    const d = layoutMeasure({ look: "ruler", project, size, places: [v(2, 3)] });
    expect(d).toMatchObject({ lines: [], feet: [], chip: null, places: [{ x: 120, y: 170 }] });
  });
});
