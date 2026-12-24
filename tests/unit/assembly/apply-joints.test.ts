// The joints of a document applied (assembly/apply-joints.ts) and the undo steps that make and change them (model/joint-edit.ts): a cabinet door on two hinges
// and a drawer on two slides (each a loop, solved through the engine; here a stand-in), a dimension that moves the hinge and the door with it, a lost reference
// that leaves the parts where they are, and making, changing, renaming and deleting joints in the store.
import { describe, expect, it } from "vitest";
import { applyJoints, spaceAssemblies, valuesForDocument, valuesForSolving, withJointResults } from "../../../app/src/assembly/apply-joints.ts";
import { viewJointFrames } from "../../../app/src/assembly/joint-frames.ts";
import { applyPlacement, type Placement } from "../../../app/src/assembly/placement.ts";
import { solveTree } from "../../../app/src/assembly/tree.ts";
import { jointsOf } from "../../../app/src/document/joints.ts";
import { placementOf } from "../../../app/src/document/occurrences.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { addJoint, changeJoint, followJoints, removeJoints, renameJoint, type JointSolver } from "../../../app/src/model/joint-edit.ts";
import { aboutZ, cabinet, cabinetView, fakeAssemblyLink, HINGE_1, HINGE_2, silentLink, SLIDE_L, SLIDE_R } from "./joint-scene.ts";

const close = (a: readonly number[], b: readonly number[], digits = 9) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const placeOf = (doc: HalfCubeDocument, id: string): Placement => placementOf(doc.occurrences!.find((o) => o.id === id)!);

/** A stand-in engine for the loops: it answers the places the tree walk gives without the joints that close them, which is right when they fit. */
function loopEngine(doc: HalfCubeDocument, closing: readonly string[]) {
  const ctx = { doc, view: cabinetView() };
  const frames = viewJointFrames(ctx, jointsOf(doc));
  const places = new Map<string, Placement>();
  for (const a of spaceAssemblies(doc, frames)) {
    for (const [id, p] of solveTree(a.parts, a.joints.filter((j) => !closing.includes(j.id))).placements) places.set(id, p);
  }
  return fakeAssemblyLink(() => places);
}

describe("units", () => {
  it("angles are degrees in the document and radians for the maths, the ball's turn too; lengths stay mm", () => {
    expect(valuesForSolving("cylindrical", [5, 90])).toEqual([5, Math.PI / 2]);
    close(valuesForSolving("ball", [90, 0, 180]), [Math.PI / 2, 0, Math.PI]);
    close(valuesForDocument("planar", valuesForSolving("planar", [1, 2, 45])), [1, 2, 45]);
  });
});

