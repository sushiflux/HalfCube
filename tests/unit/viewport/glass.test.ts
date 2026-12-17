// The numbers of the glass in the 3D view: clear when looked at straight, more of a mirror the flatter the view, what lies behind always in sight, the lights of
// the room that move when the view turns, the tint, the frosted surface, and the cut edges found from the mesh. The shader computes the same (three-glass.ts);
// tests/e2e/specs/viewport-glass.spec.ts measures its picture.
import { describe, expect, it } from "vitest";
import { edgeShares, fresnel, frostOf, GLASS, GLASS_ROOM, glassShade, glassShadow, milkOf, panelDirection, rolledOff, roomLight, roomOf, softEdge, throughGlass, type GlassSurface } from "../../../app/src/viewport/glass.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";

const clear: GlassSurface = { color: [0.88, 0.89, 0.89], kind: "glass", roughness: 0.04, opacity: 0.1, edge: 0, facing: 1, light: 0, lit: [0.7, 0.7, 0.7] };
/** The clear glass of the library: a greenish blue. */
const green: GlassSurface = { ...clear, color: [0.397, 0.623, 0.631], roughness: 0.15, opacity: 0.12 };
const brightest = 2.1 + GLASS_ROOM.ceiling;

/** A pane: what is seen of a colour behind it through its two surfaces. */
const paneOver = (surface: GlassSurface, behind: Vec3): Vec3 => throughGlass(glassShade(surface), throughGlass(glassShade({ ...surface, facing: -surface.facing }), behind));
const pane = (surface: GlassSurface, behind: number): number => paneOver(surface, [behind, behind, behind])[1];
/** How far the channels of a colour lie apart. */
const spread = (c: Vec3): number => Math.max(...c) - Math.min(...c);

describe("the reflection of a surface", () => {
  it("is faint when looked at straight, grows with every step towards a flat view and never hides what lies behind", () => {
    expect(fresnel(1)).toBeCloseTo(GLASS.reflectance);
    let last = 0;
    for (let a = 0; a <= 90; a += 5) {
      const f = fresnel(Math.cos((a * Math.PI) / 180));
      expect(f).toBeGreaterThanOrEqual(last);
      last = f;
    }
    expect(last).toBeCloseTo(GLASS.grazing);
    expect(fresnel(Math.cos((75 * Math.PI) / 180))).toBeGreaterThan(2.5 * fresnel(1));
  });
  it("rolls bright light off below 1 / rollOff and keeps faint light", () => {
    expect(rolledOff(0.01)).toBeCloseTo(0.01, 3);
    expect(rolledOff(100)).toBeLessThan(1 / GLASS.rollOff);
  });
});

