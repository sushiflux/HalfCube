import { describe, expect, it } from "vitest";
import { cameraBasis, DEFAULT_FOV_Y, worldToScreen, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import {
  AXIS_BAND_UNITS,
  AXIS_FADE_UNITS,
  AXIS_HOVER_MIN_FADE,
  AXIS_HOVER_WIDTH_FACTOR,
  AXIS_REST_OPACITY,
  AXIS_REST_WIDTH_FACTOR,
  AXIS_SOLID_UNITS,
  axesShown,
  axisDashedBands,
  axisFade,
  axisHoverable,
  axisLook,
  axisPartOpacity,
  axisReachMm,
  nearestAxis,
} from "../../../app/src/viewport/axis-style.ts";
import { onOriginPlane, originPlaneCorners, originPlaneEdge, planeEdgePx, PLANE_EDGE_FRACTION } from "../../../app/src/viewport/origin-planes.ts";
import { originPlaneFrame, planeToWorld } from "../../../app/src/viewport/geometry.ts";
import { planeIds } from "../../../app/src/viewport/types.ts";
import { getTheme, modes, themeKeys } from "../../../app/src/theme/themes.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 };
const viewOf = (azimuth: number, elevation: number, distance: number, target: [number, number, number] = [0, 0, 0]): ViewState => ({ target, azimuth, elevation, distance });

describe("size of the origin planes", () => {
  it("an edge is a sixth of the view's shorter side", () => {
    expect(PLANE_EDGE_FRACTION).toBeCloseTo(1 / 6, 12);
    expect(planeEdgePx(lens)).toBeCloseTo(100, 9);
    expect(planeEdgePx({ ...lens, width: 300, height: 900 })).toBeCloseTo(50, 9);
  });

  it("seen square-on, one edge covers that many pixels at every zoom and for any content", () => {
    for (const distance of [5, 60, 300, 5000, 400000]) {
      const view = viewOf(0, Math.PI / 2, distance); // top view, looking at the XY plane
      const edge = originPlaneEdge(view, lens);
      const a = worldToScreen(view, lens, [0, 0, 0])!, b = worldToScreen(view, lens, [edge, 0, 0])!;
      expect(Math.abs(b.x - a.x), `distance ${distance}`).toBeCloseTo(100, 4);
    }
  });

  it("does not depend on where the view looks: a view far from the origin keeps the size of the origin's depth", () => {
    const far = viewOf(0.7, 0.5, 200, [900, -400, 50]);
    const edge = originPlaneEdge(far, lens);
    const basis = cameraBasis(far);
    const rel = [-basis.eye[0], -basis.eye[1], -basis.eye[2]] as const;
    const depth = rel[0] * basis.forward[0] + rel[1] * basis.forward[1] + rel[2] * basis.forward[2];
    expect(depth).toBeGreaterThan(0);
    // one plane edge, laid across the screen's right axis at the origin, spans 100 px
    const a = worldToScreen(far, lens, [0, 0, 0])!;
    const b = worldToScreen(far, lens, [edge * basis.right[0], edge * basis.right[1], edge * basis.right[2]])!;
    expect(Math.abs(b.x - a.x)).toBeCloseTo(100, 3);
  });

  it("grows and shrinks in step with the zoom, and a window narrower than it is high gives a smaller plane (the shorter side counts)", () => {
    const near = originPlaneEdge(viewOf(0.7, 0.5, 100), lens), far = originPlaneEdge(viewOf(0.7, 0.5, 400), lens);
    expect(far / near).toBeCloseTo(4, 6);
    expect(originPlaneEdge(viewOf(0.7, 0.5, 100), { ...lens, width: 300 })).toBeCloseTo(near / 2, 9);
    // a window that is only shorter keeps the world size: the vertical field of view is the same, the edge shrinks with the height
    expect(originPlaneEdge(viewOf(0.7, 0.5, 100), { ...lens, height: 300 })).toBeCloseTo(near, 9);
  });

  it("is a usable number when the origin is behind the camera: the zoom distance stands in for its depth", () => {
    const behind = viewOf(0, 0.2, 50, [0, 800, 0]); // the camera looks away from the origin
    const edge = originPlaneEdge(behind, lens);
    expect(Number.isFinite(edge)).toBe(true);
    expect(edge).toBeGreaterThan(0);
  });
});

describe("the three planes form an open corner in the positive octant", () => {
  it("each plane is the square from the origin to (edge, edge) in its own axes", () => {
    expect(originPlaneCorners(10)).toEqual([[0, 0], [10, 0], [10, 10], [0, 10]]);
    expect(onOriginPlane(0, 0, 10)).toBe(true);
    expect(onOriginPlane(10, 10, 10)).toBe(true);
    expect(onOriginPlane(4, 7, 10)).toBe(true);
    // not around the origin any more: nothing of the plane lies on the negative side
    expect(onOriginPlane(-0.1, 5, 10)).toBe(false);
    expect(onOriginPlane(5, -0.1, 10)).toBe(false);
    expect(onOriginPlane(10.1, 5, 10)).toBe(false);
    expect(onOriginPlane(5, 10.1, 10)).toBe(false);
  });

  it("all three planes have one corner at the origin and the others on the positive axes, never on the negative side", () => {
    const seen = new Set<string>();
    for (const id of planeIds) {
      const frame = originPlaneFrame(id);
      const corners = originPlaneCorners(25).map((c) => planeToWorld(frame, [c[0], c[1]]));
      expect(corners[0], `${id}`).toEqual([0, 0, 0]);
      for (const c of corners) for (const v of c) expect(v, `${id} ${c.join(",")}`).toBeGreaterThanOrEqual(0);
      // the two corners next to the origin lie on two different positive axes
      const axesOf = [corners[1]!, corners[3]!].map((c) => c.findIndex((v) => v === 25));
      expect(new Set(axesOf).size).toBe(2);
      seen.add(axesOf.slice().sort((a, b) => a - b).join());
    }
    // XY uses the X and Y axes, XZ the X and Z axes, YZ the Y and Z axes: three different pairs
    expect([...seen].sort()).toEqual(["0,1", "0,2", "1,2"]);
  });
});

describe("the origin axes", () => {
  it("the positive half is solid out to the plane edge, then fades out smoothly; the negative half fades over its whole length", () => {
    expect(axisFade(0)).toBe(1);
    expect(axisFade(AXIS_SOLID_UNITS * 0.9)).toBe(1);
    expect(axisFade(AXIS_SOLID_UNITS)).toBe(1);
    expect(axisFade(AXIS_FADE_UNITS)).toBe(0);
    expect(axisFade(AXIS_FADE_UNITS * 3)).toBe(0);
    let last = 1;
    for (let u = AXIS_SOLID_UNITS; u <= AXIS_FADE_UNITS; u += (AXIS_FADE_UNITS - AXIS_SOLID_UNITS) / 30) {
      const f = axisFade(u);
      expect(f).toBeLessThanOrEqual(last + 1e-12);
      last = f;
    }
    expect(axisFade((AXIS_SOLID_UNITS + AXIS_FADE_UNITS) / 2)).toBeCloseTo(0.5, 9);
    // the negative half starts fading at the origin and is gone at the same distance
    expect(axisFade(-0.001)).toBeGreaterThan(0.99);
    expect(axisFade(-AXIS_FADE_UNITS / 2)).toBeCloseTo(0.5, 9);
    expect(axisFade(-AXIS_FADE_UNITS)).toBe(0);
    expect(axisFade(-AXIS_SOLID_UNITS)).toBeLessThan(1);
  });

  it("the reach follows the plane edge, so the shape of an axis on the screen is the same at every zoom", () => {
    for (const distance of [20, 300, 9000]) {
      const view = viewOf(0.7, 0.5, distance);
      const edge = originPlaneEdge(view, lens);
      expect(axisReachMm(edge)).toBeCloseTo(edge * AXIS_FADE_UNITS, 9);
    }
    const a = originPlaneEdge(viewOf(0.7, 0.5, 100), lens), b = originPlaneEdge(viewOf(0.7, 0.5, 1000), lens);
    expect(axisReachMm(b) / axisReachMm(a)).toBeCloseTo(10, 6);
  });

  it("at rest they are thin and pale, under the pointer thicker and fully opaque, from the line style of the theme", () => {
    for (const key of themeKeys) {
      for (const mode of modes) {
        const s = styleFromTheme(key, mode);
        for (const kind of ["axisX", "axisY", "axisZ"] as const) {
          const rest = axisLook(s.lines[kind], false), hover = axisLook(s.lines[kind], true);
          expect(rest.width).toBeCloseTo(s.lines[kind].width * AXIS_REST_WIDTH_FACTOR, 9);
          expect(rest.opacity).toBe(AXIS_REST_OPACITY);
          expect(hover.width).toBeCloseTo(s.lines[kind].width * AXIS_HOVER_WIDTH_FACTOR, 9);
          expect(hover.opacity).toBe(1);
          expect(hover.width).toBeGreaterThan(rest.width * 2);
          // the colour under the pointer is the full one, at 3:1 against the view colour
          expect(contrastRatio(s.lines[kind].color, s.background), `${key}/${mode}/${kind}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it("under the pointer the part of the axis that can be hovered comes out in full colour: the fade is boosted, never above 1", () => {
    const line = styleFromTheme("praezision", "light").lines.axisZ;
    const rest = axisLook(line, false), hover = axisLook(line, true);
    expect(rest.fadeBoost).toBe(1);
    expect(hover.fadeBoost).toBeGreaterThan(1);
    // where the axis is still at least 0.3 solid (the hover limit) ... and at 0.65 solid it is already full
    expect(Math.min(1, 0.65 * hover.fadeBoost)).toBe(1);
    expect(Math.min(1, 0.3 * hover.fadeBoost)).toBeGreaterThan(0.3);
  });

  it("a changed weight carries over to the rest look (a user override keeps working)", () => {
    const base = styleFromTheme("praezision", "light").lines.axisX;
    expect(axisLook({ ...base, width: 4 }, false).width).toBeCloseTo(4 * AXIS_REST_WIDTH_FACTOR, 9);
  });

  it("the weights of the themes stay as the owner set them: the calmer look comes from the factors, not from changed tokens", () => {
    expect(getTheme("praezision").weights.axisX).toBe(1.6);
  });

  it("show with the grid, hide with it, and never in a sketch plane", () => {
    expect(axesShown(true, true, false)).toBe(true);
    expect(axesShown(false, true, false)).toBe(false);
    expect(axesShown(true, false, false)).toBe(false);
    expect(axesShown(true, true, true)).toBe(false);
  });
});

describe("the dashed part of the axes", () => {
  const rest = (width = 1.6) => axisLook({ color: "#c8431f", width, dash: [] }, false);
  const hover = (width = 1.6) => axisLook({ color: "#c8431f", width, dash: [] }, true);
  const share = { rest: 0.55, hover: 0.85 };

  it("starts exactly where the planes end: the solid part is the plane edge, the first dashed band begins there", () => {
    const bands = axisDashedBands();
    const positive = bands.filter((b) => b.middle > 0);
    expect(positive[0]!.from).toBe(AXIS_SOLID_UNITS);
    expect(AXIS_SOLID_UNITS).toBe(1);
    expect(positive[positive.length - 1]!.to).toBeCloseTo(AXIS_FADE_UNITS, 9);
    // no gap and no overlap between the bands of one run
    positive.forEach((b, i) => {
      expect(b.from).toBeCloseTo(i > 0 ? positive[i - 1]!.to : AXIS_SOLID_UNITS, 9);
      expect(b.to - b.from).toBeCloseTo(AXIS_BAND_UNITS, 9);
    });
  });

  it("the negative half is dashed from the origin out to the same reach, in bands that follow each other", () => {
    const negative = axisDashedBands().filter((b) => b.middle < 0);
    expect(negative[0]!.from).toBeCloseTo(0, 9);
    expect(negative[negative.length - 1]!.to).toBeCloseTo(-AXIS_FADE_UNITS, 9);
    negative.forEach((b, i) => {
      expect(b.from).toBeCloseTo(i > 0 ? negative[i - 1]!.to : 0, 9);
      expect(b.to).toBeLessThan(b.from);
    });
  });

  it("the dash phase runs on unbroken across the bands of a run and restarts at the plane edge (positive) and at the origin (negative)", () => {
    const bands = axisDashedBands();
    const positive = bands.filter((b) => b.middle > 0), negative = bands.filter((b) => b.middle < 0);
    expect(positive[0]!.phaseFrom).toBe(0);
    expect(negative[0]!.phaseFrom).toBe(0);
    for (const run of [positive, negative]) {
      run.forEach((b, i) => {
        expect(b.phaseTo - b.phaseFrom).toBeCloseTo(AXIS_BAND_UNITS, 9);
        expect(b.phaseFrom).toBeCloseTo(i > 0 ? run[i - 1]!.phaseTo : 0, 9);
      });
    }
  });

  it("the solid part has exactly the opacity of the look; farther out the dashes fade, and the negative half is paler than the positive", () => {
    const look = rest();
    expect(axisPartOpacity(0.5, look, false, share)).toBe(look.opacity);
    expect(axisPartOpacity(AXIS_SOLID_UNITS, look, false, share)).toBe(look.opacity);
    const bands = axisDashedBands();
    const positive = bands.filter((b) => b.middle > 0).map((b) => axisPartOpacity(b.middle, look, false, share));
    for (let i = 1; i < positive.length; i++) expect(positive[i]!).toBeLessThanOrEqual(positive[i - 1]! + 1e-12);
    expect(positive[0]!).toBeGreaterThan(look.opacity * 0.9);
    expect(positive[positive.length - 1]!).toBeLessThan(look.opacity * 0.05);
    // the negative half at the origin is the positive's share of the rest opacity, and fades to nothing as well
    const near = axisPartOpacity(-0.1, look, false, share);
    expect(near).toBeCloseTo(look.opacity * share.rest * axisFade(-0.1), 9);
    expect(near).toBeLessThan(look.opacity);
    expect(axisPartOpacity(-AXIS_FADE_UNITS, look, false, share)).toBe(0);
  });

  it("under the pointer the whole axis is stronger: full colour where it can be hovered, the negative half nearly as strong", () => {
    const look = hover();
    expect(axisPartOpacity(0.5, look, true, share)).toBe(1);
    expect(axisPartOpacity(AXIS_SOLID_UNITS + 0.25, look, true, share)).toBeGreaterThan(0.9);
    expect(axisPartOpacity(-0.1, look, true, share)).toBeGreaterThan(axisPartOpacity(-0.1, rest(), false, share));
    expect(axisPartOpacity(-0.1, look, true, share)).toBeLessThanOrEqual(share.hover);
  });

  it("the dashed part of every theme is a pattern of positive px with a share below 1 for the negative half", () => {
    for (const key of themeKeys) {
      for (const mode of modes) {
        const d = styleFromTheme(key, mode).axisDashed;
        expect(d.dash.length, `${key}`).toBeGreaterThanOrEqual(2);
        for (const v of d.dash) expect(v).toBeGreaterThan(0);
        expect(d.widthFactor).toBeGreaterThan(0.5);
        expect(d.widthFactor).toBeLessThanOrEqual(1);
        expect(d.negativeOpacity).toBeLessThan(1);
        expect(d.negativeHoverOpacity).toBeGreaterThan(d.negativeOpacity);
        expect(d.negativeHoverOpacity).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("hovering an axis", () => {
  it("the pointer finds the axis it is on, on both halves and at any camera angle, and none when it is away", () => {
    for (const az of [0.4, 2, -1.3]) {
      for (const el of [0.3, 0.9, -0.5]) {
        const view = viewOf(az, el, 200);
        const edge = originPlaneEdge(view, lens);
        for (const [i, d] of [[0, [1, 0, 0]], [1, [0, 1, 0]], [2, [0, 0, 1]]] as const) {
          for (const sign of [1, -1]) {
            const p = worldToScreen(view, lens, [d[0] * edge * 0.6 * sign, d[1] * edge * 0.6 * sign, d[2] * edge * 0.6 * sign]);
            if (!p) continue;
            const hit = nearestAxis(view, lens, p.x + 2, p.y);
            expect(hit?.axis, `az ${az} el ${el} axis ${i} sign ${sign}`).toBe(i);
            expect(nearestAxis(view, lens, p.x + 300, p.y + 300)).toBeNull();
          }
        }
      }
    }
  });

  it("an axis whose eye is off is never found", () => {
    const view = viewOf(0.4, 0.5, 200);
    const edge = originPlaneEdge(view, lens);
    const p = worldToScreen(view, lens, [edge * 0.6, 0, 0])!;
    expect(nearestAxis(view, lens, p.x, p.y, undefined, [true, true, true])?.axis).toBe(0);
    expect(nearestAxis(view, lens, p.x, p.y, undefined, [false, true, true])?.axis).not.toBe(0);
  });

  it("can be hovered where it is still solid enough: along the positive half to its fade, along the negative half to its fade", () => {
    expect(axisHoverable(0)).toBe(true);
    expect(axisHoverable(AXIS_SOLID_UNITS)).toBe(true);
    expect(axisHoverable(AXIS_FADE_UNITS)).toBe(false);
    expect(axisHoverable(-AXIS_FADE_UNITS)).toBe(false);
    expect(axisHoverable(-0.2)).toBe(true);
    expect(axisFade(AXIS_FADE_UNITS * 0.99)).toBeLessThan(AXIS_HOVER_MIN_FADE);
  });
});

describe("the frames of the planes at rest, while one is chosen and under the pointer", () => {
  it("get stronger from rest over choice to hover in every theme, and stay readable (3:1) against the view at rest", () => {
    for (const key of themeKeys) {
      for (const mode of modes) {
        const s = styleFromTheme(key, mode);
        const { rest, choose, hover } = s.plane;
        expect(choose.fillOpacity, `${key}`).toBeGreaterThan(rest.fillOpacity);
        expect(hover.fillOpacity, `${key}`).toBeGreaterThan(choose.fillOpacity);
        expect(choose.lineWidth).toBeGreaterThan(rest.lineWidth);
        expect(hover.lineWidth).toBeGreaterThan(choose.lineWidth);
        expect(choose.lineOpacity).toBeGreaterThan(rest.lineOpacity);
        expect(hover.lineOpacity).toBe(1);
        // the frame at rest is the plane colour at its line opacity over the view colour: still 3:1 (in sRGB, a blend of two colours)
        const t = getTheme(key).tokens[mode];
        const blend = (a: string, b: string, w: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * w + parseInt(b.slice(i, i + 2), 16) * (1 - w)).toString(16).padStart(2, "0")).join("");
        expect(contrastRatio(blend(t.plane, t.viewport, rest.lineOpacity), t.viewport), `${key}/${mode} rest frame`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("the rest look is the theme's own plane opacity and weight (the owner's values), the other two are factors of it", () => {
    for (const key of themeKeys) {
      const theme = getTheme(key);
      const s = styleFromTheme(key, "light");
      expect(s.plane.rest.fillOpacity).toBe(theme.opacity.plane);
      expect(s.plane.rest.lineWidth).toBe(theme.weights.plane);
      expect(s.plane.choose.fillOpacity).toBeCloseTo(theme.opacity.plane * theme.viewport.planeChooseFactor, 9);
      expect(s.plane.hover.lineWidth).toBeCloseTo(theme.weights.plane * theme.viewport.planeHoverWidthFactor, 9);
    }
  });
});
