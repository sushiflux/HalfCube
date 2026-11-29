// Roadmap 1.2: precision far from the origin (camera-relative rendering), depth rules against z-fighting, and the graphics options
// (tone curve, ground placement, order of translucent bodies, quality levels). Pure math, no GPU.
import { describe, expect, it } from "vitest";
import { anchorOf, boundsOfXyz, float32Step, gpuEyeRelative, gpuTranslation, isZeroAnchor, naiveEyeRelative, rebase, REBASE_LIMIT_MM } from "../../../app/src/viewport/render-origin.ts";
import { biasedDepth, BODY_DEPTH_SLOTS, bodyDepthSlot, depthBias, depthResolution, GRID_DEPTH_SLOT, NEAR_RATIO_INTEGER, perspectiveDepthRange } from "../../../app/src/viewport/depth.ts";
import {
  BASE_GRAPHICS, bodyOpacity, graphicsForQuality, graphicsPresets, graphicsQualities, groundPlacement, inFrontOf, normalizeGraphics, SHADOW_LIGHT_DIRECTION, shadowFrustum, TONE_KNEE, toneCurve, translucentOrder,
} from "../../../app/src/viewport/graphics.ts";
import type { Bounds, Vec3 } from "../../../app/src/viewport/math.ts";

const box = (min: Vec3, max: Vec3): Bounds => ({ min, max });

describe("camera-relative rendering: anchors", () => {
  it("geometry near the origin keeps a zero anchor and its own buffer (no copy)", () => {
    const p = new Float32Array([-500, 0, 0, 500, 20, 30]);
    const r = rebase(p);
    expect(isZeroAnchor(r.anchor)).toBe(true);
    expect(r.positions).toBe(p);
    expect(isZeroAnchor(anchorOf(box([-REBASE_LIMIT_MM, 0, 0], [REBASE_LIMIT_MM, 1, 1])))).toBe(true);
  });

  it("far geometry gets an anchor near its middle that is exactly a float32, and the rebased float32 data loses nothing", () => {
    for (const x of [500_000, 5_000_000, -2_345_678.5]) {
      const world = new Float32Array([x - 12.5, 3, -7, x + 30.25, 18, 40, x, -1000.5, 0]);
      const r = rebase(world);
      for (const a of r.anchor) expect(Math.fround(a)).toBe(a);
      expect(Math.abs(r.anchor[0] - x)).toBeLessThan(600);
      for (let i = 0; i < world.length; i += 3) for (let k = 0; k < 3; k++) expect(r.positions[i + k]! + r.anchor[k]!).toBe(world[i + k]);
    }
  });

  it("64-bit input (a sketch on a far plane) keeps its full precision relative to the anchor", () => {
    const world = new Float64Array([500_000.123456, 10.000001, 0, 500_010.654321, 10.5, 0]);
    const r = rebase(world);
    for (let i = 0; i < world.length; i++) expect(Math.abs(r.positions[i]! + r.anchor[i % 3]! - world[i]!)).toBeLessThan(1e-5);
    // A float32 world coordinate there could only hold steps of 1/32 mm.
    expect(float32Step(500_000)).toBe(1 / 32);
    expect(float32Step(5_000_000)).toBe(0.5);
  });

  it("on the GPU path a vertex 1 mm in front of the eye stays within 0.01 µm at 500 000 and 5 000 000 mm, where the naive path is off by the float32 step", () => {
    for (const far of [500_000, 5_000_000]) {
      // A camera that moves in 0.001 mm steps past a vertex: the naive result jumps in float32 steps, the camera-relative one follows.
      const vertex: Vec3 = [far + 1, 2, 3];
      const anchor = anchorOf(boundsOfXyz(vertex));
      const local: Vec3 = [vertex[0] - anchor[0], vertex[1] - anchor[1], vertex[2] - anchor[2]];
      let worstRte = 0, worstNaive = 0;
      for (let i = 0; i < 100; i++) {
        const eye: Vec3 = [far + 0.3 + i * 0.001, 2.5, 3.25];
        const exact = [vertex[0] - eye[0], vertex[1] - eye[1], vertex[2] - eye[2]];
        const rte = gpuEyeRelative(local, anchor, eye);
        const naive = naiveEyeRelative(vertex, eye);
        worstRte = Math.max(worstRte, ...rte.map((v, k) => Math.abs(v - exact[k]!)));
        worstNaive = Math.max(worstNaive, ...naive.map((v, k) => Math.abs(v - exact[k]!)));
      }
      expect(worstRte, `camera-relative at ${far}`).toBeLessThan(1e-5);
      expect(worstNaive, `naive at ${far}`).toBeGreaterThan(float32Step(far) / 4);
    }
  });

  it("the translation sent to the GPU is the small difference anchor - eye", () => {
    expect(gpuTranslation([500_000, 0, 0], [500_003.25, -1, 2])).toEqual([-3.25, 1, -2]);
  });
});

