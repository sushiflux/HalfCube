// Lamps as lights in the world: at every place of their part, where the parts stand, are drawn or turn, each as bright as a glowing part of the same strength.
import { describe, expect, it } from "vitest";
import { placesOfBodies } from "../../../app/src/assembly/placed-bodies.ts";
import { composePlacements } from "../../../app/src/assembly/placement.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { worldLights, type AreaWorldLight, type PointWorldLight } from "../../../app/src/lights/world-lights.ts";
import { GLOW_AREA_SHARE } from "../../../app/src/render/glow-light.ts";
import { add, cross, dot, length } from "../../../app/src/viewport/math.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { docWith } from "../render/helpers.ts";
import { at, changed, lampBox, lampOf, mapOf, QUARTER, xyz } from "./helpers.ts";

const bodies = mapOf(lampBox("b1", [0, 0, 0], [40, 20, 10]), lampBox("b2", [100, 0, 0], [10, 10, 10], "f2"));
const plain = docWith([{ id: "b1" }, { id: "b2" }]);
const seat = { body: "b1", face: "f1:side0", point: xyz(20, 10, 10) };
const R = 50;
const lights = (doc: HalfCubeDocument, over = {}) => worldLights({ doc, bodies, places: placesOfBodies(doc, [...bodies.keys()]), radius: R, ...over });
const close = (a: readonly number[], b: readonly number[], digits = 6) => b.forEach((v, i) => expect(a[i]).toBeCloseTo(v, digits));

describe("one lamp", () => {
  it("nothing without lamps, and nothing of a lamp that is off, at strength 0, in a group that is off, or without its face", () => {
    expect(lights(plain)).toEqual([]);
    const made = changed(plain, bodies, { command: "lamp.create", params: { kind: "bulb", seat } });
    expect(lights(made.doc)).toHaveLength(1);
    expect(lights(changed(made.doc, bodies, { command: "lamp.set", params: { lamps: [made.id!], on: false } }).doc)).toEqual([]);
    expect(lights(changed(made.doc, bodies, { command: "lamp.set", params: { lamps: [made.id!], strength: 0 } }).doc)).toEqual([]);
    const group = changed(made.doc, bodies, { command: "lightGroup.create", params: { members: [{ kind: "lamp", lamp: made.id! }] } });
    expect(lights(changed(group.doc, bodies, { command: "lightGroup.set", params: { group: group.id!, on: false } }).doc)).toEqual([]);
    expect(lights(made.doc, { bodies: mapOf(lampBox("b1", [0, 0, 0], [1, 1, 1], "f9")) })).toEqual([]);
    expect(lights(made.doc, { places: [] })).toEqual([]);
  });

  it("a bulb and a spotlight stand just off the face and give off as much as a small glowing part", () => {
    const bulb = lights(changed(plain, bodies, { command: "lamp.create", params: { kind: "bulb", seat, size: 4, color: "#ffffff", strength: 50, lift: 3 } }).doc)[0] as PointWorldLight;
    close(bulb.position, [20, 10, 10 + 3 + 2 + 0.002 * R]);
    expect(bulb).toMatchObject({ kind: "bulb", radius: 2, direction: [0, 0, 1] });
    close(bulb.intensity, [1, 1, 1].map(() => (50 * GLOW_AREA_SHARE * R * R) / 4));
    const spot = lights(changed(plain, bodies, { command: "lamp.create", params: { kind: "spot", seat, cone: 60, color: "#ffffff", strength: 50 } }).doc)[0] as PointWorldLight;
    expect(spot.cone).toBeCloseTo(Math.PI / 3, 9);
    expect(spot.intensity).toEqual(bulb.intensity);
  });

  it("the brightness grows with the model, so a scene of any size looks the same", () => {
    const doc = changed(plain, bodies, { command: "lamp.create", params: { kind: "bulb", seat, size: 1 } }).doc;
    const [small, large] = [R, 1000 * R].map((radius) => (lights(doc, { radius })[0] as PointWorldLight).intensity[0] / radius ** 2);
    expect(small).toBeCloseTo(large!, 9);
  });

  it("a spotlight shines at its target, a panel too, square and with its width level", () => {
    const target = { body: "b2", point: xyz(105, 5, 10) };
    const spot = lights(changed(plain, bodies, { command: "lamp.create", params: { kind: "spot", seat, target } }).doc)[0]!;
    expect(spot.direction[0]).toBeGreaterThan(0.99);
    const panel = lights(changed(plain, bodies, { command: "lamp.create", params: { kind: "panel", seat, target, width: 20, height: 10 } }).doc)[0] as AreaWorldLight;
    expect(dot(panel.right, panel.direction)).toBeCloseTo(0, 9);
    expect(panel.right[2]).toBeCloseTo(0, 9);
    // Tilted, no corner of it is in the body.
    const up = cross(panel.direction, panel.right);
    for (const [w, h] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) expect(add(panel.position, add(panel.right.map((v) => v * w * 10) as never, up.map((v) => v * h * 5) as never))[2]).toBeGreaterThan(10);
  });

  it("a strip shares its light over its length", () => {
    const strip = lights(changed(plain, bodies, { command: "lamp.create", params: { kind: "strip", seat: { body: "b1", edge: "f1:edge" }, color: "#ffffff", strength: 50 } }).doc)[0] as AreaWorldLight;
    expect(strip.width).toBeCloseTo(40, 9);
    expect(strip.radiance[0] * strip.width * strip.height).toBeCloseTo(50 * GLOW_AREA_SHARE * R * R, 6);
  });
});

