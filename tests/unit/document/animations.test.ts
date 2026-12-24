// Animations in the document (document/animations.ts): the rules of the document check on the list the engine's test reads too, the format number, a round trip
// through the stored text, that they are no input of the rebuild, what a move is about and when its target is gone, and that no change of the model (own space
// given or taken, parts deleted, copied or inserted) changes or drops a move.
import { describe, expect, it } from "vitest";
import { animationEnd, animationsOf, characterCount, jointValueUnit, lostMoves, moveTargetKey, withAnimations } from "../../../app/src/document/animations.ts";
import { withoutComponents } from "../../../app/src/document/components.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { withJoints } from "../../../app/src/document/joints.ts";
import { giveOwnSpace, removeOccurrence, takeOwnSpace } from "../../../app/src/document/occurrences.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { AnimationMove, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { DOCUMENT_FORMAT_ANIMATIONS, DOCUMENT_FORMAT_EXPLODE, DOCUMENT_FORMAT_JOINTS, DOCUMENT_FORMAT_OCCURRENCES, DOCUMENT_FORMAT_PLAIN } from "../../../app/src/engine/generated/protocol.ts";
import { planInsertProject } from "../../../app/src/files/insert-project.ts";
import { packPlain } from "../../../app/src/files/plain-pack.ts";
import { copyIndependent } from "../../../app/src/model/occurrence-edit.ts";
import { ANIMATION_CASES, animationBase, animationDocument } from "../../fixtures/engine/animation-cases.ts";
import { jointBase } from "../../fixtures/engine/joint-cases.ts";

const first = (doc: HalfCubeDocument) => animationsOf(doc)[0]!;
const lost = (doc: HalfCubeDocument) => [...lostMoves(doc, first(doc))];

describe("the rules of the document check", () => {
  it.each(ANIMATION_CASES.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const problems = documentProblems(animationDocument(c));
    expect(problems.length === 0).toBe(c.expected === null);
    expect(problems.join("\n")).toContain(c.expected ?? "");
  });

  it("refuse numbers that are none, fields nobody knows and fields that say nothing", () => {
    const changes: Record<string, unknown>[] = [{ to: Number.NaN }, { start: Number.POSITIVE_INFINITY }, { even: false }, { extra: 1 }, { joint: 3 }, { to: null }];
    const accepted = changes.filter((change) => {
      const doc = animationBase();
      Object.assign(first(doc).moves[0]!, change);
      return documentProblems(doc).length === 0;
    });
    expect(accepted).toEqual([]);
  });

  it("the shared list has a move of every kind", () => {
    expect(first(animationBase()).moves.map((m) => m.kind)).toEqual(["joint", "place", "explode", "fade", "view", "turntable", "text"]);
    expect(ANIMATION_CASES.length).toBeGreaterThanOrEqual(50);
  });
});

describe("the format version", () => {
  it("is 8 only with animations; without them each document keeps the one it had, and its text byte for byte", () => {
    const joints = jointBase();
    const { joints: _j, ...placed } = joints;
    const { occurrences: _o, ...plain } = placed;
    const exploded = { ...joints, occurrences: joints.occurrences!.map((o, i) => (i === 0 ? { ...o, explode: { x: 0, y: 0, z: 5 } } : o)) };
    const list = first(animationBase());
    for (const [doc, format] of [
      [plain, DOCUMENT_FORMAT_PLAIN],
      [placed, DOCUMENT_FORMAT_OCCURRENCES],
      [joints, DOCUMENT_FORMAT_JOINTS],
      [exploded, DOCUMENT_FORMAT_EXPLODE],
    ] as const) {
      const before = withCurrentFormat(doc);
      expect(before.format).toBe(format);
      const animated = withAnimations(before, [list]);
      expect(animated.format).toBe(DOCUMENT_FORMAT_ANIMATIONS);
      // An emptied list leaves no trace.
      expect(serializeDocument(withAnimations(animated, []))).toBe(serializeDocument(before));
    }
    expect([DOCUMENT_FORMAT_EXPLODE, DOCUMENT_FORMAT_ANIMATIONS]).toEqual([7, 8]);
  });

  it("the copy written without the engine, for the recovery, has it too", async () => {
    const manifestOf = async (doc: HalfCubeDocument) => {
      const text = new TextDecoder().decode((await packPlain(doc, "v0.0.0"))!);
      return JSON.parse(text.slice(text.indexOf("{\n"), text.indexOf("}\n") + 1)) as { formatVersion: number };
    };
    expect((await manifestOf(animationBase())).formatVersion).toBe(8);
    expect((await manifestOf({ ...animationBase(), animations: [] })).formatVersion).toBe(DOCUMENT_FORMAT_JOINTS);
  });

  it("survives the stored text unchanged", () => {
    const doc = animationBase();
    expect(JSON.parse(serializeDocument(doc))).toEqual(doc);
  });

  it("what the engine gets is the same with and without animations", () => {
    const doc = animationBase();
    const { occurrences: _o, joints: _j, animations: _a, ...plain } = doc;
    const animated = withAnimations({ ...plain, format: DOCUMENT_FORMAT_PLAIN }, animationsOf(doc));
    expect(withoutComponents(animated)).not.toHaveProperty("animations");
    expect(withoutComponents(animated).format).toBe(DOCUMENT_FORMAT_PLAIN);
    expect(serializeDocument(withoutComponents(doc))).toBe(serializeDocument(withoutComponents(plain)));
  });
});

