// The cosmetic thread in the 3D view (drawing standard): a hole's thread is an open three-quarter circle at the
// major diameter; a bolt's is two lines at the core diameter along the thread and a ring at its end. Also the theme data behind it.
import { describe, expect, it } from "vitest";
import { cameraBasis, type ViewState } from "../../../app/src/viewport/camera.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { getTheme, modes, themeKeys } from "../../../app/src/theme/themes.ts";
import { dependsOnCamera, frameAround, gapDirection, isDrawable, threadDrawing, threadLines, threadsOnBodies, type CosmeticThread } from "../../../app/src/viewport/thread-cosmetic.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";

const view: ViewState = { target: [0, 0, 20], azimuth: Math.PI / 4, elevation: 0.5, distance: 200 };
const hole: CosmeticThread = { stepId: "t1", origin: [10, 20, 30], direction: [0, 0, -1], length: 12, majorDiameter: 8, minorDiameter: 6.4, internal: true };
const bolt: CosmeticThread = { stepId: "t2", origin: [0, 0, 0], direction: [0, 0, 1], length: 30, majorDiameter: 8, minorDiameter: 6.4, internal: false };

const segments = (lines: readonly number[]): [number[], number[]][] => {
  const out: [number[], number[]][] = [];
  for (let i = 0; i + 5 < lines.length; i += 6) out.push([lines.slice(i, i + 3), lines.slice(i + 3, i + 6)]);
  return out;
};
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
/**
 * The angle (degrees, 0 to 360) of a point around the axis through `centre` along `direction`, counted from the middle of the gap (gapDirection)
 * towards the frame's v axis: the gap of an open circle lies around 0, so it covers [0, half] and [360 - half, 360].
 */
function angleOf(p: readonly number[], centre: readonly number[], direction: [number, number, number]): number {
  const g = gapDirection(direction);
  const n = Math.hypot(...direction);
  const d = direction.map((x) => x / n) as [number, number, number];
  // The side direction h = d x g, the second axis of the angle.
  const h = [d[1] * g[2] - d[2] * g[1], d[2] * g[0] - d[0] * g[2], d[0] * g[1] - d[1] * g[0]];
  const rel = [p[0]! - centre[0]!, p[1]! - centre[1]!, p[2]! - centre[2]!];
  const deg = (Math.atan2(rel[0]! * h[0]! + rel[1]! * h[1]! + rel[2]! * h[2]!, rel[0]! * g[0] + rel[1]! * g[1] + rel[2]! * g[2]) * 180) / Math.PI;
  return (deg + 360) % 360;
}
/** The distance (degrees) of an angle from the middle of the gap: 0 in the middle, 180 opposite. */
const fromGap = (deg: number): number => (deg > 180 ? 360 - deg : deg);

