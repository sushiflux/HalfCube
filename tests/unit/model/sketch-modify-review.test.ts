// The findings of the app review on the side of the model and the commands, each with the test that was red before
// its fix: copies of a pattern that the selection drags along hold a move back (H1a), the check after solving refuses a selection the solver did
// not leave where it was put (H1b), scaling an offset pair down (M1), what the rules of a cut take away is said, not silent (M2), every element in
// exactly one step (N1), a break without gaps (N2), copying projected geometry from the draft's own edges (N3) and reference dimensions (N4),
// malformed command input (N6), a parameter set to its own value (N7), an offset contour that stays open (N8), a pattern without a stored number
// (N9), the existing end point a script gets from sketch.curveCuts (N11) and the cache of open spline forms (N13).
import { describe, expect, it } from "vitest";
import { CommandRegistry, CommandWorkspace, param } from "../../../app/src/commands/index.ts";
import { defineModifyCommands } from "../../../app/src/commands/builtin-sketch.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Dimension, Quantity, SketchData, SketchPattern } from "../../../app/src/document/types.ts";
import type { CurveCuts } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { curveGeometry, curvePiece, openFormBuildCount } from "../../../app/src/model/curve-pieces.ts";
import { pieceAround } from "../../../app/src/model/curve-cuts.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import type { EditOutcome, SketchEditor } from "../../../app/src/model/editors.ts";
import type { SolvePlane } from "../../../app/src/model/sketch-frames.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { defineModifyCommand, MalformedInput, rewriteRefs, type ModifyModule } from "../../../app/src/model/sketch-modify.ts";
import move from "../../../app/src/model/sketch-modify/move.ts";
import { modifyModule } from "../../../app/src/model/sketch-modify-registry.ts";
import { uniqueStepMembers } from "../../../app/src/model/sketch-normalize.ts";
import { checkMotion, chooseElements, moveMotion } from "../../../app/src/model/sketch-transform.ts";
import { modifyNoteText } from "../../../app/src/model/texts.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { setup } from "../commands/helpers.ts";
import { solveLink } from "./solve-link.ts";

const mm = (value: number): Quantity => ({ value, unit: "mm" });
const deg = (value: number): Quantity => ({ value, unit: "deg" });

type Link = ReturnType<typeof solveLink>;

async function open(sketch: SketchData, opts: { link?: Link; plane?: SolvePlane; modifiers?: (id: string) => ModifyModule | undefined } = {}) {
  const store = new DocumentStore(document(sketch));
  const editor = await SketchEditorImpl.open({ link: opts.link ?? solveLink(), store, ...(opts.modifiers ? { modifiers: opts.modifiers } : {}) }, "f1", () => undefined, opts.plane ?? {});
  const now = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  const modify = (id: string, input: unknown): Promise<EditOutcome> => (editor as unknown as { modify(id: string, input: unknown): Promise<EditOutcome> }).modify(id, input);
  return { store, editor, now, modify };
}

/** Two circles of 10 mm: c1 the source of a rectangular pattern, c2 its copy 20 mm on, tangent to the fixed line l9 below them (y = -10). */
function patternTangent(): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 20, y: 0 },
      { id: "p8", x: -50, y: -10 },
      { id: "p9", x: 50, y: -10 },
    ],
    lines: [{ id: "l9", p1: "p8", p2: "p9", construction: false }],
    circles: [
      { id: "c1", center: "p1", radius: 10, construction: false },
      { id: "c2", center: "p2", radius: 10, construction: false },
    ],
    constraints: [
      { id: "k1", kind: "fix", refs: ["l9"] },
      { id: "k2", kind: "tangent", refs: ["c2", "l9"] },
    ],
    patterns: [{ id: "m1", kind: "rectangular", sources: ["c1"], count1: 2, direction1: deg(0), spacing1: mm(20), instances: [{ index: [1, 0], copies: ["c2"] }] }],
  };
}

