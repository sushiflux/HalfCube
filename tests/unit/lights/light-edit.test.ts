// The changes of lamps, lights and light groups: what each does, what it refuses, and that a thing is in one group at most.
import { describe, expect, it } from "vitest";
import { allBodies } from "../../../app/src/document/body-transparency.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { MAX_LAMPS, MAX_LIGHT_GROUPS, withLampList } from "../../../app/src/document/lights.ts";
import { findAppearance } from "../../../app/src/document/materials.ts";
import type { HalfCubeDocument, Lamp, LightGroupMember } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { defaultLampSizes, withLightChange, type LightChange } from "../../../app/src/lights/light-edit.ts";
import { lightList } from "../../../app/src/lights/light-list.ts";
import { viewLookOf } from "../../../app/src/materials/appearance.ts";
import { withSurface } from "../../../app/src/materials/surface-edit.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { docWith } from "../render/helpers.ts";
import { changed, lampBox, lampOf, mapOf, xyz } from "./helpers.ts";

const bodies = mapOf(lampBox("b1", [0, 0, 0], [40, 20, 10]), lampBox("b2", [100, 0, 0], [10, 10, 10], "f2"));
const plain = docWith([{ id: "b1" }, { id: "b2" }]);
const seat = { body: "b1", face: "f1:side0", point: xyz(20, 10, 10) };
const refused = (doc: HalfCubeDocument, change: LightChange) => {
  const edit = withLightChange(doc, bodies, change, (letter) => `${letter}900`);
  if (edit.ok) throw new Error("It was not refused.");
  return edit;
};
const lampMember = (id: string): LightGroupMember => ({ kind: "lamp", lamp: id });
const glowing = (doc: HalfCubeDocument, target: Parameters<typeof withSurface>[1], color = "#ff0000", strength = 10, id = 700): HalfCubeDocument => {
  const edit = withSurface(doc, target, { kind: "glow", glow: { on: true, color, strength } }, () => `y${id}`);
  if (!edit.ok) throw new Error(JSON.stringify(edit));
  return edit.doc;
};
const whole = (body: string) => ({ kind: "bodies" as const, targets: { bodies: [body] } });
const face = (body: string, name: string) => ({ kind: "faces" as const, body, faces: [name] });
const glowOf = (doc: HalfCubeDocument, body: string, name?: string) => {
  const b = allBodies(doc).find((x) => x.id === body)!;
  const id = name === undefined ? b.appearance : b.faceAppearances?.find((f) => f.face === name)?.appearance;
  return id === undefined ? undefined : findAppearance(doc, id)?.glow;
};
/** What a body and its faces are drawn with. */
const drawn = (doc: HalfCubeDocument, body: string) => viewLookOf(doc, allBodies(doc).find((x) => x.id === body)!, bodies.get(body)!.faces.map((f) => f.name));

