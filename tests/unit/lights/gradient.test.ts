// The still colour gradient of a light group: the row the lights stand in, the colours along it, that it is worked out and never stored, and that the 3D view, a rendered
// picture and the glowing parts take the same colours.
import { describe, expect, it } from "vitest";
import { placesOfBodies } from "../../../app/src/assembly/placed-bodies.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { lightProblems } from "../../../app/src/document/lights.ts";
import type { Feature, HalfCubeDocument, LightGroupMember } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { colorAt, gradientColors, mixColors, rowOf, type RowPoint } from "../../../app/src/lights/gradient.ts";
import { lightList } from "../../../app/src/lights/light-list.ts";
import { gradientColours, worldLights, type PointWorldLight } from "../../../app/src/lights/world-lights.ts";
import { viewLookOf } from "../../../app/src/materials/appearance.ts";
import { linearColor } from "../../../app/src/render/light.ts";
import { mmQ } from "../../fixtures/engine/cases.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { docWith } from "../render/helpers.ts";
import { changed, lampBox, mapOf, xyz } from "./helpers.ts";

type P = [number, number, number];
const points = (list: P[], keys = list.map((_, i) => `z${i + 1}`)): RowPoint[] => list.map((at, i) => ({ key: keys[i]!, at }));
/** The keys from the start of the row to its end. */
const rowKeys = (list: RowPoint[]): string[] => rowOf(list).order.map((i) => list[i]!.key);
/** Another order of the same list: backwards, every second one first. */
const shuffled = <T>(list: T[]): T[] => [...list].reverse().sort((a, b) => (list.indexOf(a) % 2) - (list.indexOf(b) % 2));

describe("the row", () => {
  const line = points(Array.from({ length: 12 }, (_, i): P => [i * 10, 0, 0]));

  it("runs along a line from its left end, whatever the order of the list", () => {
    expect(rowKeys(line)).toEqual(line.map((p) => p.key));
    expect(rowKeys(shuffled(line))).toEqual(line.map((p) => p.key));
    expect(rowOf(line).closed).toBe(false);
  });

  it("goes round a corner and a U from one end to the other", () => {
    const corner = points([[0, 0, 0], [10, 0, 0], [20, 0, 0], [30, 0, 0], [30, 10, 0], [30, 20, 0], [30, 30, 0]]);
    expect(rowKeys(shuffled(corner))).toEqual(corner.map((p) => p.key));
    const u = points([[0, 40, 0], [0, 30, 0], [0, 20, 0], [0, 10, 0], [0, 0, 0], [10, 0, 0], [20, 0, 0], [30, 0, 0], [40, 0, 0], [40, 10, 0], [40, 20, 0], [40, 30, 0]]);
    // One of its two tips, not the corner that happens to be farthest from them.
    const found = rowKeys(shuffled(u));
    expect([found, [...found].reverse()]).toContainEqual(u.map((p) => p.key));
  });

  it("takes two rows one after the other, the second on the way back", () => {
    const two = points([...Array.from({ length: 6 }, (_, i): P => [i * 10, 0, 0]), ...Array.from({ length: 6 }, (_, i): P => [i * 10, 35, 0])]);
    expect(rowKeys(shuffled(two))).toEqual(["z1", "z2", "z3", "z4", "z5", "z6", "z12", "z11", "z10", "z9", "z8", "z7"]);
    expect(rowOf(two).closed).toBe(false);
  });

  it("starts a closed ring at its first place and runs round", () => {
    const ring = points(Array.from({ length: 12 }, (_, i): P => [-Math.cos((i * Math.PI) / 6) * 100, -Math.sin((i * Math.PI) / 6) * 100, 0]));
    const found = rowOf(shuffled(ring));
    expect(found.closed).toBe(true);
    expect(rowKeys(shuffled(ring))).toEqual(ring.map((p) => p.key));
  });

  it("decides between lights at one place by their ids, b2 before b10", () => {
    const same = points([[0, 0, 0], [0, 0, 0], [0, 0, 0]], ["b10", "b2", "b9"]);
    expect(rowKeys(same)).toEqual(["b2", "b9", "b10"]);
    expect(rowKeys([...same].reverse())).toEqual(["b2", "b9", "b10"]);
  });

  it("is the longest side for more lights than are walked through", () => {
    const many = points(Array.from({ length: 3001 }, (_, i): P => [(i * 7) % 3001, i % 2, 0]));
    const found = rowOf(many);
    expect(found.order.map((i) => many[i]!.at[0])).toEqual(Array.from({ length: 3001 }, (_, i) => i));
  });

  it("takes none, one and two", () => {
    expect(rowOf([])).toEqual({ order: [], closed: false });
    expect(rowOf(points([[5, 5, 5]]))).toEqual({ order: [0], closed: false });
    expect(rowOf(points([[10, 0, 0], [0, 0, 0]])).order).toEqual([1, 0]);
  });
});