describe("H1a: a copy of a pattern that the selection drags along holds it back like the selection itself", () => {
  it("the check before solving measures the tangency of the copy, which the source drags 5 mm up", () => {
    const s = patternTangent();
    const chosen = chooseElements(s, ["c1"], "move");
    expect([...chosen.followers]).toEqual(["c2"]);
    expect(checkMotion(s, chosen, moveMotion([0, 0], 0, 0, 5)).bound.map((b) => b.id)).toEqual(["k2"]);
    // Along the line the tangency holds: the move is not held back.
    expect(checkMotion(s, chosen, moveMotion([0, 0], 0, 7, 0)).bound).toEqual([]);
  });

  it("the move is refused with moveBound naming the constraint, nothing is committed", async () => {
    const s = await open(patternTangent());
    expect(await s.modify("move", { ids: ["c1"], dx: 0, dy: 5 })).toMatchObject({ ok: false, reason: "invalid", code: "moveBound", params: { name: "k2" } });
    expect(s.store.canUndo).toBe(false);
    expect(await s.modify("move", { ids: ["c1"], dx: 7, dy: 0 })).toEqual({ ok: true });
  });
});

describe("H1b: the check after solving (ModifyModule.verify)", () => {
  /** A stand-in engine that solves where the sketch is, except that it puts point `id` `dy` higher than it was asked to be. */
  function pulling(id: string, dy: number): Link {
    const inner = solveLink();
    return {
      ...inner,
      request: ((command: Parameters<Link["request"]>[0]) => {
        const sent = inner.request(command as never) as unknown as { id: number; reply: Promise<{ message: { points: { id: string; x: number; y: number }[] } }> };
        return { id: sent.id, reply: sent.reply.then((r) => ({ ...r, message: { ...r.message, points: r.message.points.map((p) => (p.id === id ? { ...p, y: p.y + dy } : p)) } })) };
      }) as unknown as Link["request"],
    };
  }
  const free = (): SketchData => ({
    points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 10, y: 0 }, { id: "p3", x: 30, y: 0 }],
    lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }],
    circles: [],
    constraints: [{ id: "k1", kind: "coincident", refs: ["p2", "p3"] }],
  });

  it("refuses a move whose selection the solver did not leave where it was put, without naming moved points as what holds it when no constraint ties it; nothing is committed", async () => {
    // The pre-check passes (nothing ties the selection; the stand-in pulls p2 away), so there is nothing to name: the plain statement, no list of names.
    const s = await open({ ...free(), constraints: [] }, { link: pulling("p2", 0.5) });
    const before = s.store.getSnapshot();
    const out = await s.modify("move", { ids: ["l1"], dx: 1, dy: 0 });
    expect(out).toMatchObject({ ok: false, reason: "invalid", code: "moveNoArrival" });
    expect(out).not.toHaveProperty("params");
    expect(out).not.toHaveProperty("ids");
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });

  it("names the constraints and dimensions that tie the selection to the rest when there are some", async () => {
    // A module stand-in without the pre-check, so only the check after solving can refuse it.
    const unchecked = {
      ...move,
      apply: (draft, input) => {
        draft.replace({ ...draft.sketch.points[0]!, x: (input as { dx: number }).dx });
      },
    } as ModifyModule;
    const s = await open(free(), { link: pulling("p1", 0.25), modifiers: (id) => (id === "move" ? unchecked : modifyModule(id as "move")) });
    expect(await s.modify("move", { ids: ["l1"], dx: 1, dy: 0 })).toMatchObject({ ok: false, code: "moveBound", params: { name: "k1" } });
  });

  it("lets a move through that arrived", async () => {
    const s = await open({ ...free(), constraints: [] });
    expect(await s.modify("move", { ids: ["l1"], dx: 1, dy: 0 })).toEqual({ ok: true });
  });
});

describe("M1: scaling an offset pair measures the distance each pair has", () => {
  const pair = (): SketchData => ({
    points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 10, y: 0 }, { id: "p3", x: 0, y: 5 }, { id: "p4", x: 10, y: 5 }],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p3", p2: "p4", construction: false },
    ],
    circles: [],
    constraints: [{ id: "d5", kind: "offset", refs: ["l1", "l2"], number: 0, value: mm(5), driving: true, label: { x: 5, y: 2.5 } }],
  });
  const value = (sk: SketchData) => (sk.constraints.find((c) => c.id === "d5") as Dimension).value.value;

  it.each([[0.5, 2.5], [2, 10]])("factor %d: the offset is scaled with the pair to %d mm", async (factor, expected) => {
    const s = await open(pair());
    expect(await s.modify("scale", { ids: ["l1", "l2"], factor })).toEqual({ ok: true });
    expect(value(s.now())).toBeCloseTo(expected, 12);
  });

  it("a pair that the scaling pulls apart from the others holds it back", () => {
    const sk = pair();
    sk.points.push({ id: "p5", x: 0, y: 20 }, { id: "p6", x: 10, y: 20 }, { id: "p7", x: 0, y: 25 }, { id: "p8", x: 10, y: 25 });
    sk.lines.push({ id: "l3", p1: "p5", p2: "p6", construction: false }, { id: "l4", p1: "p7", p2: "p8", construction: false });
    (sk.constraints[0] as { refs: string[] }).refs = ["l1", "l2", "l3", "l4"];
    // Only the first pair is scaled: its distance becomes 2.5 while the second keeps 5, so the one value cannot follow.
    const chosen = chooseElements(sk, ["l1", "l2"], "scale");
    expect(checkMotion(sk, chosen, { center: [0, 0], angle: 0, factor: 0.5, shift: [0, 0] }).bound.map((b) => b.id)).toEqual(["d5"]);
  });
});