describe("a clear pane", () => {
  it("lets at least 85 % through when looked at straight", () => {
    expect(pane(clear, 1) - pane(clear, 0)).toBeGreaterThan(0.85);
  });
  it("keeps the contrast of what lies behind also under the brightest light: 70 % straight on, 45 % at 75 degrees", () => {
    const contrast = (facing: number) => pane({ ...clear, facing, light: brightest }, 1) - pane({ ...clear, facing, light: brightest }, 0);
    expect(contrast(1)).toBeGreaterThan(0.7);
    expect(contrast(Math.cos((75 * Math.PI) / 180))).toBeGreaterThan(0.45);
  });
  it("shows a light of the room clearly on white and on dark", () => {
    const lit = (behind: number) => pane({ ...clear, light: brightest }, behind) - pane({ ...clear, light: 0.2 }, behind);
    expect(lit(0.65)).toBeGreaterThan(0.06);
    expect(lit(0.01)).toBeGreaterThan(0.06);
  });
  it("tints what lies behind in its colour: the channel the colour has least of loses most", () => {
    const white = paneOver(green, [1, 1, 1]);
    expect(white[0]).toBeLessThan(white[1] - 0.02);
    expect(white[0]).toBeGreaterThan(0.75);
  });
  it("tints by multiplication: black stays neutral behind one pane and behind three, under a bright and under a faint light", () => {
    for (const light of [0.1, 0.34, brightest])
      for (const facing of [1, 0.5, 0.2]) {
        const s = { ...green, light, facing };
        let seen: Vec3 = [0, 0, 0];
        for (let k = 0; k < 3; k++) {
          seen = paneOver(s, seen);
          expect(spread(seen)).toBeLessThan(0.2 * Math.max(...seen));
        }
      }
    // Dark steel keeps its hue: what the pane adds is the reflection, not its colour.
    const steel: Vec3 = [0.022, 0.022, 0.024], seen = paneOver({ ...green, light: 0.2 }, steel);
    expect(Math.max(...seen)).toBeLessThan(0.045);
    expect(spread(seen)).toBeLessThan(0.006);
  });
  it("reflects in the colour of the light, also when the glass is strongly coloured", () => {
    const red = { ...clear, color: [0.6, 0.02, 0.02] as Vec3, opacity: 0.5, facing: 0.3, light: brightest, lit: [0, 0, 0] as Vec3 };
    const seen = paneOver(red, [0, 0, 0]);
    expect(Math.min(...seen)).toBeGreaterThan(0.6 * Math.max(...seen));
  });
  it("keeps the green of a cut edge on black and on white", () => {
    for (const behind of [0, 1]) {
      const seen = throughGlass(glassShade({ ...green, edge: 1, light: 0.2 }), [behind, behind, behind]);
      expect(seen[1]).toBeGreaterThan(1.25 * seen[0]);
      expect(seen[1]).toBeGreaterThan(seen[2]);
    }
  });
  it("darkens as smoked glass by the opacity of the body", () => {
    const smoked = { ...clear, color: [0.015, 0.02, 0.027] as Vec3, lit: [0.01, 0.014, 0.019] as Vec3 };
    expect(pane({ ...smoked, opacity: 0.3 }, 1)).toBeGreaterThan(pane({ ...smoked, opacity: 0.6 }, 1) + 0.15);
  });
});

describe("milk and frost", () => {
  it("is none in clear glass, and a body that is nearly solid shows its plain colour", () => {
    expect(milkOf(0.1, 0.04)).toBe(0);
    expect(milkOf(0.95, 0.04)).toBeCloseTo(0.95);
    expect(milkOf(0.6, 0.04)).toBeGreaterThan(0);
  });
  it("makes a frosted surface matt: it covers more and smears the lights", () => {
    expect(frostOf(0.2)).toBe(0);
    expect(frostOf(0.6)).toBe(1);
    expect(milkOf(0.12, 0.7)).toBeGreaterThan(0.5);
    expect(softEdge(0.7)).toBeGreaterThan(10 * softEdge(0.04));
    const rough = glassShade({ ...clear, roughness: 0.7 }), smooth = glassShade(clear);
    expect(rough.through[1]).toBeLessThan(0.5 * smooth.through[1]);
  });
});

describe("the shadow of glass on the ground", () => {
  const pane = (s: Pick<GlassSurface, "color" | "kind" | "roughness" | "opacity">) => 1 - (1 - glassShadow(s).face) ** 2;
  it("is light under a clear pane, a little darker under its cut edges", () => {
    expect(pane(clear)).toBeGreaterThan(0.1);
    expect(pane(clear)).toBeLessThan(0.3);
    const { face, edge } = glassShadow(clear);
    expect(edge).toBeGreaterThan(1.5 * face);
    expect(edge).toBeLessThan(0.6);
  });
  it("is darker under smoked and under frosted glass", () => {
    expect(pane({ ...clear, color: [0.015, 0.02, 0.027], opacity: 0.6 })).toBeGreaterThan(0.6);
    expect(pane({ ...clear, roughness: 0.7 })).toBeGreaterThan(0.6);
  });
});