describe("lamps", () => {
  it("get a name with a free number, the usual light and a size that fits the model", () => {
    const first = changed(plain, bodies, { command: "lamp.create", params: { kind: "bulb", seat } });
    const second = changed(first.doc, bodies, { command: "lamp.create", params: { kind: "bulb", seat } });
    expect([lampOf(first), lampOf(second)].map((l) => l.name)).toEqual(["Bulb", "Bulb 2"]);
    expect(lampOf(first)).toMatchObject({ kind: "bulb", strength: 50, in: "root" });
    expect((lampOf(first) as Extract<Lamp, { kind: "bulb" }>).size).toBeGreaterThan(1);
    expect(defaultLampSizes(1000).size / defaultLampSizes(1).size).toBeCloseTo(1000, 6);
    expect(second.doc.format).toBe(11);
    expect(documentProblems(second.doc)).toEqual([]);
  });

  it("refuse what they cannot be", () => {
    expect(refused(plain, { command: "lamp.create", params: { kind: "strip", seat } })).toMatchObject({ reason: "wrong_place" });
    expect(refused(plain, { command: "lamp.create", params: { kind: "bulb", seat: { body: "b1", edge: "f1:edge" } } })).toMatchObject({ reason: "wrong_place" });
    expect(refused(plain, { command: "lamp.create", params: { kind: "bulb", seat, target: { point: xyz(0, 0, 0) } } })).toMatchObject({ reason: "no_target" });
    expect(refused(plain, { command: "lamp.create", params: { kind: "bulb", seat: { ...seat, face: "f1:gone" } } })).toMatchObject({ reason: "not_there", kind: "face" });
    expect(refused(plain, { command: "lamp.create", params: { kind: "bulb", seat: { ...seat, body: "b9" } } })).toMatchObject({ reason: "not_found", kind: "body" });
    expect(refused(plain, { command: "lamp.create", params: { kind: "bulb", seat: { ...seat, at: "i7" } } })).toMatchObject({ reason: "not_found", kind: "place" });
    expect(refused(plain, { command: "lamp.create", params: { kind: "spot", seat, cone: 200 } })).toMatchObject({ reason: "invalid", path: "cone" });
    expect(refused(plain, { command: "lamp.create", params: { kind: "spot", seat, color: "red" } })).toMatchObject({ reason: "invalid", path: "color" });
    expect(refused(plain, { command: "lamp.create", params: { kind: "spot", seat, name: " " } })).toMatchObject({ reason: "name", issue: "empty" });
    const { doc, id } = changed(plain, bodies, { command: "lamp.create", params: { kind: "bulb", seat } });
    const full = withLampList(doc, Array.from({ length: MAX_LAMPS }, (_, i) => ({ ...doc.lamps![0]!, id: `z${1000 + i}`, name: `L${i}` })));
    expect(refused(full, { command: "lamp.create", params: { kind: "bulb", seat } })).toMatchObject({ reason: "too_many", what: "lamps", max: MAX_LAMPS });
    expect(refused(doc, { command: "lamp.setTarget", params: { lamp: id!, target: { point: xyz(0, 0, 0) } } })).toMatchObject({ reason: "no_target" });
  });

  it("change only what their kind has, and nothing when it is so already", () => {
    const spot = changed(plain, bodies, { command: "lamp.create", params: { kind: "spot", seat } }), bulb = changed(spot.doc, bodies, { command: "lamp.create", params: { kind: "bulb", seat } });
    const both = [spot.id!, bulb.id!];
    const set = changed(bulb.doc, bodies, { command: "lamp.set", params: { lamps: both, cone: 30, size: 7, strength: 9, color: "#2F7BFF", on: false } }).doc;
    expect(set.lamps).toMatchObject([{ kind: "spot", cone: 30, strength: 9, color: "#2f7bff", off: true }, { kind: "bulb", size: 7, strength: 9, off: true }]);
    expect(set.lamps![0]).not.toHaveProperty("size");
    expect(changed(set, bodies, { command: "lamp.set", params: { lamps: both, strength: 9, on: false } }).doc).toBe(set);
    const on = changed(set, bodies, { command: "lamp.set", params: { lamps: both, on: true } }).doc;
    expect(on.lamps![0]).not.toHaveProperty("off");
    expect(on.lamps![0]).toMatchObject({ color: "#2f7bff", strength: 9 });
  });

  it("the last one takes the field and the newer format with it", () => {
    const { doc, id } = changed(plain, bodies, { command: "lamp.create", params: { kind: "bulb", seat } });
    const without = changed(doc, bodies, { command: "lamp.delete", params: { lamps: [id!] } }).doc;
    expect(without).not.toHaveProperty("lamps");
    expect(without.format).toBe(plain.format);
  });
});