describe("a cabinet door on two hinges and a drawer on two slides", () => {
  it("the door turns 30 degrees about the hinge axis, the drawer comes out 50 mm; the cabinet stays and nothing is merged", async () => {
    const doc = cabinet();
    expect(documentProblems(doc)).toEqual([]);
    const { link, asked } = loopEngine(doc, ["j31", "j33"]);
    const frames = viewJointFrames({ doc, view: cabinetView() }, jointsOf(doc));
    const answer = await applyJoints(doc, frames, link);
    // One space, one request: both loops go to the engine together; the parts stay parts of their own.
    expect(asked).toHaveLength(1);
    expect(asked[0]!.parts.map((p) => p.id).sort()).toEqual(["i1", "i5", "root"]);
    expect(asked[0]!.parts.find((p) => p.id === "root")?.fixed).toBe(true);
    const door = answer.placements.get("i1")!;
    close(door.turn, aboutZ(30));
    close(door.move, [0, 0, 0]);
    close(applyPlacement(door, [100, 0, 50]), [100 * Math.cos(Math.PI / 6), 50, 50].map((v, i) => (i === 1 ? 100 * Math.sin(Math.PI / 6) : v)));
    close(answer.placements.get("i5")!.move, [50, 0, 0]);
    for (const id of ["j30", "j31", "j32", "j33"]) expect(answer.joints.get(id)?.state).toBe("applied");
    expect(answer.joints.get("j30")).toEqual({ state: "applied", values: [30] });
    const after = withJointResults(doc, answer);
    expect(documentProblems(after)).toEqual([]);
    close(placeOf(after, "i1").turn, aboutZ(30));
    // The values were reached: the joints are not written again.
    expect(after.joints).toBe(doc.joints);
  });

  it("one hinge and one slide are a tree: no engine is asked", async () => {
    const doc = cabinet([HINGE_1, SLIDE_L]);
    const answer = await applyJoints(doc, viewJointFrames({ doc, view: cabinetView() }, jointsOf(doc)), silentLink);
    expect(answer.joints.get("j30")?.state).toBe("applied");
    close(answer.placements.get("i1")!.turn, aboutZ(30));
    close(answer.placements.get("i5")!.move, [50, 0, 0]);
  });

  it("a fixed part is an anchor and is never moved, whatever the engine answers", async () => {
    const base = cabinet([HINGE_1]);
    const doc = { ...base, occurrences: base.occurrences!.map((o) => (o.id === "i1" ? { ...o, fixed: true as const } : o)) };
    // Two anchors joined: that is for the engine, which here answers the door somewhere else.
    const { link, asked } = fakeAssemblyLink(() => new Map([["i1", { move: [5, 0, 0], turn: [0, 0, 0, 1] }]]));
    const answer = await applyJoints(doc, viewJointFrames({ doc, view: cabinetView() }, jointsOf(doc)), link);
    expect(asked[0]!.parts.find((p) => p.id === "i1")?.fixed).toBe(true);
    expect(placeOf(withJointResults(doc, answer), "i1")).toEqual(placeOf(doc, "i1"));
  });
});

describe("a dimension that changes", () => {
  it("moves the hinge, and the door follows it when the joints are solved again", async () => {
    const doc = cabinet([HINGE_1, SLIDE_L]);
    const solver = (hingeX: number): JointSolver => ({ view: cabinetView({ hingeX }), link: silentLink });
    const first = await followJoints(doc, solver(0));
    close(placeOf(first.doc, "i1").move, [0, 0, 0]);
    const moved = await followJoints(first.doc, solver(10));
    close(placeOf(moved.doc, "i1").move, [10, 0, 0]);
    close(placeOf(moved.doc, "i1").turn, aboutZ(30));
    // The drawer is not joined to the hinge: it stays.
    close(placeOf(moved.doc, "i5").move, [50, 0, 0]);
    expect(documentProblems(moved.doc)).toEqual([]);
  });
});

describe("a lost reference", () => {
  it("names the side and why, and the parts stay where they are", async () => {
    const doc = cabinet([HINGE_1, SLIDE_L]);
    const answer = await applyJoints(doc, viewJointFrames({ doc, view: cabinetView({ without: ["f5:hinge1"] }) }, jointsOf(doc)), silentLink);
    expect(answer.joints.get("j30")).toEqual({ state: "lostReference", sides: [{ side: "a", reason: "missing" }] });
    expect(answer.placements.has("i1")).toBe(false);
    // The other joint still holds.
    close(answer.placements.get("i5")!.move, [50, 0, 0]);
    const after = withJointResults(doc, answer);
    expect(placeOf(after, "i1")).toEqual(placeOf(doc, "i1"));
    expect(after.joints).toBe(doc.joints);
  });

  it("a joint without any frames (none worked out) counts as lost", async () => {
    const doc = cabinet([HINGE_1]);
    const answer = await applyJoints(doc, new Map(), silentLink);
    expect(answer.joints.get("j30")).toEqual({ state: "lostReference", sides: [{ side: "a", reason: "missing" }, { side: "b", reason: "missing" }] });
  });
});

