import { describe, expect, it } from "vitest";
import {
  ALL_SELECT_FILTERS, combineMode, combineSelection, countFilters, countSelection, filtersRestrict, cycleIndex, filteredRef, filtersEqual, hitSignature,
  orderHits, surfaceRef, toggleFilter, wantsSurfaces, type HitEntry, type SelectFilter,
} from "../../../app/src/viewport/select-model.ts";
import { refKey, type EntityRef } from "../../../app/src/viewport/types.ts";

const none: SelectFilter = { component: false, body: false, face: false, edge: false, vertex: false, sketch: false };
const on = (...keys: (keyof SelectFilter)[]): SelectFilter => ({ ...none, ...Object.fromEntries(keys.map((k) => [k, true])) });

describe("the filters", () => {
  it("count what is switched on and toggle one kind without touching the others", () => {
    expect(countFilters(ALL_SELECT_FILTERS)).toBe(6);
    const f = toggleFilter(ALL_SELECT_FILTERS, "edge");
    expect(f.edge).toBe(false);
    expect(countFilters(f)).toBe(5);
    expect(filtersEqual(toggleFilter(f, "edge"), ALL_SELECT_FILTERS)).toBe(true);
  });

  it("count as restricted as soon as one filter is off, not only when two are", () => {
    expect(filtersRestrict(ALL_SELECT_FILTERS)).toBe(false);
    expect(filtersRestrict(toggleFilter(ALL_SELECT_FILTERS, "edge"))).toBe(true);
    expect(filtersRestrict(toggleFilter(toggleFilter(ALL_SELECT_FILTERS, "edge"), "body"))).toBe(true);
    expect(filtersRestrict(none)).toBe(true);
  });

  it("surfaces are wanted when any of face, body or component is on", () => {
    expect(wantsSurfaces(none)).toBe(false);
    expect(wantsSurfaces(on("edge", "vertex", "sketch"))).toBe(false);
    for (const k of ["face", "body", "component"] as const) expect(wantsSurfaces(on(k))).toBe(true);
  });

  it("a hit on a face is the most specific enabled kind: face, then body, then component", () => {
    expect(surfaceRef(ALL_SELECT_FILTERS, "b1", 3, "c1")).toEqual({ kind: "face", bodyId: "b1", faceId: 3 });
    expect(surfaceRef(on("body", "component"), "b1", 3, "c1")).toEqual({ kind: "body", bodyId: "b1" });
    expect(surfaceRef(on("component"), "b1", 3, "c1")).toEqual({ kind: "component", componentId: "c1" });
    expect(surfaceRef(on("component"), "b1", 3, null)).toBeNull();
    expect(surfaceRef(on("edge"), "b1", 3, "c1")).toBeNull();
  });

  it("filteredRef turns faces by the filters and drops lines whose kind is off, other kinds stay", () => {
    const owner = (id: string) => (id === "b1" ? "c1" : null);
    expect(filteredRef(on("body"), { kind: "face", bodyId: "b1", faceId: 0 }, owner)).toEqual({ kind: "body", bodyId: "b1" });
    expect(filteredRef(on("body"), { kind: "edge", bodyId: "b1", edgeId: 0 }, owner)).toBeNull();
    expect(filteredRef(on("edge"), { kind: "edge", bodyId: "b1", edgeId: 4 }, owner)).toEqual({ kind: "edge", bodyId: "b1", edgeId: 4 });
    expect(filteredRef(none, { kind: "sketch", sketchId: "s", entityId: 1 }, owner)).toBeNull();
    expect(filteredRef(none, { kind: "plane", plane: "xy" }, owner)).toEqual({ kind: "plane", plane: "xy" });
  });
});