describe("where a lamp belongs", () => {
  const doc = withCurrentFormat(occurrenceBase());
  const all = mapOf(lampBox("b1", [0, 0, 0], [10, 10, 10]), lampBox("b2", [20, 0, 0], [10, 10, 10], "f2"), lampBox("b4", [50, 0, 0], [10, 10, 10], "f4"));
  const on = { body: "b1", face: "f1:side0", point: xyz(5, 5, 10) };
  const make = (more: object) => changed(doc, all, { command: "lamp.create", params: { kind: "spot", seat: on, ...more } });

  it("to its part, so it is at every place of it; also when both ends are in the part", () => {
    expect(lampOf(make({}))).toMatchObject({ in: "h1", seat: { path: [] } });
    expect(lampOf(make({ target: { body: "b2", point: xyz(25, 5, 10) } }))).toMatchObject({ in: "h1", target: { path: [], body: "b2" } });
  });

  it("aimed outside, a lamp of a part with several places keeps them and shines at a fixed point", () => {
    const made = make({});
    const aimed = changed(made.doc, all, { command: "lamp.setTarget", params: { lamp: made.id!, place: "i3/i2", target: { body: "b4", point: xyz(50, 0, 10) } } });
    expect(aimed.fixed).toBe(true);
    const [lamp] = aimed.doc.lamps as [Extract<Lamp, { kind: "spot" }>];
    expect(lamp).toMatchObject({ in: "h1", seat: { path: [] }, target: { path: [] } });
    expect(lamp.target).not.toHaveProperty("body");
    // Seen from i3/i2, which is turned by a quarter and stands at 10, 0, -5: 40 along x and 15 up.
    [lamp.target!.at.x, lamp.target!.at.y, lamp.target!.at.z].forEach((v, i) => expect(v).toBeCloseTo([0, -40, 15][i]!, 6));
    const straight = changed(aimed.doc, all, { command: "lamp.setTarget", params: { lamp: made.id! } }).doc;
    expect(straight.lamps![0]).not.toHaveProperty("target");
  });

  it("aimed outside, a lamp of a part that is there once goes over to what is around both", () => {
    const once = { ...doc, occurrences: doc.occurrences!.filter((o) => o.id === "i1") };
    const made = changed(once, all, { command: "lamp.create", params: { kind: "spot", seat: on } });
    const aimed = changed(made.doc, all, { command: "lamp.setTarget", params: { lamp: made.id!, target: { body: "b4", point: xyz(50, 0, 10) } } });
    expect(aimed).not.toHaveProperty("fixed");
    expect(aimed.doc.lamps![0]).toMatchObject({ in: "root", seat: { path: ["i1"] }, target: { path: [], body: "b4" } });
  });

  it("put on another part, it belongs there and keeps its target", () => {
    const made = make({ seat: { body: "b4", face: "f4:side0", point: xyz(55, 5, 10) }, target: { body: "b2", at: "i1", point: xyz(25, 5, 10) } });
    expect(lampOf(made)).toMatchObject({ in: "root", seat: { body: "b4", path: [] }, target: { body: "b2", path: ["i1"] } });
    const moved = changed(made.doc, all, { command: "lamp.setSeat", params: { lamp: made.id!, seat: { ...on, at: "i1" } } });
    expect(moved.doc.lamps![0]).toMatchObject({ in: "root", seat: { body: "b1", path: ["i1"] }, target: { body: "b2", path: ["i1"] } });
  });

  it("moved on any place of its part, it stays with the part and its target stays where it was, whichever place its handles stood at", () => {
    const there = { ...on, at: "i3/i2", point: xyz(2, 2, 10) };
    for (const place of [undefined, "i1", "i3/i2"]) {
      const moved = (target: object) => {
        const made = make({ target });
        return changed(made.doc, all, { command: "lamp.setSeat", params: { lamp: made.id!, seat: there, place } }).doc.lamps![0];
      };
      const fixed = moved({ point: xyz(0, 0, 40) });
      expect(fixed).toMatchObject({ in: "h1", seat: { path: [], body: "b1", at: { x: 2, y: 2, z: 10 } }, target: { path: [], at: { x: 0, y: 0, z: 40 } } });
      expect(moved({ body: "b2", point: xyz(25, 5, 10) })).toMatchObject({ in: "h1", target: { path: [], body: "b2" } });
    }
  });

  it("moved out of its part, its target stays where it was seen from the place that was meant", () => {
    const made = make({ target: { body: "b2", point: xyz(25, 5, 10) } }), out = { body: "b4", face: "f4:side0", point: xyz(55, 5, 10) };
    const targetOf = (place?: string) => changed(made.doc, all, { command: "lamp.setSeat", params: { lamp: made.id!, seat: out, place } }).doc.lamps![0];
    expect(targetOf("i3/i2")).toMatchObject({ in: "root", target: { path: ["i3", "i2"], body: "b2" } });
    expect(targetOf()).toMatchObject({ in: "root", target: { path: ["i1"], body: "b2" } });
    expect(withLightChange(made.doc, all, { command: "lamp.setSeat", params: { lamp: made.id!, seat: out, place: "i9" } }, () => "z901")).toMatchObject({ ok: false, reason: "not_found", kind: "place" });
  });

  it("aimed at its own part at a further place without naming one, it follows that part", () => {
    const made = make({}), aimed = changed(made.doc, all, { command: "lamp.setTarget", params: { lamp: made.id!, target: { body: "b2", at: "i3/i2", point: xyz(25, 5, 10) } } });
    expect(aimed).not.toHaveProperty("fixed");
    expect(aimed.doc.lamps![0]).toMatchObject({ in: "h1", target: { path: [], body: "b2" } });
  });
});

