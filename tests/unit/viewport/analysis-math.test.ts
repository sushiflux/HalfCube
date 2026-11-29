// The maths of the analysis displays: the zebra formula (and that it contains no light, no mixing and no function of the angle between the
// normal and the view axis alone), the colour scales and the legend values of the curvature map.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  COLOUR_SCALES,
  SCALE_LUT_SIZE,
  autoRange,
  cameraAxes,
  curvatureUnit,
  effectiveRange,
  environmentAxis,
  formatValue,
  legendTickText,
  legendValues,
  niceUp,
  reflectionDirection,
  scaleColour,
  scaleGradientCss,
  scalePosition,
  scaleTable,
  viewAxis,
  worldAxisInView,
  zebraAxisForFrame,
  zebraDarkness,
  zebraEdgeWidth,
  zebraPhase,
  zebraTriangle,
  curvatureValue,
} from "../../../app/src/viewport/analysis-math.ts";
import { dot, length, type Vec3 } from "../../../app/src/viewport/math.ts";

const unit = (v: Vec3): Vec3 => {
  const l = length(v);
  return [v[0] / l, v[1] / l, v[2] / l];
};

describe("the reflection of the view ray", () => {
  it("is R = 2 (N.V) N - V: a face seen head on reflects straight back, a tilted one by twice its tilt", () => {
    const V: Vec3 = [0, 0, 1];
    expect(reflectionDirection(V, [0, 0, 1])).toEqual([0, 0, 1]);
    const tilt = 0.3;
    const R = reflectionDirection(V, [Math.sin(tilt), 0, Math.cos(tilt)]);
    expect(R[0]).toBeCloseTo(Math.sin(2 * tilt), 9);
    expect(R[2]).toBeCloseTo(Math.cos(2 * tilt), 9);
    expect(length(R)).toBeCloseTo(1, 9);
  });

  it("stays a unit vector for any unit normal and view direction", () => {
    for (const n of [[1, 2, 3], [-3, 0.2, 1], [0, 0, -1]] as Vec3[]) {
      for (const v of [[0.3, -1, 2], [1, 0, 0]] as Vec3[]) {
        expect(length(reflectionDirection(unit(v), unit(n)))).toBeCloseTo(1, 9);
      }
    }
  });
});

describe("the stripe coordinate of the zebra", () => {
  it("is the angle of the reflection above the plane across the axis, in stripes, with the first edge a quarter stripe up", () => {
    const axis: Vec3 = [0, 1, 0];
    expect(zebraPhase([0, 0, 1], axis, 14)).toBeCloseTo(0.25, 9);
    expect(zebraPhase([0, Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)], axis, 15)).toBeCloseTo(2 + 0.25, 9);
    expect(zebraPhase([0, -1, 0], axis, 10)).toBeCloseTo(-9 + 0.25, 9);
  });

  it("depends on the reflection and the axis only: two normals with the same angle to the eye give different stripes", () => {
    // The eye looks along z, the stripe axis is up on the screen (perpendicular to the view direction).
    const V: Vec3 = [0, 0, 1];
    const axis: Vec3 = [0, 1, 0];
    const theta = 0.4;
    const across: Vec3 = [Math.sin(theta), 0, Math.cos(theta)]; // tilted sideways
    const up: Vec3 = [0, Math.sin(theta), Math.cos(theta)]; // tilted up
    expect(dot(across, V)).toBeCloseTo(dot(up, V), 9);
    const a = zebraPhase(reflectionDirection(V, across), axis, 14);
    const b = zebraPhase(reflectionDirection(V, up), axis, 14);
    expect(Math.abs(a - b)).toBeGreaterThan(0.5);
    // Were the stripes a function of the angle to the eye (what a lamp at the camera would give), both would be the same.
    const viewAxisValue = (n: Vec3) => dot(reflectionDirection(V, n), V);
    expect(viewAxisValue(across)).toBeCloseTo(viewAxisValue(up), 9);
  });

  it("holds no light and no colour mixing: the source has no light direction and the stripe colour replaces the surface colour", () => {
    // The shader file is the description of what the formula does; it must not read a light, a light direction or a surface colour.
    const shader = readFileSync(new URL("../../../app/src/viewport/three-analysis.ts", import.meta.url), "utf8");
    const code = shader.split("\n").filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*")).join("\n");
    // (The two stripe colours are called "light" and "dark" after what they look like; no light source of the scene is read.)
    expect(code).not.toMatch(/\blights\(|DirectionalLight|HemisphereLight|PointLight|SpotLight|LightsNode|lightsNode|lightingModel|diffuseColor|materialColor|vertexColor|normalDotLight/);
    // The only colours that reach the output are the two stripe colours, mixed with each other (the dark share), nothing of the surface.
    expect(code).toMatch(/mix\(light as unknown as Vec3Node, darkColour as unknown as Vec3Node, dark\)/);
  });
});

