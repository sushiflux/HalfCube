// The pure parts of the view's appearance: the groups of a body's triangles by material slot (one material per different look, faces by run), the slots
// themselves, and the outline of a face's triangles for hovering and selecting.
import { describe, expect, it } from "vitest";
import { lookOf } from "../../../app/src/materials/appearance.ts";
import { triangleOutline } from "../../../app/src/viewport/highlight-lines.ts";
import { environmentStrength, faceGroups, groupsFor, lookSlots } from "../../../app/src/viewport/three-appearance.ts";

const red = { color: "#c0392b", metalness: 0, roughness: 0.6 };
const blue = { color: "#2255aa", metalness: 0, roughness: 0.5 };

describe("faceGroups", () => {
  it("is one group for a body whose faces all use slot 0", () => {
    expect(faceGroups([0, 0, 1, 1, 2], () => 0)).toEqual([{ start: 0, count: 15, slot: 0 }]);
  });
  it("splits at every change of slot and covers each triangle once, in order", () => {
    const groups = faceGroups([0, 0, 1, 1, 1, 2], (face) => (face === 1 ? 1 : 0));
    expect(groups).toEqual([
      { start: 0, count: 6, slot: 0 },
      { start: 6, count: 9, slot: 1 },
      { start: 15, count: 3, slot: 0 },
    ]);
    expect(groups.reduce((n, g) => n + g.count, 0)).toBe(18);
  });
  it("has no groups for no triangle", () => {
    expect(faceGroups([], () => 0)).toEqual([]);
  });
});

describe("lookSlots", () => {
  it("shares one slot between faces with equal looks and puts different ones in different slots", () => {
    const slots = lookSlots({ body: null, faces: new Map([[0, red], [3, blue], [5, red]]) });
    expect(slots.extras).toEqual([red, blue]);
    expect(slots.slotOfFace.get(0)).toBe(1);
    expect(slots.slotOfFace.get(5)).toBe(1);
    expect(slots.slotOfFace.get(3)).toBe(2);
  });
  it("leaves a face with the body's own look on slot 0", () => {
    const slots = lookSlots({ body: red, faces: new Map([[2, { ...red }]]) });
    expect(slots.extras).toEqual([]);
    expect(slots.slotOfFace.size).toBe(0);
  });
  it("needs no groups while no face has a look of its own", () => {
    expect(groupsFor([0, 1], lookSlots({ body: red, faces: new Map() }))).toBeUndefined();
    expect(groupsFor([0, 1, 1], lookSlots({ body: red, faces: new Map([[1, blue]]) }))).toEqual([
      { start: 0, count: 3, slot: 0 },
      { start: 3, count: 6, slot: 1 },
    ]);
  });
  it("accepts the values the document gives", () => {
    expect(lookOf({ baseColor: "#C0392B", metalness: 0, roughness: 0.6 }).color).toBe("#c0392b");
  });
});

describe("environmentStrength", () => {
  it("keeps the theme's strength for a surface that is not metallic and the full strength for a metal", () => {
    expect(environmentStrength(0, 0.3)).toBeCloseTo(0.3);
    expect(environmentStrength(1, 0.3)).toBeCloseTo(1);
    expect(environmentStrength(0.5, 0.3)).toBeGreaterThan(0.3);
    expect(environmentStrength(2, 0.3)).toBeCloseTo(1);
  });
});

describe("triangleOutline", () => {
  // Two triangles of a square (a face), with their own corners as the engine writes them.
  const positions = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0];
  const indices = [0, 1, 2, 3, 4, 5];
  it("draws the four sides of a square and not the diagonal between its two triangles", () => {
    const lines = triangleOutline(positions, indices, [0, 1]);
    expect(lines.length / 6).toBe(4);
  });
  it("draws the three sides of a single triangle", () => {
    expect(triangleOutline(positions, indices, [0]).length / 6).toBe(3);
  });
  it("is empty for no triangle", () => {
    expect(triangleOutline(positions, indices, []).length).toBe(0);
  });
});