describe("making and changing joints, each one undo step", () => {
  const plain = () => cabinet([]);
  const solver: JointSolver = { view: cabinetView(), link: silentLink };
  const { id: _id, asBuilt: _asBuilt, ...hinge } = HINGE_1;

  it("a new joint moves the part of its moving side at once; undo puts everything back", async () => {
    const store = new DocumentStore(plain());
    const done = await addJoint(store, hinge, solver);
    expect(done).toMatchObject({ ok: true, changed: true, state: { state: "applied", values: [30] } });
    const doc = store.getSnapshot();
    expect(documentProblems(doc)).toEqual([]);
    expect(jointsOf(doc)).toHaveLength(1);
    expect(jointsOf(doc)[0]!.id).toMatch(/^j\d+$/);
    close(placeOf(doc, "i1").turn, aboutZ(30));
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot()).toEqual(plain());
  });

  it("stores the direction X of a side that had none, from the frame it has now", async () => {
    const store = new DocumentStore(plain());
    const { x: _x, ...side } = hinge.b;
    const done = await addJoint(store, { ...hinge, b: side }, solver);
    expect(done.ok).toBe(true);
    expect(jointsOf(store.getSnapshot())[0]!.b.x).toBeDefined();
  });

  it("as built: nothing moves, the place of the frames to each other is stored and the values start at 0", async () => {
    const start = plain();
    const turned = { ...start, occurrences: start.occurrences!.map((o) => (o.id === "i1" ? { ...o, place: { move: { x: 0, y: 0, z: 7 }, turn: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 } } } : o)) };
    const store = new DocumentStore(turned);
    const done = await addJoint(store, { ...hinge, asBuilt: true }, solver);
    expect(done.ok).toBe(true);
    const doc = store.getSnapshot();
    const [j] = jointsOf(doc);
    expect(j).toMatchObject({ values: [0] });
    expect(j!.asBuilt).toBeDefined();
    expect(j).not.toHaveProperty("offset");
    close(placeOf(doc, "i1").move, [0, 0, 7]);
    close(placeOf(doc, "i1").turn, aboutZ(90));
    // Turned on by 30 degrees from where it was built.
    const changed = await changeJoint(store, j!.id, { values: [30] }, solver);
    expect(changed.ok).toBe(true);
    close(placeOf(store.getSnapshot(), "i1").turn, aboutZ(120), 6);
  });

  it("a change of the values moves the part, a rename moves nothing, a duplicate name is refused", async () => {
    const store = new DocumentStore(cabinet([HINGE_1, SLIDE_L]));
    expect(await changeJoint(store, "j30", { values: [-45] }, solver)).toMatchObject({ ok: true, changed: true });
    close(placeOf(store.getSnapshot(), "i1").turn, aboutZ(-45));
    const before = store.getSnapshot();
    expect(renameJoint(store, "j30", "  Tür oben ")).toEqual({ ok: true, changed: true, name: "Tür oben" });
    expect(store.getSnapshot().occurrences).toBe(before.occurrences);
    expect(renameJoint(store, "j30", "auszug LINKS")).toMatchObject({ ok: false, refusal: { reason: "name", error: "duplicate" } });
    expect(await changeJoint(store, "j99", { values: [1] }, solver)).toMatchObject({ ok: false, refusal: { reason: "not_found" } });
    expect(await changeJoint(store, "j30", { values: [1, 2] }, solver)).toMatchObject({ ok: false, refusal: { reason: "invalid" } });
  });

  it("a side whose geometry is not there refuses the joint, and a change while waiting commits nothing", async () => {
    const store = new DocumentStore(plain());
    const lost = await addJoint(store, hinge, { view: cabinetView({ without: ["f1:hinge1"] }), link: silentLink });
    expect(lost).toEqual({ ok: false, refusal: { reason: "lost", side: "b", why: "missing" } });
    expect(store.getSnapshot()).toEqual(plain());
    const racing = addJoint(store, hinge, solver);
    store.commit({ ...store.getSnapshot(), parameters: [] });
    const other = { ...store.getSnapshot(), settings: { ...store.getSnapshot().settings } };
    store.commit(other);
    expect(await racing).toEqual({ ok: false, refusal: { reason: "changed" } });
  });

  it("a changed value is driven through a loop; a plain solve lets the loop close from where the parts lie", async () => {
    const doc = cabinet();
    const { link, asked } = loopEngine(doc, ["j31", "j33"]);
    const store = new DocumentStore(doc);
    expect(await changeJoint(store, "j30", { values: [45] }, { view: cabinetView(), link })).toMatchObject({ ok: true });
    const driven = asked[0]!.joints.filter((j) => j.drive !== undefined);
    expect(driven.map((j) => j.id)).toEqual(["j30"]);
    expect(driven[0]!.drive![0]!.value).toBeCloseTo(Math.PI / 4, 12);
    await followJoints(store.getSnapshot(), { view: cabinetView(), link });
    expect(asked[1]!.joints.some((j) => j.drive !== undefined)).toBe(false);
  });

  it("deleting joints leaves the parts where they are", async () => {
    const store = new DocumentStore(cabinet([HINGE_1, HINGE_2, SLIDE_L, SLIDE_R]));
    const before = store.getSnapshot();
    expect(removeJoints(store, ["j31", "j33"])).toEqual({ ok: true, changed: true });
    expect(jointsOf(store.getSnapshot()).map((j) => j.id)).toEqual(["j30", "j32"]);
    expect(store.getSnapshot().occurrences).toEqual(before.occurrences);
    expect(removeJoints(store, ["j31"])).toMatchObject({ ok: false, refusal: { reason: "not_found" } });
  });
});