describe("the thread of a hole", () => {
  const lines = threadLines(hole, view, 90);
  const segs = segments(lines);

  it("is a circle of the major diameter around the axis, in the plane where the thread starts", () => {
    expect(segs.length).toBeGreaterThan(20);
    for (const [a, b] of segs) {
      for (const p of [a, b]) {
        expect(p[2]).toBeCloseTo(30, 6);
        expect(Math.hypot(p[0]! - 10, p[1]! - 20)).toBeCloseTo(4, 6);
      }
    }
  });

  it("covers three quarters of the circle: the gap is 90 degrees and nothing else is missing", () => {
    const angles = segs.flatMap(([a, b]) => [angleOf(a, hole.origin, [0, 0, -1]), angleOf(b, hole.origin, [0, 0, -1])]);
    // No point lies strictly inside the gap (45 degrees to each side of its middle), the arc starts and ends at its edges and reaches the far side.
    for (const a of angles) expect(fromGap(a) < 44.999, `angle ${a}`).toBe(false);
    expect(angles.some((a) => Math.abs(fromGap(a) - 45) < 1e-6)).toBe(true);
    expect(angles.some((a) => Math.abs(fromGap(a) - 180) < 1e-6)).toBe(true);
    // The pieces follow each other: the arc is one polyline.
    for (let i = 1; i < segs.length; i++) expect(dist(segs[i]![0], segs[i - 1]![1])).toBeLessThan(1e-9);
  });

  it("does not move when the camera does", () => {
    expect(threadLines(hole, { ...view, azimuth: 2.2, elevation: -0.4, distance: 30 }, 90)).toEqual(lines);
    expect(dependsOnCamera([hole])).toBe(false);
  });

  it("takes the gap from the theme", () => {
    const wide = segments(threadLines(hole, view, 180));
    const angles = wide.flatMap(([a, b]) => [angleOf(a, hole.origin, [0, 0, -1]), angleOf(b, hole.origin, [0, 0, -1])]);
    for (const a of angles) expect(fromGap(a) < 89.999).toBe(false);
  });

  it("is open in the upper right of the view along the axis, whichever way the axis points (ISO 6410-1 prefers it there)", () => {
    // Seen from above (right = +X, up = +Y) a hole drilled down from a top face: no point of the circle in the quarter x > 0, y > 0 beyond the gap's edges.
    for (const direction of [[0, 0, -1], [0, 0, 1]] as const) {
      const t: CosmeticThread = { ...hole, direction: [...direction] };
      const points = segments(threadLines(t, view, 90)).flatMap(([a, b]) => [a, b]);
      for (const p of points) {
        const x = p[0]! - t.origin[0];
        const y = p[1]! - t.origin[1];
        // Inside the gap: the middle direction is (1, 1) and it reaches 45 degrees to each side, i.e. the whole open quarter x > 0, y > 0.
        expect(x > 1e-6 && y > 1e-6, `point ${x}, ${y} for ${direction.join(",")}`).toBe(false);
      }
      expect(points.some((p) => p[0]! - t.origin[0] > 3.9)).toBe(true);
      expect(points.some((p) => p[1]! - t.origin[1] > 3.9)).toBe(true);
    }
  });

  it("points the gap to the upper right of the front and the side view too", () => {
    const near = (a: readonly number[], b: readonly number[]) => a.every((x, i) => Math.abs(x - b[i]!) < 1e-9);
    const r = Math.SQRT1_2;
    // Axis along Y: the front view (right = +X, up = +Z); along X: the right view (right = +Y, up = +Z); along Z: the top view (+X, +Y).
    for (const d of [[0, 1, 0], [0, -1, 0]] as const) expect(near(gapDirection([...d]), [r, 0, r])).toBe(true);
    for (const d of [[1, 0, 0], [-1, 0, 0]] as const) expect(near(gapDirection([...d]), [0, r, r])).toBe(true);
    for (const d of [[0, 0, 1], [0, 0, -1]] as const) expect(near(gapDirection([...d]), [r, r, 0])).toBe(true);
  });

  it("has a gap direction across the axis for every direction, also along the body diagonal", () => {
    for (const d of [[1, 1, 1], [-1, -1, -1], [0.3, 0.4, 0.5], [0, 0, 1]] as const) {
      const g = gapDirection([...d]);
      const n = Math.hypot(...d);
      expect(Math.hypot(...g)).toBeCloseTo(1, 9);
      expect(g[0] * d[0] + g[1] * d[1] + g[2] * d[2]).toBeCloseTo(0, 9 - Math.round(Math.log10(n)));
    }
  });
});

