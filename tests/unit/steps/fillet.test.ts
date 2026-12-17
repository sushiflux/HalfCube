// The fillet step: its register entry, the form of a set (radius, linear, support points), the step as a document value, the document
// rules, the commands `fillet.create` and `fillet.edit`, the dialog command with its sets and its picks against the body before the step, and the
// describer "Drücken/Ziehen" asks about a fillet face. The edges are only references: nothing here works out geometry (the engine's side is
// engine/tests/unit/features/fillet_test.cpp and fillet_naming_test.cpp; the app's documents against the real engine are in
// tests/unit/engine/fillet-engine.test.ts and the contract rows in tests/unit/engine/kind-rules-contract.test.ts).
import { afterEach, describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { BodyEdgeRef, FilletFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import type { ChainBody } from "../../../app/src/steps/common/edge-chain.ts";
import { FilletCommand, type CommittedStep } from "../../../app/src/steps/fillet/command.ts";
import { filletSetOfFace, openFilletSetOfFace, requestFilletEdit, subscribeFilletEditRequests, takeFilletEditRequest } from "../../../app/src/steps/fillet/describe.ts";
import { draftOfSet, filletFeature, filletSet, modeOf, withFillet } from "../../../app/src/steps/fillet/feature.ts";
import { defaultSetForm, fieldPath, percentText, pointKey, readSetForm, reversedForm, setFormOf, type SetForm } from "../../../app/src/steps/fillet/form.ts";
import { fieldErrorText, firstFieldError, messageReserve, pickRefusalKey } from "../../../app/src/steps/fillet/messages.ts";
import { baseEdgeOf, edgeRefsOfSelection, roundedEdgeCount, setMarks, type PickWorld, type ShownBody } from "../../../app/src/steps/fillet/pick-world.ts";
import { FILLET_RANK, MIN_FILLET_RADIUS_MM } from "../../../app/src/steps/fillet/spec.ts";
import { defaultDraft, defaultSetDraft, draftOf, hostOf } from "../../../app/src/steps/fillet/start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const en: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);
const ctx = { settings: KIND_SAMPLES.box().settings, decimalComma: false };
const mm = (value: number) => ({ value, unit: "mm" as const });
const lateral: BodyEdgeRef = { body: "b1", edge: "f2:lateral:p1" };
const lateral2: BodyEdgeRef = { body: "b1", edge: "f2:lateral:p2" };
const top: BodyEdgeRef = { body: "b1", edge: "f2:end:l1" };

/** The box of the samples: b1 (extrusion f2, 60 x 40 x 10) and b2 (box f10). */
const twoBodies = (): HalfCubeDocument => KIND_SAMPLES.box();
const fillets = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is FilletFeature => f.type === "fillet");
const step = (sets: Parameters<typeof filletFeature>[0]["sets"], rest: Partial<FilletFeature> = {}) => filletFeature({ id: "f11", name: "Abrunden1", sets }, { component: "root", ...rest });

/** A form with one field's text changed. */
function typed(form: SetForm, key: "radius" | "end", text: string): SetForm {
  return { ...form, [key]: { ...form[key], text } };
}
function typedPoint(form: SetForm, k: number, part: "at" | "radius", text: string): SetForm {
  return { ...form, points: form.points.map((p, i) => (i === k ? { ...p, [part]: { ...p[part], text } } : p)) };
}

describe("the register", () => {
  it("is a button of the group Ändern after Drücken/Ziehen, and has its commands", () => {
    const d = descriptorOf("fillet")!;
    expect(d.toolbar).toMatchObject({ group: "modify", button: true, rank: FILLET_RANK, repeatable: true });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the form of a set", () => {
  it("starts every radius at 10 mm, with one support point in the middle", () => {
    const form = defaultSetForm(ctx);
    expect(form.radius.text).toBe("10");
    expect(form.end.text).toBe("10");
    expect(form.points.map((p) => [p.at.text, p.radius.text])).toEqual([["50", "10"]]);
    expect(readSetForm(form, "constant", ctx)).toEqual({ radius: mm(10), errors: {} });
    expect(readSetForm(form, "linear", ctx)).toEqual({ radius: mm(10), variable: { kind: "linear", end: mm(10) }, errors: {} });
    expect(readSetForm(form, "points", ctx)).toEqual({ radius: mm(10), variable: { kind: "points", points: [{ at: 0.5, radius: mm(10) }] }, errors: {} });
    expect(defaultDraft([lateral])).toEqual({ sets: [{ edges: [lateral], radius: mm(10) }] });
  });

  it("refuses a radius of 0 or below the smallest, and says which field", () => {
    const form = defaultSetForm(ctx);
    expect(readSetForm(typed(form, "radius", "0"), "constant", ctx).errors).toMatchObject({ radius: { kind: "parse", parse: { error: "notPositive" } } });
    expect(readSetForm(typed(form, "radius", "0.0005"), "constant", ctx).errors).toEqual({ radius: { kind: "tooSmall" } });
    expect(readSetForm(typed(form, "radius", String(MIN_FILLET_RADIUS_MM)), "constant", ctx)).toEqual({ radius: mm(MIN_FILLET_RADIUS_MM), errors: {} });
    expect(readSetForm(typed(form, "end", "-2"), "linear", ctx).errors).toMatchObject({ end: { kind: "parse", parse: { error: "notPositive" } } });
    // A field of another course is not read.
    expect(readSetForm(typed(form, "end", "abc"), "constant", ctx).errors).toEqual({});
  });

  it("reads a place as a percentage of the chain, from 0 to 100, each after the one before", () => {
    let form = defaultSetForm(ctx);
    form = { ...form, points: [form.points[0]!, { ...form.points[0]! }] };
    form = typedPoint(typedPoint(form, 0, "at", "25"), 1, "at", "75");
    form = typedPoint(form, 1, "radius", "4");
    expect(readSetForm(form, "points", ctx)).toEqual({ radius: mm(10), variable: { kind: "points", points: [{ at: 0.25, radius: mm(10) }, { at: 0.75, radius: mm(4) }] }, errors: {} });
    expect(readSetForm(typedPoint(form, 1, "at", "120"), "points", ctx).errors).toEqual({ [pointKey(1, "at")]: { kind: "atRange" } });
    expect(readSetForm(typedPoint(form, 1, "at", "-1"), "points", ctx).errors).toEqual({ [pointKey(1, "at")]: { kind: "atRange" } });
    expect(readSetForm(typedPoint(form, 1, "at", "25"), "points", ctx).errors).toEqual({ [pointKey(1, "at")]: { kind: "atOrder" } });
    expect(readSetForm(typedPoint(form, 0, "at", "abc"), "points", ctx).errors).toMatchObject({ [pointKey(0, "at")]: { kind: "parse" } });
    expect(readSetForm(typedPoint(form, 1, "radius", "0"), "points", ctx).errors).toMatchObject({ [pointKey(1, "radius")]: { kind: "parse" } });
    // The ends of the chain are places too.
    expect(readSetForm(typedPoint(typedPoint(form, 0, "at", "0"), 1, "at", "100"), "points", ctx).variable).toEqual({ kind: "points", points: [{ at: 0, radius: mm(10) }, { at: 1, radius: mm(4) }] });
  });

  it("keeps the exact value of a text the program wrote, reads a formula and keeps its text, and writes a decimal comma where the language does", () => {
    const stored = setFormOf({ edges: [lateral], radius: { value: 38.1, unit: "mm", expression: "1.5 in" }, variable: { kind: "points", points: [{ at: 1 / 3, radius: mm(2.5) }] } }, ctx);
    expect(stored.radius.text).toBe("1.5 in");
    expect(stored.points[0]!.at.text).toBe("33.3333");
    expect(readSetForm(stored, "points", ctx)).toEqual({ radius: { value: 38.1, unit: "mm", expression: "1.5 in" }, variable: { kind: "points", points: [{ at: 1 / 3, radius: mm(2.5) }] }, errors: {} });
    expect(readSetForm(typed(defaultSetForm(ctx), "radius", "2 + 1.5"), "constant", ctx).radius).toMatchObject({ value: 3.5, unit: "mm", expression: expect.stringContaining("2 + 1.5") });
    const comma = { settings: ctx.settings, decimalComma: true };
    expect(percentText(0.125, true)).toBe("12,5");
    expect(readSetForm(typedPoint(typed(defaultSetForm(comma), "radius", "1,5"), 0, "at", "12,5"), "points", comma)).toEqual({ radius: mm(1.5), variable: { kind: "points", points: [{ at: 0.125, radius: mm(10) }] }, errors: {} });
  });

  it("swaps start and end: a linear course exchanges its radii, points are mirrored along the chain", () => {
    const form = typed(typed(defaultSetForm(ctx), "radius", "2"), "end", "5");
    expect(readSetForm(reversedForm(form, "linear", ctx), "linear", ctx)).toMatchObject({ radius: mm(5), variable: { kind: "linear", end: mm(2) } });
    let points = defaultSetForm(ctx);
    points = { ...points, points: [points.points[0]!, { ...points.points[0]! }] };
    points = typedPoint(typedPoint(typedPoint(points, 0, "at", "20"), 1, "at", "60"), 1, "radius", "3");
    expect(readSetForm(reversedForm(points, "points", ctx), "points", ctx).variable).toEqual({ kind: "points", points: [{ at: 0.4, radius: mm(3) }, { at: 0.8, radius: mm(10) }] });
    expect(reversedForm(form, "constant", ctx)).toBe(form);
  });

  it("names the formula slot of each radius, and none for a place", () => {
    expect(fieldPath(1, "radius")).toEqual(["sets", "1", "radius"]);
    expect(fieldPath(0, "end")).toEqual(["sets", "0", "variable", "end"]);
    expect(fieldPath(0, pointKey(2, "radius"))).toEqual(["sets", "0", "variable", "points", "2", "radius"]);
    expect(fieldPath(0, pointKey(2, "at"))).toBeNull();
  });
});

describe("the step as a document value", () => {
  it("stores the sets with their course, and nothing for a constant radius", () => {
    const f = step([
      { edges: [lateral], radius: mm(2) },
      { edges: [top], radius: mm(1), variable: { kind: "linear", end: mm(3) } },
    ]);
    expect(f).toMatchObject({ id: "f11", type: "fillet", component: "root", sets: [{ edges: [lateral], radius: mm(2) }, { edges: [top], radius: mm(1), variable: { kind: "linear", end: mm(3) } }] });
    expect("variable" in f.sets[0]!).toBe(false);
    expect(modeOf(f.sets[0]!)).toBe("constant");
    expect(modeOf(f.sets[1]!)).toBe("linear");
    expect(draftOfSet(f.sets[1]!)).toEqual({ edges: [top], radius: mm(1), variable: { kind: "linear", end: mm(3) } });
    expect(draftOf(f)).toEqual({ sets: f.sets.map(draftOfSet) });
    // The stored set is a copy: the draft can change without touching the document.
    const draft = { edges: [lateral], radius: mm(2) };
    expect(filletSet(draft).edges).not.toBe(draft.edges);
  });

  it("is added at the end of the timeline, replaced in place, makes no body, and keeps what the dialog does not carry", () => {
    const doc = withFillet(twoBodies(), step([{ edges: [lateral], radius: mm(2) }]));
    expect(doc.timeline.at(-1)).toMatchObject({ id: "f11", type: "fillet" });
    const bodies = (d: HalfCubeDocument) => d.components.flatMap((c) => c.bodies.map((b) => b.id));
    expect(bodies(doc)).toEqual(bodies(twoBodies()));
    const again = withFillet(doc, step([{ edges: [lateral], radius: mm(3) }], { suppressed: true }));
    expect(fillets(again)).toHaveLength(1);
    expect(fillets(again)[0]).toMatchObject({ suppressed: true, sets: [{ radius: mm(3) }] });
  });

  it("is refused by the document check for what no fillet can be", () => {
    const problems = (sets: Parameters<typeof step>[0]) => stepProblems(withFillet(twoBodies(), step(sets)), "fillet").join(" ");
    expect(problems([{ edges: [lateral], radius: mm(2) }])).toBe("");
    expect(problems([{ edges: [lateral], radius: mm(0.0005) }])).toMatch(/at least 0\.001 mm/);
    expect(problems([{ edges: [lateral], radius: mm(2), variable: { kind: "linear", end: mm(0) } }])).toMatch(/variable\.end/);
    expect(problems([{ edges: [lateral], radius: mm(2), variable: { kind: "points", points: [{ at: 1.2, radius: mm(1) }] } }])).toMatch(/from 0 \(its start\) to 1/);
    expect(problems([{ edges: [lateral], radius: mm(2), variable: { kind: "points", points: [{ at: 0.6, radius: mm(1) }, { at: 0.4, radius: mm(1) }] } }])).toMatch(/not after the point before/);
    expect(problems([{ edges: [lateral], radius: mm(2) }, { edges: [lateral], radius: mm(3) }])).toMatch(/another set names/);
    expect(problems([{ edges: [lateral, { body: "b2", edge: "f10:end:l1" }], radius: mm(2) }])).not.toBe("");
  });
});

describe("the commands", () => {
  it("create a fillet of 10 mm by default as one undo step, which makes no body", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("fillet.create", { sets: [{ edges: [lateral] }] }));
    expect(r.body).toBe("b1");
    expect(undoDepth(store)).toBe(depth + 1);
    expect(fillets(store.getSnapshot())).toMatchObject([{ id: r.feature, name: "Abrunden1", sets: [{ edges: [lateral], radius: mm(10) }] }]);
    expect(store.getSnapshot().components.flatMap((c) => c.bodies)).toHaveLength(2);
  });

  it("take several sets, a linear course and support points as given", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    okResult(
      await commands.run("fillet.create", {
        sets: [
          { edges: [lateral], radius: "2 mm" },
          { edges: [lateral2], radius: "1 mm", end: "3 mm" },
          { edges: [top], radius: "1 mm", points: [{ at: 0.25, radius: "2 mm" }, { at: 0.75, radius: "0.5 mm" }] },
        ],
      }),
    );
    expect(fillets(store.getSnapshot())[0]!.sets).toEqual([
      { edges: [lateral], radius: mm(2) },
      { edges: [lateral2], radius: mm(1), variable: { kind: "linear", end: mm(3) } },
      { edges: [top], radius: mm(1), variable: { kind: "points", points: [{ at: 0.25, radius: mm(2) }, { at: 0.75, radius: mm(0.5) }] } },
    ]);
  });

  it("refuse values and references that cannot be a fillet, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const before = store.getSnapshot();
    const issue = async (set: Record<string, unknown>, code: string) =>
      expect(await commands.run("fillet.create", { sets: [{ edges: [lateral], ...set }] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ radius: "0.0005 mm" }, "tooSmall");
    await issue({ end: "0.0001 mm" }, "tooSmall");
    await issue({ end: "2 mm", points: [{ at: 0.5, radius: "1 mm" }] }, "notAllowed");
    await issue({ course: "constant", end: "2 mm" }, "notAllowed");
    await issue({ points: [{ at: 0.6, radius: "1 mm" }, { at: 0.4, radius: "1 mm" }] }, "order");
    expect(await commands.run("fillet.create", { sets: [{ edges: [lateral], radius: "0 mm" }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("fillet.create", { sets: [{ edges: [lateral], points: [{ at: 1.5, radius: "1 mm" }] }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("fillet.create", { sets: [{ edges: [] }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("fillet.create", { sets: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("fillet.create", { sets: [{ edges: [lateral] }, { edges: [lateral] }] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "duplicate" }] } } });
    expect(await commands.run("fillet.create", { sets: [{ edges: [lateral, { body: "b2", edge: "f10:end:l1" }] }] })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ code: "oneBody" }] } },
    });
    expect(await commands.run("fillet.create", { sets: [{ edges: [{ body: "b9", edge: "f2:end:l1" }] }] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("are not available without a body, and edit not without a fillet step", async () => {
    const { commands } = setup();
    expect(await commands.run("fillet.create", { sets: [{ edges: [lateral] }] })).toMatchObject({ ok: false, error: { code: "unavailable" } });
    expect(await commands.run("fillet.edit", { feature: "f11" })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "fillet" ? { code: "fillet_failed", message: "refused (test)", refs: [s.id], values: { radius: 45, set: 1 } } : null) });
    store.commit(twoBodies());
    const before = store.getSnapshot();
    expect(await commands.run("fillet.create", { sets: [{ edges: [lateral], radius: "45 mm" }] })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "fillet_failed" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit replaces the sets in place as one undo step, keeps a course and a formula it does not change, and says what is wrong with a step that is none", async () => {
    const { commands, store } = setup();
    store.commit(withFillet(twoBodies(), step([{ edges: [lateral], radius: { value: 4, unit: "mm", expression: "2 * 2" }, variable: { kind: "linear", end: mm(1) } }])));
    const depth = undoDepth(store);
    // Only new edges: the old set's radius, formula and course stay.
    okResult(await commands.run("fillet.edit", { feature: "f11", sets: [{ edges: [lateral2] }] }));
    expect(fillets(store.getSnapshot())[0]!.sets).toEqual([{ edges: [lateral2], radius: { value: 4, unit: "mm", expression: "2 * 2" }, variable: { kind: "linear", end: mm(1) } }]);
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("fillet.edit", { feature: "f11", sets: [{ edges: [lateral2], course: "constant", radius: "3 mm" }, { edges: [top] }] }));
    expect(fillets(store.getSnapshot())[0]!.sets).toEqual([{ edges: [lateral2], radius: mm(3) }, { edges: [top], radius: mm(10) }]);
    expect(fillets(store.getSnapshot())).toHaveLength(1);
    expect(await commands.run("fillet.edit", { feature: "f99" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("fillet.edit", { feature: "f11", sets: [{ edges: [lateral], radius: "0.0001 mm" }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});

// ---- the picks against the body before the step ------------------------------------------------------------------------------------

/** b1 as the steps before the fillet left it: a top outline that is one tangent chain (0..2), a lone edge (3), a cut edge in two pieces (4, 5). */
const BASE: ChainBody[] = [
  {
    id: "b1",
    preview: false,
    edges: [
      { name: "f2:end:l1", chain: 1, pointStart: 0, pointCount: 2 },
      { name: "f3:fillet:f2:lateral:p2|f2:end", chain: 1, pointStart: 0, pointCount: 2 },
      { name: "f2:end:l2", chain: 1, pointStart: 0, pointCount: 2 },
      { name: "f2:lateral:p1", pointStart: 0, pointCount: 2 },
      { name: "f2:start:l3#1", pointStart: 0, pointCount: 2 },
      { name: "f2:start:l3#2", pointStart: 0, pointCount: 2 },
    ],
  },
  { id: "b2", preview: false, edges: [{ name: "f10:end:l1", pointStart: 0, pointCount: 2 }] },
];

/** What the view shows while the step (f11 unless said) rounds the lone edge: that edge is gone, its fillet face and a corner face are there, the rest as before. */
const shownFor = (id: string): ShownBody[] => [
  {
    id: "b1",
    edges: [BASE[0]!.edges[0]!, BASE[0]!.edges[1]!, BASE[0]!.edges[2]!, { name: `${id}:edge:f2:end|${id}:fillet:f2:lateral:p1`, pointStart: 0, pointCount: 2 }, BASE[0]!.edges[4]!, BASE[0]!.edges[5]!],
    faces: [
      { name: "f2:end", surface: "plane", triangleStart: 0, triangleCount: 1 },
      { name: `${id}:fillet:f2:lateral:p1`, surface: "cylinder", triangleStart: 0, triangleCount: 1 },
      { name: `${id}:corner:f2:end:p1`, surface: "sphere", triangleStart: 0, triangleCount: 1 },
    ],
  },
  { id: "b2", edges: BASE[1]!.edges, faces: [] },
];
const SHOWN = shownFor("f11");

const world: PickWorld = { featureId: "f11", base: BASE };
const edge = (edgeId: number, bodyId = "b1") => ({ kind: "edge" as const, bodyId, edgeId });
const face = (faceId: number, bodyId = "b1") => ({ kind: "face" as const, bodyId, faceId });

describe("the picks against the body before the step", () => {
  it("translate an edge by its name and a fillet face to the edge it was made from; refuse what the step made and a corner", () => {
    expect(baseEdgeOf(edge(0), SHOWN, world)).toEqual({ ref: edge(0) });
    expect(baseEdgeOf(face(1), SHOWN, world)).toEqual({ ref: edge(3) });
    expect(baseEdgeOf(face(2), SHOWN, world)).toEqual({ refusal: "corner" });
    expect(baseEdgeOf(edge(3), SHOWN, world)).toEqual({ refusal: "madeByStep" });
    expect(baseEdgeOf(face(0), SHOWN, world)).toEqual({ refusal: "notEdge" });
    expect(baseEdgeOf({ kind: "vertex", bodyId: "b1", vertexId: 0 } as never, SHOWN, world)).toEqual({ refusal: "notEdge" });
  });

  it("mark what the sets round: the edges still there with their whole chain, the fillet face of the edge the preview rounded", () => {
    const marks = setMarks([{ edges: [{ body: "b1", edge: "f2:end:l2" }] }, { edges: [{ body: "b1", edge: "f2:lateral:p1" }] }], SHOWN, world);
    expect(marks).toEqual([edge(0), edge(1), edge(2), face(1)]);
    expect(roundedEdgeCount({ edges: [{ body: "b1", edge: "f2:end:l1" }] }, world)).toBe(3);
    expect(roundedEdgeCount({ edges: [{ body: "b1", edge: "f2:start:l3" }] }, world)).toBe(2);
  });

  it("take the selection as the first set: one name per chain, of the first selected edge's body", () => {
    expect(edgeRefsOfSelection([edge(0), edge(2), face(1), edge(0, "b2"), edge(4)], SHOWN, world)).toEqual([
      { body: "b1", edge: "f2:end:l1" },
      { body: "b1", edge: "f2:start:l3#1" },
    ]);
  });
});

describe("the dialog command", () => {
  function make(onCommitted?: (step: CommittedStep) => void) {
    const { model, store, engine } = setup();
    store.commit(twoBodies());
    const host = hostOf(model, { step: (n) => `Abrunden${n}` });
    const command = new FilletCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings, ...(onCommitted ? { onCommitted } : {}) });
    return { command, store, engine };
  }

  it("opens with one set of 10 mm waiting for edges, picks whole chains, and commits once as one undo step", async () => {
    const done: CommittedStep[] = [];
    const { command, store } = make((s) => done.push(s));
    const depth = undoDepth(store);
    command.begin({ base: BASE });
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", active: 0, baseReady: true, invalid: { kind: "noEdges" } });
    expect(command.getState().sets).toMatchObject([{ edges: [], mode: "constant" }]);
    await command.confirm();
    expect(fillets(store.getSnapshot())).toHaveLength(0);
    // A click on the middle edge of the chain names it; a click on another edge of that chain takes the chain out again.
    expect(command.pickEdge(edge(1), SHOWN)).toBe("added");
    expect(command.getState().sets[0]!.edges).toEqual([{ body: "b1", edge: "f3:fillet:f2:lateral:p2|f2:end" }]);
    expect(command.pickEdge(edge(2), SHOWN)).toBe("removed");
    expect(command.getState().sets[0]!.edges).toEqual([]);
    expect(command.pickEdge(edge(0), SHOWN)).toBe("added");
    expect(command.pickEdge(edge(0, "b2"), SHOWN)).toBe("otherBody");
    expect(command.getState().invalid).toBeNull();
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(fillets(store.getSnapshot())).toMatchObject([{ name: "Abrunden1", sets: [{ edges: [{ body: "b1", edge: "f2:end:l1" }], radius: mm(10) }] }]);
    expect(undoDepth(store)).toBe(depth + 1);
    expect(done).toMatchObject([{ bodyId: "b1", mode: "create" }]);
  });

  it("starts with the selected edges, keeps a second set for the next clicks, and waits for an empty set to be filled or taken out", async () => {
    const { command, store } = make();
    command.begin({ edges: [lateral], base: BASE });
    const SHOWN = shownFor(command.getState().featureId!);
    command.addSet();
    expect(command.getState()).toMatchObject({ active: 1, invalid: { kind: "emptySet", set: 2 } });
    await command.confirm();
    expect(fillets(store.getSnapshot())).toHaveLength(0);
    expect(command.pickEdge(edge(4), SHOWN)).toBe("added");
    expect(command.getState().sets[1]!.edges).toEqual([{ body: "b1", edge: "f2:start:l3#1" }]);
    command.setText(1, "radius", "3");
    // The chain of the first set cannot join the second: a click on it takes it out of the first.
    command.activate(1);
    expect(command.pickEdge(face(1), SHOWN)).toBe("removed");
    expect(command.getState().sets[0]!.edges).toEqual([]);
    command.removeSetAt(0);
    expect(command.getState()).toMatchObject({ active: 0, invalid: null });
    await command.confirm();
    expect(fillets(store.getSnapshot())[0]!.sets).toEqual([{ edges: [{ body: "b1", edge: "f2:start:l3#1" }], radius: mm(3) }]);
  });

  it("refuses a radius of 0 typed by hand: no step, and the field says why", async () => {
    const { command, store } = make();
    command.begin({ edges: [lateral], base: BASE });
    command.setText(0, "radius", "0");
    expect(command.getState().sets[0]!.errors).toMatchObject({ radius: { kind: "parse", parse: { error: "notPositive" } } });
    expect(command.getState().touched).toBe(true);
    await command.confirm();
    expect(fillets(store.getSnapshot())).toHaveLength(0);
    expect(command.getState().phase).toBe("dialog");
    expect(firstFieldError(de, command.getState().sets, true)).toBe("Radius muss größer als 0 sein.");
  });

  it("switches the course, the number of points and swaps start and end, all into the step", async () => {
    const { command, store } = make();
    command.begin({ edges: [lateral], base: BASE });
    command.setMode(0, "linear");
    command.setText(0, "radius", "2");
    command.setText(0, "end", "5");
    command.reverse(0);
    expect(command.getState().sets[0]!.form.radius.text).toBe("5");
    command.setMode(0, "points");
    command.setPointCount(0, 3);
    expect(command.getState().sets[0]!.form.points.map((p) => p.at.text)).toEqual(["50", "75", "87.5"]);
    command.setPointCount(0, 2);
    command.setText(0, pointKey(1, "radius"), "1");
    await command.confirm();
    expect(fillets(store.getSnapshot())[0]!.sets[0]).toEqual({ edges: [lateral], radius: mm(5), variable: { kind: "points", points: [{ at: 0.5, radius: mm(5) }, { at: 0.75, radius: mm(1) }] } });
  });

  it("cancel and Esc leave the document as it was", () => {
    const { command, store } = make();
    const before = store.getSnapshot();
    command.begin({ edges: [lateral], base: BASE });
    command.setText(0, "radius", "4");
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot()).toBe(before);
  });

  it("edits a step with its sets and their course, chooses the set asked for, or the set of an edge once the body before the step is known", async () => {
    const { command, store } = make();
    store.commit(
      withFillet(
        store.getSnapshot(),
        step([
          { edges: [lateral], radius: mm(2) },
          { edges: [{ body: "b1", edge: "f2:end:l1" }], radius: mm(1), variable: { kind: "linear", end: mm(3) } },
        ]),
      ),
    );
    command.edit("f11", { set: 1 });
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: "f11", active: 1 });
    expect(command.getState().sets.map((s) => s.mode)).toEqual(["constant", "linear"]);
    command.cancel();
    // An edge the chain of set 2 took along (not named by it): its set is found from the chain once the body before the step is there.
    command.edit("f11", { edge: "f2:end:l2" });
    expect(command.getState().active).toBe(0);
    command.setBase(BASE);
    expect(command.getState().active).toBe(1);
    command.cancel();
    expect(() => command.edit("f99")).toThrow(/no fillet step "f99"/);
    // "Neu wählen": every set is emptied at once.
    command.edit("f11", { repick: true });
    expect(command.getState().sets.map((s) => s.edges)).toEqual([[], []]);
    command.cancel();
  });
});

describe("the describer for Drücken/Ziehen", () => {
  afterEach(() => {
    takeFilletEditRequest();
  });
  const doc = () =>
    withFillet(
      twoBodies(),
      step([
        { edges: [lateral], radius: mm(2) },
        { edges: [{ body: "b1", edge: "f2:start:l3" }, { body: "b1", edge: "f3:edge:f2:end|f3:fillet:f2:lateral:p3" }], radius: mm(1) },
      ]),
    );

  it("finds the step and the set of a fillet face, also of a piece and of an edge whose name holds a bar", () => {
    expect(filletSetOfFace(doc(), "f11:fillet:f2:lateral:p1")).toEqual({ featureId: "f11", set: 0, edge: "f2:lateral:p1", corner: null });
    // A piece of a cut edge, and a piece of the fillet face that a later cut split.
    expect(filletSetOfFace(doc(), "f11:fillet:f2:start:l3#2")).toEqual({ featureId: "f11", set: 1, edge: "f2:start:l3#2", corner: null });
    expect(filletSetOfFace(doc(), "f11:fillet:f2:lateral:p1#1")).toMatchObject({ set: 0 });
    expect(filletSetOfFace(doc(), "f11:fillet:f3:edge:f2:end|f3:fillet:f2:lateral:p3")).toMatchObject({ set: 1, edge: "f3:edge:f2:end|f3:fillet:f2:lateral:p3" });
    // A face that a later union joined with another: each joined name counts, the edge name stops where the set's name stops.
    expect(filletSetOfFace(doc(), "f20:side:l1|f11:fillet:f2:lateral:p1")).toMatchObject({ featureId: "f11", set: 0 });
    expect(filletSetOfFace(doc(), "f11:fillet:f2:lateral:p1|f20:end")).toMatchObject({ featureId: "f11", set: 0, edge: "f2:lateral:p1" });
  });

  it("leaves the set open for an edge the chain took along and for a corner, and knows no face no fillet made", () => {
    expect(filletSetOfFace(doc(), "f11:fillet:f2:end:l4")).toEqual({ featureId: "f11", set: null, edge: "f2:end:l4", corner: null });
    expect(filletSetOfFace(doc(), "f11:corner:f2:end:p1")).toEqual({ featureId: "f11", set: null, edge: null, corner: "f2:end:p1" });
    expect(filletSetOfFace(doc(), "f2:end")).toBeNull();
    expect(filletSetOfFace(doc(), "f12:fillet:f2:lateral:p1")).toBeNull();
    expect(filletSetOfFace(twoBodies(), "f11:fillet:f2:lateral:p1")).toBeNull();
  });

  it("asks the fillet's dialog to open the step with the set, once, and does nothing for another face", () => {
    const heard: number[] = [];
    const off = subscribeFilletEditRequests(() => heard.push(1));
    expect(openFilletSetOfFace(doc(), "f2:end")).toBe(false);
    expect(takeFilletEditRequest()).toBeNull();
    expect(openFilletSetOfFace(doc(), "f11:fillet:f2:start:l3#1")).toBe(true);
    expect(heard).toHaveLength(1);
    expect(takeFilletEditRequest()).toEqual({ featureId: "f11", set: 1, edge: "f2:start:l3#1" });
    expect(takeFilletEditRequest()).toBeNull();
    off();
    requestFilletEdit({ featureId: "f11", set: null, edge: null });
    expect(heard).toHaveLength(1);
  });
});

describe("the words", () => {
  it("say every field's error in both languages, with the set when there are several", () => {
    expect(fieldErrorText(de, { kind: "tooSmall" }, "Radius", false, true)).toBe("Radius muss mindestens 0,001 mm betragen.");
    expect(fieldErrorText(en, { kind: "atOrder" }, "Position of point 2", true, false)).toBe("Position of point 2 must lie after the point before it.");
    expect(fieldErrorText(de, { kind: "parse", parse: { ok: false, error: "notANumber", text: "abc" } }, "Lage von Punkt 1", true, true)).toMatch(/keine Zahl/);
    const sets = [
      { mode: "constant" as const, errors: {} },
      { mode: "points" as const, errors: { [pointKey(0, "at")]: { kind: "atRange" as const } } },
    ];
    expect(firstFieldError(de, sets, true)).toBe("Satz 2: Lage von Punkt 1 muss zwischen 0 % und 100 % liegen.");
  });

  it("say why a click did nothing, and nothing for a click that did something", () => {
    expect(pickRefusalKey("added")).toBeNull();
    expect(pickRefusalKey("removed")).toBeNull();
    for (const pick of ["otherBody", "madeByStep", "corner", "notReady", "notEdge"] as const) {
      const key = pickRefusalKey(pick)!;
      expect(de(key)).not.toBe(key);
      expect(en(key)).not.toBe(key);
    }
  });

  it("keep room for every message, and the problem texts of every fillet code in both languages, with the set named", () => {
    const reserve = messageReserve(de, true);
    expect(reserve).toContain(de("steps.fillet.edgesLost"));
    expect(reserve.some((text) => text.startsWith("Satz 12: Lage von Punkt 5"))).toBe(true);
    for (const code of ["fillet_failed", "fillet_sets_failed", "fillet_chain_shared", "fillet_loop_radius", "fillet_edge_unsuitable"]) {
      for (const t of [de, en]) {
        const text = t(`model.problem.${code}` as never, { set: 2, otherSet: 3, refs: "Abrunden1" });
        expect(text).not.toMatch(/\{|model\.problem/);
      }
    }
    expect(de("model.problem.fillet_chain_shared", { set: 1, otherSet: 2 })).toMatch(/Satz 1 und Satz 2/);
    expect(defaultSetDraft()).toEqual({ edges: [], radius: mm(10) });
  });
});
