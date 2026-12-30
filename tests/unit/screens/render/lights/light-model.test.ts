// The list of lights without its drawing: the rows, long lists in portions, what the chosen rows are, the state behind the list and the lines on the model.
import { describe, expect, it, vi } from "vitest";
import type { LightEntry, LightGroupEntry, LightList, LampSign, PointWorldLight } from "../../../../../app/src/lights/index.ts";
import { LightDesk } from "../../../../../app/src/screens/main/render/lights/light-desk.ts";
import { chosenLights, groupKey, groupScale, lightRows, partWay, rangeOf, removedByKey, ROWS_AT_ONCE, sharedColour, withoutDraft } from "../../../../../app/src/screens/main/render/lights/light-model.ts";
import { bodyLines, coneLines, facingFrame, ringPoint, signPoint } from "../../../../../app/src/screens/main/render/lights/sign-geometry.ts";
import { lampRowId, lampRows, LAMPS_ROW_ID } from "../../../../../app/src/screens/main/tree-model.ts";
import { distance, dot, length, type Vec3 } from "../../../../../app/src/viewport/math.ts";

const light = (n: number, over: Partial<LightEntry> = {}): LightEntry =>
  ({ key: `lamp:z${n}`, member: { kind: "lamp", lamp: `z${n}` }, kind: "bulb", name: `Bulb ${n}`, color: "#ffb46b", strength: 50, on: true, shines: true, group: null, linked: false, missing: null, ...over }) as LightEntry;
const group = (id: string, lights: readonly LightEntry[], over: Partial<LightGroupEntry> = {}): LightGroupEntry =>
  ({ id, name: id, on: true, brightness: 1, linked: false, members: lights.map((l) => l.member), lights: lights.map((l) => l.key), ...over });
const list = (lights: LightEntry[], groups: LightGroupEntry[] = []): LightList => ({ lights, groups });
const keys = (l: LightList, open: string[] = [], whole: string[] = []) => lightRows(l, new Set(open), new Set(whole)).map((r) => r.key);

describe("the rows", () => {
  const a = light(1, { group: "z9" }), b = light(2, { group: "z9" }), c = light(3);
  it("groups first and folded, then what is in none", () => {
    const l = list([a, b, c], [group("z9", [a, b])]);
    expect(keys(l)).toEqual([groupKey("z9"), c.key]);
    expect(keys(l, ["z9"])).toEqual([groupKey("z9"), a.key, b.key, c.key]);
  });
  it("300 lights are 60 rows and one that brings the rest, in a group as well; one row more is no reason for it", () => {
    const many = Array.from({ length: 300 }, (_, i) => light(i, { group: "z900" })), l = list(many, [group("z900", many)]);
    expect(keys(l)).toHaveLength(1);
    const rows = lightRows(l, new Set(["z900"]));
    expect(rows).toHaveLength(ROWS_AT_ONCE + 2);
    expect(rows.at(-1)).toEqual({ key: "more:z900", kind: "more", rest: 300 - ROWS_AT_ONCE, inGroup: true });
    expect(keys(l, ["z900"], ["z900"])).toHaveLength(301);
    expect(keys(list(many.slice(0, ROWS_AT_ONCE + 1).map((x) => ({ ...x, group: null }))))).toHaveLength(ROWS_AT_ONCE + 1);
  });
  it("a lamp that is only being put down is no row", () => {
    const l = list([a, c], [group("z9", [a])]);
    expect(withoutDraft(l, { lamps: [{ id: "z1" }, { id: "z3" }] as never })).toBe(l);
    const without = withoutDraft(l, { lamps: [{ id: "z3" }] as never });
    expect([without.lights.map((x) => x.key), without.groups[0]!.lights]).toEqual([[c.key], []]);
  });
});

