import { describe, expect, it } from "vitest";
import { DepthRaster } from "../../../app/src/viewport/depth-raster.ts";

describe("the software depth buffer", () => {
  it("stores the nearest depth of overlapping triangles, whatever the order they are drawn in", () => {
    for (const order of [0, 1]) {
      const r = new DepthRaster(100, 100, true);
      const far = () => r.drawTriangle(0, 0, 50, 100, 0, 50, 0, 100, 50);
      const near = () => r.drawTriangle(0, 0, 20, 100, 0, 20, 0, 100, 20);
      if (order === 0) {
        far();
        near();
      } else {
        near();
        far();
      }
      expect(r.depthAt(10, 10)).toBeCloseTo(20, 4);
    }
  });

  it("leaves a pixel outside every triangle empty and reports it as not occluded", () => {
    const r = new DepthRaster(100, 100, true);
    r.drawTriangle(0, 0, 10, 40, 0, 10, 0, 40, 10);
    expect(r.depthAt(90, 90)).toBe(Infinity);
    expect(r.occluded(90, 90, 1000, 0.1)).toBe(false);
    // Outside the grid altogether.
    expect(r.occluded(-5, 10, 1000, 0.1)).toBe(false);
    expect(r.depthAt(500, 5)).toBe(Infinity);
  });

  it("a point behind the stored depth is occluded, a point in front or on the surface is not", () => {
    const r = new DepthRaster(100, 100, true);
    r.drawTriangle(0, 0, 30, 100, 0, 30, 0, 100, 30);
    expect(r.occluded(10, 10, 60, 0.5)).toBe(true);
    expect(r.occluded(10, 10, 30.2, 0.5)).toBe(false);
    expect(r.occluded(10, 10, 10, 0.5)).toBe(false);
  });

  it("interpolates depth in perspective as 1 / depth (exact at the corners' mid line)", () => {
    const r = new DepthRaster(100, 100, false);
    // A slanted triangle: depth 10 at the left edge, 40 at the right. 1/d is affine, so the middle is d = 1 / ((1/10 + 1/40) / 2) = 16.
    r.drawTriangle(0, 0, 10, 100, 0, 40, 0, 100, 10);
    r.drawTriangle(100, 0, 40, 100, 100, 40, 0, 100, 10);
    expect(r.depthAt(50.2, 10)).toBeCloseTo(16, 0);
  });

  it("allows for the slope: a point of a steep triangle off the cell centre is not hidden by its own surface", () => {
    const r = new DepthRaster(200, 200, true, 100);
    expect(r.cell).toBeGreaterThan(1);
    // Depth changes by 1 mm per pixel along x.
    r.drawTriangle(0, 0, 0.5, 200, 0, 200.5, 0, 200, 0.5);
    r.drawTriangle(200, 0, 200.5, 200, 200, 200.5, 0, 200, 0.5);
    const x = 100.4;
    const depthThere = x + 0.5;
    expect(r.occluded(x, 100, depthThere, 0.001)).toBe(false);
  });

  it("gives a big view bigger cells so the grid stays within the limit", () => {
    const small = new DepthRaster(300, 200, true);
    const big = new DepthRaster(3000, 2000, true);
    expect(small.cell).toBe(1);
    expect(big.cell).toBeGreaterThan(1);
    expect(big.columns * big.rows).toBeLessThanOrEqual(400_000);
  });

  it("ignores a degenerate triangle", () => {
    const r = new DepthRaster(50, 50, true);
    r.drawTriangle(0, 0, 5, 10, 10, 5, 20, 20, 5);
    expect(r.depthAt(10, 10)).toBe(Infinity);
  });
});