// Rounding noise (placement.ts, snapPlacement): "as built" and the solving of the joints must not write 1e-13 where there is 0, nor rewrite a place that did not move.
describe("no rounding noise in the document", () => {
  const solver: JointSolver = { view: cabinetView(), link: silentLink };
  const { id: _id, asBuilt: _asBuilt, ...hinge } = HINGE_1;
  const withDoor = (place: NonNullable<HalfCubeDocument["occurrences"]>[number]["place"]): HalfCubeDocument => {
    const start = cabinet([]);
    return { ...start, occurrences: start.occurrences!.map((o) => (o.id === "i1" ? { ...o, place } : o)) };
  };
  const doorOf = (doc: HalfCubeDocument) => doc.occurrences!.find((o) => o.id === "i1")!;

  /** The numbers of a place in one list. */
  const numbers = (p: { move: { x: number; y: number; z: number }; turn: { x: number; y: number; z: number; w: number } }) => [p.move.x, p.move.y, p.move.z, p.turn.x, p.turn.y, p.turn.z, p.turn.w];
  const IDENTITY_NUMBERS = [0, 0, 0, 0, 0, 0, 1];

  it("as built with the parts where the frames lie on each other: asBuilt stays, as exactly the identity (no noise), no offset and angle, values 0, and the part is not written again", async () => {
    // The door hangs on its hinge, its stored place off by rounding noise only.
    const start = withDoor({ move: { x: 0, y: 0, z: 1e-13 }, turn: { x: 1e-17, y: 0, z: 0, w: 1 } });
    const store = new DocumentStore(start);
    const done = await addJoint(store, { ...hinge, asBuilt: true }, solver);
    expect(done.ok).toBe(true);
    const doc = store.getSnapshot();
    const [j] = jointsOf(doc);
    expect(j).toMatchObject({ kind: "revolute", values: [0] });
    // The joint stays marked as made as built; its residual is exactly the identity, whatever the noise of the stored place.
    expect(j!.asBuilt).toBeDefined();
    expect(numbers(j!.asBuilt!).map((v) => (Object.is(v, -0) ? "-0" : v))).toEqual(IDENTITY_NUMBERS);
    expect(j).not.toHaveProperty("offset");
    expect(j).not.toHaveProperty("angle");
    expect(documentProblems(doc)).toEqual([]);
    // Nothing moved, so nothing of the occurrences is touched.
    expect(doc.occurrences).toBe(start.occurrences);
  });

  it("as built with a door that stands exactly on its hinge: the same identity residual, and an explicit place stays an explicit place", async () => {
    const start = withDoor({ move: { x: 0, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } });
    const store = new DocumentStore(start);
    expect((await addJoint(store, { ...hinge, asBuilt: true }, solver)).ok).toBe(true);
    const doc = store.getSnapshot();
    expect(numbers(jointsOf(doc)[0]!.asBuilt!).map((v) => (Object.is(v, -0) ? "-0" : v))).toEqual(IDENTITY_NUMBERS);
    expect(doorOf(doc).place).toEqual({ move: { x: 0, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } });
  });

  it("as built with a door turned and lifted: exact 0 where nothing is, and the place of the door stays as it was stored", async () => {
    // 3.3 mm and 37 degrees are numbers whose composition does not come back bit for bit (the solver would write 3.3000000000000007).
    const place = { move: { x: 0, y: 0, z: 3.3 }, turn: { x: 0, y: 0, z: Math.sin((37 * Math.PI) / 360), w: Math.cos((37 * Math.PI) / 360) } };
    const start = withDoor(place);
    const store = new DocumentStore(start);
    expect((await addJoint(store, { ...hinge, asBuilt: true }, solver)).ok).toBe(true);
    const doc = store.getSnapshot();
    const built = jointsOf(doc)[0]!.asBuilt!;
    expect(built).toBeDefined();
    expect(Object.is(built.move.x, 0) && Object.is(built.move.y, 0) && Object.is(built.turn.x, 0) && Object.is(built.turn.y, 0)).toBe(true);
    expect(built.move.z).toBeCloseTo(3.3, 12);
    expect(doorOf(doc).place).toEqual(place);
  });

  it("as built with fitting parts, then a flip or another side by changeJoint: it is made as built again, the door stays where it is", async () => {
    const start = withDoor({ move: { x: 0, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } });
    const store = new DocumentStore(start);
    expect((await addJoint(store, { ...hinge, asBuilt: true }, solver)).ok).toBe(true);
    const id = jointsOf(store.getSnapshot())[0]!.id;
    const afterMaking = store.getSnapshot();
    expect(numbers(jointsOf(afterMaking)[0]!.asBuilt!).map((v) => (Object.is(v, -0) ? "-0" : v))).toEqual(IDENTITY_NUMBERS);

    // The other side of the hinge faces the cabinet: as built again, the residual is the half turn and the door does not move. A plain joint with an offset of 0 would turn the door round.
    const flipped = await changeJoint(store, id, { flip: true }, solver);
    expect(flipped.ok).toBe(true);
    const flippedJoint = jointsOf(store.getSnapshot())[0]!;
    expect(flippedJoint).toMatchObject({ flip: true, values: [0] });
    expect(flippedJoint).not.toHaveProperty("offset");
    expect(flippedJoint).not.toHaveProperty("angle");
    expect(Math.abs(flippedJoint.asBuilt!.turn.x)).toBeCloseTo(1, 12);
    expect(Math.abs(flippedJoint.asBuilt!.turn.w)).toBeLessThan(1e-12);
    expect(doorOf(store.getSnapshot()).place).toEqual(doorOf(afterMaking).place);

    // Back, and on the lower hinge of the door: the residual holds the 50 mm along the hinge, again without a jump of the door.
    expect((await changeJoint(store, id, { flip: false }, solver)).ok).toBe(true);
    expect(numbers(jointsOf(store.getSnapshot())[0]!.asBuilt!).map((v) => (Object.is(v, -0) ? "-0" : v))).toEqual(IDENTITY_NUMBERS);
    expect((await changeJoint(store, id, { b: HINGE_2.b }, solver)).ok).toBe(true);
    const moved = jointsOf(store.getSnapshot())[0]!;
    expect(Math.abs(moved.asBuilt!.move.z)).toBeCloseTo(50, 9);
    expect([moved.asBuilt!.move.x, moved.asBuilt!.move.y, moved.asBuilt!.turn.x, moved.asBuilt!.turn.y].map((v) => (Object.is(v, 0) ? 0 : v))).toEqual([0, 0, 0, 0]);
    expect(doorOf(store.getSnapshot()).place).toEqual(doorOf(afterMaking).place);
    expect(documentProblems(store.getSnapshot())).toEqual([]);
  });

  it("an offset or angle that is only noise is not written, when making and when changing; real ones are", async () => {
    const store = new DocumentStore(cabinet([]));
    expect((await addJoint(store, { ...hinge, offset: 3e-13, angle: -2e-12 }, solver)).ok).toBe(true);
    const [made] = jointsOf(store.getSnapshot());
    expect(made).not.toHaveProperty("offset");
    expect(made).not.toHaveProperty("angle");
    const real = await changeJoint(store, made!.id, { offset: 1.5, angle: 0.25 }, solver);
    expect(real.ok).toBe(true);
    expect(jointsOf(store.getSnapshot())[0]).toMatchObject({ offset: 1.5, angle: 0.25 });
    // Back to noise: the fields go.
    expect((await changeJoint(store, made!.id, { offset: 1e-14, angle: 4e-10 }, solver)).ok).toBe(true);
    const back = jointsOf(store.getSnapshot())[0]!;
    expect(back).not.toHaveProperty("offset");
    expect(back).not.toHaveProperty("angle");
    // Just above the thresholds it stays.
    expect((await changeJoint(store, made!.id, { offset: 2e-9, angle: 2e-9 }, solver)).ok).toBe(true);
    expect(jointsOf(store.getSnapshot())[0]).toMatchObject({ offset: 2e-9, angle: 2e-9 });
  });

  it("the joints solved: a place within noise of the stored one is not written, and what is written has exact 0 where the engine says 1e-13", async () => {
    const doc = cabinet();
    const closing = ["j31", "j33"];
    const ctx = { doc, view: cabinetView() };
    const frames = viewJointFrames(ctx, jointsOf(doc));
    const clean = new Map<string, Placement>();
    for (const a of spaceAssemblies(doc, frames)) for (const [id, p] of solveTree(a.parts, a.joints.filter((j) => !closing.includes(j.id))).placements) clean.set(id, p);
    // The answer of the engine with noise in every component: 1e-13 mm and 1e-17 on the turn.
    const noisy = new Map<string, Placement>(
      [...clean].map(([id, p]) => [id, { move: p.move.map((v, i) => v + [1e-13, -3e-12, 2e-13][i]!) as unknown as Placement["move"], turn: [p.turn[0] + 1e-17, p.turn[1] - 4e-17, p.turn[2], p.turn[3]] }]),
    );
    const { link } = fakeAssemblyLink(() => noisy);
    const answer = await applyJoints(doc, frames, link);
    // The door turned by 30 degrees: it moved, and its move is exactly 0 in every component.
    const door = answer.placements.get("i1")!;
    expect(door.move).toEqual([0, 0, 0]);
    expect(door.turn[0]).toBe(0);
    expect(door.turn[1]).toBe(0);
    close(door.turn, aboutZ(30));
    // The drawer came out by 50 mm along X; y and z are exactly 0.
    const drawer = answer.placements.get("i5")!;
    expect(drawer.move[1]).toBe(0);
    expect(drawer.move[2]).toBe(0);
    expect(drawer.move[0]).toBeCloseTo(50, 9);
    const after = withJointResults(doc, answer);
    expect(doorOf(after).place!.move).toEqual({ x: 0, y: 0, z: 0 });
    expect(doorOf(after).place!.turn).toMatchObject({ x: 0, y: 0 });
    // The parts that sit where the engine says (within noise) are not rewritten: the same answer once more, now from the document the first one made.
    const again = await applyJoints(after, frames, fakeAssemblyLink(() => noisy).link);
    expect(again.placements.size).toBe(0);
    expect(withJointResults(after, again)).toBe(after);
  });
});