describe("what a move is about", () => {
  const move = (change: Partial<Record<string, unknown>>): AnimationMove => ({ ...first(animationBase()).moves[0]!, ...change });

  it("joints that follow each other are one target, each value of a joint is one of its own", () => {
    const doc = animationBase();
    expect(moveTargetKey(doc, move({ joint: "j11" }))).toBe(moveTargetKey(doc, move({ joint: "j10" })));
    expect(moveTargetKey(doc, move({ joint: "j14", index: 0 }))).not.toBe(moveTargetKey(doc, move({ joint: "j14", index: 1 })));
    const keys = first(doc).moves.map((m) => moveTargetKey(doc, m));
    expect(new Set(keys).size).toBe(7);
  });

  it("knows the unit of every value of a joint", () => {
    expect([0, 1, 2, 3].map((i) => jointValueUnit({ kind: "planar" }, i))).toEqual(["mm", "mm", "deg", undefined]);
    expect(jointValueUnit({ kind: "rigid" }, 0)).toBeUndefined();
  });

  it("is lost with its target, not with a suppressed joint, and is back when the target is", () => {
    const doc = animationBase();
    expect(lost(doc)).toEqual([]);
    expect(lost(withJoints(doc, doc.joints!.map((j) => (j.id === "j10" ? { ...j, suppressed: true as const } : j))))).toEqual([]);
    const other = withJoints(doc, doc.joints!.filter((j) => j.id !== "j10" && j.id !== "j11"));
    expect(lost(other)).toEqual(["z31"]);
    expect(lost({ ...doc, views: [] })).toEqual(["z35"]);
    // A joint that became another kind: a distance is no angle.
    expect(lost({ ...doc, joints: doc.joints!.map((j) => (j.id === "j10" ? { ...j, kind: "slider" as const } : j)) })).toEqual(["z31"]);
  });

  it("ends with its last move, and counts an emoji as one character", () => {
    expect(animationEnd(first(animationBase()))).toBe(7000);
    expect(animationEnd({ moves: [] })).toBe(0);
    expect(characterCount("a\u{1F600}ä")).toBe(3);
  });
});

describe("a change of the model never changes a move", () => {
  it("not when the target goes away in a commit, and undo brings the target back to it", () => {
    const doc = animationBase();
    const store = new DocumentStore(doc);
    const change = removeOccurrence(doc, "i1");
    if (!change.ok) throw new Error(JSON.stringify(change.refusal));
    store.commit(() => change.doc);
    const now = store.getSnapshot();
    expect(animationsOf(now)).toEqual(animationsOf(doc));
    expect(documentProblems(now)).toEqual([]);
    expect(lost(now)).toContain("z32");
    store.undo();
    expect(lost(store.getSnapshot())).toEqual([]);
  });

  it("a component that gets a space of its own keeps the moves of its body; when it loses the space the moves of the occurrence are lost, not dropped", () => {
    const doc = animationBase();
    const moves = first(doc).moves;
    const change = giveOwnSpace(doc, "h4", "i90");
    if (!change.ok) throw new Error(JSON.stringify(change.refusal));
    expect(animationsOf(change.doc)).toEqual(animationsOf(doc));
    expect(lost(change.doc)).toEqual([]);
    const onOccurrence = withAnimations(change.doc, [{ ...first(doc), moves: [...moves, { id: "z50", kind: "place", part: "i90", offset: { x: 1, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 }, start: 0, duration: 100 }] }]);
    expect(lost(onOccurrence)).toEqual([]);
    const back = takeOwnSpace(onOccurrence, "h4");
    if (!back.ok) throw new Error(JSON.stringify(back.refusal));
    expect(documentProblems(back.doc)).toEqual([]);
    expect(animationsOf(back.doc)).toEqual(animationsOf(onOccurrence));
    expect(lost(back.doc)).toEqual(["z50"]);
  });
});

describe("animations stay with their document", () => {
  it("a project that is inserted leaves its animations behind and says how many; the open document keeps its own", () => {
    const into = { ...animationBase(), documentId: "open" };
    const plan = planInsertProject(into, animationBase(), { name: "Schrank", parent: "root" });
    if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
    expect(documentProblems(plan.doc)).toEqual([]);
    expect(plan.facts.animations).toBe(2);
    expect(animationsOf(plan.doc)).toEqual(animationsOf(into));
    const plain = planInsertProject(jointBase(), animationBase(), { name: "Schrank", parent: "root" });
    if (!plain.ok) throw new Error(JSON.stringify(plain.refusal));
    expect(plain.doc).not.toHaveProperty("animations");
    expect(plain.doc.format).toBe(DOCUMENT_FORMAT_JOINTS);
  });

  it("a copy of a part takes no moves along and leaves the ones there are alone", () => {
    const store = new DocumentStore(animationBase());
    const copied = copyIndependent(store, { component: "h3", in: "root", name: "Kopie" });
    if (!copied.ok) throw new Error(JSON.stringify(copied.refusal));
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    expect(animationsOf(store.getSnapshot())).toEqual(animationsOf(animationBase()));
  });
});