describe("the chosen rows", () => {
  it("tell what can be grouped, what can leave its group and which lamps can be taken away", () => {
    const own = light(1, { group: "z9" }), part = light(2, { key: "body:b1", member: { kind: "body", body: "b1" }, kind: "body", group: "z8" }), file = light(3, { linked: true, group: "z8" });
    const l = list([own, part, file], [group("z9", [own]), group("z8", [part, file], { linked: true, members: [{ kind: "body", body: "b1" }] })]);
    const chosen = chosenLights(l, new Set([own.key, part.key, file.key, groupKey("z9")]));
    expect(chosen.members).toHaveLength(3);
    expect(chosen.leaving).toEqual([own.member]);
    expect(chosen.lamps).toEqual(["z1"]);
    expect(chosen.groups.map((g) => g.id)).toEqual(["z9"]);
  });
  it("the Delete key means the chosen lamps on one of their rows, and on any other row that row alone", () => {
    const a = light(1), b = light(2), c = light(3), file = light(4, { linked: true }), part = light(5, { key: "body:b1", member: { kind: "body", body: "b1" }, kind: "body" });
    const l = list([a, b, c, file, part], [group("z9", []), group("z8", [], { linked: true })]), chosen = new Set([a.key, b.key]);
    expect(removedByKey(l, chosen, a.key)).toEqual({ lamps: ["z1", "z2"], name: "" });
    expect(removedByKey(l, chosen, c.key)).toEqual({ lamps: ["z3"], name: "Bulb 3" });
    expect(removedByKey(l, new Set(), c.key)).toEqual({ lamps: ["z3"], name: "Bulb 3" });
    expect(removedByKey(l, chosen, groupKey("z9"))).toEqual({ group: "z9" });
    expect([file.key, part.key, groupKey("z8")].map((key) => removedByKey(l, chosen, key))).toEqual([null, null, null]);
  });
  it("a range goes both ways, and one from nowhere is the row alone", () => {
    expect([rangeOf(["a", "b", "c"], "c", "b"), rangeOf(["a", "b"], "x", "b"), rangeOf(["a"], "a", "x")]).toEqual([["b", "c"], ["b"], []]);
  });
  it("one colour is shown as it is, several are mixed", () => {
    expect(sharedColour([light(1), light(2)])).toEqual({ color: "#ffb46b", tone: "white" });
    expect(sharedColour([light(1, { color: "#ff0000" }), light(2, { color: "#0000ff" })])).toEqual({ color: undefined, tone: "coloured" });
    expect(sharedColour([light(1), light(2, { color: "#0000ff" })]).tone).toBe("mixed");
  });
  it("the brightness of a group steps by keys and goes through 100 %", () => {
    expect([groupScale.key("ArrowRight", 0.9), groupScale.key("ArrowLeft", 1.25), groupScale.key("Home", 1), groupScale.at(1)]).toEqual([1, 1, 0.01, groupScale.max]);
    expect(groupScale.at(groupScale.share(1))).toBe(1);
  });
  it("the way to the part of a lamp is what is left of the way to its body", () => {
    const doc = { lamps: [{ id: "z1", kind: "bulb", name: "", color: "", strength: 1, seat: { body: "b1", at: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 }, face: "f", path: ["o2"] } }] } as never;
    expect(partWay(doc, "z9", "o1/o2")).toBe("");
    expect(["o1/o2", "o2", ""].map((way) => partWay(doc, "z1", way))).toEqual(["o1", "", ""]);
  });
});

describe("the state of the list", () => {
  it("one, one more, a range from the first, and all let go", () => {
    const desk = new LightDesk(), rows = ["a", "b", "c", "d"], chosen = () => [...desk.getState().chosen];
    desk.choose("a", { rows });
    desk.choose("c", { range: true, rows });
    expect(chosen()).toEqual(["a", "b", "c"]);
    desk.choose("d", { add: true, rows });
    desk.choose("b", { add: true, rows });
    expect(chosen()).toEqual(["a", "c", "d"]);
    expect([desk.escape(), desk.escape(), chosen()]).toEqual([true, false, []]);
  });
  it("a new lamp is the chosen one and waits for its target until another row is chosen; leaving puts nothing down", () => {
    const desk = new LightDesk(), seen = vi.fn<() => void>();
    desk.choose("lamp:z1");
    desk.subscribe(seen);
    desk.startPlacing("spot");
    desk.setOnlyHere(true);
    expect(desk.getState()).toMatchObject({ placing: { kind: "spot", lamp: null, onlyHere: true }, chosen: new Set() });
    desk.placed("z2", "o1", true);
    expect(desk.getState()).toMatchObject({ placing: null, aiming: "z2", place: "o1", chosen: new Set(["lamp:z2"]) });
    desk.choose("lamp:z1");
    expect(desk.getState().aiming).toBeNull();
    // Another place for a lamp that is there keeps it chosen.
    desk.startPlacing("spot", "z1");
    expect(desk.getState().chosen).toEqual(new Set(["lamp:z1"]));
    // The place whose handles were shown goes with the chosen lamp only.
    desk.choose("lamp:z1", { place: "i3/i2" });
    desk.startPlacing("spot", "z1");
    expect(desk.getState().placing).toMatchObject({ lamp: "z1", place: "i3/i2" });
    desk.startPlacing("bulb", "z5");
    expect(desk.getState().placing).toMatchObject({ lamp: "z5", place: null });
    desk.leave();
    expect(desk.getState().placing).toBeNull();
    expect(seen).toHaveBeenCalled();
  });
});

