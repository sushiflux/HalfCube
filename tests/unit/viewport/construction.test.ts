// Construction planes, axes and points in the 3D view (decision E123, mockup variant 1): what each is made of, its colour and
// weight per state, the sizes that follow the screen, the origin axes as pick targets, and the theme data behind it (own colour, contrast).
import { describe, expect, it } from "vitest";
import { DEFAULT_FOV_Y, worldToScreen, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import {
  axisGlyph,
  buildGlyphDrawing,
  buildPlaneDrawing,
  datumCamera,
  datumFills,
  datumStateLook,
  datumStateOf,
  datumStates,
  datumWidths,
  hasGlyphs,
  originAxisOfRef,
  originAxisOfStepId,
  originAxisStepId,
  planeBuffers,
  planeCorners,
  pointGlyph,
  type GlyphBuffers,
} from "../../../app/src/viewport/construction.ts";
import type { ConstructionAxisItem, ConstructionPickable, ConstructionPlaneItem, ConstructionPointItem } from "../../../app/src/viewport/construction-pick.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";
import type { EntityRef } from "../../../app/src/viewport/types.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { modes, themeKeys, getTheme } from "../../../app/src/theme/themes.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 };
const view: ViewState = { target: [0, 0, 0], azimuth: Math.PI / 4, elevation: 0.6, distance: 220 };
const cam = datumCamera(view, lens);
const style = styleFromTheme("praezision", "light");

const plane: ConstructionPlaneItem = { type: "plane", stepId: "p", frame: { origin: [10, 20, 30], xAxis: [1, 0, 0], yAxis: [0, 1, 0] }, halfWidth: 40, halfHeight: 25 };
const axis: ConstructionAxisItem = { type: "axis", stepId: "a", from: [-30, 0, 0], to: [60, 0, 0] };
const point: ConstructionPointItem = { type: "point", stepId: "pt", point: [5, 5, 5] };
const px = (p: readonly number[]) => worldToScreen(view, lens, [p[0]!, p[1]!, p[2]!])!;
const tickEnds = (lines: readonly number[], i: number) => {
  const [a, b] = seg(lines, i);
  return [px(a), px(b)] as const;
};
const seg = (lines: readonly number[], i: number) => [lines.slice(i * 6, i * 6 + 3), lines.slice(i * 6 + 3, i * 6 + 6)] as const;

describe("a construction plane", () => {
  it("has the four corners of its rectangle around its middle", () => {
    expect(planeCorners(plane)).toEqual([[-30, -5, 30], [50, -5, 30], [50, 45, 30], [-30, 45, 30]]);
  });

  it("is a fill of two triangles, a frame of four segments and corner brackets of eight arms", () => {
    const b = planeBuffers(plane, 0.14);
    expect(b.fill.length).toBe(2 * 3 * 3);
    expect(b.frame.length).toBe(4 * 6);
    expect(b.brackets.length).toBe(8 * 6);
  });

  it("has each bracket arm along one of the two edges that meet in its corner, a share of the edge long", () => {
    const b = planeBuffers(plane, 0.14);
    // The first corner (-30, -5, 30): one arm along x (80 mm * 0.14) and one along y (50 mm * 0.14).
    const [a0, a1] = seg(b.brackets, 0);
    const [c0, c1] = seg(b.brackets, 1);
    expect(a0).toEqual([-30, -5, 30]);
    expect(a1[0]).toBeCloseTo(-30 + 80 * 0.14, 9);
    expect(a1[1]).toBeCloseTo(-5, 9);
    expect(c0).toEqual([-30, -5, 30]);
    expect(c1[0]).toBeCloseTo(-30, 9);
    expect(c1[1]).toBeCloseTo(-5 + 50 * 0.14, 9);
  });

  it("closes its frame: every segment starts where the one before ended", () => {
    const f = planeBuffers(plane, 0.14).frame;
    for (let i = 0; i < 4; i++) expect(seg(f, i)[1]).toEqual(seg(f, (i + 1) % 4)[0]);
  });
});