describe("the colours", () => {
  it("mix in linear light: the middle between blue and yellow is bright, not a muddy grey", () => {
    const middle = linearColor(mixColors("#0000ff", "#ffff00", 0.5));
    for (const part of [middle.r, middle.g, middle.b]) expect(part).toBeCloseTo(0.5, 2);
    expect(mixColors("#000000", "#ffffff", 0.5)).toBe("#bcbcbc");
  });

  it("run from the first to the last, evenly between, and the other way round when reversed", () => {
    const colors = ["#ff0000", "#00ff00", "#0000ff"];
    expect(gradientColors({ colors }, 5, false)).toEqual(["#ff0000", colorAt(colors, 0.25), "#00ff00", colorAt(colors, 0.75), "#0000ff"]);
    expect(gradientColors({ colors, reversed: true }, 5, false)).toEqual(gradientColors({ colors }, 5, false).reverse());
    expect(gradientColors({ colors: ["#ff0000", "#0000ff"] }, 2, false)).toEqual(["#ff0000", "#0000ff"]);
    expect(gradientColors({ colors }, 1, false)).toEqual(["#ff0000"]);
  });

  it("go back into the first round a ring, which keeps its start when reversed", () => {
    const colors = ["#ff0000", "#0000ff"];
    const round = gradientColors({ colors }, 8, true);
    expect([round[0], round[4]]).toEqual(["#ff0000", "#0000ff"]);
    expect(round[7]).toBe(round[1]);
    expect(gradientColors({ colors: ["#ff0000", "#00ff00", "#0000ff"], reversed: true }, 6, true)).toEqual([0, 5, 4, 3, 2, 1].map((i) => gradientColors({ colors: ["#ff0000", "#00ff00", "#0000ff"] }, 6, true)[i]));
  });
});

// Five boxes in a row along x, listed in another order.
const xs = [200, 0, 400, 100, 300];
const boxes = xs.map((x, i) => lampBox(`b${i + 1}`, [x, 0, 0], [40, 20, 10], `f${i + 1}`));
const bodies = mapOf(...boxes);
const plain = docWith(boxes.map((b, i) => ({ id: b.id, createdBy: `f${i + 1}` })));
const WARM = "#ffa200", COOL = "#2f7bff";

function withBulbs(doc = plain): { doc: HalfCubeDocument; lamps: string[]; group: string } {
  let next = doc;
  const lamps: string[] = [];
  boxes.forEach((b, i) => {
    const made = changed(next, bodies, { command: "lamp.create", params: { kind: "bulb", color: "#ffffff", strength: 10 + i, seat: { body: b.id, face: `f${i + 1}:side0`, point: xyz(xs[i]! + 20, 10, 10) } } });
    next = made.doc;
    lamps.push(made.id!);
  });
  const made = changed(next, bodies, { command: "lightGroup.create", params: { members: lamps.map((lamp) => ({ kind: "lamp", lamp })) } });
  return { doc: made.doc, lamps, group: made.id! };
}
const graded = (doc: HalfCubeDocument, group: string, gradient: { colors: string[]; reversed?: boolean } | null = { colors: [WARM, COOL] }) => changed(doc, bodies, { command: "lightGroup.setGradient", params: { group, ...(gradient ? { gradient } : {}) } }).doc;
const lightsOf = (doc: HalfCubeDocument) => worldLights({ doc, bodies, places: placesOfBodies(doc, [...bodies.keys()]), radius: 100 }) as PointWorldLight[];
/** The colour of every light from left to right, as "r g b" of its share of the strongest part. */
const shining = (doc: HalfCubeDocument): string[] => [...lightsOf(doc)].sort((a, b) => a.position[0] - b.position[0]).map((l) => l.intensity.map((v) => (v / Math.max(...l.intensity)).toFixed(3)).join(" "));
const expected = (colors: string[]): string[] => colors.map((c) => linearColor(c)).map(({ r, g, b }) => [r, g, b].map((v) => (v / Math.max(r, g, b)).toFixed(3)).join(" "));
const five = gradientColors({ colors: [WARM, COOL] }, 5, false);