describe("the thread of a bolt", () => {
  const basis = cameraBasis(view);
  const segs = segments(threadLines(bolt, view, 90));
  const lineSegs = segs.filter(([a, b]) => Math.abs(dist(a, b) - 30) < 1e-6);

  it("has two lines along the thread at the core diameter, across the line of sight", () => {
    expect(lineSegs).toHaveLength(2);
    for (const [a, b] of lineSegs) {
      expect(a[2]).toBeCloseTo(0, 6);
      expect(b[2]).toBeCloseTo(30, 6);
      expect(Math.hypot(a[0]!, a[1]!)).toBeCloseTo(3.2, 6);
      // The outline: the offset from the axis is across the view direction.
      const along = a[0]! * basis.forward[0] + a[1]! * basis.forward[1] + a[2]! * basis.forward[2];
      expect(along).toBeCloseTo(0, 6);
    }
    // One on each side of the axis.
    expect(lineSegs[0]![0][0]! * lineSegs[1]![0][0]! + lineSegs[0]![0][1]! * lineSegs[1]![0][1]!).toBeLessThan(0);
  });

  it("has a ring at the end of the thread: the half that faces the camera", () => {
    const ring = segs.filter((s) => !lineSegs.includes(s));
    expect(ring.length).toBeGreaterThan(8);
    const toCamera = [-basis.forward[0], -basis.forward[1], -basis.forward[2]];
    for (const [a, b] of ring) {
      for (const p of [a, b]) {
        expect(p[2]).toBeCloseTo(30, 6);
        expect(Math.hypot(p[0]!, p[1]!)).toBeCloseTo(4, 6);
        // Facing the camera: the point is on the camera's side of the axis.
        expect(p[0]! * toCamera[0]! + p[1]! * toCamera[1]!).toBeGreaterThanOrEqual(-1e-6);
      }
    }
  });

  it("follows the camera", () => {
    const turned = threadLines(bolt, { ...view, azimuth: view.azimuth + 1 }, 90);
    expect(turned).not.toEqual(threadLines(bolt, view, 90));
    expect(dependsOnCamera([hole, bolt])).toBe(true);
  });

  it("seen along its axis is an open three-quarter circle at the CORE diameter (the thread root, ISO 6410-1), without lines", () => {
    const head = segments(threadLines(bolt, { ...view, elevation: Math.PI / 2 }, 90));
    expect(head.every(([a, b]) => Math.abs(dist(a, b) - 30) > 1e-3)).toBe(true);
    // Minor radius 3.2, not the major radius 4; in the plane of the thread end.
    for (const [a, b] of head) {
      for (const p of [a, b]) {
        expect(Math.hypot(p[0]!, p[1]!)).toBeCloseTo(3.2, 6);
        expect(p[2]).toBeCloseTo(30, 6);
      }
    }
    // Three quarters: the gap is 90 degrees, nothing else is missing.
    const angles = head.flatMap(([a, b]) => [angleOf(a, bolt.origin, [0, 0, 1]), angleOf(b, bolt.origin, [0, 0, 1])]);
    for (const a of angles) expect(fromGap(a) < 44.999, `angle ${a}`).toBe(false);
    expect(angles.some((a) => Math.abs(fromGap(a) - 45) < 1e-6)).toBe(true);
    for (let i = 1; i < head.length; i++) expect(dist(head[i]![0], head[i - 1]![1])).toBeLessThan(1e-9);
  });

  it("keeps the end ring of the side view at the major diameter, the hole's circle at the major diameter too", () => {
    const side = segments(threadLines(bolt, view, 90)).filter(([a, b]) => Math.abs(dist(a, b) - 30) > 1e-6);
    for (const [a, b] of side) for (const p of [a, b]) expect(Math.hypot(p[0]!, p[1]!)).toBeCloseTo(4, 6);
    for (const [a, b] of segments(threadLines(hole, view, 90))) for (const p of [a, b]) expect(Math.hypot(p[0]! - 10, p[1]! - 20)).toBeCloseTo(4, 6);
  });

  it("is drawn the same in the orthographic projection (the outline across the parallel line of sight)", () => {
    const ortho = segments(threadLines(bolt, { ...view, projection: "orthographic" }, 90)).filter(([a, b]) => Math.abs(dist(a, b) - 30) < 1e-6);
    expect(ortho).toHaveLength(2);
  });
});

describe("where the core lines of a bolt lie", () => {
  const coreLines = (v: ViewState, core: "axis" | "surface" | "both") => segments(threadLines(bolt, v, 90, core)).filter(([a, b]) => Math.abs(dist(a, b) - 30) < 1e-6);
  const views: ViewState[] = [view, { ...view, projection: "orthographic" }, { ...view, azimuth: 2.6, elevation: -0.7 }, { ...view, elevation: 0.02, distance: 2000 }];

  it("on the surface: at the major diameter, as far from the axis across the line of sight as the core, on the side of the camera", () => {
    for (const v of views) {
      const axis = coreLines(v, "axis"), surface = coreLines(v, "surface");
      expect(surface).toHaveLength(2);
      for (const [i, [a]] of surface.entries()) {
        expect(Math.hypot(a[0]!, a[1]!)).toBeCloseTo(4, 6);
        const at = axis[i]![0], lift = [a[0]! - at[0]!, a[1]! - at[1]!];
        // Lifted at a right angle to the direction in which the core's outline stands off the axis, so the distance on the screen stays.
        expect(lift[0]! * at[0]! + lift[1]! * at[1]!).toBeCloseTo(0, 6);
        const eye = cameraBasis(v).eye;
        expect(lift[0]! * eye[0] + lift[1]! * eye[1]).toBeGreaterThan(0);
        expect(a[2]).toBeCloseTo(0, 6);
      }
    }
  });

  it("in a cut bolt: both, and the ring and a hole's circle are the same everywhere", () => {
    expect(coreLines(view, "both")).toEqual([...coreLines(view, "axis"), ...coreLines(view, "surface")]);
    const rest = (core: "axis" | "surface" | "both") => segments(threadLines(bolt, view, 90, core)).filter(([a, b]) => Math.abs(dist(a, b) - 30) > 1e-6);
    expect(rest("surface")).toEqual(rest("axis"));
    expect(rest("both")).toEqual(rest("axis"));
    expect(threadLines(hole, view, 90, "surface")).toEqual(threadLines(hole, view, 90));
  });
});