describe("light groups", () => {
  const one = changed(plain, bodies, { command: "lamp.create", params: { kind: "bulb", seat, strength: 10 } });
  const two = changed(one.doc, bodies, { command: "lamp.create", params: { kind: "bulb", seat, strength: 20 } });
  const [a, b] = [one.id!, two.id!];

  it("a thing leaves the group it was in", () => {
    const first = changed(two.doc, bodies, { command: "lightGroup.create", params: { name: "Oben", members: [lampMember(a), lampMember(b), lampMember(a)] } });
    expect(first.doc.lightGroups![0]!.members).toHaveLength(2);
    const second = changed(first.doc, bodies, { command: "lightGroup.create", params: { members: [lampMember(a)] } });
    expect(second.doc.lightGroups!.map((g) => [g.name, g.members.length])).toEqual([["Oben", 1], ["Light group", 1]]);
    expect(documentProblems(second.doc)).toEqual([]);
    const back = changed(second.doc, bodies, { command: "lightGroup.add", params: { group: first.id!, members: [lampMember(a)] } });
    expect(back.doc.lightGroups!.map((g) => g.members.length)).toEqual([2, 0]);
    expect(changed(back.doc, bodies, { command: "lightGroup.remove", params: { members: [lampMember(b)] } }).doc.lightGroups![0]!.members).toEqual([lampMember(a)]);
    // The lamps stay when the group is broken up.
    expect(changed(back.doc, bodies, { command: "lightGroup.delete", params: { group: first.id! } }).doc.lamps).toHaveLength(2);
  });

  it("its brightness keeps the proportions, its switch keeps those of the members", () => {
    const { doc, id } = changed(two.doc, bodies, { command: "lightGroup.create", params: { members: [lampMember(a), lampMember(b)] } });
    const off = changed(changed(doc, bodies, { command: "lamp.set", params: { lamps: [a], on: false } }).doc, bodies, { command: "lightGroup.set", params: { group: id!, on: false, brightness: 0.5 } }).doc;
    expect(off.lamps!.map((l) => l.strength)).toEqual([10, 20]);
    expect(lightList(off, bodies).lights.map((l) => [l.on, l.shines])).toEqual([[false, false], [true, false]]);
    const on = changed(off, bodies, { command: "lightGroup.set", params: { group: id!, on: true } }).doc;
    expect(on.lightGroups![0]).toMatchObject({ brightness: 0.5 });
    expect(on.lightGroups![0]).not.toHaveProperty("off");
    expect(lightList(on, bodies).lights.map((l) => l.shines)).toEqual([false, true]);
    expect(changed(on, bodies, { command: "lightGroup.set", params: { group: id!, brightness: 1 } }).doc.lightGroups![0]).not.toHaveProperty("brightness");
  });

  it("gives all its lights a colour of their own, but not one that is in another group", () => {
    let doc = glowing(glowing(two.doc, whole("b1"), "#ff0000", 10, 701), face("b1", "f1:side1"), "#00ff00", 10, 702);
    doc = changed(doc, bodies, { command: "lightGroup.create", params: { name: "Andere", members: [{ kind: "face", body: "b1", face: "f1:side1" }] } }).doc;
    const { doc: grouped, id } = changed(doc, bodies, { command: "lightGroup.create", params: { members: [lampMember(a), { kind: "component", component: "root" }] } });
    const blue = changed(grouped, bodies, { command: "lightGroup.setColor", params: { group: id!, color: "#0000FF" } }).doc;
    expect(blue.lamps!.map((l) => l.color)).toEqual(["#0000ff", "#0000ff"]);
    expect(glowOf(blue, "b1")).toEqual({ color: "#0000ff", strength: 10 });
    expect(glowOf(blue, "b1", "f1:side1")).toEqual({ color: "#00ff00", strength: 10 });
    expect(glowOf(blue, "b2")).toBeUndefined();
    expect(documentProblems(blue)).toEqual([]);
    // One of them can be coloured otherwise afterwards.
    expect(changed(blue, bodies, { command: "light.set", params: { members: [lampMember(a)], color: "#ffffff" } }).doc.lamps!.map((l) => l.color)).toEqual(["#ffffff", "#0000ff"]);
  });

  it("refuses too many and what is not there", () => {
    const full = { ...two.doc, lightGroups: Array.from({ length: MAX_LIGHT_GROUPS }, (_, i) => ({ id: `z${2000 + i}`, name: `G${i}`, members: [] })) };
    expect(refused(full, { command: "lightGroup.create", params: {} })).toMatchObject({ reason: "too_many", what: "groups", max: MAX_LIGHT_GROUPS });
    expect(refused(two.doc, { command: "lightGroup.create", params: { members: [lampMember("z9")] } })).toMatchObject({ reason: "not_found", kind: "lamp" });
    expect(refused(two.doc, { command: "lightGroup.rename", params: { group: "z9", name: "x" } })).toMatchObject({ reason: "not_found", kind: "group" });
    // What cannot be seen does not get into a name, and a file that has it in one is refused.
    const pasted = changed(two.doc, bodies, { command: "lightGroup.create", params: { name: " Re\u202egal\nunten " } }).doc;
    expect(pasted.lightGroups!.at(-1)!.name).toBe("Re gal unten");
    expect(documentProblems({ ...pasted, lightGroups: pasted.lightGroups!.map((g) => ({ ...g, name: "Re\u202egal" })) }).join()).toContain("not seen");
    expect(refused(full, { command: "lightGroup.set", params: { group: "z2000", brightness: 9 } })).toMatchObject({ reason: "invalid", path: "brightness" });
  });
});

