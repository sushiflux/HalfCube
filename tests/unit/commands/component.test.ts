// The commands of the components: answers, refusals with their reason, exactly one undo step per call (activating one is none), and that only a delete
// gives the engine anything new to build.
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { withoutComponents } from "../../../app/src/document/components.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { body, fixture, sketch } from "../model/timeline-fixture.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

/** The fixture with a pattern f10 of b1 that makes b11, b12 and b13. */
function withPattern(): HalfCubeDocument {
  const base = fixture();
  return {
    ...base,
    components: base.components.map((c) => ({ ...c, bodies: [...c.bodies, ...["b11", "b12", "b13"].map((id) => body(id, id, "f10"))] })),
    timeline: [
      ...base.timeline,
      { id: "f10", type: "pattern", name: "Muster1", component: "root", source: "bodies", objects: ["b1"], layout: "rectangular", direction1: { kind: "originAxis", axis: "x" }, count1: { value: 4 }, distribution: "spacing", spacing1: { value: 30, unit: "mm" }, operation: "newBody", body: "b11" },
    ],
  };
}

type Setup = ReturnType<typeof setup>;

function loaded(doc: HalfCubeDocument = fixture()) {
  const s = setup();
  s.store.load(doc);
  return s;
}
const doc = (s: Setup) => s.store.getSnapshot();
const component = (s: Setup, id: string) => doc(s).components.find((c) => c.id === id);
const bodiesIn = (s: Setup, id: string) => component(s, id)?.bodies.map((b) => b.id);
const stepsIn = (s: Setup, id: string) => doc(s).timeline.filter((f) => f.component === id).map((f) => f.id);

/** Runs a command that must work as one undo step, and checks the document and what the engine would get. */
async function once<R>(s: Setup, id: string, params: unknown, rebuilds = false): Promise<R> {
  const before = undoDepth(s.store);
  const engineBefore = withoutComponents(doc(s));
  const result = okResult<R>(await s.commands.run(id, params));
  expect(undoDepth(s.store)).toBe(before + 1);
  expect(documentProblems(doc(s))).toEqual([]);
  const input = ({ timeline, components }: HalfCubeDocument) => ({ timeline, bodies: components[0]!.bodies });
  expect(rebuilds || isDeepStrictEqual(input(withoutComponents(doc(s))), input(engineBefore))).toBe(true);
  return result;
}
/** The answer of a command that must be refused and change nothing: the code of the error and its details. */
async function refusal(s: Setup, id: string, params: unknown): Promise<Record<string, unknown>> {
  const before = doc(s);
  const answer = await s.commands.run(id, params);
  if (answer.ok) throw new Error(`Expected a refusal of ${id}.`);
  if (doc(s) !== before) throw new Error(`The refused ${id} changed the document.`);
  return { code: answer.error.code, ...(answer.error.details) };
}
const create = (s: Setup, params: unknown = {}) => once<{ component: string; name: string; color: number; parent: string }>(s, "component.create", params);

describe("component.create", () => {
  it("makes one with the next free name in the active component, gives it a colour and activates it", async () => {
    const s = loaded();
    const first = await create(s);
    expect(first).toMatchObject({ name: "Komponente1", parent: "root", color: 0 });
    expect(s.store.activeComponent).toBe(first.component);
    const inner = await create(s);
    expect(inner).toMatchObject({ name: "Komponente1", parent: first.component, color: 1 });
    expect(await create(s, { parent: "root" })).toMatchObject({ name: "Komponente2", color: 2 });
    s.store.undo();
    expect(s.store.activeComponent).toBe("root");
  });

  it("takes bodies along in the same undo step", async () => {
    const s = loaded();
    const made = await create(s, { name: " Halter ", bodies: ["b1"] });
    expect(made.name).toBe("Halter");
    expect(bodiesIn(s, made.component)).toEqual(["b1"]);
    expect(stepsIn(s, made.component)).toEqual(["f1", "f2", "f3", "f4"]);
    s.store.undo();
    expect(doc(s).components).toHaveLength(1);
    expect(bodiesIn(s, "root")).toEqual(["b1", "b2"]);
  });

  it("refuses a taken name and an unknown parent or body without using up a number", async () => {
    const s = loaded();
    await create(s, { name: "Halter" });
    const next = doc(s).nextId;
    expect(await refusal(s, "component.create", { name: "halter", parent: "root" })).toMatchObject({ code: "refused", reason: "name_duplicate" });
    expect(await refusal(s, "component.create", { parent: "h9" })).toMatchObject({ code: "not_found", kind: "component" });
    expect(await refusal(s, "component.create", { name: "A", bodies: ["b9"] })).toMatchObject({ code: "not_found", kind: "body" });
    expect(doc(s).nextId).toBe(next);
  });
});

