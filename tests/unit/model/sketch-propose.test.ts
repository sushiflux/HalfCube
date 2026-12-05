// What the sketch editor sends and keeps of the two fields that sketch.solve got: explain (the id of the constraint or dimension an edit
// adds: the answer of a refused sketch carries the others that take part) and proposals (constraints that are only proposals: the engine leaves out
// the ones that would repeat or contradict what is there, the editor commits the rest as ONE undo step). The engine is a stand-in that answers
// what each test says; the real engine's answer is in sketch-propose-engine.test.ts.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { SketchData } from "../../../app/src/document/types.ts";
import type { Reply } from "../../../app/src/engine/client.ts";
import type { SketchSolveResult } from "../../../app/src/engine/generated/protocol.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { document } from "../../fixtures/engine/cases.ts";
import type { SolveCommand } from "./solve-link.ts";

/** What a test says about the answer: the fields of the result it wants to set, by what the engine was asked. */
type Answer = (command: SolveCommand) => Partial<SketchSolveResult>;

function link(answer: Answer = () => ({})): { link: EngineLink; asked: SolveCommand[] } {
  const asked: SolveCommand[] = [];
  let n = 0;
  const result: EngineLink = {
    isReady: () => true,
    onReady: () => () => undefined,
    request: ((command: SolveCommand) => {
      asked.push(command);
      const id = ++n;
      const message: SketchSolveResult = {
        type: "sketchSolveResult",
        replyTo: id,
        status: "solved",
        dof: 0,
        points: command.sketch.points.map((p) => ({ id: p.id, x: p.x, y: p.y })),
        circles: [],
        entities: {},
        constraints: {},
        conflicting: [],
        redundant: [],
        partiallyRedundant: [],
        reference: {},
        profiles: [],
        freedom: [],
        frame: { origin: { x: 0, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
        timeMs: 1,
        ...answer(command),
      };
      const reply: Promise<Reply<"sketch.solve">> = Promise.resolve({ message, payload: new ArrayBuffer(0) });
      return { id, reply };
    }) as unknown as EngineLink["request"],
    cancel: () => undefined,
  };
  return { link: result, asked };
}

/** A free line l1 (p1 to p2), a second free line l2 (p3 to p4) and a point p5 on none of them. */
function sketch(): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 10, y: 0.2 },
      { id: "p3", x: 0, y: 10 },
      { id: "p4", x: 10, y: 10 },
      { id: "p5", x: 20, y: 20 },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p3", p2: "p4", construction: false },
    ],
    circles: [],
    constraints: [],
    steps: [{ id: "s1", kind: "line", members: ["l1", "p1", "p2", "l2", "p3", "p4"], number: 1 }],
  };
}

async function open(answer?: Answer) {
  const engine = link(answer);
  const store = new DocumentStore(document(sketch()));
  const editor = await SketchEditorImpl.open({ link: engine.link, store }, "f1", () => undefined);
  const now = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  engine.asked.length = 0; // the solve of opening the sketch is not what is asked about
  return { ...engine, store, editor, now };
}

describe("explain: the constraint or dimension an edit adds is named to the engine", () => {
  it("a constraint: its own id, the id the sketch gets, and no proposals", async () => {
    const s = await open();
    expect(await s.editor.addConstraint("horizontal", ["l1"])).toEqual({ ok: true });
    const made = s.now().constraints.find((c) => c.kind === "horizontal")!;
    expect(s.asked).toHaveLength(1);
    expect(s.asked[0]!.explain).toBe(made.id);
    expect(s.asked[0]!).not.toHaveProperty("proposals");
  });

  it("a dimension: its own id", async () => {
    const s = await open();
    expect(await s.editor.addDimension("distance", ["l1"], { value: 10, unit: "mm" }, { x: 5, y: 3 })).toEqual({ ok: true });
    const made = s.now().constraints.find((c) => c.kind === "distance")!;
    expect(s.asked.at(-1)!.explain).toBe(made.id);
  });

  it("a shape, a removal and a change of a value name nothing (they add no constraint the user asked for)", async () => {
    const s = await open();
    await s.editor.addShape("line", { a: { x: 30, y: 0 }, b: { x: 40, y: 0 } });
    await s.editor.remove(["l2"]);
    expect(s.asked.length).toBeGreaterThan(0);
    for (const command of s.asked) expect(command).not.toHaveProperty("explain");
  });

  it("the refusal carries the constraints the engine named as taking part, in the answer's order", async () => {
    const s = await open((command) => (command.explain ? { status: "redundant", redundant: [command.explain], explained: ["k8", "d3"] } : {}));
    const before = s.now();
    const outcome = await s.editor.addConstraint("horizontal", ["l1"]);
    expect(outcome).toMatchObject({ ok: false, reason: "rejected", explained: ["k8", "d3"] });
    expect(s.now()).toBe(before);
  });

  it("a refusal without the field (no search, out of time, an older engine) has none", async () => {
    const s = await open((command) => (command.explain ? { status: "conflicting", conflicting: ["k1"] } : {}));
    const outcome = await s.editor.addConstraint("horizontal", ["l1"]);
    expect(outcome).toMatchObject({ ok: false, reason: "rejected" });
    expect(outcome).not.toHaveProperty("explained");
    const empty = await open((command) => (command.explain ? { status: "conflicting", conflicting: ["k1"], explained: [] } : {}));
    expect(await empty.editor.addConstraint("horizontal", ["l1"])).not.toHaveProperty("explained");
  });
});