describe("depth precision and z-fighting rules", () => {
  it("each body has its own depth slot, the same one for the same place in the list, and the grid lies behind all of them", () => {
    const slots = Array.from({ length: BODY_DEPTH_SLOTS }, (_, i) => bodyDepthSlot(i));
    expect(new Set(slots).size).toBe(BODY_DEPTH_SLOTS);
    expect(Math.min(...slots)).toBe(1);
    expect(bodyDepthSlot(BODY_DEPTH_SLOTS)).toBe(bodyDepthSlot(0));
    expect(GRID_DEPTH_SLOT).toBeGreaterThan(Math.max(...slots));
    for (const reversed of [true, false]) {
      const b = depthBias(GRID_DEPTH_SLOT, reversed);
      expect(Math.fround(b.scale)).toBe(b.scale);
      expect(Math.fround(b.add)).toBe(b.add);
      expect(depthBias(0, reversed)).toEqual({ scale: 1, add: 0 });
    }
  });

  it("two coplanar faces in neighbouring slots keep their order at every distance, in both projections and both depth buffers", () => {
    // Reversed float buffer, perspective: clip z = near (three.js reversed projection), w = the view depth.
    const near = 0.1;
    const wrong: string[] = [];
    for (const d of [0.2, 1, 37, 1000, 123_456, 5e6]) {
      for (let slot = 1; slot < GRID_DEPTH_SLOT; slot++) {
        // The same plane drawn by two triangulations: depths one float32 step apart (rounding of the interpolation).
        const a = biasedDepth(near, d, slot, true);
        const b = biasedDepth(near * (1 + 2 ** -23), d, slot + 1, true);
        // Reversed: larger is nearer. The lower slot must win despite the rounding.
        if (!(a > b)) wrong.push(`perspective ${d} mm, slot ${slot}`);
      }
    }
    // Orthographic reversed: clip z is the depth itself in 0 .. 1, w = 1.
    for (const z of [0.999, 0.5, 1e-3, 1e-6]) if (!(biasedDepth(z, 1, 3, true) > biasedDepth(z * (1 + 2 ** -23), 1, 4, true))) wrong.push(`orthographic ${z}`);
    expect(wrong).toEqual([]);
    // Integer buffer: ndc -1 near .. 1 far; the lower slot is nearer (smaller window depth) by whole buffer steps.
    for (const ndc of [-0.99, 0, 0.9]) expect((biasedDepth(ndc, 1, 4, false) - biasedDepth(ndc, 1, 3, false)) * 2 ** 24).toBeGreaterThanOrEqual(3.5);
  });

  it("with a reversed float buffer the near plane is a small share of the zoom distance; without it far / near stays bounded", () => {
    const input = { viewDistance: 200, contentFar: 400, gridReach: 12_000, reversed: true };
    const rev = perspectiveDepthRange(input);
    expect(rev.near).toBeCloseTo(0.2);
    expect(rev.far).toBeGreaterThanOrEqual(12_000);
    const flat = perspectiveDepthRange({ ...input, reversed: false });
    expect(flat.far / flat.near).toBeLessThanOrEqual(NEAR_RATIO_INTEGER + 1e-6);
    // What a 24-bit buffer could tell apart at the far end of the grid, against the reversed float buffer.
    expect(depthResolution(12_000, flat.near, false)).toBeGreaterThan(100 * depthResolution(12_000, rev.near, true));
  });
});

