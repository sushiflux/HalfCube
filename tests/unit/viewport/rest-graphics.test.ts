import { describe, expect, it } from "vitest";
import { REST_SAMPLE_CHOICES } from "../../../app/src/viewport/accumulation.ts";
import {
  aoRadiusMm, BASE_GRAPHICS, graphicsEqual, graphicsForQuality, graphicsQualities, needsRestPipeline, normalizeGraphics, normalizeRestSamples,
  reflectionReachMm, reflectionShare, reflectionWeight,
} from "../../../app/src/viewport/graphics.ts";
import { normalize, type Vec3 } from "../../../app/src/viewport/math.ts";

describe("rest image, ambient occlusion and reflections in the graphics options", () => {
  it("the base look has all three off and needs no rest pipeline", () => {
    expect(BASE_GRAPHICS).toMatchObject({ restSamples: 0, ambientOcclusion: false, reflections: false });
    expect(needsRestPipeline(BASE_GRAPHICS)).toBe(false);
  });

  it("any one of the three needs the rest pipeline", () => {
    expect(needsRestPipeline({ ...BASE_GRAPHICS, restSamples: 16 })).toBe(true);
    expect(needsRestPipeline({ ...BASE_GRAPHICS, ambientOcclusion: true })).toBe(true);
    expect(needsRestPipeline({ ...BASE_GRAPHICS, reflections: true })).toBe(true);
    // The other options alone draw straight to the screen.
    expect(needsRestPipeline({ ...BASE_GRAPHICS, toneMapping: true, environment: true, groundShadow: true, resolutionScale: 2 })).toBe(false);
  });

  it("rounds a sample count to the nearest offered choice; not a number keeps the base", () => {
    expect(normalizeRestSamples(0, 32)).toBe(0);
    expect(normalizeRestSamples(5, 32)).toBe(0);
    expect(normalizeRestSamples(9, 0)).toBe(16);
    expect(normalizeRestSamples(20, 0)).toBe(16);
    expect(normalizeRestSamples(30, 0)).toBe(32);
    expect(normalizeRestSamples(50, 0)).toBe(64);
    expect(normalizeRestSamples(1000, 0)).toBe(64);
    expect(normalizeRestSamples(-4, 16)).toBe(0);
    expect(normalizeRestSamples(Number.NaN, 32)).toBe(32);
    for (const c of REST_SAMPLE_CHOICES) expect(normalizeRestSamples(c, 0)).toBe(c);
  });

  it("normalises the new fields: switches only on for true, samples to a choice", () => {
    const g = normalizeGraphics({ restSamples: 40, ambientOcclusion: "yes" as unknown as boolean, reflections: true });
    expect(g).toMatchObject({ restSamples: 32, ambientOcclusion: false, reflections: true });
    expect(normalizeGraphics({ restSamples: Number.POSITIVE_INFINITY }, { ...BASE_GRAPHICS, restSamples: 16 }).restSamples).toBe(16);
    expect(graphicsEqual(normalizeGraphics({}), BASE_GRAPHICS)).toBe(true);
    expect(graphicsEqual(BASE_GRAPHICS, { ...BASE_GRAPHICS, reflections: true })).toBe(false);
  });

  it("the quality levels use the measured values: smoothing in every level, occlusion from High, no 64 samples, no reflections", () => {
    const [s, h, m] = graphicsQualities.map(graphicsForQuality) as [ReturnType<typeof graphicsForQuality>, ReturnType<typeof graphicsForQuality>, ReturnType<typeof graphicsForQuality>];
    expect([s.restSamples, h.restSamples, m.restSamples]).toEqual([16, 32, 32]);
    expect([s.ambientOcclusion, h.ambientOcclusion, m.ambientOcclusion]).toEqual([false, true, true]);
    expect([s.reflections, h.reflections, m.reflections]).toEqual([false, false, false]);
    for (const g of [s, h, m]) expect(normalizeGraphics(g)).toEqual(g);
  });
});

describe("sizes of the effects", () => {
  it("the occlusion radius is the theme's share of the camera distance, never zero", () => {
    expect(aoRadiusMm(0.035, 200)).toBeCloseTo(7, 12);
    expect(aoRadiusMm(0.035, 400)).toBeCloseTo(14, 12);
    expect(aoRadiusMm(0.035, 0)).toBeGreaterThan(0);
    expect(aoRadiusMm(0, 200)).toBeGreaterThan(0);
  });

  it("the reflection reach is the theme's share of the bodies' size, never zero", () => {
    expect(reflectionReachMm(0.6, 50)).toBeCloseTo(30, 12);
    expect(reflectionReachMm(0.6, 0)).toBeGreaterThan(0);
    expect(reflectionReachMm(0, 50)).toBeGreaterThan(0);
  });
});

describe("reflectionWeight", () => {
  const up: Vec3 = [0, 0, 1];
  it("is 0 without a hit or without strength", () => {
    const grazing = normalize([1, 0, -0.2]);
    expect(reflectionWeight(0.5, grazing, up, 0, 10)).toBe(0);
    expect(reflectionWeight(0, grazing, up, 1, 10)).toBe(0);
  });

  it("is 0 looking straight at the surface and grows towards grazing angles", () => {
    expect(reflectionWeight(1, [0, 0, -1], up, 1, 100)).toBeCloseTo(0, 12);
    let last = -1;
    for (const tilt of [1, 0.6, 0.3, 0.1]) {
      const w = reflectionWeight(1, normalize([1, 0, -tilt]), up, 1, 100);
      expect(w).toBeGreaterThan(last);
      last = w;
    }
    expect(last).toBeLessThanOrEqual(1);
  });

  it("falls off with the hit's distance from the surface plane and is 0 at the reach", () => {
    const i = normalize([1, 0, -0.5]);
    const near = reflectionWeight(0.8, i, up, 1, 20);
    const far = reflectionWeight(0.8, i, up, 30, 20);
    expect(near).toBeGreaterThan(far);
    // The reflected ray rises by 0.5 / |(1, 0, 0.5)| per unit of length: at reach / that share the weight reaches 0.
    const reachLength = 20 / (0.5 / Math.hypot(1, 0.5));
    expect(reflectionWeight(0.8, i, up, reachLength, 20)).toBeCloseTo(0, 12);
    expect(reflectionWeight(0.8, i, up, reachLength * 2, 20)).toBe(0);
  });

  it("scales with the strength and stays at most 1", () => {
    const i = normalize([1, 0, -0.3]);
    expect(reflectionWeight(0.4, i, up, 2, 50)).toBeCloseTo(2 * reflectionWeight(0.2, i, up, 2, 50), 12);
    expect(reflectionWeight(100, i, up, 2, 50)).toBe(1);
  });
});

describe("which surfaces mirror", () => {
  it("smooth and satin ones as strongly as the theme says, rough ones not at all, with a soft change in between", () => {
    for (const smooth of [0, 0.05, 0.2, 0.3]) expect(reflectionShare(smooth)).toBe(1);
    for (const rough of [0.6, 0.8, 1]) expect(reflectionShare(rough)).toBe(0);
    const between = [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6].map(reflectionShare);
    for (let i = 1; i < between.length; i++) expect(between[i]!).toBeLessThan(between[i - 1]!);
    expect(reflectionShare(0.45)).toBeCloseTo(0.5, 12);
  });
});