/** A line l1 from (0, 0) to (10, 0) with its length d0 and a midpoint, crossed at x = 5 by the line l2. */
function crossed(): SketchData {
  return {
    points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 10, y: 0 }, { id: "p3", x: 5, y: -5 }, { id: "p4", x: 5, y: 5 }, { id: "p5", x: 5, y: 0 }],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p3", p2: "p4", construction: false },
    ],
    circles: [],
    constraints: [
      { id: "d1", kind: "distance", refs: ["l1"], number: 0, value: mm(10), driving: true, label: { x: 5, y: -3 } },
      { id: "k1", kind: "midpoint", refs: ["p5", "l1"] },
      { id: "k2", kind: "horizontal", refs: ["l1"] },
    ],
    steps: [{ id: "s1", kind: "line", members: ["p1", "p2", "l1"] }, { id: "s2", kind: "line", members: ["p3", "p4", "l2"] }, { id: "s3", kind: "point", members: ["p5"] }],
  };
}
const trimHalf = { curve: "l1", pieces: [{ from: { at: "start" }, to: { at: "cut", t: 0.5, boundary: "l2" } }] };

describe("M2: what the rules of a cut take away is handed back, never silent", () => {
  it("trim: the length and the midpoint of the line fall and are listed as a note of the outcome", async () => {
    const s = await open(crossed());
    const out = await s.modify("trim", trimHalf);
    expect(out).toEqual({
      ok: true,
      notes: [
        {
          kind: "dropped",
          items: [
            { id: "d1", what: "dimension", kind: "distance", name: "d0" },
            { id: "k1", what: "constraint", kind: "midpoint", refs: ["p5", "l1"] },
          ],
        },
      ],
    });
    // What stays is not listed: the horizontal constraint holds on the piece.
    expect(s.now().constraints.some((c) => c.id === "k2")).toBe(true);
  });

  it("the note in words, German and English", () => {
    const note = { kind: "dropped" as const, items: [{ id: "d1", what: "dimension" as const, kind: "distance" as const, name: "d0" }, { id: "k1", what: "constraint" as const, kind: "midpoint" as const, refs: ["p5", "l1"] }] };
    expect(modifyNoteText(makeState("de").t, note)).toBe("Entfallen: d0 (Länge), Mittelpunkt");
    expect(modifyNoteText(makeState("en").t, note)).toBe("Removed: d0 (Length), Midpoint");
    expect(modifyNoteText(makeState("de").t, { kind: "offsetOpen", curves: ["l1", "n1"] })).toMatch(/^Kontur nicht geschlossen/);
  });

  it("a command answers the notes with the ids it added", async () => {
    const s = setup();
    const registry = new CommandRegistry({ model: s.model, store: s.store, workspace: new CommandWorkspace(s.store) });
    const notes = [{ kind: "dropped", items: [{ id: "d1", what: "dimension", kind: "distance", name: "d0" }] }];
    const editor = {
      sketchId: "f1",
      getView: () => ({ points: [], lines: [], circles: [], dimensions: [] }),
      subscribe: () => () => undefined,
      grouping: false,
      modify: () => Promise.resolve({ ok: true, notes } as EditOutcome),
    } as unknown as SketchEditor;
    registry.workspace.attachSketch(editor);
    defineModifyCommands(registry, [modifyModule("trim")!]);
    const answer = await registry.run("sketch.trim.modify", { curve: "l1", pieces: [{ from: { at: "start" }, to: { at: "cut", t: 0.5 } }] });
    expect(answer).toMatchObject({ ok: true, result: { notes } });
  });
});