describe("a construction axis", () => {
  it("is its line and a tick across it at each end, each tick the same length on the screen", () => {
    const out: GlyphBuffers = { lines: [], pointFill: [] };
    axisGlyph(axis, cam, 7, out);
    expect(out.lines.length).toBe(3 * 6);
    expect(seg(out.lines, 0)).toEqual([[-30, 0, 0], [60, 0, 0]]);
    for (const k of [1, 2]) {
      const [a, b] = tickEnds(out.lines, k);
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(14, 1);
    }
  });

  it("has ticks that stand square across the line as it is seen on the screen, in the middle of each end", () => {
    const out: GlyphBuffers = { lines: [], pointFill: [] };
    axisGlyph(axis, cam, 7, out);
    const a = px([-30, 0, 0]), b = px([60, 0, 0]);
    const dir = [b.x - a.x, b.y - a.y];
    const [t0, t1] = tickEnds(out.lines, 1);
    expect((t1.x - t0.x) * dir[0]! + (t1.y - t0.y) * dir[1]!).toBeCloseTo(0, 4);
    expect((t0.x + t1.x) / 2).toBeCloseTo(a.x, 3);
    expect((t0.y + t1.y) / 2).toBeCloseTo(a.y, 3);
  });

  it("has no ticks when it is seen head-on (both ends on one pixel)", () => {
    const out: GlyphBuffers = { lines: [], pointFill: [] };
    axisGlyph({ type: "axis", stepId: "a", from: [0, 0, -50], to: [0, 0, 50] }, datumCamera({ ...view, elevation: Math.PI / 2 }, lens), 7, out);
    expect(out.lines.length).toBe(6);
  });
});

describe("a construction point", () => {
  it("is a rhombus of the given half diagonal on the screen, as an outline and a fill", () => {
    const out: GlyphBuffers = { lines: [], pointFill: [] };
    pointGlyph(point, cam, 6.8, out);
    expect(out.lines.length).toBe(4 * 6);
    expect(out.pointFill.length).toBe(2 * 3 * 3);
    const c = px(point.point);
    const corners = [0, 1, 2, 3].map((i) => px(seg(out.lines, i)[0]));
    const dist = corners.map((p) => Math.hypot(p.x - c.x, p.y - c.y));
    for (const d of dist) expect(d).toBeCloseTo(6.8, 1);
    // Up, right, down, left: a rhombus, not a square turned.
    expect(corners[0]!.x).toBeCloseTo(c.x, 1);
    expect(corners[1]!.y).toBeCloseTo(c.y, 1);
  });

  it("keeps its size on the screen at every zoom", () => {
    for (const distance of [30, 220, 4000]) {
      const v: ViewState = { ...view, distance };
      const out: GlyphBuffers = { lines: [], pointFill: [] };
      pointGlyph(point, datumCamera(v, lens), 6.8, out);
      const c = worldToScreen(v, lens, point.point)!;
      const top = worldToScreen(v, lens, [...seg(out.lines, 0)[0]] as [number, number, number])!;
      expect(Math.hypot(top.x - c.x, top.y - c.y), `at ${distance}`).toBeCloseTo(6.8, 1);
    }
  });
});

describe("the states", () => {
  const pick = (stepId: string): EntityRef => ({ kind: "construction", stepId });

  it("is rest, hover or selected, and selected wins over hover", () => {
    expect(datumStateOf("a", null, [])).toBe("rest");
    expect(datumStateOf("a", pick("a"), [])).toBe("hover");
    expect(datumStateOf("a", pick("b"), [pick("a")])).toBe("selected");
    expect(datumStateOf("a", pick("a"), [pick("a")])).toBe("selected");
    expect(datumStateOf("a", { kind: "face", bodyId: "a", faceId: 1 }, [{ kind: "body", bodyId: "a" }])).toBe("rest");
  });

  it("is drawn in the own colour at rest and in the hover and selection colours of the theme, wider and with a stronger fill", () => {
    const rest = datumStateLook(style, "rest"), hover = datumStateLook(style, "hover"), selected = datumStateLook(style, "selected");
    expect(rest.color).toBe(style.lines.datum.color);
    expect(hover.color).toBe(style.lines.hover.color);
    expect(selected.color).toBe(style.lines.selection.color);
    expect(new Set([rest.color, hover.color, selected.color]).size).toBe(3);
    expect(datumWidths(style, "hover").line).toBeGreaterThan(datumWidths(style, "rest").line);
    expect(datumWidths(style, "selected").line).toBeGreaterThan(datumWidths(style, "hover").line);
    expect(datumFills(style, "hover").plane).toBeGreaterThan(datumFills(style, "rest").plane);
    expect(datumFills(style, "selected").plane).toBeGreaterThan(datumFills(style, "hover").plane);
    expect(datumFills(style, "selected").point).toBeLessThanOrEqual(1);
  });

  it("has a frame finer than the lines and brackets stronger than them", () => {
    for (const state of datumStates) {
      const w = datumWidths(style, state);
      expect(w.frame).toBeLessThan(w.line);
      expect(w.brackets).toBeGreaterThan(w.line);
    }
  });
});