describe("graphics options", () => {
  it("the base look switches everything off; the quality levels grow from Standard to Maximum", () => {
    expect(BASE_GRAPHICS).toMatchObject({ toneMapping: false, environment: false, groundShadow: false, resolutionScale: 1 });
    expect(graphicsQualities).toEqual(["standard", "high", "maximum"]);
    const [s, h, m] = graphicsQualities.map(graphicsForQuality) as [ReturnType<typeof graphicsForQuality>, ReturnType<typeof graphicsForQuality>, ReturnType<typeof graphicsForQuality>];
    expect(s.shadowMapSize).toBeLessThanOrEqual(h.shadowMapSize);
    expect(h.shadowMapSize).toBeLessThanOrEqual(m.shadowMapSize);
    expect(s.resolutionScale).toBe(1);
    expect(m.resolutionScale).toBe(2);
    expect(Number(s.environment)).toBeLessThanOrEqual(Number(h.environment));
    // A copy, not the table itself.
    graphicsForQuality("standard").shadowMapSize = 1;
    expect(graphicsPresets.standard.shadowMapSize).not.toBe(1);
  });

  it("values out of range are brought into it", () => {
    const g = normalizeGraphics({ shadowMapSize: 2500, resolutionScale: 7 });
    expect(g.shadowMapSize).toBe(2048);
    expect(g.resolutionScale).toBe(2);
    expect(normalizeGraphics({ shadowMapSize: 10, resolutionScale: 0.2 })).toMatchObject({ shadowMapSize: 512, resolutionScale: 1 });
    expect(normalizeGraphics({ environment: true }, graphicsPresets.standard)).toMatchObject({ environment: true, groundShadow: true });
  });

  it("the tone curve leaves every colour below the knee exactly as it is and only rolls off brighter light, keeping the hue order", () => {
    for (const c of [[0.02, 0.05, 0.1], [0.5, 0.6, 0.7], [0.75, 0.2, 0.1]] as Vec3[]) expect(toneCurve(c)).toEqual(c);
    const bright = toneCurve([1.6, 1.2, 0.6]);
    expect(Math.max(...bright)).toBeLessThan(1);
    expect(bright[0]).toBeGreaterThan(bright[1]);
    expect(bright[1]).toBeGreaterThan(bright[2]);
    // Continuous at the knee and monotonic above it.
    expect(toneCurve([TONE_KNEE + 1e-9, 0, 0])[0]).toBeCloseTo(TONE_KNEE, 6);
    let last = 0;
    for (let v = TONE_KNEE; v < 8; v += 0.05) {
      const out = toneCurve([v, v, v])[0];
      expect(out).toBeGreaterThanOrEqual(last);
      last = out;
    }
  });

  it("the ground lies just below the lowest point of the bodies, centred under them, and depends on nothing else", () => {
    const g = groundPlacement(box([100, -20, 5], [140, 20, 30]))!;
    expect(g.center[0]).toBe(120);
    expect(g.center[1]).toBe(0);
    expect(g.center[2]).toBeLessThan(5);
    expect(g.center[2]).toBeGreaterThan(5 - 0.1);
    expect(g.half).toBeGreaterThan(40);
    expect(groundPlacement({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] })).toBeNull();
    // Far out it stays under the part.
    const far = groundPlacement(box([500_000, 0, -10], [500_010, 10, 0]))!;
    expect(far.center[0]).toBe(500_005);
    expect(far.center[2]).toBeLessThan(-10);
  });

  it("the shadow light is fixed in the world, from above and a little tilted, and its box holds the bodies and their whole shadow", () => {
    expect(Math.hypot(...SHADOW_LIGHT_DIRECTION)).toBeCloseTo(1, 12);
    expect(SHADOW_LIGHT_DIRECTION[2]).toBeLessThan(-0.9);
    for (const bodies of [box([500_000, 0, -10], [500_010, 10, 0]), box([-40, -25, 0], [40, 25, 120])]) {
      const ground = groundPlacement(bodies)!;
      const f = shadowFrustum(bodies, ground);
      // The same axes three.js builds in lookAt: z from target to eye, x = up × z, y = z × x.
      const v = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      const n = (a: Vec3): Vec3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
      const cr = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const dt = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const z = n(v(f.position, f.target)), x = n(cr(f.up, z)), y = cr(z, x);
      // It looks along the light direction.
      expect(dt(z, SHADOW_LIGHT_DIRECTION)).toBeCloseTo(-1, 9);
      const inside = (p: Vec3) => {
        const q = v(p, f.position);
        const px = dt(q, x), py = dt(q, y), d = -dt(q, z);
        return px >= f.left && px <= f.right && py >= f.bottom && py <= f.top && d >= f.near && d <= f.far;
      };
      const top: Vec3 = [bodies.max[0], bodies.max[1], bodies.max[2]];
      const t = (top[2] - ground.center[2]) / -SHADOW_LIGHT_DIRECTION[2];
      const shadowOfTop: Vec3 = [top[0] + SHADOW_LIGHT_DIRECTION[0] * t, top[1] + SHADOW_LIGHT_DIRECTION[1] * t, ground.center[2]];
      for (const p of [bodies.min, top, shadowOfTop]) expect(inside(p)).toBe(true);
      // Every corner of the ground lies within the depth range (beyond the far plane it would read as shadowed).
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const d = -dt(v([ground.center[0] + sx * ground.half, ground.center[1] + sy * ground.half, ground.center[2]], f.position), z);
        expect(d).toBeGreaterThanOrEqual(f.near);
        expect(d).toBeLessThanOrEqual(f.far);
      }
      // The shadow of the top lands on the ground square.
      expect(Math.abs(shadowOfTop[0] - ground.center[0])).toBeLessThan(ground.half);
      expect(Math.abs(shadowOfTop[1] - ground.center[1])).toBeLessThan(ground.half);
    }
  });

  it("translucent bodies separated by a plane are ordered by the side the eye is on, whatever their sizes", () => {
    const big = box([-100, -100, 0], [0, 100, 50]);
    const small = box([10, -5, 0], [20, 5, 10]);
    // Eye on the small body's side, but nearer to the big one's centre: the small one is still in front.
    const eye: Vec3 = [30, 120, 40];
    expect(inFrontOf(small, big, eye)).toBe(true);
    expect(translucentOrder([{ bounds: small }, { bounds: big }], eye)).toEqual([1, 0]);
    expect(translucentOrder([{ bounds: big }, { bounds: small }], [-200, 0, 20])).toEqual([1, 0]);
    // The eye between them along the separating axis: they cannot cover each other, either order.
    expect(inFrontOf(small, big, [5, 0, 300])).toBeNull();
  });

  it("orbiting around two separated translucent bodies changes their order only where they cannot overlap on the screen", () => {
    const a = box([0, 0, 0], [10, 10, 10]);
    const b = box([20, 0, 0], [30, 10, 10]);
    const wrong: string[] = [];
    let decided = 0;
    for (let i = 0; i < 72; i++) {
      const t = (i / 72) * Math.PI * 2;
      const eye: Vec3 = [15 + 80 * Math.cos(t), 5 + 80 * Math.sin(t), 40];
      const order = translucentOrder([{ bounds: a }, { bounds: b }], eye).join(",");
      // The back one is the one on the far side of the gap x = 10 .. 20; between them either order is right.
      const expected = eye[0] <= 10 ? "1,0" : eye[0] >= 20 ? "0,1" : order;
      if (expected !== order) wrong.push(`step ${i}: ${order}`);
      if (eye[0] <= 10 || eye[0] >= 20) decided++;
    }
    expect(wrong).toEqual([]);
    expect(decided).toBeGreaterThan(50);
  });

  it("a body's opacity is clamped to 0 .. 1 and defaults to opaque", () => {
    expect(bodyOpacity(undefined)).toBe(1);
    expect(bodyOpacity(Number.NaN)).toBe(1);
    expect(bodyOpacity(1.5)).toBe(1);
    expect(bodyOpacity(-1)).toBe(0);
    expect(bodyOpacity(0.4)).toBe(0.4);
  });
});