describe("N1: every element belongs to exactly one step", () => {
  it("a circle trimmed into an arc: the arc stays in the circle's step, the trim step lists only the new pieces", async () => {
    const s = await open({
      points: [{ id: "o", x: 0, y: 0 }],
      lines: [],
      circles: [{ id: "c1", center: "o", radius: 10, construction: false }],
      constraints: [],
      steps: [{ id: "s1", kind: "circle", members: ["o", "c1"] }],
    });
    expect(await s.modify("trim", { curve: "c1", pieces: [{ from: { at: "cut", t: 0 }, to: { at: "cut", t: Math.PI } }] })).toEqual({ ok: true });
    const sk = s.now();
    const arc = sk.arcs![0]!.id;
    const owners = (id: string) => sk.steps!.filter((st) => st.members.includes(id)).map((st) => st.kind);
    expect(owners(arc)).toEqual(["circle"]);
    const trim = sk.steps!.find((st) => st.kind === "trim")!;
    expect(trim.members).not.toContain(arc);
    expect(trim.members).toEqual(sk.points.filter((p) => p.id !== "o").map((p) => p.id));
    const all = sk.steps!.flatMap((st) => st.members);
    expect(new Set(all).size).toBe(all.length);
  });

  it("rewriting a member to an element another step holds drops it instead of listing it twice", () => {
    const sk: SketchData = { points: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 0, y: 0 }], lines: [], circles: [], constraints: [], steps: [{ id: "s1", kind: "point", members: ["a"] }, { id: "s2", kind: "point", members: ["b"] }] };
    expect(rewriteRefs(sk, { b: "a" }).steps).toEqual([{ id: "s1", kind: "point", members: ["a"] }]);
  });

  it("the normal form keeps an element in the first step that lists it", () => {
    const sk: SketchData = { points: [], lines: [], circles: [], constraints: [], steps: [{ id: "s1", kind: "line", members: ["x", "y"] }, { id: "s2", kind: "trim", members: ["y", "z", "z"] }, { id: "s3", kind: "trim", members: ["x"] }] };
    expect(uniqueStepMembers(sk).steps).toEqual([{ id: "s1", kind: "line", members: ["x", "y"] }, { id: "s2", kind: "trim", members: ["z"] }]);
    const normal = uniqueStepMembers(sk);
    expect(uniqueStepMembers(normal)).toBe(normal);
  });
});

describe("N2: the pieces of a break cover the whole curve", () => {
  it.each([
    ["a gap between two pieces", [{ from: { at: "start" }, to: { at: "cut", t: 0.3 } }, { from: { at: "cut", t: 0.6 }, to: { at: "end" } }]],
    ["the start left out", [{ from: { at: "cut", t: 0.2 }, to: { at: "cut", t: 0.5 } }, { from: { at: "cut", t: 0.5 }, to: { at: "end" } }]],
    ["the end left out", [{ from: { at: "start" }, to: { at: "cut", t: 0.5 } }, { from: { at: "cut", t: 0.5 }, to: { at: "cut", t: 0.8 } }]],
  ])("refuses %s with breakGap, the sketch stays", async (_what, pieces) => {
    const s = await open(crossed());
    expect(await s.modify("break", { curve: "l1", pieces })).toMatchObject({ ok: false, reason: "invalid", code: "breakGap" });
    expect(s.store.canUndo).toBe(false);
  });

  it("takes pieces without a gap, on a closed curve round the seam too", async () => {
    const s = await open(crossed());
    expect(await s.modify("break", { curve: "l1", pieces: [{ from: { at: "start" }, to: { at: "cut", t: 0.5 } }, { from: { at: "cut", t: 0.5 }, to: { at: "end" } }] })).toMatchObject({ ok: true });
    const c = await open({ points: [{ id: "o", x: 0, y: 0 }], lines: [], circles: [{ id: "c1", center: "o", radius: 10, construction: false }], constraints: [] });
    expect(await c.modify("break", { curve: "c1", pieces: [{ from: { at: "cut", t: 1 }, to: { at: "cut", t: 4 } }, { from: { at: "cut", t: 4 }, to: { at: "cut", t: 1 + 2 * Math.PI } }] })).toMatchObject({ ok: true });
    const gap = await open({ points: [{ id: "o", x: 0, y: 0 }], lines: [], circles: [{ id: "c1", center: "o", radius: 10, construction: false }], constraints: [] });
    expect(await gap.modify("break", { curve: "c1", pieces: [{ from: { at: "cut", t: 1 }, to: { at: "cut", t: 2 } }, { from: { at: "cut", t: 3 }, to: { at: "cut", t: 1 } }] })).toMatchObject({ code: "breakGap" });
  });
});

