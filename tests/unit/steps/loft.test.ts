// The loft step on the app side: its register entry, the step as a document value, the document rules, the commands
// `loft.create` and `loft.edit`, what a click in the view means (loft-pick.ts) and the dialog command. The sections and guides are only
// references: nothing here works out geometry (the engine tests do that, loft_test.cpp); the fake engine does not look at the geometry.
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { GeomRef, HalfCubeDocument, LoftFeature, ProfileRef, SketchFeature } from "../../../app/src/document/types.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import type { ChainRef } from "../../../app/src/steps/common/chain-pick.ts";
import { LoftCommand } from "../../../app/src/steps/loft/loft-command.ts";
import { loftFeature, withLoft, type LoftSection } from "../../../app/src/steps/loft/loft-feature.ts";
import { loftClick, outlineIds, startPointOn } from "../../../app/src/steps/loft/loft-pick.ts";
import { hostOf } from "../../../app/src/steps/loft/loft-start.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));

// The box's sketch f1 (the rectangle l1..l4, points p1..p4) and a copy of it as a second sketch f9: two sections for the fake engine.
function twoSketches(): HalfCubeDocument {
  const doc = faceJoinDocument();
  const f1 = doc.timeline.find((f): f is SketchFeature => f.id === "f1" && f.type === "sketch")!;
  return { ...doc, timeline: [...doc.timeline, { ...f1, id: "f9", name: "Skizze9" }] };
}
const areaA = { sketch: "f1", region: "l1,l2,l3,l4" } satisfies ProfileRef;
const areaB = { sketch: "f9", region: "l1,l2,l3,l4" } satisfies ProfileRef;
const sections: LoftSection[] = [{ profile: areaA }, { profile: areaB }];
const sketchPoint = (sketch: string, point: string): GeomRef => ({ kind: "sketchPoint", sketch, point });
const corner: GeomRef = { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:v1" } };
const line = (sketch: string, curve: string): ChainRef => ({ kind: "sketchCurve", sketch, curve });
const eye = (doc: HalfCubeDocument, id: string) => (doc.timeline.find((f) => f.id === id) as { visible?: boolean }).visible;

describe("the register", () => {
  it("is in the menu of the group Erstellen, no button of its own, and has its commands", () => {
    const d = descriptorOf("loft")!;
    expect(d.toolbar).toMatchObject({ group: "create", button: false });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the step as a document value", () => {
  const base = { id: "f20", name: "Erhebung1", sections, ruled: false, closed: false, guide: "none" as const, rails: [], centreLine: [], bodyId: "b9", choice: { operation: "newBody" as const, targets: [] } };

  it("stores the sections with their start points, the rails only with the guide rails and the centre line only with the guide centreLine", () => {
    const plain = loftFeature({ ...base, sections: [{ profile: areaA, start: sketchPoint("f1", "p2") }, { profile: areaB }, { point: corner }] }, { component: "root" });
    expect(plain).toMatchObject({ type: "loft", ruled: false, closed: false, guide: "none", operation: "newBody", body: "b9", component: "root" });
    expect(plain.sections).toEqual([{ profile: areaA, start: sketchPoint("f1", "p2") }, { profile: areaB }, { point: corner }]);
    expect(plain).not.toHaveProperty("rails");
    expect(plain).not.toHaveProperty("centreLine");
    // A guide that is not chosen leaves its curves out of the step, even when the dialog still holds them.
    expect(loftFeature({ ...base, rails: [[line("f1", "l1")]], centreLine: [line("f1", "l2")] }, { component: "root" })).not.toHaveProperty("rails");
    expect(loftFeature({ ...base, guide: "rails", rails: [[line("f1", "l1")], [line("f9", "l3")]] }, { component: "root" }).rails).toEqual([{ curves: [line("f1", "l1")] }, { curves: [line("f9", "l3")] }]);
    expect(loftFeature({ ...base, guide: "centreLine", centreLine: [line("f1", "l2")] }, { component: "root" })).toMatchObject({ centreLine: [line("f1", "l2")] });
    expect(loftFeature({ ...base, choice: { operation: "cut", targets: ["b1", "b2"] } }, { component: "root" })).toMatchObject({ operation: "cut", body: "b1", moreTargets: ["b2"] });
  });

  it("adds the body record with a new body and leaves none behind when an edit turns it into a cut", () => {
    const doc = twoSketches();
    const made = { id: "b9", name: "Körper9", createdBy: "f20", visible: true };
    const added = withLoft(doc, loftFeature(base, { component: "root" }), made);
    expect(bodyIds(added)).toContain("b9");
    expect(stepProblems(added, "loft")).toEqual([]);
    const cut = withLoft(added, loftFeature({ ...base, choice: { operation: "cut", targets: ["b1"] } }, { component: "root" }), null);
    expect(bodyIds(cut)).not.toContain("b9");
    expect(cut.timeline.filter((f) => f.id === "f20")).toHaveLength(1);
    expect(() => withLoft(doc, loftFeature(base, { component: "root" }), null)).toThrow("no body record");
  });

  it("is a document problem when a section names a sketch that no step before makes, or a section is both an area and a point", () => {
    const made = { id: "b9", name: "Körper9", createdBy: "f20", visible: true };
    expect(stepProblems(withLoft(twoSketches(), loftFeature({ ...base, sections: [{ profile: areaA }, { profile: { sketch: "f77", region: "x" } }] }, { component: "root" }), made), "loft")).not.toEqual([]);
    const both = { ...loftFeature(base, { component: "root" }), sections: [{ profile: areaA, point: corner }, { profile: areaB }] } as LoftFeature;
    expect(stepProblems(withLoft(twoSketches(), both, made), "loft").join(" ")).toContain("both profile and point");
  });
});

describe("the commands", () => {
  it("create a loft through two sections as one undo step with its own body, and hide the sketches of the sections", async () => {
    const { commands, store } = setup();
    store.commit(twoSketches());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("loft.create", { sections }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "loft", sections, ruled: false, closed: false, guide: "none", operation: "newBody", body: r.body, name: "Erhebung1" });
    expect(bodyIds(store.getSnapshot())).toContain(r.body);
    expect(undoDepth(store)).toBe(depth + 1);
    expect(eye(store.getSnapshot(), "f1")).toBe(false);
    expect(eye(store.getSnapshot(), "f9")).toBe(false);
    // Undo shows them again; an edit leaves the eyes alone.
    expect(store.undo()).toBe(true);
    expect(eye(store.getSnapshot(), "f1")).not.toBe(false);
    store.redo();
    okResult(await commands.run("sketch.setVisible", { sketch: "f1", visible: true }));
    okResult(await commands.run("loft.edit", { feature: r.feature, ruled: true }));
    expect(eye(store.getSnapshot(), "f1")).not.toBe(false);
  });

  it("take start points, a point section, the switches, the guides and the operation as given", async () => {
    const { commands, store } = setup();
    store.commit(twoSketches());
    okResult(await commands.run("loft.create", { sections: [{ profile: areaA, start: sketchPoint("f1", "p3") }, { profile: areaB }, { point: corner }], ruled: true }));
    expect(last(store.getSnapshot())).toMatchObject({ ruled: true, sections: [{ profile: areaA, start: sketchPoint("f1", "p3") }, { profile: areaB }, { point: corner }] });
    okResult(await commands.run("loft.create", { sections, rails: [[line("f1", "l1")], [line("f9", "l2")]] }));
    expect(last(store.getSnapshot())).toMatchObject({ guide: "rails", rails: [{ curves: [line("f1", "l1")] }, { curves: [line("f9", "l2")] }] });
    okResult(await commands.run("loft.create", { sections, guide: "centreLine", centreLine: [line("f1", "l3")], operation: "cut", targets: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ guide: "centreLine", centreLine: [line("f1", "l3")], operation: "cut", body: "b1" });
    expect(last(store.getSnapshot())).not.toHaveProperty("rails");
  });

  it("refuse values and references that cannot be a loft, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(twoSketches());
    const before = store.getSnapshot();
    const issue = async (params: Record<string, unknown>, code: string) =>
      expect(await commands.run("loft.create", { sections, ...params })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ sections: [{ profile: areaA, point: corner }, { profile: areaB }] }, "oneOf");
    await issue({ sections: [{ profile: areaA }, { point: corner }, { profile: areaB }] }, "notAllowed");
    await issue({ sections: [{ profile: areaA }, { point: corner, start: sketchPoint("f1", "p1") }] }, "notAllowed");
    await issue({ sections: [{ point: corner }, { point: { kind: "originPoint" } }] }, "required");
    await issue({ closed: true }, "notAllowed");
    await issue({ guide: "rails" }, "required");
    await issue({ guide: "centreLine" }, "required");
    await issue({ guide: "centreLine", rails: [[line("f1", "l1")]] }, "notAllowed");
    await issue({ operation: "join" }, "required");
    await issue({ targets: ["b1"] }, "notAllowed");
    // One section, three rails, a rail link that is no curve: the parameters say so.
    expect(await commands.run("loft.create", { sections: [{ profile: areaA }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("loft.create", { sections, rails: [[line("f1", "l1")], [line("f1", "l2")], [line("f1", "l3")]] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("loft.create", { sections, rails: [[{ kind: "originAxis", axis: "x" }]] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("loft.create", { sections, guide: "spiral" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("loft.create", { sections, operation: "cut", targets: ["b9"] })).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step (sections that cannot be matched)", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "loft" ? { code: "loft_incompatible", message: "refused (test)", refs: ["f1", "f9"] } : null) });
    store.commit(twoSketches());
    const before = store.getSnapshot();
    expect(await commands.run("loft.create", { sections })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "loft_incompatible" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step, and refuse a step that is not a loft", async () => {
    const { commands, store } = setup();
    store.commit(twoSketches());
    const made = okResult<{ feature: string; body: string }>(await commands.run("loft.create", { sections }));
    const depth = undoDepth(store);
    okResult(await commands.run("loft.edit", { feature: made.feature, rails: [[line("f1", "l2")]] }));
    const doc = store.getSnapshot();
    expect(doc.timeline.filter((f) => f.type === "loft")).toHaveLength(1);
    expect(doc.timeline.find((f) => f.id === made.feature)).toMatchObject({ guide: "rails", rails: [{ curves: [line("f1", "l2")] }], sections, body: made.body });
    expect(undoDepth(store)).toBe(depth + 1);
    // Back to free: the rails go.
    okResult(await commands.run("loft.edit", { feature: made.feature, guide: "none" }));
    expect(store.getSnapshot().timeline.find((f) => f.id === made.feature)).not.toHaveProperty("rails");
    expect(await commands.run("loft.edit", { feature: "f99", ruled: true })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("what a click in the view means", () => {
  const doc = twoSketches();
  const world = { bodies: [], timeline: doc.timeline, stepType: (id: string) => doc.timeline.find((f) => f.id === id)?.type };
  // The view numbers the curves of a sketch by the digits of their ids ("l2" is 2).
  const curve = (sketchId: string, n: number) => ({ kind: "sketch", sketchId, entityId: n }) as const;

  it("an area is a section, a curve of a chosen outline sets the start at the curve's start, a circle there has none", () => {
    expect(loftClick({ kind: "profile", sketchId: "f1", regionId: "r" } as never, areaA, world, [], "none")).toEqual({ kind: "profile", profile: areaA });
    expect(loftClick(curve("f9", 2), null, world, sections, "none")).toEqual({ kind: "start", section: 1, start: sketchPoint("f9", "p2") });
    expect(loftClick(curve("f1", 4), null, world, sections, "rails")).toEqual({ kind: "start", section: 0, start: sketchPoint("f1", "p4") });
  });

  it("any other curve is a link of the guide when one is chosen, and refused without one; a corner is a point section", () => {
    expect(loftClick(curve("f1", 1), null, world, [{ profile: areaB }], "rails")).toMatchObject({ kind: "guide" });
    expect(loftClick(curve("f1", 1), null, world, [{ profile: areaB }], "none")).toEqual({ kind: "refused", why: "noGuide" });
    expect(loftClick({ kind: "face", bodyId: "b1", faceId: 0 }, null, world, sections, "rails")).toEqual({ kind: "refused", why: "notUsable" });
    expect(loftClick({ kind: "construction", stepId: "f1" }, null, world, sections, "none")).toEqual({ kind: "refused", why: "notUsable" });
  });

  it("reads the outline of a region key and the start of a piece the region cut at a point", () => {
    expect(outlineIds("l1,l2,l3[p2~p7]|c1")).toEqual(["l1", "l2", "l3[p2~p7]"]);
    const sketch = doc.timeline.find((f): f is SketchFeature => f.id === "f1" && f.type === "sketch")!;
    expect(startPointOn(sketch, "l1,l2,l3[p7~p4],l4", "l3")).toBe("p7");
    expect(startPointOn(sketch, "l1,l2,l3[l2*l5~p4],l4", "l3")).toBeNull();
    expect(startPointOn(sketch, "l1,l2,l4", "l3")).toBeNull();
    const withCircle = { ...sketch, sketch: { ...sketch.sketch, points: [...sketch.sketch.points, { id: "pc", x: 0, y: 0 }], circles: [{ id: "c1", center: "pc", radius: 5, construction: false }] } } as SketchFeature;
    expect(startPointOn(withCircle, "c1", "c1")).toBeNull();
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(twoSketches());
    const host = hostOf(model, { step: (n) => `Erhebung${n}`, body: (n) => `Körper${n}` });
    return { command: new LoftCommand(host), store };
  }
  const steps = (store: ReturnType<typeof make>["store"]) => store.getSnapshot().timeline.filter((f): f is LoftFeature => f.type === "loft");
  const world = () => ({ bodies: [], timeline: twoSketches().timeline });
  const click = (sketchId: string, n: number) => ({ kind: "sketch", sketchId, entityId: n }) as const;

  it("opens empty, cannot confirm until two sections are chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", sections: [], invalid: { kind: "fewSections" } });
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    expect(command.toggleProfile(areaA)).toBe("added");
    expect(command.getState().invalid).toMatchObject({ kind: "fewSections" });
    expect(command.toggleProfile(areaB)).toBe("added");
    expect(command.toggleStart(0, sketchPoint("f1", "p2"))).toBe("set");
    command.setRuled(true);
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toMatchObject([{ name: "Erhebung1", ruled: true, sections: [{ profile: areaA, start: sketchPoint("f1", "p2") }, { profile: areaB }] }]);
  });

  it("takes areas in the order of the clicks, a second click takes one out, and a start point goes with a second click on it", () => {
    const { command } = make();
    command.begin({ profiles: [areaB] });
    command.toggleProfile(areaA);
    expect(command.getState().sections).toEqual([{ profile: areaB }, { profile: areaA }]);
    command.moveSection(1, 0);
    expect(command.getState().sections).toEqual(sections);
    command.toggleStart(1, sketchPoint("f9", "p1"));
    expect(command.toggleStart(1, sketchPoint("f9", "p1"))).toBe("removed");
    expect(command.getState().sections).toEqual(sections);
    expect(command.toggleProfile(areaA)).toBe("removed");
    expect(command.getState().sections).toEqual([{ profile: areaB }]);
    command.cancel();
  });

  it("puts a point at the end (an area added later goes before it), then at the start, and refuses a third", () => {
    const { command } = make();
    command.begin({ profiles: [areaA] });
    expect(command.togglePoint(corner)).toBe("added");
    command.toggleProfile(areaB);
    expect(command.getState().sections).toEqual([{ profile: areaA }, { profile: areaB }, { point: corner }]);
    expect(command.togglePoint({ kind: "originPoint" })).toBe("added");
    expect(command.getState().sections[0]).toEqual({ point: { kind: "originPoint" } });
    expect(command.togglePoint({ kind: "construction", step: "f50" })).toBe("endsTaken");
    expect(command.togglePoint(corner)).toBe("removed");
    command.cancel();
  });

  it("a point section switches closing off", () => {
    const { command } = make();
    command.begin({ profiles: [areaA, areaB, { sketch: "f1", region: "x" }] });
    command.setClosed(true);
    expect(command.getState().closed).toBe(true);
    command.togglePoint(corner);
    expect(command.getState().closed).toBe(false);
    command.cancel();
  });

  it("builds rails from the clicks into the active rail, offers a second one, and commits both", async () => {
    const { command, store } = make();
    command.begin({ profiles: [areaA, areaB] });
    expect(command.clickGuide(click("f1", 1), world())).toBe("notUsable");
    command.setGuide("rails");
    expect(command.getState().invalid).toMatchObject({ kind: "noRail" });
    expect(command.clickGuide(click("f1", 1), world())).toBe("added");
    command.setActiveRail(1);
    expect(command.clickGuide(click("f9", 3), world())).toBe("added");
    expect(command.getState().rails).toEqual([[line("f1", "l1")], [line("f9", "l3")]]);
    await command.confirm();
    expect(steps(store)[0]).toMatchObject({ guide: "rails", rails: [{ curves: [line("f1", "l1")] }, { curves: [line("f9", "l3")] }] });
  });

  it("drops a second rail entirely when it is cleared, and takes the centre line from the clicks", async () => {
    const { command, store } = make();
    command.begin({ profiles: [areaA, areaB] });
    command.setGuide("rails");
    command.clickGuide(click("f1", 1), world());
    command.setActiveRail(1);
    command.clearRail(1);
    expect(command.getState()).toMatchObject({ rails: [[line("f1", "l1")]], activeRail: 0 });
    command.setGuide("centreLine");
    expect(command.getState().invalid).toMatchObject({ kind: "noCentreLine" });
    command.clickGuide(click("f1", 2), world());
    await command.confirm();
    expect(steps(store)[0]).toMatchObject({ guide: "centreLine", centreLine: [line("f1", "l2")] });
    expect(steps(store)[0]).not.toHaveProperty("rails");
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin({ profiles: [areaA, areaB] });
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, sections, guide: "none", ruled: false });
    command.setRuled(true);
    await command.confirm();
    expect(steps(store)).toHaveLength(1);
    expect(steps(store)[0]).toMatchObject({ ruled: true });
  });

  it("turns a new body into a cut with the target chosen", async () => {
    const { command, store } = make();
    command.begin({ profiles: [areaA, areaB] });
    command.setOperation("cut", ["b1"]);
    expect(command.getState().invalid).toMatchObject({ kind: "noTarget" });
    command.setTargets(["b1"]);
    await command.confirm();
    expect(steps(store)[0]).toMatchObject({ operation: "cut", body: "b1" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
  });
});