describe("propose", () => {
  const horizontals = [
    { kind: "horizontal", refs: ["l1"] },
    { kind: "horizontal", refs: ["l2"] },
    { kind: "parallel", refs: ["l1", "l2"] },
  ] as const;
  const mutable = () => horizontals.map((p) => ({ kind: p.kind, refs: [...p.refs] }));

  it("sends the proposals in the order given, as the ids of the new constraints, and keeps them all as ONE undo step", async () => {
    const s = await open();
    const outcome = await s.editor.propose(mutable());
    expect(s.asked).toHaveLength(1);
    const ids = s.asked[0]!.proposals!;
    expect(ids).toHaveLength(3);
    expect(s.asked[0]!).not.toHaveProperty("explain");
    expect(s.now().constraints.map((c) => [c.id, c.kind])).toEqual([[ids[0], "horizontal"], [ids[1], "horizontal"], [ids[2], "parallel"]]);
    expect(outcome).toEqual({ ok: true, added: ids, dropped: [], proposalsCut: false });
    // One step lists them all, and one undo takes them all back.
    const step = s.now().steps!.at(-1)!;
    expect(step).toMatchObject({ kind: "constraint", members: ids });
    expect(s.store.undo()).toBe(true);
    expect(s.now().constraints).toEqual([]);
    expect(s.store.canUndo).toBe(false);
  });

  it("leaves out what the engine dropped: not in the sketch, not in the step, named in the answer, with the cut", async () => {
    const s = await open((command) => (command.proposals ? { dropped: [command.proposals[1]!, command.proposals[2]!], proposalsCut: true } : {}));
    const outcome = await s.editor.propose(mutable());
    const ids = s.asked[0]!.proposals!;
    expect(s.now().constraints.map((c) => c.id)).toEqual([ids[0]]);
    expect(s.now().steps!.at(-1)).toMatchObject({ kind: "constraint", members: [ids[0]] });
    expect(outcome).toEqual({
      ok: true,
      added: [ids[0]],
      dropped: [{ kind: "horizontal", refs: ["l2"] }, { kind: "parallel", refs: ["l1", "l2"] }],
      proposalsCut: true,
    });
    expect(s.store.undo()).toBe(true);
    expect(s.now().constraints).toEqual([]);
    expect(s.store.canUndo).toBe(false);
  });

  it("commits nothing when every proposal was left out: no undo step, the sketch is the same", async () => {
    const s = await open((command) => (command.proposals ? { dropped: command.proposals } : {}));
    const before = s.now();
    const outcome = await s.editor.propose(mutable());
    expect(outcome).toMatchObject({ ok: true, added: [], proposalsCut: false });
    expect(outcome.ok && outcome.dropped).toHaveLength(3);
    expect(s.now()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });

  it("treats an answer without dropped (an engine that does not check them yet) as: nothing left out", async () => {
    const s = await open();
    const outcome = await s.editor.propose(mutable());
    expect(outcome).toMatchObject({ ok: true, dropped: [], proposalsCut: false });
    expect(s.now().constraints).toHaveLength(3);
  });

  it("is refused as every edit is when the sketch is not solved: nothing is committed", async () => {
    const s = await open((command) => (command.proposals ? { status: "conflicting", conflicting: ["k1"] } : {}));
    const before = s.now();
    expect(await s.editor.propose(mutable())).toMatchObject({ ok: false, reason: "rejected" });
    expect(s.now()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });

  it("refuses a proposal that is no constraint of the elements (an unknown reference, a kind that refuses them) and asks the engine nothing", async () => {
    const s = await open();
    expect(await s.editor.propose([{ kind: "horizontal", refs: ["l1"] }, { kind: "horizontal", refs: ["l77"] }])).toMatchObject({ ok: false, reason: "invalid" });
    expect(await s.editor.propose([{ kind: "curvature", refs: ["l1", "l2"] }])).toMatchObject({ ok: false, reason: "invalid", code: "curvatureTwoLines" });
    expect(s.asked).toEqual([]);
    expect(s.now().constraints).toEqual([]);
  });

  it("an empty list asks nothing and changes nothing", async () => {
    const s = await open();
    expect(await s.editor.propose([])).toEqual({ ok: true, added: [], dropped: [], proposalsCut: false });
    expect(s.asked).toEqual([]);
    expect(s.store.canUndo).toBe(false);
  });

  it("follows the edits that run before it (one edit after the other)", async () => {
    const s = await open();
    const first = s.editor.addConstraint("fix", ["p5"]);
    const second = s.editor.propose([{ kind: "horizontal", refs: ["l1"] }]);
    expect(await first).toEqual({ ok: true });
    expect(await second).toMatchObject({ ok: true });
    expect(s.now().constraints.map((c) => c.kind)).toEqual(["fix", "horizontal"]);
    expect(s.asked.map((c) => ("proposals" in c ? "proposals" : "explain" in c ? "explain" : "plain"))).toEqual(["explain", "proposals"]);
  });
});