describe("N3 and N4: copying", () => {
  const face: SolvePlane = {
    projected: { points: [{ id: "@vertex:a", x: 0, y: 0 }, { id: "@vertex:b", x: 30, y: 0 }], lines: [{ id: "@edge:top", p1: "@vertex:a", p2: "@vertex:b" }], circles: [], arcs: [] },
  };

  it("N3: a projected edge is copied from the draft's own edges when the command hands none over", async () => {
    const s = await open({ points: [], lines: [], circles: [], constraints: [] }, { plane: face });
    expect(await s.modify("copy", { ids: ["@edge:top"], dx: 0, dy: 5 })).toEqual({ ok: true });
    const sk = s.now();
    const at = (id: string) => sk.points.find((p) => p.id === id)!;
    expect([at(sk.lines[0]!.p1), at(sk.lines[0]!.p2)].map((p) => [p.x, p.y])).toEqual([[0, 5], [30, 5]]);
  });

  it("N4: a reference dimension among the copied elements goes along as a reference dimension", async () => {
    const sk = crossed();
    sk.constraints.push({ id: "d2", kind: "distance", refs: ["l2"], number: 1, value: mm(10), driving: false, label: { x: 7, y: 0 } });
    const s = await open(sk);
    expect(await s.modify("copy", { ids: ["l2"], dx: 20, dy: 0 })).toEqual({ ok: true });
    const copy = s.now().lines.at(-1)!.id;
    expect(s.now().constraints.filter((c) => c.refs.includes(copy))).toEqual([expect.objectContaining({ kind: "distance", driving: false, value: mm(10) })]);
  });
});

