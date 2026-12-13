// Two ways the editor takes constraints: several changes as ONE edit (changeConstraints: one draft, one request, one commit; a refusal commits
// nothing and leaves no undo step) and a constraint added without asking the engine to explain a refusal (addConstraint with explain false). On the
// stand-in engine of the unit tests (solve-link.ts), which records what it was asked.
import { expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { openWith } from "./copy-fixture.ts";
import { solveLink, type SolveCommand } from "./solve-link.ts";

const pt = (id: string, x: number, y: number) => ({ id, x, y });

/** Two lines l1 (p1-p2) and l2 (p3-p4) with a tangent-like pair of constraints k1 (parallel) and k2 (horizontal l1) already in. */
const sketch = (): SketchData => ({
  points: [pt("p1", 0, 0), pt("p2", 10, 0), pt("p3", 0, 5), pt("p4", 10, 5)],
  lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }, { id: "l2", p1: "p3", p2: "p4", construction: false }],
  circles: [],
  constraints: [{ id: "k1", kind: "parallel", refs: ["l1", "l2"] }, { id: "k2", kind: "horizontal", refs: ["l1"] }],
  steps: [{ id: "s1", kind: "constraint", members: ["k1"] }, { id: "s2", kind: "constraint", members: ["k2"] }],
});

/** The stand-in engine with a log of the requests it got. */
function recording(refuse?: (sketch: SketchData) => "conflicting" | "redundant" | null): { link: EngineLink; asked: SolveCommand[] } {
  const inner = solveLink(refuse ? { refuse } : {});
  const asked: SolveCommand[] = [];
  const link: EngineLink = {
    ...inner,
    request: ((command: SolveCommand) => {
      if (command.type === "sketch.solve") asked.push(command);
      return (inner.request as (c: SolveCommand) => ReturnType<EngineLink["request"]>)(command);
    }) as unknown as EngineLink["request"],
  };
  return { link, asked };
}

it("changeConstraints: the removal and the addition are one request, one commit, one undo step; the new step has the new constraint", async () => {
  const { link, asked } = recording();
  const s = await openWith(sketch(), link);
  const before = asked.length;
  const outcome = await s.editor.changeConstraints({ remove: ["k1"], add: [{ kind: "perpendicular", refs: ["l1", "l2"] }], explain: 0 });
  expect(outcome).toEqual({ ok: true });
  expect(asked.length - before).toBe(1);
  const now = s.now();
  expect(now.constraints.map((c) => c.kind)).toEqual(["horizontal", "perpendicular"]);
  // The step of the removed constraint is gone with it, the new one has a step of its own.
  expect(now.steps!.map((st) => st.members)).toEqual([["k2"], [now.constraints[1]!.id]]);
  // The engine is asked to explain the new constraint, not the sketch as a whole.
  expect(asked.at(-1)!.explain).toBe(now.constraints[1]!.id);
  // One undo brings the sketch back as it was, the removed constraint with its id.
  expect(s.store.undo()).toBe(true);
  expect(s.now()).toEqual(sketch());
  expect(s.store.canUndo).toBe(false);
});

it("changeConstraints: an engine that refuses leaves the document the very same one, the removed constraint with its id and step, and no undo step", async () => {
  const { link, asked } = recording((candidate) => (candidate.constraints.some((c) => c.kind === "perpendicular") ? "conflicting" : null));
  const s = await openWith(sketch(), link);
  const snapshot = s.store.getSnapshot();
  const outcome = await s.editor.changeConstraints({ remove: ["k1"], add: [{ kind: "perpendicular", refs: ["l1", "l2"] }], explain: 0 });
  expect(outcome).toMatchObject({ ok: false, reason: "rejected", problem: { code: "sketch_conflicting" } });
  expect(s.store.getSnapshot()).toBe(snapshot);
  expect(s.now().constraints.find((c) => c.id === "k1")).toEqual({ id: "k1", kind: "parallel", refs: ["l1", "l2"] });
  expect(s.now().steps).toEqual(sketch().steps);
  expect(s.store.canUndo).toBe(false);
  // Exactly one request went out for the whole change (the take-out and the put-in are not two edits).
  expect(asked.filter((c) => c.sketch.constraints.some((k) => k.kind === "perpendicular"))).toHaveLength(1);
});

it("changeConstraints: several constraints at once, no explain when none is named, and a malformed reference changes nothing", async () => {
  const { link, asked } = recording();
  const s = await openWith(sketch(), link);
  const snapshot = s.store.getSnapshot();
  expect(await s.editor.changeConstraints({ remove: [], add: [{ kind: "fix", refs: ["p1"] }, { kind: "fix", refs: ["p3"] }] })).toEqual({ ok: true });
  expect(s.now().constraints.map((c) => c.kind)).toEqual(["parallel", "horizontal", "fix", "fix"]);
  expect(asked.at(-1)!.explain).toBeUndefined();
  expect(s.store.undo()).toBe(true);
  expect(s.store.getSnapshot()).toBe(snapshot);
  const bad = await s.editor.changeConstraints({ remove: ["k1"], add: [{ kind: "fix", refs: ["nope"] }] });
  expect(bad).toMatchObject({ ok: false, reason: "invalid" });
  expect(s.store.getSnapshot()).toBe(snapshot);
});

it("addConstraint asks the engine to explain a refusal, unless the caller says it does not need it", async () => {
  const { link, asked } = recording();
  const s = await openWith(sketch(), link);
  expect(await s.editor.addConstraint("vertical", ["l2"])).toEqual({ ok: true });
  const first = s.now().constraints.at(-1)!;
  expect(asked.at(-1)!.explain).toBe(first.id);
  expect(await s.editor.addConstraint("fix", ["p4"], { explain: false })).toEqual({ ok: true });
  expect(asked.at(-1)!.explain).toBeUndefined();
  expect(s.now().constraints.at(-1)!.kind).toBe("fix");
});

it("addDimension asks the engine to explain a refusal, unless the caller says it does not need it (the silent try of the dimension tool)", async () => {
  const { link, asked } = recording();
  const s = await openWith(sketch(), link);
  expect(await s.editor.addDimension("distance", ["l1"], { value: 10, unit: "mm" }, { x: 5, y: 3 })).toEqual({ ok: true });
  const first = s.now().constraints.at(-1)!;
  expect(asked.at(-1)!.explain).toBe(first.id);
  expect(await s.editor.addDimension("distance", ["l2"], { value: 12, unit: "mm" }, { x: 5, y: 6 }, { explain: false })).toEqual({ ok: true });
  expect(asked.at(-1)!.explain).toBeUndefined();
  expect(s.now().constraints.at(-1)!.refs).toEqual(["l2"]);
});

it("a constraint that the sketch fixes already but that still solves comes back as ok with the constraints that fix it (explained); without a hint from the engine, a plain ok", async () => {
  const inner = solveLink({ explainedWhenSolved: (sk) => (sk.constraints.some((c) => c.kind === "perpendicular") ? ["k1", "k2"] : null) });
  const s = await openWith(sketch(), inner);
  expect(await s.editor.addConstraint("vertical", ["l2"])).toEqual({ ok: true });
  expect(await s.editor.addConstraint("perpendicular", ["l1", "l2"])).toEqual({ ok: true, explained: ["k1", "k2"] });
  // Kept: the sketch took it.
  expect(s.now().constraints.at(-1)!.kind).toBe("perpendicular");
  // A caller that does not ask for the explanation (explain false) gets none.
  expect(await s.editor.addConstraint("perpendicular", ["l1", "l2"], { explain: false })).toEqual({ ok: true });
});