describe("combining a pick or a region with the selection", () => {
  const a: EntityRef = { kind: "face", bodyId: "b", faceId: 1 };
  const b: EntityRef = { kind: "face", bodyId: "b", faceId: 2 };
  const c: EntityRef = { kind: "edge", bodyId: "b", edgeId: 7 };

  it("Shift adds, Ctrl removes, nothing replaces; Ctrl wins over Shift", () => {
    expect(combineMode({ shift: false, ctrl: false })).toBe("replace");
    expect(combineMode({ shift: true, ctrl: false })).toBe("add");
    expect(combineMode({ shift: false, ctrl: true })).toBe("remove");
    expect(combineMode({ shift: true, ctrl: true })).toBe("remove");
  });

  it("replace takes only the hits, without duplicates", () => {
    expect(combineSelection([a], [b, c, b], "replace").map(refKey)).toEqual([refKey(b), refKey(c)]);
    expect(combineSelection([a], [], "replace")).toEqual([]);
  });

  it("add keeps the old order and appends what is new", () => {
    expect(combineSelection([a, b], [b, c], "add").map(refKey)).toEqual([refKey(a), refKey(b), refKey(c)]);
  });

  it("remove takes the hits away and ignores the ones that were not selected", () => {
    expect(combineSelection([a, b, c], [b, { kind: "face", bodyId: "x", faceId: 9 }], "remove").map(refKey)).toEqual([refKey(a), refKey(c)]);
  });
});

describe("the hits under the pointer", () => {
  const hit = (ref: EntityRef, depth: number, distancePx = 0): HitEntry => ({ ref, point: [0, 0, depth], depth, distancePx, hidden: false });
  const face = (id: number): EntityRef => ({ kind: "face", bodyId: "b", faceId: id });
  const edge = (id: number): EntityRef => ({ kind: "edge", bodyId: "b", edgeId: id });

  it("are ordered by the distance from the camera, nearest first", () => {
    const out = orderHits([hit(face(3), 90), hit(face(1), 10), hit(face(2), 40)], 0.1);
    expect(out.map((h) => refKey(h.ref))).toEqual([refKey(face(1)), refKey(face(2)), refKey(face(3))]);
  });

  it("put a line that lies on a surface before that surface", () => {
    const out = orderHits([hit(face(1), 10.05), hit(edge(0), 10.08, 2)], 0.2);
    expect(out[0]!.ref.kind).toBe("edge");
  });

  it("keep only the nearest hit of the same thing", () => {
    const out = orderHits([hit({ kind: "body", bodyId: "b" }, 50), hit({ kind: "body", bodyId: "b" }, 12)], 0.1);
    expect(out).toHaveLength(1);
    expect(out[0]!.depth).toBe(12);
  });

  it("do not depend on any transparency value: the same depths give the same order", () => {
    const entries = [hit(face(2), 30), hit(face(1), 5)];
    expect(orderHits(entries, 0.1).map((h) => h.depth)).toEqual([5, 30]);
    expect(hitSignature(orderHits(entries, 0.1))).toBe(`${refKey(face(1))}|${refKey(face(2))}`);
  });

  it("cycle round at both ends", () => {
    expect(cycleIndex(0, 3, 1)).toBe(1);
    expect(cycleIndex(2, 3, 1)).toBe(0);
    expect(cycleIndex(0, 3, -1)).toBe(2);
    expect(cycleIndex(1, 1, 5)).toBe(0);
    expect(cycleIndex(4, 0, 1)).toBe(0);
  });
});

describe("counting a selection", () => {
  it("counts each kind and the rest", () => {
    const c = countSelection([
      { kind: "component", componentId: "c" }, { kind: "body", bodyId: "b" }, { kind: "face", bodyId: "b", faceId: 1 },
      { kind: "face", bodyId: "b", faceId: 2 }, { kind: "edge", bodyId: "b", edgeId: 1 }, { kind: "sketch", sketchId: "s", entityId: 1 }, { kind: "plane", plane: "xy" },
    ]);
    expect(c).toEqual({ component: 1, body: 1, face: 2, edge: 1, vertex: 0, sketch: 1, other: 1, total: 7 });
  });
});