describe("component.rename, setParent, setVisible, setColor, activate", () => {
  async function three() {
    const s = loaded();
    const a = (await create(s, { name: "A", parent: "root" })).component;
    const b = (await create(s, { name: "B", parent: a })).component;
    const c = (await create(s, { name: "C", parent: "root" })).component;
    return { s, a, b, c };
  }

  it("renames root and others, refuses a sibling's name and allows it elsewhere", async () => {
    const { s, a, b, c } = await three();
    expect(await once(s, "component.rename", { component: "root", name: "Drucker" })).toEqual({ name: "Drucker", changed: true });
    expect(await refusal(s, "component.rename", { component: c, name: "a" })).toMatchObject({ code: "refused", reason: "name_duplicate" });
    expect(await refusal(s, "component.rename", { component: c, name: "  " })).toMatchObject({ code: "refused", reason: "name_empty" });
    await once(s, "component.rename", { component: b, name: "A" });
    expect(component(s, b)!.name).toBe("A");
    const depth = undoDepth(s.store);
    expect(okResult(await s.commands.run("component.rename", { component: a, name: "A" }))).toEqual({ name: "A", changed: false });
    expect(undoDepth(s.store)).toBe(depth);
  });

  it("puts one into another, and refuses root, itself, one below it and a taken name", async () => {
    const { s, a, b, c } = await three();
    await once(s, "component.setParent", { component: c, parent: b });
    expect(component(s, c)!.parent).toBe(b);
    expect(await refusal(s, "component.setParent", { component: a, parent: c })).toMatchObject({ code: "refused", reason: "cycle" });
    expect(await refusal(s, "component.setParent", { component: a, parent: a })).toMatchObject({ code: "refused", reason: "cycle" });
    expect(await refusal(s, "component.setParent", { component: "root", parent: a })).toMatchObject({ code: "refused", reason: "root" });
    await once(s, "component.setParent", { component: c, parent: "root" });
    expect(component(s, c)!.parent).toBeUndefined();
    await once(s, "component.rename", { component: c, name: "B" });
    expect(await refusal(s, "component.setParent", { component: c, parent: a })).toMatchObject({ code: "refused", reason: "name_duplicate" });
  });

  it("refuses a subtree that would end too deep", async () => {
    const s = loaded();
    let parent = "root";
    const chain: string[] = [];
    for (let i = 0; i < 32; i++) chain.push((parent = okResult<{ component: string }>(await s.commands.run("component.create", { parent })).component));
    expect(await refusal(s, "component.create", { parent })).toMatchObject({ code: "refused", reason: "too_deep", depth: 33 });
    const other = okResult<{ component: string }>(await s.commands.run("component.create", { parent: "root", name: "Neben" })).component;
    expect(await refusal(s, "component.setParent", { component: chain[0], parent: other })).toMatchObject({ code: "refused", reason: "too_deep", depth: 33 });
  });

  it("hides and shows several at once and keeps the eyes of the bodies", async () => {
    const { s, a, c } = await three();
    await once(s, "component.setVisible", { components: [a, c, "root"], visible: false });
    expect(doc(s).components.map((x) => x.hidden)).toEqual([true, true, undefined, true]);
    expect(doc(s).components[0]!.bodies.every((x) => x.visible)).toBe(true);
    await once(s, "component.setVisible", { components: ["root", a, c], visible: true });
    expect(doc(s).components.every((x) => !("hidden" in x))).toBe(true);
    expect(okResult(await s.commands.run("component.setVisible", { components: [a], visible: true }))).toMatchObject({ changed: false });
  });

  it("stores a colour or the automatic one, never for root", async () => {
    const { s, a } = await three();
    await once(s, "component.setColor", { component: a, color: 11 });
    expect(component(s, a)!.color).toBe(11);
    await once(s, "component.setColor", { component: a, color: null });
    expect(component(s, a)).not.toHaveProperty("color");
    expect(await refusal(s, "component.setColor", { component: "root", color: 1 })).toMatchObject({ code: "refused", reason: "root" });
    expect(await s.commands.run("component.setColor", { component: a, color: 12 })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("activates without an undo step, and falls back to root when the component goes", async () => {
    const { s, a } = await three();
    const depth = undoDepth(s.store);
    s.store.activateComponent(a);
    expect(okResult(await s.commands.run("component.activate", { component: "root" }))).toEqual({ component: "root", changed: true });
    expect(undoDepth(s.store)).toBe(depth);
    expect(await refusal(s, "component.activate", { component: "h99" })).toMatchObject({ code: "not_found", id: "h99" });
  });
});

describe("component.moveBodies", () => {
  it("takes the steps and sketches along that serve only these bodies, and names the shared ones", async () => {
    // Extrusion3 builds on Skizze1 too, so this sketch serves both bodies.
    const base = fixture();
    const s = loaded({ ...base, timeline: base.timeline.map((f) => (f.id === "f6" && f.type === "extrude" ? { ...f, profile: { sketch: "f1", region: "r" } } : f)) });
    const target = (await create(s, { name: "Halter" })).component;
    const moved = await once<{ bodies: string[]; steps: string[]; sharedSteps: string[] }>(s, "component.moveBodies", { bodies: ["b1"], component: target });
    expect(moved).toEqual({ changed: true, bodies: ["b1"], steps: ["f2", "f3", "f4"], sharedSteps: ["f1"] });
    expect(bodiesIn(s, target)).toEqual(["b1"]);
    expect(stepsIn(s, "root")).toEqual(["f1", "f5", "f6", "f7"]);
    s.store.undo();
    expect(bodiesIn(s, "root")).toEqual(["b1", "b2"]);
    expect(stepsIn(s, target)).toEqual([]);
  });

  it("takes the bodies along that a step uses up for the moved one, and their steps", async () => {
    const s = loaded(KIND_SAMPLES.combine());
    const step = doc(s).timeline.find((f) => f.type === "combine")!;
    const target = (await create(s, { name: "Halter" })).component;
    const moved = await once<{ bodies: string[]; steps: string[]; sharedSteps: string[] }>(s, "component.moveBodies", { bodies: ["b1"], component: target });
    expect(moved.bodies).toEqual(["b1", "b2"]);
    expect(moved.steps).toContain(step.id);
    expect(moved.sharedSteps).toEqual([]);
    expect(stepsIn(s, "root")).toEqual([]);
  });

  it("changes nothing for a body that is there already, and refuses unknown ones", async () => {
    const s = loaded();
    const depth = undoDepth(s.store);
    expect(okResult(await s.commands.run("component.moveBodies", { bodies: ["b1"], component: "root" }))).toMatchObject({ changed: false });
    expect(undoDepth(s.store)).toBe(depth);
    expect(await refusal(s, "component.moveBodies", { bodies: ["b9"], component: "root" })).toMatchObject({ code: "not_found", kind: "body" });
    expect(await refusal(s, "component.moveBodies", { bodies: ["b1"], component: "h9" })).toMatchObject({ code: "not_found", kind: "component" });
  });
});

describe("component.fromGroup and dissolve", () => {
  it("turns a group into a component with its name, its steps and their bodies, and takes it apart again", async () => {
    const s = loaded();
    const group = okResult<{ group: string }>(await s.commands.run("timeline.group", { steps: ["f1", "f2", "f3", "f4"], name: "Halter" })).group;
    const made = await once<{ component: string; name: string; steps: string[]; bodies: string[] }>(s, "component.fromGroup", { group });
    expect(made).toMatchObject({ name: "Halter", steps: ["f1", "f2", "f3", "f4"], bodies: ["b1"] });
    expect(doc(s).stepGroups).toBeUndefined();
    expect(stepsIn(s, made.component)).toEqual(["f1", "f2", "f3", "f4"]);
    expect(s.store.activeComponent).toBe(made.component);

    const gone = await once(s, "component.dissolve", { component: made.component });
    expect(gone).toMatchObject({ parent: "root", bodies: ["b1"], steps: ["f1", "f2", "f3", "f4"], components: [], renamed: [] });
    expect(doc(s).components).toHaveLength(1);
    expect(stepsIn(s, "root")).toHaveLength(7);
    expect(s.store.activeComponent).toBe("root");
  });

  it("numbers names that are taken", async () => {
    const s = loaded();
    await create(s, { name: "Halter" });
    const group = okResult<{ group: string }>(await s.commands.run("timeline.group", { steps: ["f1", "f2"], name: "Halter" })).group;
    const made = await once<{ component: string; name: string }>(s, "component.fromGroup", { group, parent: "root" });
    expect(made.name).toBe("Halter 2");
    await create(s, { name: "Halter", parent: made.component });
    expect(await once(s, "component.dissolve", { component: made.component })).toMatchObject({ renamed: [{ from: "Halter", to: "Halter 2" }] });
    expect(doc(s).components.map((c) => c.name)).toEqual(["Teil", "Halter", "Halter 2"]);
  });

  it("refuses root, and an unknown group", async () => {
    const s = loaded();
    expect(await refusal(s, "component.dissolve", { component: "root" })).toMatchObject({ code: "refused", reason: "root" });
    expect(await refusal(s, "component.fromGroup", { group: "g9" })).toMatchObject({ code: "not_found", kind: "group" });
  });
});

describe("component.delete", () => {
  it("deletes everything in it and below it and the steps of others that depend on it, as one undo step", async () => {
    const s = loaded();
    const outer = (await create(s, { name: "Halter", bodies: ["b1"] })).component;
    const inner = (await create(s, { name: "Innen" })).component;
    // The step that joins onto the body belongs to another component.
    s.store.commit({ ...doc(s), timeline: doc(s).timeline.map((f) => (f.id === "f4" ? { ...f, component: "root" } : f)) });
    s.store.activateComponent(inner);
    const gone = await once(s, "component.delete", { component: outer }, true);
    expect(gone).toMatchObject({ components: [outer, inner], removedBodies: ["b1"], foreignSteps: ["f4"], foreignBodies: [], returnedBodies: [] });
    expect(doc(s).components.map((c) => c.id)).toEqual(["root"]);
    expect(doc(s).timeline.map((f) => f.id)).toEqual(["f5", "f6", "f7"]);
    expect(s.store.activeComponent).toBe("root");
    s.store.undo();
    expect(doc(s).timeline).toHaveLength(7);
    expect(component(s, inner)!.parent).toBe(outer);
  });

  it("keeps a copy that another component's pattern made, back in the component of the pattern", async () => {
    const s = loaded(withPattern());
    const target = (await create(s, { name: "Halter", bodies: ["b12"] })).component;
    // The pattern makes bodies outside too, so it stays and so does what it needs.
    expect(stepsIn(s, target)).toEqual([]);
    const gone = await once(s, "component.delete", { component: target });
    expect(gone).toMatchObject({ removedBodies: [], requested: [], returnedBodies: ["b12"] });
    expect(doc(s).components[0]!.bodies.filter((b) => b.createdBy === "f10").map((b) => b.id)).toEqual(["b11", "b12", "b13"]);
  });

  it("takes a pattern along when every body it makes and works on lies in it", async () => {
    const s = loaded(withPattern());
    const target = (await create(s, { name: "Halter", bodies: ["b1", "b11", "b12", "b13"] })).component;
    expect(stepsIn(s, target)).toEqual(["f1", "f2", "f3", "f4", "f10"]);
    expect(await once(s, "component.delete", { component: target }, true)).toMatchObject({ removedBodies: ["b1", "b11", "b12", "b13"], foreignSteps: [], returnedBodies: [] });
  });

  it("is refused while a formula that stays uses a value of a step in it", async () => {
    const base = fixture();
    const value = { value: 12, unit: "mm" as const, expression: "d0 + 2 mm" };
    const named: HalfCubeDocument = {
      ...base,
      nextParameter: 1,
      timeline: base.timeline.map((f) => (f.id === "f1" ? sketch("f1", "Skizze1", {}, { number: 0 }) : f)),
      parameters: [{ id: "q1", name: "Breite", value, expression: value.expression }],
    };
    const s = loaded(named);
    const target = (await create(s, { name: "Halter", bodies: ["b1"] })).component;
    expect(await refusal(s, "component.delete", { component: target })).toMatchObject({ code: "refused", reason: "formula_in_use" });
  });

  it("refuses root and unknown ones", async () => {
    const s = loaded();
    expect(await refusal(s, "component.delete", { component: "root" })).toMatchObject({ code: "refused", reason: "root" });
    expect(await refusal(s, "component.delete", { component: "h9" })).toMatchObject({ code: "not_found", kind: "component" });
  });
});