describe("the stripe axes", () => {
  const home = cameraAxes([0, 1, 0], [0, 0, 1]); // looking along +y with z up: right is +x
  const turned = cameraAxes([1, 1, 0], [0, 0, 1]);

  it("the environment variant fixes the stripes in the world: the same reflection gives the same stripe from every camera", () => {
    const worldReflection = unit([0.3, 0.8, 0.5]);
    const phaseFrom = (c: ReturnType<typeof cameraAxes>) => {
      const rView: Vec3 = [dot(worldReflection, c.right), dot(worldReflection, c.up), -dot(worldReflection, c.forward)];
      return zebraPhase(rView, zebraAxisForFrame("horizontal", "environment", c), 14);
    };
    expect(phaseFrom(home)).toBeCloseTo(phaseFrom(turned), 9);
    expect(phaseFrom(home)).toBeCloseTo(zebraPhase(worldReflection, environmentAxis("horizontal"), 14), 9);
  });

  it("the view variant turns with the camera: the axis is the screen's own, perpendicular to the view direction", () => {
    for (const d of ["horizontal", "vertical", "diagonal"] as const) {
      const a = zebraAxisForFrame(d, "view", turned);
      expect(length(a)).toBeCloseTo(1, 9);
      expect(a[2]).toBeCloseTo(0, 9); // no part along the view direction
      expect(a).toEqual(viewAxis(d));
    }
  });

  it("a world axis in view space is its parts along the camera's right, up and back", () => {
    const a = worldAxisInView([0, 0, 1], home);
    expect(a[0]).toBeCloseTo(0, 9);
    expect(a[1]).toBeCloseTo(1, 9);
    expect(a[2]).toBeCloseTo(0, 9);
    const tilted = cameraAxes(unit([0, 1, -1]), [0, 0, 1]);
    const t = worldAxisInView([0, 0, 1], tilted);
    expect(length(t)).toBeCloseTo(1, 9);
    expect(t[2]).toBeGreaterThan(0.5); // looking down: the world's up is mostly towards the eye
  });

  it("the three directions are unit vectors", () => {
    for (const d of ["horizontal", "vertical", "diagonal"] as const) {
      expect(length(environmentAxis(d))).toBeCloseTo(1, 9);
      expect(length(viewAxis(d))).toBeCloseTo(1, 9);
    }
  });
});

describe("the stripes", () => {
  it("is 0 in the middle of a light stripe and 1 in the middle of a dark one, the triangle wave of the phase", () => {
    expect(zebraTriangle(0.5)).toBeCloseTo(0, 9);
    expect(zebraTriangle(0)).toBeCloseTo(1, 9);
    expect(zebraTriangle(1.25)).toBeCloseTo(0.5, 9);
    expect(zebraDarkness(0.5, 0)).toBeCloseTo(0, 9);
    expect(zebraDarkness(0.0, 0)).toBeCloseTo(1, 9);
  });

  it("has a soft edge whose width grows with the change of the phase between two pixels, up to half a stripe", () => {
    expect(zebraEdgeWidth(0)).toBeCloseTo(0.03, 9);
    expect(zebraEdgeWidth(0.2)).toBeCloseTo(0.15, 9);
    expect(zebraEdgeWidth(5)).toBeCloseTo(0.5, 9);
    // On the edge itself the pixel is half dark.
    expect(zebraDarkness(0.25, 0.1)).toBeCloseTo(0.5, 6);
    const edge = [0.1, 0.2, 0.3, 0.4].map((p) => zebraDarkness(p, 0.1));
    expect([...edge].sort((a, b) => b - a)).toEqual(edge);
  });
});

describe("the curvature values", () => {
  it("are K = k1 k2, H = (k1 + k2) / 2 and max(|k1|, |k2|), positive for a convex face", () => {
    // A cylinder of radius 10: k1 = 0.1 round the axis, k2 = 0 along it.
    expect(curvatureValue("gaussian", 0.1, 0)).toBe(0);
    expect(curvatureValue("mean", 0.1, 0)).toBeCloseTo(0.05, 9);
    expect(curvatureValue("max", 0.1, 0)).toBe(0.1);
    // A hole of the same size is concave.
    expect(curvatureValue("mean", 0, -0.1)).toBeCloseTo(-0.05, 9);
    expect(curvatureValue("max", 0, -0.1)).toBe(0.1);
    // A sphere: both principal curvatures equal.
    expect(curvatureValue("gaussian", 0.2, 0.2)).toBeCloseTo(0.04, 9);
    expect(curvatureUnit("gaussian")).toBe("1/mm²");
    expect(curvatureUnit("mean")).toBe("1/mm");
  });
});