describe("a group with a gradient", () => {
  it("colours its lamps along the row, stores nothing on them, and gives their own colours back without it", () => {
    const { doc, group } = withBulbs();
    const on = graded(doc, group);
    expect(on.lamps).toBe(doc.lamps);
    expect(on.lightGroups![0]!.gradient).toEqual({ colors: [WARM, COOL] });
    expect(shining(on)).toEqual(expected(five));
    expect(shining(graded(on, group, { colors: [WARM, COOL], reversed: true }))).toEqual(expected([...five].reverse()));
    const off = graded(on, group, null);
    expect(off.lightGroups![0]).not.toHaveProperty("gradient");
    expect(shining(off)).toEqual(expected(Array.from({ length: 5 }, () => "#ffffff")));
  });

  it("keeps brightness, the switches and the brightness of the group as they were", () => {
    const { doc, group } = withBulbs();
    const on = graded(doc, group);
    const strength = (d: HalfCubeDocument) => lightsOf(d).map((l) => Math.max(...l.intensity));
    expect(strength(on)).toHaveLength(5);
    const dim = changed(on, bodies, { command: "lightGroup.set", params: { group, brightness: 0.5 } }).doc;
    expect(dim.lightGroups![0]!.gradient).toEqual({ colors: [WARM, COOL] });
    strength(dim).forEach((v, i) => expect(v).toBeCloseTo(strength(on)[i]! / 2, 9));
    expect(lightsOf(changed(dim, bodies, { command: "lightGroup.set", params: { group, on: false } }).doc)).toEqual([]);
  });

  it("changes no colour when a light is switched off or its part is hidden: it keeps its step", () => {
    const { doc, group, lamps } = withBulbs();
    const on = graded(doc, group);
    const without = changed(on, bodies, { command: "lamp.set", params: { lamps: [lamps[0]!], on: false } }).doc;
    expect(shining(without)).toEqual(expected(five.filter((_, i) => i !== 2)));
    const hidden = { ...on, components: on.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => (b.id === "b1" ? { ...b, visible: false } : b)) })) };
    expect(shining(hidden)).toEqual(expected(five.filter((_, i) => i !== 2)));
  });

  it("gives one light the first colour", () => {
    const { doc, lamps } = withBulbs();
    const single = changed(doc, bodies, { command: "lightGroup.create", params: { members: [{ kind: "lamp", lamp: lamps[0]! }] } });
    expect(gradientColours(graded(single.doc, single.id!), bodies).lights.get(`lamp:${lamps[0]}`)).toBe(WARM);
  });

  it("colours parts and faces that glow in one row with the lamps, for the view and the picture alike", () => {
    const glowing = changed(plain, bodies, { command: "light.set", params: { members: [] } }).doc;
    const appearance = { id: "y1", name: "Glow", baseColor: "#b8bec6", metalness: 0, roughness: 0.5, source: "custom" as const, glow: { color: "#ffffff", strength: 20 } };
    const doc = withCurrentFormat({ ...glowing, appearances: [appearance], components: glowing.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => (b.id === "b2" || b.id === "b4" ? { ...b, appearance: "y1" } : b.id === "b3" ? { ...b, faceAppearances: [{ face: "f3:side0", appearance: "y1" }] } : b)) })) });
    const lamp = changed(doc, bodies, { command: "lamp.create", params: { kind: "bulb", seat: { body: "b1", face: "f1:side0", point: xyz(220, 10, 10) } } });
    const members: LightGroupMember[] = [{ kind: "body", body: "b2" }, { kind: "body", body: "b4" }, { kind: "lamp", lamp: lamp.id! }, { kind: "face", body: "b3", face: "f3:side0" }];
    const group = changed(lamp.doc, bodies, { command: "lightGroup.create", params: { members } });
    const on = graded(group.doc, group.id!);
    const four = gradientColors({ colors: [WARM, COOL] }, 4, false), found = gradientColours(on, bodies).lights;
    // b2 at 0, b4 at 100, the lamp on b1 at 200, the face of b3 at 400.
    expect([found.get("body:b2"), found.get("body:b4"), found.get(`lamp:${lamp.id}`), found.get("face:b3:f3:side0")]).toEqual(four);
    const look = (id: string) => viewLookOf(on, on.components[0]!.bodies.find((b) => b.id === id)!, bodies.get(id)!.faces.map((f) => f.name), found);
    expect(look("b2").body!.glow).toEqual({ color: four[0], strength: 20 });
    expect([...look("b3").faces.values()].map((l) => l.glow?.color)).toEqual([four[3]]);
    // Nothing of the appearance changed.
    expect(on.appearances).toBe(group.doc.appearances);
    expect(lightList(on, bodies).lights.map((l) => l.color)).not.toContain(four[1]);
  });

  it("gives every place of a part that is there several times its own step for lamps, and one step for the part that glows", () => {
    const doc = withCurrentFormat(occurrenceBase());
    const all = mapOf(lampBox("b1", [0, 0, 0], [10, 10, 10]), lampBox("b4", [50, 0, 0], [10, 10, 10], "f4"));
    const made = changed(doc, all, { command: "lamp.create", params: { kind: "bulb", seat: { body: "b1", face: "f1:side0", point: xyz(5, 5, 10) } } });
    const group = changed(made.doc, all, { command: "lightGroup.create", params: { members: [{ kind: "lamp", lamp: made.id! }] } });
    const on = changed(group.doc, all, { command: "lightGroup.setGradient", params: { group: group.id!, gradient: { colors: [WARM, COOL] } } }).doc;
    const places = gradientColours(on, all).lamps;
    // Three places (one of them hidden), three colours.
    expect(places.size).toBe(3);
    expect(new Set(places.values()).size).toBe(3);
    const shown = worldLights({ doc: on, bodies: all, places: placesOfBodies(on, [...all.keys()]), radius: 50 }) as PointWorldLight[];
    expect(new Set(shown.map((l) => l.intensity.join(" "))).size).toBe(shown.length);
  });

  it("gives every lamp a pattern repeats its own step, though the document has the one lamp", () => {
    const row: Feature = { id: "f2", name: "", component: "root", type: "pattern", source: "bodies", objects: ["b1"], operation: "newBody", body: "b2", layout: "rectangular", direction1: { kind: "originAxis", axis: "x" }, count1: { value: 3 }, distribution: "spacing", spacing1: mmQ(100) };
    const repeated: HalfCubeDocument = { ...docWith([{ id: "b1" }, { id: "b2", createdBy: "f2" }, { id: "b3", createdBy: "f2" }]), timeline: [row] };
    const all = mapOf(lampBox("b1", [0, 0, 0], [40, 20, 10]), lampBox("b2", [100, 0, 0], [40, 20, 10], "f1", "@f2.1"), lampBox("b3", [200, 0, 0], [40, 20, 10], "f1", "@f2.2"));
    const made = changed(repeated, all, { command: "lamp.create", params: { kind: "bulb", color: "#ffffff", strength: 10, seat: { body: "b1", face: "f1:side0", point: xyz(20, 10, 10) } } });
    const group = changed(made.doc, all, { command: "lightGroup.create", params: { members: [{ kind: "lamp", lamp: made.id! }] } });
    const on = changed(group.doc, all, { command: "lightGroup.setGradient", params: { group: group.id!, gradient: { colors: [WARM, COOL] } } }).doc;
    const shown = worldLights({ doc: on, bodies: all, places: placesOfBodies(on, [...all.keys()]), radius: 100 }) as PointWorldLight[];
    expect(on.lamps).toHaveLength(1);
    expect([...shown].sort((a, b) => a.position[0] - b.position[0]).map((l) => l.intensity.map((v) => (v / Math.max(...l.intensity)).toFixed(3)).join(" "))).toEqual(expected(gradientColors({ colors: [WARM, COOL] }, 3, false)));
  });

  it("is one undo step per change and part of the file only while it is on; a file with a wrong gradient is refused", () => {
    const { doc, group } = withBulbs();
    expect(graded(doc, group, null)).toBe(doc);
    const on = graded(doc, group);
    expect(graded(on, group)).toBe(on);
    expect(documentProblems(on)).toEqual([]);
    const crafted = (gradient: object) => ({ ...on, lightGroups: [{ ...on.lightGroups![0]!, gradient: gradient as never }] });
    expect(lightProblems(crafted({ colors: ["#ff0000"] }))).toEqual([expect.stringContaining("has from 2 to 6")]);
    expect(lightProblems(crafted({ colors: Array.from({ length: 7 }, () => "#ff0000") }))).toHaveLength(1);
    expect(lightProblems(crafted({ colors: ["#ff0000", "blue"] }))).toEqual([expect.stringContaining("colors[1]")]);
    expect(documentProblems(crafted({ colors: ["#ff0000", "#00ff00"], reversed: false }))).not.toEqual([]);
    expect(documentProblems(crafted({ colors: ["#ff0000", "#00ff00"], speed: 2 }))).not.toEqual([]);
    expect(documentProblems(crafted({}))).not.toEqual([]);
  });
});
