// SketchEditor.modify and curveOps (model/sketch-editor.ts): a modification module works on the draft, and the editor records its step,
// refuses what would take away a value formulas use, solves and commits the result as ONE undo step; a refusal of the module or of the solver
// leaves the sketch and the undo stack as they were. The modules here are stand-ins brought in through the editor's deps (the real ones come
// with the tool packages); the engine is a stand-in that solves where the sketch is, and answers sketch.curveOps with what the test says.
import { beforeEach, describe, expect, it } from "vitest";
import { documentScope } from "../../../app/src/document/expression-bindings.ts";
import { parseValueInput } from "../../../app/src/document/expression-input.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { SketchData } from "../../../app/src/document/types.ts";
import type { Reply } from "../../../app/src/engine/client.ts";
import { EngineCommandError } from "../../../app/src/engine/errors.ts";
import type { CurveOp, SketchCurveOpsResult } from "../../../app/src/engine/generated/protocol.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import { forEngine } from "../../../app/src/model/engine-input.ts";
import type { EditOutcome } from "../../../app/src/model/editors.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import type { ModifyDraft, ModifyModule } from "../../../app/src/model/sketch-modify.ts";
import { Invalid } from "../../../app/src/model/sketch-shape.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink, type SolveLinkOptions } from "./solve-link.ts";

const mm = (value: number, expression?: string) => ({ value, unit: "mm" as const, ...(expression !== undefined ? { expression } : {}) });

type Apply = (draft: ModifyDraft, input: Record<string, unknown>) => void;
const module = (id: string, step: ModifyModule["step"], apply: Apply): ModifyModule => ({ id, ...(step ? { step } : {}), apply }) as unknown as ModifyModule;

/** A line l1 (p1 to p2) and a circle c1 around p3 with a radius dimension and a coincident constraint. */
function base(): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 10, y: 0 },
      { id: "p3", x: 30, y: 0 },
    ],
    lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }],
    circles: [{ id: "c1", center: "p3", radius: 5, construction: false }],
    constraints: [
      { id: "d1", kind: "radius", refs: ["c1"], number: 0, value: mm(5), driving: true, label: { x: 1, y: 0 } },
      { id: "k1", kind: "horizontal", refs: ["l1"] },
    ],
    steps: [
      { id: "s1", kind: "line", members: ["l1", "p1", "p2"], number: 1 },
      { id: "s2", kind: "circle", members: ["c1", "p3"], number: 1 },
    ],
    shapeCounts: { line: 1, circle: 1 },
  };
}

const modules: Record<string, ModifyModule> = {
  // Moves the end of the line to a new point: a point is added, the line is replaced, the old end goes. One step "trim".
  trim: module("trim", "trim", (d) => {
    const q = d.newPoint(5, 0);
    const line = d.sketch.lines.find((l) => l.id === "l1")!;
    d.replace({ ...line, p2: q });
    d.remove(["p2"]);
  }),
  refuse: module("refuse", "trim", () => {
    throw new Invalid("Nothing to trim.", "trimNoCut");
  }),
  // Makes the circle an arc: the circle goes, every reference to it points at the new arc.
  circleToArc: module("circleToArc", "break", (d) => {
    const start = d.newPoint(35, 0);
    const end = d.newPoint(30, 5);
    const arc = d.arc("p3", start, end);
    d.rewriteRefs(new Map([["c1", arc]]));
    d.remove(["c1"]);
  }),
  // Creates a point and removes it again in the same modification.
  scratch: module("scratch", "fillet", (d) => {
    const q = d.newPoint(1, 1);
    d.newPoint(2, 2);
    d.remove([q]);
  }),
  replaceMissing: module("replaceMissing", "trim", (d) => d.replace({ id: "p99", x: 0, y: 0 })),
  removeCircle: module("removeCircle", "trim", (d) => d.remove(["c1"])),
  removeDimension: module("removeDimension", "trim", (d) => d.remove(["d1"])),
  // A modification without a step of its own: moves p2.
  move: module("move", undefined, (d, input) => {
    const p = d.position("p2");
    d.replace({ ...p, x: p.x + (input.dx as number) });
  }),
  nothing: module("nothing", undefined, () => undefined),
  // An elliptical arc from five points.
  ellipseArc: module("ellipseArc", "ellipseArc", (d, input) => {
    const c = d.newPoint(0, 20);
    const major = d.newPoint(20, 20);
    const minor = d.newPoint(0, 30);
    const start = d.newPoint(10, 20 + 10 * Math.sqrt(0.75) * 2);
    const end = input.same ? start : d.newPoint(-20, 20);
    d.ellipseArc(c, major, minor, start, end, { construction: input.construction === true });
  }),
};