describe("the glass room", () => {
  const sweep = (edge: number, simple: boolean) => Array.from({ length: 180 }, (_, i) => roomLight([Math.cos((i * Math.PI) / 90), Math.sin((i * Math.PI) / 90), -0.2], edge, simple));
  it("has lights all round: every quarter turn passes a bright and a dark place", () => {
    for (const simple of [false, true]) {
      const round = sweep(softEdge(0.04), simple);
      for (let from = 0; from < 180; from += 15) {
        const quarter = Array.from({ length: 45 }, (_, i) => round[(from + i) % 180]!);
        expect(Math.max(...quarter)).toBeGreaterThan(0.8);
        expect(Math.min(...quarter)).toBeLessThan(0.4);
      }
    }
  });
  it("shows a matt surface a room without lines", () => {
    const steps = (edge: number) => Math.max(...sweep(edge, false).map((v, i, all) => Math.abs(v - all[(i + 1) % 180]!)));
    expect(steps(softEdge(0.7))).toBeLessThan(0.25 * steps(softEdge(0.04)));
  });
  it("has the window above, with bars, only in the full room", () => {
    const up: Vec3 = [0.2, 0.2, 1];
    expect(roomLight(up, 0.02)).toBeGreaterThan(2);
    expect(roomLight(up, 0.02, true)).toBeLessThan(0.5);
    expect(roomLight([0, 0.2, 1], 0.02)).toBeLessThan(0.5 * roomLight(up, 0.02));
  });
  it("names the direction of a panel round the vertical axis", () => {
    const [x, y] = panelDirection({ azimuth: 90, halfWidth: 1, low: 0, high: 1, light: 1 });
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(1);
  });
  it("stands around the bodies, and somewhere harmless without any", () => {
    expect(roomOf({ min: [0, 0, 0], max: [6, 8, 0] })).toEqual({ center: [3, 4, 0], radius: 5 });
    expect(roomOf({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] })).toEqual({ center: [0, 0, 0], radius: 1 });
  });
});

/** A box as the engine meshes it: every face with corners of its own, split into n x n squares. */
function boxMesh(size: Vec3, n = 1): { positions: Float32Array; indices: Uint32Array; faceIds: Uint32Array } {
  const positions: number[] = [], indices: number[] = [], faceIds: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const end of [0, 1]) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3, first = positions.length / 3;
      for (let i = 0; i <= n; i++)
        for (let j = 0; j <= n; j++) {
          const p = [0, 0, 0];
          p[axis] = end * size[axis]!;
          p[u] = (i / n) * size[u]!;
          p[v] = (j / n) * size[v]!;
          positions.push(...p);
        }
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const a = first + i * (n + 1) + j, b = a + n + 1, c = b + 1, d = a + 1;
          indices.push(...(end ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
          faceIds.push(axis * 2 + end, axis * 2 + end);
        }
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices), faceIds: new Uint32Array(faceIds) };
}

describe("edgeShares", () => {
  const byFace = (size: Vec3, n = 1): number[] => {
    const m = boxMesh(size, n);
    const shares = edgeShares(m.positions, m.indices, m.faceIds);
    return Array.from({ length: 6 }, (_, f) => shares[m.indices[[...m.faceIds].indexOf(f) * 3]!]!);
  };
  it("finds the rim of a pane and leaves its two large faces", () => {
    expect(byFace([100, 4, 60])).toEqual([1, 1, 0, 0, 1, 1]);
  });
  it("gives the same with many triangles (searched through a tree)", () => {
    expect(byFace([100, 4, 60], 20)).toEqual([1, 1, 0, 0, 1, 1]);
  });
  it("finds the two ends of a rod and no edge on a cube", () => {
    expect(byFace([100, 8, 8])).toEqual([1, 1, 0, 0, 0, 0]);
    expect(byFace([20, 20, 20])).toEqual([0, 0, 0, 0, 0, 0]);
  });
  it("answers with zeros for an empty mesh and for a surface that is not closed", () => {
    expect([...edgeShares(new Float32Array(9), new Uint32Array(0), [])]).toEqual([0, 0, 0]);
    expect([...edgeShares(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), new Uint32Array([0, 1, 2]), [0])]).toEqual([0, 0, 0]);
  });
});