describe("N6: a malformed input is answered as invalid parameters, not as an engine error", () => {
  it("the editor marks the unknown curve id of a module as a malformed input", async () => {
    const s = await open(crossed());
    const out = await s.modify("trim", { curve: "nope", pieces: [{ from: { at: "start" }, to: { at: "cut", t: 0.5 } }] });
    expect(out).toMatchObject({ ok: false, reason: "invalid", malformed: true });
  });

  it("a pattern edit with a count that is no whole number is malformed too", async () => {
    const sk = patternTangent();
    const s = await open(sk);
    expect(await s.modify("pattern-edit", { pattern: "m1", count1: 2.5 })).toMatchObject({ ok: false, reason: "invalid", malformed: true });
    expect(await s.modify("pattern-edit", { pattern: "nope" })).toMatchObject({ ok: false, reason: "invalid", malformed: true });
  });

  it("the command answers invalid_params, for an input that cannot be built and for a malformed outcome", async () => {
    const s = setup();
    const registry = new CommandRegistry({ model: s.model, store: s.store, workspace: new CommandWorkspace(s.store) });
    const editor = {
      sketchId: "f1",
      getView: () => ({ points: [], lines: [], circles: [], dimensions: [] }),
      subscribe: () => () => undefined,
      grouping: false,
      modify: () => Promise.resolve({ ok: false, reason: "invalid", message: "There is no piece 3 to keep.", malformed: true } as EditOutcome),
    } as unknown as SketchEditor;
    registry.workspace.attachSketch(editor);
    const throwing = {
      id: "thrower",
      step: "trim",
      apply: () => undefined,
      command: defineModifyCommand({ params: param.object({ x: param.string() }), input: () => { throw new MalformedInput("pieces[0].from: a cut needs its parameter t."); } }),
    } as unknown as ModifyModule;
    const broken = {
      id: "broken",
      step: "trim",
      apply: () => undefined,
      command: defineModifyCommand({ params: param.object({ x: param.string() }), input: () => { throw new Error("An invariant of the program broke."); } }),
    } as unknown as ModifyModule;
    defineModifyCommands(registry, [modifyModule("trim")!, throwing, broken]);
    // A cut without its t: cutInput throws while the input is built.
    expect(await registry.run("sketch.trim.modify", { curve: "l1", pieces: [{ from: { at: "start" }, to: { at: "cut" } }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await registry.run("sketch.thrower.modify", { x: "a" })).toMatchObject({ ok: false, error: { code: "invalid_params", message: expect.stringContaining("parameter t") } });
    // The editor's malformed outcome.
    expect(await registry.run("sketch.trim.modify", { curve: "l1", pieces: [{ from: { at: "start" }, to: { at: "end" } }], keep: 3 })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    // A plain Error is a broken invariant of the program, no fault of the caller: it is not answered as invalid parameters.
    const fault = await registry.run("sketch.broken.modify", { x: "a" });
    expect(fault).toMatchObject({ ok: false, error: { code: "internal" } });
    expect(fault).not.toMatchObject({ error: { code: "invalid_params" } });
  });

  it("a plain Error thrown by a module while it works is a fault of the program: it comes back as the error itself (the editor's failure outcome), never as an invalid or malformed input", async () => {
    const breaking = { id: "move", apply: () => { throw new Error("An invariant of the program broke."); } } as unknown as ModifyModule;
    const s = await open(crossed(), { modifiers: (id) => (id === "move" ? breaking : modifyModule(id as "move")) });
    const out = await s.modify("move", { ids: ["l1"], dx: 1, dy: 0 });
    expect(out).toMatchObject({ ok: false, reason: "engine", error: { message: "An invariant of the program broke." } });
    expect(out).not.toMatchObject({ reason: "invalid" });
  });
});

describe("N7: a parameter set to the value it has is no change", () => {
  it("nothing is committed and no undo step is made", () => {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));
    const added = addParameter(store, "Breite", "10 mm");
    if (!added.ok) throw new Error("not added");
    const before = store.getSnapshot();
    const undoable = store.canUndo;
    expect(setParameterValue(store, added.parameter.id, "10 mm")).toMatchObject({ ok: true });
    expect(store.getSnapshot()).toBe(before);
    expect(store.canUndo).toBe(undoable);
    expect(setParameterValue(store, added.parameter.id, "12 mm")).toMatchObject({ ok: true });
    expect(store.getSnapshot()).not.toBe(before);
  });
});

describe("N8: an offset whose copies do not meet at a sharp corner says the contour is not closed", () => {
  it("a line and a spline meeting at a right angle, offset without a link: the copies keep their ends, the result has the note", async () => {
    const sk: SketchData = {
      points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 10, y: 0 }, { id: "p3", x: 10, y: 5 }, { id: "p4", x: 10, y: 10 }],
      lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }],
      circles: [],
      splines: [{ id: "n1", degree: 2, poles: ["p2", "p3", "p4"], knots: [0, 1], mults: [3, 3], construction: false }],
      // The spline leaves the line at a right angle: a sharp corner at p2.
      constraints: [],
    };
    const s = await open(sk);
    // The approximation of the spline's offset to the left of the walk (x = 9), as the engine would hand it over.
    const approx = { n1: { degree: 2, poles: [{ x: 9, y: 0 }, { x: 9, y: 5 }, { x: 9, y: 10 }], knots: [0, 1], mults: [3, 3] } };
    const out = await s.modify("offset", { curve: "l1", distance: mm(1), toward: { x: 5, y: 1 }, approx });
    expect(out).toEqual({ ok: true, notes: [{ kind: "offsetOpen", curves: ["l1", "n1"] }] });
  });
});