describe("what glows by itself", () => {
  it("is switched off without losing its light, and looks then as if it never had one", () => {
    const lit = glowing(plain, whole("b1"), "#ff0000", 30);
    const off = changed(lit, bodies, { command: "light.set", params: { members: [{ kind: "body", body: "b1" }], on: false } }).doc;
    expect(glowOf(off, "b1")).toEqual({ color: "#ff0000", strength: 30, off: true });
    expect(drawn(off, "b1")).toEqual(drawn(plain, "b1"));
    expect(documentProblems(off)).toEqual([]);
    // Another strength does not switch it on.
    const other = changed(off, bodies, { command: "light.set", params: { members: [{ kind: "body", body: "b1" }], strength: 5 } }).doc;
    expect(glowOf(other, "b1")).toEqual({ color: "#ff0000", strength: 5, off: true });
    expect(glowOf(changed(off, bodies, { command: "light.set", params: { members: [{ kind: "body", body: "b1" }], on: true } }).doc, "b1")).toEqual({ color: "#ff0000", strength: 30 });
  });

  it("does not give a light to what has none", () => {
    expect(changed(plain, bodies, { command: "light.set", params: { members: [{ kind: "body", body: "b1" }, { kind: "component", component: "root" }], on: true, color: "#ff0000", strength: 3 } }).doc).toBe(plain);
  });

  it("is made brighter and darker by its group, the closest one", () => {
    const lit = glowing(plain, whole("b1"), "#ff0000", 30);
    const outer = changed(lit, bodies, { command: "lightGroup.create", params: { members: [{ kind: "component", component: "root" }], brightness: 0.5 } });
    expect(drawn(outer.doc, "b1").body!.glow!.strength).toBe(15);
    const inner = changed(outer.doc, bodies, { command: "lightGroup.create", params: { members: [{ kind: "body", body: "b1" }], brightness: 2 } });
    expect(drawn(inner.doc, "b1").body!.glow!.strength).toBe(60);
    const byFace = changed(inner.doc, bodies, { command: "lightGroup.create", params: { members: [{ kind: "face", body: "b1", face: "f1:side0" }] } });
    const dark = changed(byFace.doc, bodies, { command: "lightGroup.set", params: { group: byFace.id!, on: false } }).doc;
    expect(drawn(dark, "b1").body!.glow!.strength).toBe(60);
    expect(drawn(dark, "b1").faces.get(0)!.glow).toBeUndefined();
    const none = changed(changed(outer.doc, bodies, { command: "lightGroup.set", params: { group: outer.id!, on: false } }).doc, bodies, { command: "lightGroup.rename", params: { group: outer.id!, name: "Aus" } }).doc;
    expect(drawn(none, "b1")).toEqual(drawn(plain, "b1"));
  });
});