describe("the colour scales", () => {
  it("run from the first to the last stop exactly and blend in sRGB between them", () => {
    expect(scaleColour("diverging", 0)).toEqual([0x8f, 0x33, 0x05]);
    expect(scaleColour("diverging", 1)).toEqual([0x0a, 0x3d, 0x73]);
    expect(scaleColour("diverging", 0.5)).toEqual([0xee, 0xf0, 0xee]);
    expect(scaleColour("sequential", 0)).toEqual([0xea, 0xf0, 0xf2]);
    const mid = scaleColour("diverging", 0.1);
    expect(mid).toEqual([Math.round((0x8f + 0xd9) / 2), Math.round((0x33 + 0x77) / 2), Math.round((0x05 + 0x2a) / 2)]);
    expect(scaleColour("diverging", -3)).toEqual(scaleColour("diverging", 0));
    expect(scaleColour("diverging", 7)).toEqual(scaleColour("diverging", 1));
  });

  it("have one table entry per step with the colour of that step, and the bar's gradient names the same stops", () => {
    const table = scaleTable("sequential");
    expect(table.length).toBe(SCALE_LUT_SIZE * 4);
    expect([...table.slice(0, 4)]).toEqual([0xea, 0xf0, 0xf2, 255]);
    expect([...table.slice((SCALE_LUT_SIZE - 1) * 4, SCALE_LUT_SIZE * 4)]).toEqual([0x2a, 0x12, 0x60, 255]);
    const css = scaleGradientCss("diverging");
    for (const stop of COLOUR_SCALES.diverging) expect(css).toContain(stop.colour);
  });

  it("place a value on the bar and clamp the values outside to the end colours", () => {
    expect(scalePosition(0, { lo: -1, hi: 1 })).toBeCloseTo(0.5, 9);
    expect(scalePosition(-9, { lo: -1, hi: 1 })).toBe(0);
    expect(scalePosition(9, { lo: -1, hi: 1 })).toBe(1);
    expect(scalePosition(1, { lo: 2, hi: 2 })).toBe(0);
  });
});

describe("the range of the colour bar", () => {
  it("rounds up to a round number", () => {
    expect(niceUp(0.0431)).toBe(0.05);
    expect(niceUp(0.1)).toBe(0.1);
    expect(niceUp(0.11)).toBeCloseTo(0.15, 9);
    expect(niceUp(7)).toBe(8);
    expect(niceUp(0)).toBe(0);
    expect(niceUp(Number.NaN)).toBe(0);
  });

  it("is chosen so that 90 % of the area lies inside, by area and not by number of vertices", () => {
    // A plane with few vertices of a lot of area (value 0) and a strongly curved strip with many vertices of little area.
    const values = [0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    // The plane has 80 of 98 parts of the area: the strip is needed to reach 90 %, so the range reaches its value.
    expect(autoRange(values, [40, 40, 3, 3, 3, 3, 3, 3], false, 0.1)).toEqual({ lo: -0.5, hi: 0.5 });
    // Without weights the many vertices of the strip decide.
    expect(autoRange(values, null, false, 0.1)).toEqual({ lo: -0.5, hi: 0.5 });
    // A plane that covers 90 % alone leaves the strip out: everything inside is 0, so the fallback range of the kind is used.
    expect(autoRange(values, [60, 60, 1, 1, 1, 1, 1, 1], false, 0.1)).toEqual({ lo: -0.1, hi: 0.1 });
  });

  it("uses the fallback where everything is zero, is symmetric for signed kinds and starts at 0 for the maximum curvature", () => {
    expect(autoRange([0, 0, 0], null, false, 0.01)).toEqual({ lo: -0.01, hi: 0.01 });
    expect(autoRange([0.02, 0.03, 0.04], null, true, 0.1)).toEqual({ lo: 0, hi: 0.04 });
    expect(autoRange([], null, false, 0.1)).toEqual({ lo: -0.1, hi: 0.1 });
  });

  it("is the stored one when it is fixed: the sequential kind starts at 0 at the lowest", () => {
    expect(effectiveRange("mean", -0.2, 0.3)).toEqual({ lo: -0.2, hi: 0.3 });
    expect(effectiveRange("max", -0.1, 0.1)).toEqual({ lo: 0, hi: 0.1 });
    expect(effectiveRange("max", 0.02, 0.1)).toEqual({ lo: 0.02, hi: 0.1 });
  });
});

describe("the legend values", () => {
  it("are five evenly spaced ticks with a plus on positive ones, ≤ on the low end of a signed scale and ≥ on the high end", () => {
    const v = legendValues({ lo: -0.1, hi: 0.1 });
    [-0.1, -0.05, 0, 0.05, 0.1].forEach((want, i) => expect(v[i]!).toBeCloseTo(want, 9));
    expect(v.map((x, i) => legendTickText(i, x, false, false))).toEqual(["≤ −0.1", "−0.05", "0", "+0.05", "≥ +0.1"]);
    expect(v.map((x, i) => legendTickText(i, x, false, true))).toEqual(["≤ −0,1", "−0,05", "0", "+0,05", "≥ +0,1"]);
    expect(legendValues({ lo: 0, hi: 0.2 }).map((x, i) => legendTickText(i, x, true, false))).toEqual(["0", "0.05", "0.1", "0.15", "≥ 0.2"]);
  });

  it("formats with two significant digits and without an exponent", () => {
    expect(formatValue(0.012345, false)).toBe("0.012");
    expect(formatValue(-12.7, true)).toBe("−13");
    expect(formatValue(0, true)).toBe("0");
    expect(formatValue(1.2e-7, false)).toBe("0.0000");
    expect(formatValue(0.000012, false)).toBe("0.000012");
  });
});