describe("N9: a pattern edit never makes a value up", () => {
  /** A pattern of the line l1 stored without its spacing; its copy lies 20 mm on along u. */
  function unspaced(extra: Partial<SketchPattern> = {}): SketchData {
    return {
      points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 5, y: 0 }, { id: "p3", x: 20, y: 0 }, { id: "p4", x: 25, y: 0 }],
      lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }, { id: "l2", p1: "p3", p2: "p4", construction: false }],
      circles: [],
      constraints: [],
      patterns: [{ id: "m1", kind: "rectangular", sources: ["l1"], count1: 2, direction1: deg(0), instances: [{ index: [1, 0], copies: ["l2"] }], ...extra }],
    };
  }

  it("a value the pattern does not store is the one its copies are laid with, not a default", async () => {
    const s = await open(unspaced());
    expect(await s.modify("pattern-edit", { pattern: "m1", count1: 3 })).toEqual({ ok: true });
    const p = s.now().patterns![0]!;
    expect(p).toMatchObject({ count1: 3, direction1: deg(0), spacing1: mm(20) });
    const third = s.now().lines.at(-1)!;
    expect(s.now().points.find((q) => q.id === third.p1)).toMatchObject({ x: 40, y: 0 });
  });

  it("a value left out of the input stays the pattern's own (direction 30 degrees stays when only the count changes)", async () => {
    const s = await open(unspaced({ direction1: deg(30), spacing1: mm(20) }));
    expect(await s.modify("pattern-edit", { pattern: "m1", count1: 3 })).toEqual({ ok: true });
    expect(s.now().patterns![0]).toMatchObject({ direction1: deg(30), spacing1: mm(20) });
  });

  it("without the value and without a copy to read it from, the input is malformed", async () => {
    const s = await open(unspaced({ instances: [{ index: [1, 0], copies: [], suppressed: true }] }));
    expect(await s.modify("pattern-edit", { pattern: "m1", count1: 3 })).toMatchObject({ ok: false, reason: "invalid", malformed: true });
  });
});

describe("N11: sketch.curveCuts names the existing end point at a T-junction, as the tool takes it", () => {
  it("the cut of l1 where the end of l2 lies on it carries point, the same the tool's piece ends on", async () => {
    const view = {
      points: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 10, y: 0 }, { id: "q", x: 5, y: 0 }, { id: "r", x: 5, y: 10 }],
      lines: [{ id: "l1", p1: "a", p2: "b" }, { id: "l2", p1: "q", p2: "r" }],
      circles: [],
      dimensions: [],
    };
    const cuts: CurveCuts[] = [{ curve: "l1", cuts: [{ t: 0.5, x: 5, y: 0, with: "l2", kind: "touch" }] }];
    const s = setup();
    const editor = { sketchId: "f1", getView: () => view, subscribe: () => () => undefined, grouping: false, curveOps: () => Promise.resolve({ ok: true, value: cuts }) } as unknown as SketchEditor;
    s.commands.workspace.attachSketch(editor);
    const answer = await s.commands.run("sketch.curveCuts", { curve: "l1" });
    expect(answer).toMatchObject({ ok: true, result: { curves: [{ curve: "l1", cuts: [{ t: 0.5, point: "q" }] }] } });
    const tool = pieceAround(view, cuts[0]!, 0.2)!;
    expect(tool.to).toMatchObject({ at: "cut", point: "q" });
  });
});

describe("N13: the open form of a spline is worked out once per spline state", () => {
  it("the same spline on the same points gives the same geometry, and its open form is found again; a moved pole makes a new one", () => {
    const sk = {
      points: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 5, y: 5 }, { id: "c", x: 10, y: 0 }, { id: "d", x: 15, y: 5 }],
      splines: [{ id: "n1", degree: 3, poles: ["a", "b", "c", "d"], knots: [0, 1], mults: [4, 4] }],
    };
    const g1 = curveGeometry(sk, "n1")!;
    expect(curveGeometry(sk, "n1")).toBe(g1);
    const before = openFormBuildCount();
    curvePiece(g1, 0.2, 0.4);
    curvePiece(curveGeometry(sk, "n1")!, 0.5, 0.7);
    expect(openFormBuildCount()).toBe(before + 1);
    const moved = { ...sk, points: sk.points.map((p) => (p.id === "b" ? { ...p, y: 6 } : p)) };
    expect(curveGeometry(moved, "n1")).not.toBe(g1);
    curvePiece(curveGeometry(moved, "n1")!, 0.2, 0.4);
    expect(openFormBuildCount()).toBe(before + 2);
  });
});

describe("N10: a blend joins two different curves", () => {
  it("both ends on one arc are refused with their own code before the solver is asked, nothing is committed", async () => {
    const s = await open({
      points: [{ id: "o", x: 0, y: 0 }, { id: "a", x: 10, y: 0 }, { id: "b", x: 0, y: 10 }],
      lines: [],
      circles: [],
      arcs: [{ id: "r1", center: "o", start: "a", end: "b", construction: false }],
      constraints: [],
    });
    const before = s.store.getSnapshot();
    expect(await s.modify("blend", { a: "r1", endA: "start", b: "r1", endB: "end" })).toMatchObject({ ok: false, reason: "invalid", code: "blendSameCurve" });
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });
});