describe("a whole drawing", () => {
  const items: ConstructionPickable[] = [plane, axis, point];

  it("puts each item in the buffers of its state", () => {
    const stateOf = (id: string) => (id === "a" ? "hover" : id === "pt" ? "selected" : "rest");
    const planes = buildPlaneDrawing(items, stateOf, 0.14);
    expect(planes.rest.fill.length).toBe(18);
    expect(planes.hover.fill.length).toBe(0);
    expect(planes.selected.frame.length).toBe(0);
    const glyphs = buildGlyphDrawing(items, stateOf, cam, style);
    expect(glyphs.hover.lines.length).toBe(3 * 6);
    expect(glyphs.selected.lines.length).toBe(4 * 6);
    expect(glyphs.selected.pointFill.length).toBe(18);
    expect(glyphs.rest.lines.length).toBe(0);
  });

  it("grows the ticks and the rhombus with the state, like the lines", () => {
    const half = (state: "rest" | "selected") => {
      const g = buildGlyphDrawing([point], () => state, cam, style)[state];
      const c = px(point.point), top = px(seg(g.lines, 0)[0]);
      return Math.hypot(top.x - c.x, top.y - c.y);
    };
    expect(half("selected")).toBeGreaterThan(half("rest"));
  });

  it("needs the camera again only for axes and points", () => {
    expect(hasGlyphs([plane])).toBe(false);
    expect(hasGlyphs([plane, axis])).toBe(true);
    expect(hasGlyphs([point])).toBe(true);
  });
});

describe("the origin axes as pick targets", () => {
  it("name themselves like a step, and are told apart from one", () => {
    expect(originAxisStepId("y")).toBe("origin:y");
    expect(originAxisOfStepId("origin:z")).toBe("z");
    expect(originAxisOfStepId("origin:w")).toBeNull();
    expect(originAxisOfStepId("f7")).toBeNull();
  });

  it("turn into the document's reference for an origin axis", () => {
    expect(originAxisOfRef({ kind: "construction", stepId: "origin:x" })).toEqual({ kind: "originAxis", axis: "x" });
    expect(originAxisOfRef({ kind: "construction", stepId: "f3" })).toBeNull();
    expect(originAxisOfRef({ kind: "plane", plane: "xy" })).toBeNull();
    expect(originAxisOfRef(null)).toBeNull();
  });
});

describe("the theme data of construction geometry", () => {
  it("has the own colour in every theme and mode, at least 3:1 (4.5:1 in High contrast) against the view, and none of the hover or selection colours", () => {
    for (const key of themeKeys) {
      for (const mode of modes) {
        const t = getTheme(key);
        const tokens = t.tokens[mode];
        const target = t.highContrast ? 4.5 : 3;
        expect(contrastRatio(tokens.datum, tokens.viewport), `${key} ${mode} on viewport`).toBeGreaterThanOrEqual(target);
        expect(contrastRatio(tokens.datum, tokens.viewport2), `${key} ${mode} on viewport2`).toBeGreaterThanOrEqual(target);
        expect(tokens.datum, `${key} ${mode}`).not.toBe(tokens.hover);
        expect(tokens.datum, `${key} ${mode}`).not.toBe(tokens.selection);
        // Magenta: red and blue clearly above green.
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(tokens.datum.slice(i, i + 2), 16)) as [number, number, number];
        expect(g, `${key} ${mode} is magenta`).toBeLessThan(Math.min(r, b));
      }
    }
  });

  it("is a solid line kind with a weight in every theme", () => {
    for (const key of themeKeys) {
      const s = styleFromTheme(key, "dark");
      expect(s.lines.datum.dash).toEqual([]);
      expect(s.lines.datum.width).toBeGreaterThan(0);
      expect(s.datum.hiddenDash.length).toBeGreaterThan(0);
    }
  });
});