describe("the list of everything that shines", () => {
  it("has lamps, parts and faces with their state, and what each group counts for", () => {
    let doc = glowing(glowing(plain, whole("b1"), "#ff0000", 10, 701), face("b2", "f2:side0"), "#00ff00", 20, 702);
    const lamp = changed(doc, bodies, { command: "lamp.create", params: { kind: "bulb", seat } });
    const group = changed(lamp.doc, bodies, { command: "lightGroup.create", params: { name: "LEDs", members: [{ kind: "component", component: "root" }] } });
    ({ doc } = group);
    const list = lightList(doc, bodies);
    expect(list.lights.map((l) => [l.kind, l.name, l.face, l.color, l.strength, l.on, l.group, l.missing])).toEqual([
      ["bulb", "Bulb", undefined, lampOf(lamp).color, 50, true, group.id, null],
      ["body", "b1", undefined, "#ff0000", 10, true, group.id, null],
      ["face", "b2", "f2:side0", "#00ff00", 20, true, group.id, null],
    ]);
    expect(list.groups).toMatchObject([{ id: group.id, name: "LEDs", on: true, brightness: 1, lights: list.lights.map((l) => l.key) }]);
    expect(lightList(doc, mapOf(lampBox("b1", [0, 0, 0], [1, 1, 1], "f9"))).lights[0]).toMatchObject({ missing: "face", shines: false, on: true });
    expect(lightList(doc, null).lights[0]).toMatchObject({ missing: null });
    expect(lightList({ ...doc, components: [{ ...doc.components[0]!, bodies: [] }] }, null).lights[0]).toMatchObject({ missing: "body" });
  });

  it("is quick with 500 glowing diodes", () => {
    const many = docWith(Array.from({ length: 500 }, (_, i) => ({ id: `b${i + 10}`, appearance: `y${(i % 5) + 1}` })), { appearances: Array.from({ length: 5 }, (_, i) => ({ id: `y${i + 1}`, name: `LED ${i}`, baseColor: "#ffffff", metalness: 0, roughness: 0.5, source: "custom", glow: { color: "#ff0000", strength: 10 } })), lightGroups: [{ id: "z9", name: "LEDs", members: Array.from({ length: 500 }, (_, i) => ({ kind: "body", body: `b${i + 10}` })) }] });
    const begun = performance.now();
    for (let i = 0; i < 20; i++) expect(lightList({ ...many }, null).lights).toHaveLength(500);
    const each = (performance.now() - begun) / 20;
    console.info(`light list with 500 diodes: ${each.toFixed(2)} ms`);
    expect(each).toBeLessThan(20);
  });
});