async function open(options: { sketch?: SketchData; link?: EngineLink } = {}) {
  const store = new DocumentStore(document(options.sketch ?? base()));
  const editor = await SketchEditorImpl.open({ link: options.link ?? solveLink(), store, modifiers: (id) => modules[id] }, "f1", () => undefined);
  const sketch = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  const modify = (id: string, input: Record<string, unknown> = {}): Promise<EditOutcome> =>
    (editor as unknown as { modify(id: string, input: unknown): Promise<EditOutcome> }).modify(id, input);
  return { store, editor, sketch, modify };
}

let s: Awaited<ReturnType<typeof open>>;
beforeEach(async () => {
  s = await open();
});

describe("modify records one step and one undo step", () => {
  it("applies the module, appends its step with the ids it made, numbered like a shape, and commits once", async () => {
    const before = s.store.getSnapshot();
    expect(await s.modify("trim")).toEqual({ ok: true });
    const sk = s.sketch();
    expect(sk.points.map((p) => p.id)).toEqual(["p1", "p3", expect.stringMatching(/^p\d+$/)]);
    expect(sk.lines[0]).toMatchObject({ id: "l1", p1: "p1", p2: sk.points[2]!.id });
    const step = sk.steps!.at(-1)!;
    expect(step).toMatchObject({ kind: "trim", number: 1 });
    expect(step.members).toEqual([sk.points[2]!.id]);
    expect(sk.shapeCounts).toMatchObject({ line: 1, circle: 1, trim: 1 });
    // The first steps are as they were, minus what the removal took (the dropped end point).
    expect(sk.steps![0]!.members).toEqual(["l1", "p1"]);
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });

  it("numbers the steps of a kind one after the other", async () => {
    await s.modify("trim");
    await s.modify("scratch");
    await s.modify("scratch");
    expect(s.sketch().steps!.filter((x) => x.kind === "fillet").map((x) => x.number)).toEqual([1, 2]);
  });

  it("leaves a point out of the step's members when the module removed it again", async () => {
    await s.modify("scratch");
    const step = s.sketch().steps!.at(-1)!;
    const kept = s.sketch().points.filter((p) => p.x === 2).map((p) => p.id);
    expect(step.members).toEqual(kept);
    expect(s.sketch().points.some((p) => p.x === 1)).toBe(false);
  });

  it("is one undo step also when a group is open: the edits of the group are one step", async () => {
    const before = s.store.getSnapshot();
    await s.editor.group(async () => {
      await s.modify("trim");
      await s.modify("scratch");
    });
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
  });
});

