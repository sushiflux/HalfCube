import { describe, expect, it } from "vitest";
import {
  BODY_DEPTH_SLOTS,
  biasedDepth,
  bodyDepthSlot,
  DEPTH_SLOT_STEP,
  DEPTH_SLOT_STEP_INTEGER,
  FACE_OFFSET_FACTOR,
  FACE_OFFSET_UNITS,
  GRID_DEPTH_SLOT,
  gridDepthState,
  gridHiddenGapShare,
  SKETCH_GRID_DEPTH_SLOT,
} from "../../../app/src/viewport/depth.ts";

// The window depth of a point of a plane at view distance `w`, as the GPU gets it. Perspective with a reversed float buffer
// (clip z = near, w = distance: depth = near / w, near is 1) and with a 24-bit integer buffer (ndc = A + B / w, then the slot's shift).
const NEAR = 0.1;
const FAR = 50_000;
const reversedPerspective = (w: number, slot: number): number => biasedDepth(NEAR, w, slot, true);
const integerPerspective = (w: number, slot: number): number => {
  const clipZ = (-(FAR + NEAR) / (FAR - NEAR)) * -w + ((2 * FAR * NEAR) / (FAR - NEAR)) * -1;
  return biasedDepth(clipZ, w, slot, false);
};
// Orthographic reversed: depth is linear in the distance, clip w = 1.
const reversedOrtho = (w: number, slot: number): number => biasedDepth(1 - (w - 1) / 10_000, 1, slot, true);

const DISTANCES = [1, 7.3, 100, 260, 1234.5, 20_000];

describe("the depth place of the grid", () => {
  it("the ground grid keeps its old place behind every body, with the face offset", () => {
    expect(gridDepthState(false)).toEqual({ slot: GRID_DEPTH_SLOT, offsetFactor: FACE_OFFSET_FACTOR, offsetUnits: FACE_OFFSET_UNITS });
    expect(GRID_DEPTH_SLOT).toBeGreaterThan(BODY_DEPTH_SLOTS);
  });

  it("the grid of a sketch plane lies in the slot of the sketch lines and is pulled towards the eye", () => {
    const d = gridDepthState(true);
    expect(d.slot).toBe(SKETCH_GRID_DEPTH_SLOT);
    expect(d.slot).toBe(0);
    // Negative offsets pull forward, the faces have positive ones.
    expect(d.offsetFactor).toBeLessThan(0);
    expect(d.offsetUnits).toBeLessThan(0);
    expect(d.offsetFactor).toBeGreaterThan(-2);
  });
});

describe("a sketch on a body face: the grid against a coplanar face", () => {
  it("lies in front of the face of every body slot at every distance (reversed float buffer: larger depth = nearer)", () => {
    for (let i = 0; i < BODY_DEPTH_SLOTS * 2; i++) {
      const slot = bodyDepthSlot(i);
      for (const w of DISTANCES) {
        const grid = reversedPerspective(w, SKETCH_GRID_DEPTH_SLOT);
        const face = reversedPerspective(w, slot);
        expect(grid).toBeGreaterThan(face);
        // About the slot's share of the depth (32 bits of a float32 for the first body, far above the rasteriser's 8 to 16), less float rounding.
        expect((grid - face) / grid).toBeGreaterThan(DEPTH_SLOT_STEP * 0.9);
      }
    }
  });

  it("holds in orthographic with the reversed buffer too (the depth is linear there, the relative step is the same)", () => {
    for (const slot of [1, 2, 16, BODY_DEPTH_SLOTS]) {
      for (const w of [5, 100, 4000, 9000]) {
        const grid = reversedOrtho(w, SKETCH_GRID_DEPTH_SLOT);
        const face = reversedOrtho(w, slot);
        expect((grid - face) / grid).toBeGreaterThan(DEPTH_SLOT_STEP * 0.9);
      }
    }
  });

  it("holds with the 24-bit integer buffer (smaller depth = nearer), with at least four steps of the buffer", () => {
    const step = 2 ** -24;
    for (const slot of [1, 2, 16, BODY_DEPTH_SLOTS]) {
      for (const w of DISTANCES) {
        const grid = integerPerspective(w, SKETCH_GRID_DEPTH_SLOT);
        const face = integerPerspective(w, slot);
        expect(face - grid).toBeGreaterThanOrEqual(3.5 * step);
      }
    }
    expect(DEPTH_SLOT_STEP_INTEGER / 2).toBeGreaterThanOrEqual(4 * step);
  });

  it("is the same on every pixel: the depth of the plane does not depend on anything but the plane (no pattern while moving)", () => {
    // Two pixels of one plane at different depths, one slot each: the order never flips.
    for (let w = 5; w < 5000; w *= 1.37) {
      expect(reversedPerspective(w, 0)).toBeGreaterThan(reversedPerspective(w, 1));
    }
  });
});

describe("a body in front of the sketch plane still covers its grid", () => {
  it("a face in front by more than its slot's share hides the grid, for every slot", () => {
    for (const slot of [1, 8, BODY_DEPTH_SLOTS]) {
      for (const w of DISTANCES) {
        const share = gridHiddenGapShare(slot);
        const gridDepth = reversedPerspective(w, SKETCH_GRID_DEPTH_SLOT);
        // The face is nearer to the eye by twice that share of the distance.
        const face = reversedPerspective(w * (1 - 2 * share), slot);
        expect(face).toBeGreaterThan(gridDepth);
      }
    }
  });

  it("the margin is small: at most 0.013 mm at 100 mm for the last slot, the grid never reaches a visible distance", () => {
    expect(gridHiddenGapShare(BODY_DEPTH_SLOTS) * 100).toBeLessThan(0.013);
    expect(gridHiddenGapShare(1) * 100).toBeLessThan(0.0004);
    expect(gridHiddenGapShare(0)).toBe(0);
    expect(gridHiddenGapShare(-3)).toBe(0);
  });

  it("a face behind the plane is behind the grid, and the ground grid still hides behind a face lying in its plane", () => {
    for (const w of DISTANCES) {
      expect(reversedPerspective(w * 1.01, 1)).toBeLessThan(reversedPerspective(w, SKETCH_GRID_DEPTH_SLOT));
      // Ground grid (slot behind every body): a coplanar face in slot 1 is in front of it.
      expect(reversedPerspective(w, 1)).toBeGreaterThan(reversedPerspective(w, GRID_DEPTH_SLOT));
    }
  });
});