describe("what is drawn at all", () => {
  it("is nothing for a thread without a length or a diameter, or with a corrupt number", () => {
    for (const bad of [{ length: 0 }, { majorDiameter: 0 }, { minorDiameter: -1 }, { length: NaN }, { direction: [0, 0, 0] as [number, number, number] }, { origin: [NaN, 0, 0] as [number, number, number] }]) {
      const t = { ...bolt, ...bad };
      expect(isDrawable(t)).toBe(false);
      expect(threadLines(t, view, 90)).toEqual([]);
    }
  });

  it("puts every thread of a list into one buffer", () => {
    const both = threadDrawing([hole, bolt], view, 90).lines;
    expect(both).toEqual([...threadLines(hole, view, 90), ...threadLines(bolt, view, 90)]);
    expect(threadDrawing([], view, 90).lines).toEqual([]);
  });

  it("has a stable frame across the axis, also for an axis along Z or X", () => {
    for (const d of [[0, 0, 1], [0, 0, -1], [1, 0, 0], [0.3, 0.4, 0.5]] as const) {
      const { u, v } = frameAround([...d]);
      const n = Math.hypot(...d);
      const dn = d.map((x) => x / n);
      expect(Math.hypot(...u)).toBeCloseTo(1, 9);
      expect(Math.hypot(...v)).toBeCloseTo(1, 9);
      expect(u[0] * dn[0]! + u[1] * dn[1]! + u[2] * dn[2]!).toBeCloseTo(0, 9);
      expect(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]).toBeCloseTo(0, 9);
    }
  });
});

describe("the theme data of the cosmetic thread", () => {
  it("is the muted colour of the theme, fine, with an open three-quarter circle", () => {
    for (const key of themeKeys) {
      for (const mode of modes) {
        const s = styleFromTheme(key, mode);
        expect(s.thread.color).toBe(getTheme(key).tokens[mode].muted);
        expect(s.thread.width).toBeGreaterThan(0);
        expect(s.thread.width).toBeLessThan(s.lines.datum.width);
        expect(s.thread.gapDegrees).toBe(90);
      }
    }
  });

  it("stands out from the view at least 3:1 in every theme and mode", () => {
    for (const key of themeKeys) {
      for (const mode of modes) {
        const tokens = getTheme(key).tokens[mode];
        expect(contrastRatio(tokens.muted, tokens.viewport), `${key} ${mode} on viewport`).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(tokens.muted, tokens.viewport2), `${key} ${mode} on viewport2`).toBeGreaterThanOrEqual(3);
      }
    }
  });

});

describe("threadsOnBodies", () => {
  const quarter = Math.SQRT1_2;
  const on = (bodyId: string): CosmeticThread => ({ ...hole, bodyId });

  it("leaves the threads alone while every body is where it belongs", () => {
    const items = [on("b1")];
    expect(threadsOnBodies(items, new Map())).toBe(items);
    expect(threadsOnBodies(items, new Map([["b2", { rest: null, at: null, fade: 0 }]]))).toEqual(items);
  });

  it("takes a thread along with its body, from where the body belongs, and no other", () => {
    // The body belongs 100 further along x and is now turned a quarter about Z there: x 10, y 20 of its own become x -20, y 10.
    const rest = { move: [100, 0, 0] as [number, number, number], turn: [0, 0, 0, 1] as [number, number, number, number] };
    const at = { move: [100, 0, 5] as [number, number, number], turn: [0, 0, quarter, quarter] as [number, number, number, number] };
    const [moved, other] = threadsOnBodies([{ ...on("b1"), origin: [110, 20, 30], direction: [1, 0, 0] }, on("b2")], new Map([["b1", { rest, at, fade: 0.4 }]]));
    [80, 10, 35].forEach((n, i) => expect(moved!.origin[i]).toBeCloseTo(n, 9));
    [0, 1, 0].forEach((n, i) => expect(moved!.direction[i]).toBeCloseTo(n, 9));
    expect(other).toEqual(on("b2"));
  });

  it("draws none on a body that is faded out", () => {
    expect(threadsOnBodies([on("b1"), on("b2"), hole], new Map([["b1", { rest: null, at: null, fade: 0 }]]))).toEqual([on("b2"), hole]);
  });
});