describe("in an assembly", () => {
  // h1 (b1) stands at i1, and twice in h3 (i3, i4 hidden) at i2.
  const doc = withCurrentFormat(occurrenceBase());
  const all = mapOf(lampBox("b1", [0, 0, 0], [10, 10, 10]), lampBox("b4", [50, 0, 0], [10, 10, 10], "f4"));
  const on = { body: "b1", face: "f1:side0", point: xyz(5, 5, 10) };
  const shown = (d: HalfCubeDocument, hidden = false) => placesOfBodies(d, [...all.keys()], { hidden });
  const lit = (d: HalfCubeDocument, over = {}) => worldLights({ doc: d, bodies: all, places: shown(d), radius: R, ...over });

  it("a lamp is at every shown place of its part, moved and turned as that is", () => {
    const made = changed(doc, all, { command: "lamp.create", params: { kind: "spot", seat: on } });
    expect(lampOf(made)).toMatchObject({ in: "h1", seat: { path: [] } });
    const found = lit(made.doc);
    expect(found).toHaveLength(2);
    close(found[0]!.position.slice(0, 2), [5, 5]);
    // i2: a quarter turn, then 10 along x.
    close(found[1]!.position.slice(0, 2), [5, 5]);
    expect(found[1]!.position[2]).toBeCloseTo(found[0]!.position[2] - 5, 9);
    expect(lit(made.doc, { places: shown(made.doc, true) })).toHaveLength(3);
  });

  it("only here: it is at the one place it was put", () => {
    const made = changed(doc, all, { command: "lamp.create", params: { kind: "spot", seat: { ...on, at: "i3/i2" }, onlyHere: true } });
    expect(lampOf(made)).toMatchObject({ in: "root", seat: { path: ["i3", "i2"] } });
    expect(lit(made.doc)).toHaveLength(1);
    expect(lit(made.doc, { places: shown(made.doc, true) })).toHaveLength(1);
  });

  it("each end follows its own part", () => {
    const made = changed(doc, all, { command: "lamp.create", params: { kind: "spot", seat: { ...on, at: "i1" }, target: { body: "b4", point: xyz(55, 5, 10) } } });
    expect(lampOf(made)).toMatchObject({ in: "root", seat: { path: ["i1"] }, target: { body: "b4", path: [] } });
    const places = shown(made.doc).map((p) => (p.body === "b4" ? { ...p, at: at([-50, 200, 0]) } : p));
    const [before] = lit(made.doc), [after] = lit(made.doc, { places });
    expect(before!.direction[0]).toBeGreaterThan(0.99);
    expect(after!.direction[1]).toBeGreaterThan(0.99);
  });

  it("turns with a turntable, also with a target in free space", () => {
    const made = changed(doc, all, { command: "lamp.create", params: { kind: "spot", seat: { ...on, at: "i3/i2" }, target: { point: xyz(100, 5, 10) }, onlyHere: true } });
    const whole = at([0, 0, 0], QUARTER), places = shown(made.doc).map((p) => ({ ...p, at: p.at ? composePlacements(whole, p.at) : whole }));
    const [before] = lit(made.doc), [after] = lit(made.doc, { places, whole });
    const quarter = ([x, y, z]: readonly number[]) => [-y!, x!, z!];
    close(after!.position, quarter(before!.position));
    close(after!.direction, quarter(before!.direction));
    expect(length(after!.direction)).toBeCloseTo(1, 9);
  });
});
