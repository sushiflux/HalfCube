// The two additions of the modification seam (model/sketch-modify.ts): ModifyDraft.joinStep (new elements join a step that is in the sketch already)
// and ModifyDraft.projected (the fixed edges of the face the sketch lies on, read only). Stand-in modules through the editor's deps; the engine is the
// stand-in that solves where the sketch is.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { ProjectedGeometry, SketchData } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import type { EditOutcome } from "../../../app/src/model/editors.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import type { SolvePlane } from "../../../app/src/model/sketch-frames.ts";
import { joinStepMembers, type ModifyDraft, type ModifyModule } from "../../../app/src/model/sketch-modify.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "./solve-link.ts";

type Apply = (draft: ModifyDraft, input: Record<string, unknown>) => void;
const module = (id: string, step: ModifyModule["step"], apply: Apply): ModifyModule => ({ id, ...(step ? { step } : {}), apply }) as unknown as ModifyModule;

/** A line l1 in the step s1 and a second line l2 in the step s2. */
function base(): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 10, y: 0 },
      { id: "p3", x: 0, y: 5 },
      { id: "p4", x: 10, y: 5 },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p3", p2: "p4", construction: false },
    ],
    circles: [],
    constraints: [],
    steps: [
      { id: "s1", kind: "line", members: ["l1", "p1", "p2"], number: 1 },
      { id: "s2", kind: "line", members: ["l2", "p3", "p4"], number: 2 },
    ],
    shapeCounts: { line: 2 },
  };
}

const face: ProjectedGeometry = { points: [{ id: "@vertex:a", x: 1, y: 2 }], lines: [], circles: [], arcs: [] };
let seen: ProjectedGeometry | null | undefined;

const modules: Record<string, ModifyModule> = {
  // Without a step of its own, like a pattern edit: a new point that joins the step of l1.
  join: module("join", undefined, (d, input) => {
    const q = d.newPoint(3, 3);
    d.joinStep((input.step as string | undefined) ?? "s1", [q, ...((input.also as string[] | undefined) ?? [])]);
  }),
  // Joins what the step has already, twice over.
  joinHave: module("joinHave", undefined, (d) => d.joinStep("s1", ["l1", "p1", "l1"])),
  // With a step of its own: the new point is a member of the module's step and of s1 as well.
  joinAndOwn: module("joinAndOwn", "trim", (d) => {
    const q = d.newPoint(4, 4);
    d.joinStep("s1", [q]);
  }),
  read: module("read", undefined, (d) => {
    seen = d.projected;
  }),
};

async function open(plane: SolvePlane = {}) {
  const store = new DocumentStore(document(base()));
  const editor = await SketchEditorImpl.open({ link: solveLink(), store, modifiers: (id) => modules[id] }, "f1", () => undefined, plane);
  const sketch = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  const modify = (id: string, input: Record<string, unknown> = {}): Promise<EditOutcome> =>
    (editor as unknown as { modify(id: string, input: unknown): Promise<EditOutcome> }).modify(id, input);
  return { store, sketch, modify };
}

describe("ModifyDraft.joinStep", () => {
  it("adds the elements to the step that is there, with no step of its own, as one undo step", async () => {
    const s = await open();
    const before = s.store.getSnapshot();
    expect(await s.modify("join")).toEqual({ ok: true });
    const sk = s.sketch();
    const q = sk.points.at(-1)!;
    expect(sk.steps).toHaveLength(2);
    expect(sk.steps![0]!.members).toEqual(["l1", "p1", "p2", q.id]);
    expect(sk.steps![1]!.members).toEqual(["l2", "p3", "p4"]);
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("skips members the step has already, and a member named twice; nothing changed means no commit", async () => {
    const s = await open();
    const before = s.store.getSnapshot();
    expect(await s.modify("joinHave")).toEqual({ ok: true });
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });

  it("is a member of the step it joins only: every element belongs to exactly one step, the module's own step does not list it again", async () => {
    const s = await open();
    await s.modify("joinAndOwn");
    const sk = s.sketch();
    const q = sk.points.at(-1)!.id;
    expect(sk.steps![0]!.members).toContain(q);
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "trim", members: [] });
    expect(sk.steps!.filter((st) => st.members.includes(q))).toHaveLength(1);
  });

  it("refuses a step the sketch does not have and an element it does not have, and changes nothing", async () => {
    const s = await open();
    const before = s.store.getSnapshot();
    expect(await s.modify("join", { step: "s9" })).toMatchObject({ ok: false, reason: "invalid", message: 'The sketch has no step "s9".' });
    expect(await s.modify("join", { also: ["p99"] })).toMatchObject({ ok: false, reason: "invalid", message: 'The sketch has no element "p99" to add to the step "s1".' });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("the pure helper hands the very same sketch back when the step has them all", () => {
    const sketch = base();
    expect(joinStepMembers(sketch, "s1", ["p1", "l1"])).toBe(sketch);
    const next = joinStepMembers(sketch, "s2", ["p1"]);
    expect(next.steps![1]!.members).toEqual(["l2", "p3", "p4", "p1"]);
    expect(next.steps![0]).toBe(sketch.steps![0]);
  });
});

describe("ModifyDraft.projected", () => {
  it("is the face's edges on a sketch on a face, the very same object", async () => {
    const s = await open({ projected: face });
    seen = undefined;
    await s.modify("read");
    expect(seen).toBe(face);
  });

  it("is null on an origin plane", async () => {
    const s = await open();
    seen = undefined;
    await s.modify("read");
    expect(seen).toBeNull();
  });
});