describe("the lines on the model", () => {
  const spot = (over: Partial<LampSign> = {}): LampSign => ({ lamp: "z1", kind: "spot", place: "", target: null, lights: [{ kind: "spot", position: [0, 0, 10], direction: [0, 0, -1], cone: Math.PI / 2, radius: 0, intensity: [1, 1, 1] } as unknown as PointWorldLight], ...over });
  it("the ring stands at the target, or straight ahead when there is none; a bulb has none", () => {
    expect(ringPoint(spot({ target: [1, 2, 3] }), 100)).toEqual([1, 2, 3]);
    const ahead = ringPoint(spot(), 100)!;
    expect([ahead[0], ahead[1], ahead[2] < 10]).toEqual([0, 0, true]);
    expect(ringPoint(spot({ kind: "bulb" }), 100)).toBeNull();
  });
  it("the cone opens by its angle, as wide on both sides, and is not drawn when the look goes along it", () => {
    const sign = spot({ target: [0, 0, 0] }), lines = coneLines(sign, [0, 0, 0], [0, -1, 0]);
    expect(lines).toHaveLength(2);
    for (const [from, to] of lines) {
      expect(from).toEqual([0, 0, 10]);
      expect(distance(from, to)).toBeCloseTo(10, 9);
      expect(to[2]).toBeCloseTo(10 - 10 * Math.SQRT1_2, 9);
    }
    expect(lines[0]![1][0]).toBeCloseTo(-lines[1]![1][0], 9);
    expect(coneLines(sign, [0, 0, 0], [0, 0, 1])).toEqual([]);
  });
  it("a panel is a closed rectangle, a strip a line along each piece", () => {
    const area = { kind: "panel", position: [0, 0, 0], direction: [0, 0, -1], right: [1, 0, 0], width: 40, height: 20, intensity: [1, 1, 1] };
    const sides = bodyLines(spot({ kind: "panel", lights: [area] as never }));
    expect(sides.map(([a, b]) => Math.round(distance(a, b)))).toEqual([40, 20, 40, 20]);
    expect(sides[3]![1]).toEqual(sides[0]![0]);
    const strip = spot({ kind: "strip", lights: [area, { ...area, position: [50, 0, 0] }, { ...area, position: [90, 0, 0] }] as never });
    expect(bodyLines(strip)).toHaveLength(3);
    expect(signPoint(strip)).toEqual([50, 0, 0]);
    expect(bodyLines(spot())).toEqual([]);
  });
  it("the plane of a pull beside the model faces the viewer", () => {
    const eye: Vec3 = [0.6, -0.8, 0], { xAxis, yAxis, origin } = facingFrame([1, 2, 3], eye, [0, 0, 1]);
    expect([dot(xAxis, eye), dot(yAxis, eye), dot(xAxis, yAxis)].map((v) => Math.abs(v) < 1e-9)).toEqual([true, true, true]);
    expect([length(xAxis), length(yAxis), origin]).toEqual([1, 1, [1, 2, 3]]);
  });
});

it("the browser tree has one row per lamp under its node, and only the node when it is folded", () => {
  const lamps = [{ id: "z1", name: "A" }, { id: "z2", name: "B" }];
  expect(lampRows(lamps, true, { lamps: "Lights" }).map((r) => [r.id, r.depth, r.count ?? null])).toEqual([[LAMPS_ROW_ID, 0, 2], [lampRowId("z1"), 1, null], [lampRowId("z2"), 1, null]]);
  expect(lampRows(lamps, false, { lamps: "Lights" })).toHaveLength(1);
});