describe("what is refused leaves the sketch and the undo stack as they were", () => {
  it("a module that refuses: the outcome carries the code, nothing is committed", async () => {
    const before = s.store.getSnapshot();
    expect(await s.modify("refuse")).toMatchObject({ ok: false, reason: "invalid", code: "trimNoCut" });
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });

  it("an id no module registers", async () => {
    const before = s.store.getSnapshot();
    expect(await s.modify("nope")).toMatchObject({ ok: false, reason: "invalid", message: 'The sketch has no modification "nope".' });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("replacing an element the sketch does not have", async () => {
    const before = s.store.getSnapshot();
    expect(await s.modify("replaceMissing")).toMatchObject({ ok: false, reason: "invalid", message: 'The sketch has no element "p99" to replace.' });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("a result the solver does not take", async () => {
    const refusing = await open({ link: solveLink({ refuse: () => "conflicting" } satisfies SolveLinkOptions) });
    const before = refusing.store.getSnapshot();
    expect(await refusing.modify("trim")).toMatchObject({ ok: false, reason: "rejected", conflicting: ["k9"] });
    expect(refusing.store.getSnapshot()).toBe(before);
    expect(refusing.store.canUndo).toBe(false);
  });

  it("the editor goes on after a refusal: the next modification works", async () => {
    await s.modify("refuse");
    expect(await s.modify("trim")).toEqual({ ok: true });
  });
});

describe("replace, remove and rewriteRefs", () => {
  it("rewriteRefs and remove make a circle an arc that keeps its dimension, its constraints and its place in the steps", async () => {
    expect(await s.modify("circleToArc")).toEqual({ ok: true });
    const sk = s.sketch();
    const arc = sk.arcs![0]!;
    expect(arc.id).toMatch(/^r\d+$/);
    expect(sk.circles).toEqual([]);
    expect(sk.constraints.find((c) => c.id === "d1")!.refs).toEqual([arc.id]);
    expect(sk.steps![1]).toMatchObject({ kind: "circle", members: [arc.id, "p3"] });
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "break", number: 1 });
  });

  it("remove takes the dependants of an element, by the same rules as deleting it", async () => {
    expect(await s.modify("removeCircle")).toEqual({ ok: true });
    const sk = s.sketch();
    expect(sk.circles).toEqual([]);
    expect(sk.points.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(sk.constraints.map((c) => c.id)).toEqual(["k1"]);
  });

  it("a list that became empty is not written", async () => {
    const withArc = await open({ sketch: { ...base(), arcs: [{ id: "r5", center: "p3", start: "p2", end: "p1", construction: false }] } });
    const removeArc: ModifyModule = module("removeArc", "trim", (d) => d.remove(["r5"]));
    modules.removeArc = removeArc;
    expect(await withArc.modify("removeArc")).toEqual({ ok: true });
    expect("arcs" in withArc.sketch()).toBe(false);
    delete modules.removeArc;
  });
});

describe("formulas", () => {
  /** The same sketch with a second circle whose radius is a formula of the first one's dimension d0. */
  async function withFormula() {
    const sketch = base();
    sketch.circles.push({ id: "c2", center: "p2", radius: 2.5, construction: false });
    sketch.constraints.push({ id: "d2", kind: "radius", refs: ["c2"], number: 1, value: mm(2.5), driving: true, label: { x: 1, y: 0 } });
    const o = await open({ sketch });
    const scope = documentScope(o.store.getSnapshot());
    const typed = parseValueInput("d0 / 2", { kind: "length", sign: "positive", scope, settings: o.store.getSnapshot().settings });
    if (!typed.ok) throw new Error("the formula does not read");
    expect(await o.editor.setDimension("d2", typed.value)).toEqual({ ok: true });
    return o;
  }

  it("a result that would take away a dimension a formula uses is refused, naming the dimension, and nothing is committed", async () => {
    const o = await withFormula();
    const before = o.store.getSnapshot();
    expect(await o.modify("removeCircle")).toMatchObject({
      ok: false,
      reason: "invalid",
      binding: { kind: "inUse", what: { kind: "dimension", name: "d0" }, users: [{ kind: "dimension", name: "d1" }] },
    });
    expect(await o.modify("removeDimension")).toMatchObject({ ok: false, binding: { kind: "inUse" } });
    expect(o.store.getSnapshot()).toBe(before);
  });

  it("a dimension that goes, but that no formula uses, is no obstacle", async () => {
    const o = await withFormula();
    const removeSecond: ModifyModule = module("removeSecond", "trim", (d) => d.remove(["c2"]));
    modules.removeSecond = removeSecond;
    expect(await o.modify("removeSecond")).toEqual({ ok: true });
    expect(o.sketch().constraints.map((c) => c.id)).toEqual(["d1", "k1"]);
    delete modules.removeSecond;
  });

  it("a dimension that is replaced keeps its name, so formulas that use it stay valid", async () => {
    const o = await withFormula();
    const lengthen: ModifyModule = module("changeD1", undefined, (d) => {
      const dim = d.sketch.constraints.find((c) => c.id === "d1")!;
      d.replace({ ...dim, value: mm(6) } as never);
    });
    modules.changeD1 = lengthen;
    expect(await o.modify("changeD1")).toEqual({ ok: true });
    expect(o.sketch().constraints.find((c) => c.id === "d1")).toMatchObject({ value: { value: 6 } });
    // The formula of d2 followed in the same undo step.
    expect(o.sketch().constraints.find((c) => c.id === "d2")).toMatchObject({ value: { value: 3, expression: "d0 / 2" } });
    delete modules.changeD1;
  });
});

describe("a modification without a step of its own", () => {
  it("changes the elements, records no step, and is one undo step", async () => {
    const before = s.store.getSnapshot();
    const steps = s.sketch().steps;
    expect(await s.modify("move", { dx: 5 })).toEqual({ ok: true });
    expect(s.sketch().points.find((p) => p.id === "p2")!.x).toBe(15);
    expect(s.sketch().steps).toEqual(steps);
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("changes nothing and commits nothing when the module did nothing", async () => {
    const before = s.store.getSnapshot();
    expect(await s.modify("nothing")).toEqual({ ok: true });
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });

  it("writes no empty list of steps into a sketch that had none", async () => {
    const { steps: _steps, shapeCounts: _counts, ...bare } = base();
    const o = await open({ sketch: bare });
    expect(await o.modify("move", { dx: 1 })).toEqual({ ok: true });
    expect("steps" in o.sketch()).toBe(false);
  });
});

describe("the elliptical arc of the draft", () => {
  it("gets an id with the letter u, a list of its own and the step of its module; the list is created by the first one", async () => {
    expect("ellipseArcs" in s.sketch()).toBe(false);
    expect(await s.modify("ellipseArc")).toEqual({ ok: true });
    const sk = s.sketch();
    expect(sk.ellipseArcs).toHaveLength(1);
    const arc = sk.ellipseArcs![0]!;
    expect(arc.id).toMatch(/^u\d+$/);
    expect(arc.construction).toBe(false);
    expect(new Set([arc.center, arc.majorEnd, arc.minorEnd, arc.start, arc.end]).size).toBe(5);
    const step = sk.steps!.at(-1)!;
    expect(step).toMatchObject({ kind: "ellipseArc", number: 1 });
    expect(step.members).toContain(arc.id);
    expect(sk.shapeCounts).toMatchObject({ ellipseArc: 1 });
  });

  it("can be a construction curve", async () => {
    await s.modify("ellipseArc", { construction: true });
    expect(s.sketch().ellipseArcs![0]!.construction).toBe(true);
  });

  it("needs five different points: start and end alike are refused with the code of equal points, nothing is committed", async () => {
    const before = s.store.getSnapshot();
    expect(await s.modify("ellipseArc", { same: true })).toMatchObject({ ok: false, reason: "invalid", code: "pointsSame" });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("is shown in the view with the state of the solver, and is deleted like any curve", async () => {
    await s.modify("ellipseArc");
    const view = s.editor.getView();
    expect(view.ellipseArcs).toHaveLength(1);
    expect(view.ellipseArcs[0]).toMatchObject({ id: s.sketch().ellipseArcs![0]!.id });
    expect(await s.editor.remove([view.ellipseArcs[0]!.id])).toEqual({ ok: true });
    expect("ellipseArcs" in s.sketch()).toBe(false);
    // Its five points went with it.
    expect(s.sketch().points.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
  });

  it("goes when one of its points is deleted", async () => {
    await s.modify("ellipseArc");
    const arc = s.sketch().ellipseArcs![0]!;
    expect(await s.editor.remove([arc.end])).toEqual({ ok: true });
    expect("ellipseArcs" in s.sketch()).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe("curveOps", () => {
  /** The solve stand-in with sketch.curveOps answered by `answer`; every request that reached the engine is kept. */
  function linkWith(answer: (op: CurveOp) => Partial<SketchCurveOpsResult> | Error) {
    const requests: { type: string; sketch?: SketchData; projected?: unknown; op?: CurveOp }[] = [];
    const base = solveLink();
    let n = 1000;
    const link: EngineLink = {
      ...base,
      request: ((command: { type: string; sketch?: SketchData; projected?: unknown; op?: CurveOp }) => {
        requests.push(command);
        if (command.type !== "sketch.curveOps") return (base.request as (c: unknown) => unknown)(command);
        const id = ++n;
        const result = answer(command.op!);
        const reply: Promise<Reply<"sketch.curveOps">> =
          result instanceof Error
            ? Promise.reject(result)
            : Promise.resolve({ message: { type: "sketchCurveOpsResult", replyTo: id, op: command.op!.op, timeMs: 1, ...result }, payload: new ArrayBuffer(0) });
        return { id, reply };
      }) as unknown as EngineLink["request"],
    };
    return { link, requests };
  }

  it("asks the engine about the sketch as it is now and returns the cuts", async () => {
    const cuts = [{ curve: "l1", cuts: [{ t: 0.5, x: 5, y: 0, with: "c1", kind: "cross" as const }] }];
    const { link, requests } = linkWith(() => ({ cuts }));
    const o = await open({ link });
    const outcome = await (o.editor as unknown as { curveOps(op: CurveOp): Promise<unknown> }).curveOps({ op: "cuts" });
    expect(outcome).toEqual({ ok: true, value: cuts });
    const asked = requests.find((r) => r.type === "sketch.curveOps")!;
    expect(asked.op).toEqual({ op: "cuts" });
    expect(asked.sketch!.points).toEqual(o.sketch().points);
    expect(asked.projected).toBeUndefined();
  });

  it("is sent to the engine without the formulas and with the copies of the patterns laid, like sketch.solve (the real link applies forEngine)", () => {
    const sketch = base();
    sketch.constraints = [{ id: "d1", kind: "radius", refs: ["c1"], number: 0, value: mm(5, "2 mm + 3 mm"), driving: true, label: { x: 1, y: 0 } }];
    const sent = forEngine({ type: "sketch.curveOps" as const, id: 1, sketch, op: { op: "cuts" as const } });
    expect(JSON.stringify(sent.sketch)).not.toContain("expression");
    expect(sent.sketch.constraints[0]).toMatchObject({ value: { value: 5, unit: "mm" } });
    // A copy of a pattern that lies off its image is laid on it first (the same rule as for sketch.solve).
    const patterned: SketchData = {
      ...base(),
      patterns: [{ id: "m1", kind: "rectangular", sources: ["l1"], count1: 2, direction1: { value: 0, unit: "deg" }, spacing1: mm(20), instances: [{ index: [1, 0], copies: ["l2"] }] }],
      points: [...base().points, { id: "p4", x: 3, y: 3 }, { id: "p5", x: 4, y: 3 }],
      lines: [...base().lines, { id: "l2", p1: "p4", p2: "p5", construction: false }],
    };
    const laid = forEngine({ type: "sketch.curveOps" as const, id: 1, sketch: patterned, op: { op: "cuts" as const } });
    expect(laid.sketch.points.find((p) => p.id === "p4")).toMatchObject({ x: 20, y: 0 });
  });

  it("returns the approximation of an offset", async () => {
    const offset = { degree: 3, poles: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }, { x: 3, y: 1 }], knots: [0, 1], mults: [4, 4], maxError: 1e-4 };
    const { link, requests } = linkWith(() => ({ offset }));
    const o = await open({ link });
    const op: CurveOp = { op: "offsetApprox", curve: "c1", distance: 2 };
    expect(await (o.editor as unknown as { curveOps(op: CurveOp): Promise<unknown> }).curveOps(op)).toEqual({ ok: true, value: offset });
    expect(requests.find((r) => r.type === "sketch.curveOps")!.op).toEqual(op);
  });

  it("answers what the engine could not compute as a problem, not as a failure", async () => {
    const problem = { code: "offset_too_large" as const, message: "Too large.", values: { distance: 8, minRadius: 5 } };
    const { link } = linkWith(() => ({ problem }));
    const o = await open({ link });
    expect(await (o.editor as unknown as { curveOps(op: CurveOp): Promise<unknown> }).curveOps({ op: "offsetApprox", curve: "c1", distance: 8 })).toEqual({ ok: false, reason: "problem", problem });
  });

  it("answers a failure of the engine itself, and an answer without a result, as an engine failure", async () => {
    const failing = await open({ link: linkWith(() => new Error("The engine stopped.")).link });
    const ask = (o: typeof failing) => (o.editor as unknown as { curveOps(op: CurveOp): Promise<{ ok: boolean; reason?: string; error?: Error }> }).curveOps({ op: "cuts" });
    expect(await ask(failing)).toMatchObject({ ok: false, reason: "engine", error: { message: "The engine stopped." } });
    const empty = await open({ link: linkWith(() => ({})).link });
    expect(await ask(empty)).toMatchObject({ ok: false, reason: "engine" });
  });

  it("answers a limit the engine refused at (limit_exceeded) as its own reason with the limit's numbers, not as a failure of the engine", async () => {
    const limit = { what: "curveCuts" as const, actual: 20001, allowed: 20000 };
    const refusal = new EngineCommandError({ type: "error", replyTo: 1, code: "limit_exceeded", message: "Too many cuts.", command: "sketch.curveOps", limit }, 1);
    const o = await open({ link: linkWith(() => refusal).link });
    const out = await (o.editor as unknown as { curveOps(op: CurveOp): Promise<unknown> }).curveOps({ op: "cuts" });
    expect(out).toMatchObject({ ok: false, reason: "limit", limit, error: { message: "Too many cuts." } });
    // Any other error code of the engine stays an engine failure.
    const other = new EngineCommandError({ type: "error", replyTo: 1, code: "internal", message: "No.", command: "sketch.curveOps" }, 1);
    const failed = await open({ link: linkWith(() => other).link });
    expect(await (failed.editor as unknown as { curveOps(op: CurveOp): Promise<unknown> }).curveOps({ op: "cuts" })).toMatchObject({ ok: false, reason: "engine" });
  });

  it("changes nothing in the document and leaves no undo step", async () => {
    const { link } = linkWith(() => ({ cuts: [] }));
    const o = await open({ link });
    const before = o.store.getSnapshot();
    await (o.editor as unknown as { curveOps(op: CurveOp): Promise<unknown> }).curveOps({ op: "cuts" });
    expect(o.store.getSnapshot()).toBe(before);
    expect(o.store.canUndo).toBe(false);
  });

  it("is answered with an engine failure once the editor is finished", async () => {
    const { link, requests } = linkWith(() => ({ cuts: [] }));
    const o = await open({ link });
    await o.editor.finish();
    expect(await (o.editor as unknown as { curveOps(op: CurveOp): Promise<unknown> }).curveOps({ op: "cuts" })).toMatchObject({ ok: false, reason: "engine" });
    expect(requests.some((r) => r.type === "sketch.curveOps")).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe("the offset dimension", () => {
  /** Two parallel lines 3 mm apart. */
  const parallel = (): SketchData => ({
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 10, y: 0 },
      { id: "p3", x: 0, y: 3 },
      { id: "p4", x: 10, y: 3 },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p3", p2: "p4", construction: false },
    ],
    circles: [],
    constraints: [],
  });

  it("is added like a distance: a number greater than 0 between source and copy, its number placed at the first pair", async () => {
    const o = await open({ sketch: parallel() });
    expect(await o.editor.addDimension("offset", ["l1", "l2"], mm(3), { x: 5, y: 1.5 })).toEqual({ ok: true });
    const d = o.sketch().constraints[0]!;
    expect(d).toMatchObject({ kind: "offset", refs: ["l1", "l2"], driving: true, value: { value: 3, unit: "mm" }, number: 0 });
    expect(o.sketch().steps!.at(-1)).toMatchObject({ kind: "dimension" });
    // The number sits on the segment between the two lines: its stored place is relative to the pair.
    expect(o.editor.getView().dimensions[0]!.label).toEqual({ x: 5, y: 1.5 });
  });

  it("is a length: 0 and below are refused with the code of the other lengths, nothing is committed", async () => {
    const o = await open({ sketch: parallel() });
    const before = o.store.getSnapshot();
    expect(await o.editor.addDimension("offset", ["l1", "l2"], mm(0), { x: 5, y: 1.5 })).toMatchObject({ ok: false, reason: "invalid", code: "dimensionNotPositive" });
    expect(await o.editor.addDimension("offset", ["l1", "l2"], mm(-2), { x: 5, y: 1.5 })).toMatchObject({ ok: false, code: "dimensionNotPositive" });
    expect(o.store.getSnapshot()).toBe(before);
  });

  it("always drives: it is refused as a reference dimension, also when an existing one is switched", async () => {
    const o = await open({ sketch: parallel() });
    const before = o.store.getSnapshot();
    expect(await o.editor.addDimension("offset", ["l1", "l2"], mm(3), { x: 5, y: 1.5 }, { driving: false })).toMatchObject({ ok: false, reason: "invalid", message: expect.stringContaining("always drives") });
    expect(o.store.getSnapshot()).toBe(before);
    await o.editor.addDimension("offset", ["l1", "l2"], mm(3), { x: 5, y: 1.5 });
    const added = o.store.getSnapshot();
    expect(await o.editor.setDriving(o.sketch().constraints[0]!.id, false)).toMatchObject({ ok: false, reason: "invalid" });
    expect(o.store.getSnapshot()).toBe(added);
  });

  it("is changed with setDimension like any length", async () => {
    const o = await open({ sketch: parallel() });
    await o.editor.addDimension("offset", ["l1", "l2"], mm(3), { x: 5, y: 1.5 });
    expect(await o.editor.setDimension(o.sketch().constraints[0]!.id, mm(5))).toEqual({ ok: true });
    expect(o.sketch().constraints[0]).toMatchObject({ value: { value: 5 } });
    expect(await o.editor.setDimension(o.sketch().constraints[0]!.id, mm(-1))).toMatchObject({ ok: false, code: "dimensionNotPositive" });
  });
});
