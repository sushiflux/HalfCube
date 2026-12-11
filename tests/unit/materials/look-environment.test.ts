// The studio a metallic look reflects: a bright sky over a dark floor, soft boxes, one fixed set of values read by the 3D view (as a baked picture)
// and by the picture of a ball (directly, with a blur that grows with the roughness).
import { describe, expect, it } from "vitest";
import { lookEnvironmentPixels, lookRadiance, type Vec3 } from "../../../app/src/materials/look-environment.ts";
import { renderSphere } from "../../../app/src/ui/appearance-preview/render-sphere.ts";

const luma = (v: Vec3): number => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
const pixel = (p: { width: number; data: Uint8ClampedArray }, x: number, y: number): number[] => [...p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 3)];

describe("lookRadiance", () => {
  it("is brighter above the horizon than below it, and darkest straight down", () => {
    expect(luma(lookRadiance([0.3, 0.7, 0.3]))).toBeGreaterThan(luma(lookRadiance([0.3, -0.7, 0.3])));
    expect(luma(lookRadiance([0.3, -1, 0.3]))).toBeLessThan(luma(lookRadiance([0.3, -0.2, 0.3])));
  });
  it("has soft boxes: the light of a box is far above the sky around it", () => {
    // The tall strip on the left (see LOOK_ENVIRONMENT.boxes) against the sky beside it.
    expect(luma(lookRadiance([-0.85, 0.35, 0.25]))).toBeGreaterThan(2.5 * luma(lookRadiance([0.6, 0.35, -0.7])));
  });
  it("gives the same answer for a longer vector of the same direction and never a negative or missing value", () => {
    expect(lookRadiance([0.2, 0.5, 0.1])).toEqual(lookRadiance([2, 5, 1]));
    for (const v of [lookRadiance([0, 1, 0]), lookRadiance([0, -1, 0]), lookRadiance([1, 0, 0], 1.5), lookRadiance([0, 0, -1], 0, 0.3)]) {
      for (const c of v) {
        expect(Number.isFinite(c)).toBe(true);
        expect(c).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it("evens out with the blur: a rough surface sees less contrast than a smooth one", () => {
    const spread = (blur: number): number => {
      const values: number[] = [];
      for (let i = 0; i < 64; i++) for (let j = 0; j < 32; j++) {
        const lon = (i / 64) * 2 * Math.PI;
        const lat = (j / 32 - 0.5) * Math.PI;
        values.push(luma(lookRadiance([Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)], blur)));
      }
      return Math.max(...values) - Math.min(...values);
    };
    expect(spread(1.2)).toBeLessThan(spread(0.1));
    expect(spread(0.1)).toBeLessThan(spread(0));
  });
  it("lets the floor be dimmed alone", () => {
    expect(luma(lookRadiance([0.3, -0.6, 0.3], 0, 0.3))).toBeLessThan(luma(lookRadiance([0.3, -0.6, 0.3], 0, 1)));
    expect(lookRadiance([0.3, 0.8, 0.3], 0, 0.3)).toEqual(lookRadiance([0.3, 0.8, 0.3], 0, 1));
  });
});

describe("lookEnvironmentPixels", () => {
  it("is a picture of RGBA floats with rows from the bottom: dark at the bottom row, bright at the top", () => {
    const w = 64;
    const h = 32;
    const data = lookEnvironmentPixels(w, h);
    expect(data).toHaveLength(w * h * 4);
    const rowLuma = (row: number): number => {
      let sum = 0;
      for (let i = 0; i < w; i++) sum += data[(row * w + i) * 4]!;
      return sum / w;
    };
    expect(rowLuma(h - 1)).toBeGreaterThan(rowLuma(0));
    expect(data[3]).toBe(1);
  });
});

describe("a metal ball and the studio", () => {
  const brass = { color: "#f5e4ae", metalness: 1, roughness: 0.3 };
  const plastic = { color: "#f5e4ae", metalness: 0, roughness: 0.5 };
  /** The spread of the brightness over the ball's middle column: a metal mirrors the contrast of the studio, a plastic shades softly. */
  const contrast = (look: typeof brass): number => {
    const p = renderSphere(look, 80, "light");
    const values: number[] = [];
    for (let y = 10; y < 70; y++) values.push(pixel(p, 40, y).reduce((n, v) => n + v, 0));
    return Math.max(...values) - Math.min(...values);
  };
  it("shows far more contrast than a plastic of the same colour", () => {
    expect(contrast(brass)).toBeGreaterThan(1.5 * contrast(plastic));
  });
  it("keeps the colour of a coloured metal in its lit parts: brass is yellower than aluminium", () => {
    const lit = (color: string): number[] => pixel(renderSphere({ color, metalness: 1, roughness: 0.3 }, 80, "light"), 40, 18);
    const brassTop = lit("#f5e4ae");
    const aluminiumTop = lit("#f5f6f6");
    expect(brassTop[0]! - brassTop[2]!).toBeGreaterThan(aluminiumTop[0]! - aluminiumTop[2]! + 20);
  });
});

describe("the brightness of the studio", () => {
  it("lights the side of a part: what a vertical face reflects, looking down at about 40 degrees, is a bright floor (at least 0.45), still darker than the sky above", () => {
    const side = luma(lookRadiance([0.3, -0.64, 0.7]));
    expect(side).toBeGreaterThanOrEqual(0.45);
    expect(side).toBeLessThan(luma(lookRadiance([0.6, 0.35, -0.7])));
  });
  it("keeps the top of a part (the sky above) as it was, so a bright metal is not blown out further", () => {
    expect(luma(lookRadiance([0, 1, 0]))).toBeLessThan(5);
    expect(lookRadiance([0.6, 0.7, -0.7])[1]).toBeLessThan(2.1);
  });
});
