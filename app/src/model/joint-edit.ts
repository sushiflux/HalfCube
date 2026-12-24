// What a user does with joints: make one, change it, rename it, delete it, and let the parts follow the joints after a rebuild. Pure functions of the document
// (plan...) plus wrappers that commit the result to the store as exactly one undo step; the joint commands and the dialog of the UI step will call these.
//
// Making or changing a joint moves its part at once (the part of the moving side jumps to where the joint puts it) in the same undo step. That needs the frames
// of the two sides, which come from the last rebuild and, for curved faces and circular edges, from the engine (assembly/joint-frames.ts), so these wrappers are
// async; they commit only when the document did not change while they waited. A side whose geometry is not there refuses the joint: a new joint never starts
// with a lost reference. "As built" keeps the parts where they are and stores where the two frames lie to each other.
import { applyJoints, valuesForSolving, withJointResults, withStoredJointResults, type JointsAnswer, type JointState } from "../assembly/apply-joints.ts";
import { asBuiltResidual } from "../assembly/as-built.ts";
import { xyzOf } from "../assembly/doc-vectors.ts";
import { resolveJointFrames, type ExactCache, type ExactRef, type ExactSource, type FrameContext, type JointFrames, type LostReason } from "../assembly/joint-frames.ts";
import { drivenValues, restValuesOf, storedLimits, tidyValue, withValues } from "../assembly/joint-drive.ts";
import { VALUE_KINDS } from "../assembly/joint-types.ts";
import { snapDegrees, snapLength, type Placement } from "../assembly/placement.ts";
import { hasComponent } from "../document/components.ts";
import { JOINT_VALUE_COUNT } from "../document/joint-rules.ts";
import { jointsOf, jointsOfComponent, sidePart, withJoints, withoutLostLinks } from "../document/joints.ts";
import { placementOf, storedPlace } from "../document/occurrences.ts";
import type { DocumentStore } from "../document/store.ts";
import type { HalfCubeDocument, Joint, JointLimit, JointLink, JointSide } from "../document/types.ts";
import { documentProblems } from "../document/validate.ts";
import type { RequestOptions } from "../engine/client.ts";
import type { MeasuredItem } from "../engine/generated/protocol.ts";
import type { HalfCubeModel } from "./editors.ts";
import type { EngineLink } from "./engine-link.ts";
import { nameProblem, normalizeName, type NameError } from "./timeline-edit.ts";

/**
 * Why a joint cannot be made or changed; nothing is changed then.
 * - not_found: no joint or component of that id;
 * - name: the name is not usable (duplicate: another joint in the same folder has it);
 * - lost: the geometry of a side is not there in the last rebuild (or lies in another space), so the joint would start without a frame;
 * - invalid: the document check does not accept the result (the sentences of joint-rules.ts);
 * - changed: the document changed while the frames were worked out; nothing was committed, the caller can ask again.
 */
export type JointRefusal =
  | { reason: "not_found"; kind: "joint" | "component"; id: string }
  | { reason: "name"; error: NameError; name: string }
  | { reason: "lost"; side: "a" | "b"; why: LostReason }
  | { reason: "invalid"; problems: readonly string[] }
  | { reason: "changed" };

export type JointRefused = { ok: false; refusal: JointRefusal };
const refused = (refusal: JointRefusal): JointRefused => ({ ok: false, refusal });

/** What the joints need to be solved: the last rebuild, the engine for loops and for exact geometry. */
export interface JointSolver {
  readonly view: FrameContext["view"];
  readonly link: Pick<EngineLink, "request">;
  /** Exact centres and axes of curved faces and circular edges; absent: measured through `link`. */
  readonly exact?: ExactSource;
  readonly options?: RequestOptions;
}

/** The solver of a model that has an engine side, on the bodies it shows now; null for a model without one (a stand-in). */
export function modelJointSolver(model: Pick<HalfCubeModel, "analysis" | "getModelView">, cache?: ExactCache): JointSolver | null {
  const analysis = model.analysis;
  if (!analysis) return null;
  const link = analysis.requests;
  return { view: model.getModelView(), link, ...(cache ? { exact: { measure: engineMeasure(link), cache } } : {}) };
}

/** inspect.measure of one reference on the last rebuild, through the engine link. */
export function engineMeasure(link: Pick<EngineLink, "request">, options?: RequestOptions): (ref: ExactRef) => Promise<MeasuredItem> {
  return async (ref) => (await link.request({ type: "inspect.measure", a: ref }, options).reply).message.a;
}

const exactOf = (solver: JointSolver): ExactSource => solver.exact ?? { measure: engineMeasure(solver.link, solver.options) };

// ---------------------------------------------------------------------------------------------------------------------
// Following the joints

/** The frames of every joint and what they give, for the document as it is. */
export async function solveJoints(doc: HalfCubeDocument, solver: JointSolver, drive?: ReadonlySet<string>): Promise<{ frames: Map<string, JointFrames>; answer: JointsAnswer }> {
  const frames = await resolveJointFrames({ doc, view: solver.view }, jointsOf(doc), exactOf(solver));
  const answer = await applyJoints(doc, frames, solver.link, solver.options, drive);
  return { frames, answer };
}

/**
 * The document with the parts where the joints put them after a rebuild, for the view: a dimension that moved a reference moves the joined parts with it. This is
 * no undo step and nothing is committed (the plan: the stored place of a led part is only where it was last; it is written with the next real change). The same
 * object when nothing moves.
 */
export async function followJoints(doc: HalfCubeDocument, solver: JointSolver): Promise<{ doc: HalfCubeDocument; answer: JointsAnswer; frames: Map<string, JointFrames> }> {
  if (jointsOf(doc).length === 0) return { doc, answer: { placements: new Map(), joints: new Map(), spaces: new Map() }, frames: new Map() };
  const { frames, answer } = await solveJoints(doc, solver);
  return { doc: withJointResults(doc, answer), answer, frames };
}

// ---------------------------------------------------------------------------------------------------------------------
// Making and changing

export interface NewJoint {
  /** The component whose folder holds the joint; its space is the joint's. */
  in: string;
  name: string;
  kind: Joint["kind"];
  a: JointSide;
  b: JointSide;
  /** The side whose part moves now; the other one stays. */
  moves: "a" | "b";
  flip?: boolean;
  /** mm */
  offset?: number;
  /** degrees */
  angle?: number;
  /** Keep the parts where they are; values start at 0. */
  asBuilt?: boolean;
  /** Where the joint stands, in the units of the document; absent: all 0, and a joint that closes a loop takes the values the loop gives it. */
  values?: readonly number[];
}

/** The joint as it is stored, from what was asked: no field that says nothing (an offset or angle that is only rounding noise says nothing). */
function jointOf(id: string, asked: NewJoint): Joint {
  const offset = asked.asBuilt ? 0 : snapLength(asked.offset ?? 0);
  const angle = asked.asBuilt ? 0 : snapDegrees(asked.angle ?? 0);
  return {
    id,
    name: normalizeName(asked.name),
    in: asked.in,
    kind: asked.kind,
    a: asked.a,
    b: asked.b,
    moves: asked.moves,
    ...(asked.flip ? { flip: true as const } : {}),
    ...(offset ? { offset } : {}),
    ...(angle ? { angle } : {}),
    values: asked.asBuilt || asked.values === undefined ? new Array<number>(JOINT_VALUE_COUNT[asked.kind]).fill(0) : [...asked.values],
  };
}

function nameRefusal(doc: HalfCubeDocument, joint: Joint): JointRefused | null {
  const error = nameProblem(jointsOfComponent(doc, joint.in), joint.name, joint.id);
  return error ? refused({ reason: "name", error, name: joint.name }) : null;
}

/** The document with the joint added or put in place of the one with its id, or what the document check says against it. */
function placed(doc: HalfCubeDocument, joint: Joint): { ok: true; doc: HalfCubeDocument } | JointRefused {
  if (!hasComponent(doc, joint.in)) return refused({ reason: "not_found", kind: "component", id: joint.in });
  const named = nameRefusal(doc, joint);
  if (named) return named;
  const list = jointsOf(doc);
  const next = withJoints(doc, list.some((j) => j.id === joint.id) ? list.map((j) => (j.id === joint.id ? joint : j)) : [...list, joint]);
  const problems = documentProblems(next);
  return problems.length > 0 ? refused({ reason: "invalid", problems }) : { ok: true, doc: next };
}

/** A new joint in the document, not solved yet; the pure part of addJoint. */
export const planNewJoint = (doc: HalfCubeDocument, asked: NewJoint, id: string): { ok: true; doc: HalfCubeDocument } | JointRefused => placed(doc, jointOf(id, asked));

/** Where a side's part lies in its space: the occurrence's place, or none for the geometry of the space. */
function partPlacement(doc: HalfCubeDocument, side: JointSide): Placement {
  const id = sidePart(side);
  const o = id === null ? undefined : (doc.occurrences ?? []).find((x) => x.id === id);
  return o ? placementOf(o) : { move: [0, 0, 0], turn: [0, 0, 0, 1] };
}

/**
 * The joint made ready to be kept: a side without a stored direction X gets the one its frame has now, so the frame never turns about its axis later; an as-built
 * joint gets the place of frame b in frame a as the parts lie now, without rounding noise; when the two frames lie on each other that is exactly the identity
 * place, and it is kept all the same (the joint stays marked as made as built, so a later change of a side or of the flip makes it as built again). Refused when
 * a side has no frame.
 */
function settledJoint(doc: HalfCubeDocument, joint: Joint, frames: JointFrames | undefined, asBuilt: boolean): { ok: true; joint: Joint } | JointRefused {
  for (const side of ["a", "b"] as const) {
    const f = frames?.[side];
    if (!f || f.state !== "ok") return refused({ reason: "lost", side, why: f?.state === "lost" ? f.reason : "missing" });
  }
  const a = frames!.a as Extract<JointFrames["a"], { state: "ok" }>;
  const b = frames!.b as Extract<JointFrames["b"], { state: "ok" }>;
  const withX = (side: JointSide, local: typeof a.local): JointSide => (side.x ? side : { ...side, x: xyzOf(local.x) });
  let out: Joint = { ...joint, a: withX(joint.a, a.local), b: withX(joint.b, b.local) };
  if (asBuilt) {
    // storedPlace is undefined for the identity, which is stored as the place with no move and no turn.
    const residual = storedPlace(asBuiltResidual(partPlacement(doc, joint.a), a.frame, joint.flip === true, partPlacement(doc, joint.b), b.frame));
    const { offset: _offset, angle: _angle, asBuilt: _asBuilt, ...rest } = out;
    out = { ...rest, asBuilt: residual ?? { move: { x: 0, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } }, values: new Array<number>(JOINT_VALUE_COUNT[joint.kind]).fill(0) };
  }
  return { ok: true, joint: out };
}

export type JointDone = { ok: true; joint: string; state: JointState | undefined; changed: boolean } | JointRefused;

/** The document with the joint put in and every joint solved, as it would be committed; nothing is committed. */
export type JointPlan = { ok: true; doc: HalfCubeDocument; joint: Joint; state: JointState | undefined } | JointRefused;

/** Puts the joint in and solves every joint, without committing anything. */
async function planSolved(before: HalfCubeDocument, joint: Joint, asBuilt: boolean, solver: JointSolver, driven: boolean): Promise<JointPlan> {
  const first = placed(before, joint);
  if (!first.ok) return first;
  const frames = await resolveJointFrames({ doc: first.doc, view: solver.view }, [joint], exactOf(solver));
  const ready = settledJoint(first.doc, joint, frames.get(joint.id), asBuilt);
  if (!ready.ok) return ready;
  const withJoint = placed(before, ready.joint);
  if (!withJoint.ok) return withJoint;
  // Values that were asked for are reached in a loop too; otherwise a loop closes from where the parts lie.
  const { answer } = await solveJoints(withJoint.doc, solver, driven ? new Set([joint.id]) : undefined);
  return { ok: true, doc: withStoredJointResults(withJoint.doc, answer), joint: ready.joint, state: answer.joints.get(joint.id) };
}

/** Puts the joint in, solves every joint and commits the result as one undo step, when the document is still the one it started from. */
async function solvedCommit(store: DocumentStore, before: HalfCubeDocument, joint: Joint, asBuilt: boolean, solver: JointSolver, driven: boolean): Promise<JointDone> {
  const plan = await planSolved(before, joint, asBuilt, solver, driven);
  if (!plan.ok) return plan;
  if (store.getSnapshot() !== before) return refused({ reason: "changed" });
  const changed = plan.doc !== before;
  if (changed) store.commit(plan.doc);
  return { ok: true, joint: joint.id, state: plan.state, changed };
}

/**
 * What addJoint would make of the document, without making it: the one preview of the tool "Verbinden" (the part of the moving side where the joint puts it).
 * The joint gets the id `id`, which nothing else has; no id of the store is used up.
 */
export function previewJoint(doc: HalfCubeDocument, asked: NewJoint, solver: JointSolver, id = "j0"): Promise<JointPlan> {
  return planSolved(doc, jointOf(id, asked), asked.asBuilt === true, solver, asked.values !== undefined && asked.asBuilt !== true);
}

/** Makes a joint as one undo step: the part of the moving side jumps to where the joint puts it (or stays, as built). */
export async function addJoint(store: DocumentStore, asked: NewJoint, solver: JointSolver): Promise<JointDone> {
  const before = store.getSnapshot();
  const id = store.newId("j");
  return solvedCommit(store, before, jointOf(id, asked), asked.asBuilt === true, solver, asked.values !== undefined && asked.asBuilt !== true);
}

/** What a change of a joint names; what it does not name stays. */
export interface JointPatch {
  name?: string;
  /** Another kind: the values start at 0 unless `values` says otherwise. */
  kind?: Joint["kind"];
  values?: readonly number[];
  a?: JointSide;
  b?: JointSide;
  moves?: "a" | "b";
  flip?: boolean;
  /** null: none. */
  offset?: number | null;
  angle?: number | null;
  /** true: as built where the parts lie now (again); false: no longer as built (offset and angle 0). */
  asBuilt?: boolean;
}

/** Changes a joint as one undo step and lets its parts follow. A change of the name alone moves nothing. */
export async function changeJoint(store: DocumentStore, id: string, patch: JointPatch, solver: JointSolver): Promise<JointDone> {
  const before = store.getSnapshot();
  const old = jointsOf(before).find((j) => j.id === id);
  if (!old) return refused({ reason: "not_found", kind: "joint", id });
  const kind = patch.kind ?? old.kind;
  let next: Joint = {
    ...old,
    ...(patch.name === undefined ? {} : { name: normalizeName(patch.name) }),
    kind,
    ...(patch.a ? { a: patch.a } : {}),
    ...(patch.b ? { b: patch.b } : {}),
    ...(patch.moves ? { moves: patch.moves } : {}),
    values: patch.values ? [...patch.values] : kind !== old.kind ? new Array<number>(JOINT_VALUE_COUNT[kind]).fill(0) : old.values,
  };
  if (patch.flip !== undefined) {
    const { flip: _flip, ...rest } = next;
    next = patch.flip ? { ...rest, flip: true } : rest;
  }
  for (const key of ["offset", "angle"] as const) {
    const value = patch[key];
    if (value === undefined) continue;
    const { [key]: _drop, ...rest } = next;
    // A value that is only rounding noise (an offset of 1e-12 mm) says nothing: no field.
    const clean = value === null ? 0 : key === "offset" ? snapLength(value) : snapDegrees(value);
    next = clean === 0 ? rest : { ...rest, [key]: clean };
  }
  if (patch.asBuilt === false) {
    const { asBuilt: _asBuilt, ...rest } = next;
    next = rest;
  }
  const nameOnly = Object.keys(patch).every((k) => k === "name");
  if (nameOnly) {
    const done = placed(before, next);
    if (!done.ok) return done;
    const changed = done.doc !== before && JSON.stringify(next) !== JSON.stringify(old);
    if (changed) store.commit(done.doc);
    return { ok: true, joint: id, state: undefined, changed };
  }
  // A side that is chosen again gets its direction X from its new geometry.
  const fresh = (side: JointSide, given: JointSide | undefined): JointSide => {
    if (!given || given.x) return side;
    const { x: _x, ...rest } = side;
    return rest;
  };
  next = { ...next, a: fresh(next.a, patch.a), b: fresh(next.b, patch.b) };
  const asBuilt = patch.asBuilt === true || (patch.asBuilt === undefined && old.asBuilt !== undefined && (patch.a !== undefined || patch.b !== undefined || patch.flip !== undefined));
  return solvedCommit(store, before, next, asBuilt, solver, patch.values !== undefined);
}

/** Renames a joint as one undo step; nothing moves. */
export function renameJoint(store: DocumentStore, id: string, name: string): { ok: true; changed: boolean; name: string } | JointRefused {
  const before = store.getSnapshot();
  const old = jointsOf(before).find((j) => j.id === id);
  if (!old) return refused({ reason: "not_found", kind: "joint", id });
  const next = { ...old, name: normalizeName(name) };
  if (next.name === old.name) return { ok: true, changed: false, name: old.name };
  const done = placed(before, next);
  if (!done.ok) return done;
  store.commit(done.doc);
  return { ok: true, changed: true, name: next.name };
}

/** Deletes joints as one undo step; their parts stay where they are. */
export function removeJoints(store: DocumentStore, ids: readonly string[]): { ok: true; changed: boolean } | JointRefused {
  const doc = store.getSnapshot();
  const gone = new Set(ids);
  for (const id of gone) if (!jointsOf(doc).some((j) => j.id === id)) return refused({ reason: "not_found", kind: "joint", id });
  if (gone.size === 0) return { ok: true, changed: false };
  store.commit(withJoints(doc, withoutLostLinks(jointsOf(doc).filter((j) => !gone.has(j.id)))));
  return { ok: true, changed: true };
}

/** The values of a joint in the units of the maths (radians), for whoever drives it. */
export const jointValuesForSolving = (joint: Pick<Joint, "kind" | "values">): number[] => valuesForSolving(joint.kind, joint.values);

/** Which values of a kind are lengths (mm) and which angles (degrees in the document). */
export const jointValueKinds = (kind: Joint["kind"]): readonly ("length" | "angle")[] => VALUE_KINDS[kind];


// ---------------------------------------------------------------------------------------------------------------------
// Moving, limits, suppressing, the eye and links

/** The values of joints set as asked, every joint solved and the result committed as one undo step, when the document is still the one it started from. */
async function commitValues(store: DocumentStore, before: HalfCubeDocument, next: HalfCubeDocument, driven: ReadonlySet<string>, solver: JointSolver, id: string): Promise<JointDone> {
  const problems = documentProblems(next);
  if (problems.length > 0) return refused({ reason: "invalid", problems });
  const { answer } = await solveJoints(next, solver, driven);
  const solved = withStoredJointResults(next, answer);
  if (store.getSnapshot() !== before) return refused({ reason: "changed" });
  const changed = solved !== before;
  if (changed) store.commit(solved);
  return { ok: true, joint: id, state: answer.joints.get(id), changed };
}

/**
 * Moves a joint to `values` (in the units of the document) as one undo step: cut to its limits, the joints linked to it follow, and the parts go where the joints
 * put them. Purely geometric: a value beyond a limit stops at it. Nothing changes when the joint already stands there.
 */
export async function moveJoint(store: DocumentStore, id: string, values: readonly number[], solver: JointSolver): Promise<JointDone> {
  const before = store.getSnapshot();
  const joint = jointsOf(before).find((j) => j.id === id);
  if (!joint) return refused({ reason: "not_found", kind: "joint", id });
  if (values.length !== joint.values.length || !values.every(Number.isFinite)) return refused({ reason: "invalid", problems: [`A joint of the kind ${joint.kind} has ${joint.values.length} values.`] });
  const driven = drivenValues(before, joint, values);
  if (driven.size === 0) return { ok: true, joint: id, state: undefined, changed: false };
  return commitValues(store, before, withValues(before, driven), new Set(driven.keys()), solver, id);
}

/** Moves joints to their rest positions (one undo step; a linked joint takes its group along). */
export async function restJoints(store: DocumentStore, ids: readonly string[], solver: JointSolver): Promise<JointDone> {
  const before = store.getSnapshot();
  let next = before;
  const all = new Set<string>();
  for (const id of ids) {
    const joint = jointsOf(next).find((j) => j.id === id);
    if (!joint) return refused({ reason: "not_found", kind: "joint", id });
    const driven = drivenValues(next, joint, restValuesOf(joint));
    for (const key of driven.keys()) all.add(key);
    next = withValues(next, driven);
  }
  if (next === before) return { ok: true, joint: ids[0] ?? "", state: undefined, changed: false };
  return commitValues(store, before, next, all, solver, ids[0] ?? "");
}

/**
 * Sets the limits and the rest position of a joint's values as one undo step (an entry per value; null or {} for none). A value outside its new limits is moved to
 * the nearest one in the same step, and the joints linked to it follow.
 */
export async function setJointLimits(store: DocumentStore, id: string, limits: readonly (JointLimit | null)[], solver: JointSolver): Promise<JointDone> {
  const before = store.getSnapshot();
  const joint = jointsOf(before).find((j) => j.id === id);
  if (!joint) return refused({ reason: "not_found", kind: "joint", id });
  if (joint.kind === "ball" || limits.length !== joint.values.length) return refused({ reason: "invalid", problems: [`A joint of the kind ${joint.kind} has ${joint.kind === "ball" ? "no" : joint.values.length} limits.`] });
  const stored = storedLimits(joint.kind, limits);
  const { limits: _old, ...rest } = joint;
  const changed: Joint = stored ? { ...rest, limits: stored } : rest;
  if (JSON.stringify(changed.limits ?? null) === JSON.stringify(joint.limits ?? null)) return { ok: true, joint: id, state: undefined, changed: false };
  const withLimits = withJoints(before, jointsOf(before).map((j) => (j.id === id ? changed : j)));
  // The values cut to the new limits; the joints linked to it are cut with it.
  const driven = drivenValues(withLimits, changed, changed.values);
  return commitValues(store, before, withValues(withLimits, driven), new Set(driven.keys()), solver, id);
}

/**
 * Switches joints off or on as one undo step. A suppressed joint holds nothing and its parts stay where they are; switched on again, its parts go back to where
 * its values put them.
 */
export async function setJointsSuppressed(store: DocumentStore, ids: readonly string[], suppressed: boolean, solver: JointSolver): Promise<JointDone> {
  const before = store.getSnapshot();
  for (const id of ids) if (!jointsOf(before).some((j) => j.id === id)) return refused({ reason: "not_found", kind: "joint", id });
  const wanted = new Set(ids.filter((id) => (jointsOf(before).find((j) => j.id === id)!.suppressed === true) !== suppressed));
  if (wanted.size === 0) return { ok: true, joint: ids[0] ?? "", state: undefined, changed: false };
  const next = withJoints(
    before,
    jointsOf(before).map((j) => {
      if (!wanted.has(j.id)) return j;
      const { suppressed: _s, ...rest } = j;
      return suppressed ? { ...rest, suppressed: true as const } : rest;
    }),
  );
  return commitValues(store, before, next, suppressed ? new Set() : wanted, solver, ids[0] ?? "");
}

/** Switches the eyes of joints as one undo step: a hidden joint has no sign in the view and holds all the same. */
export function setJointsVisible(store: DocumentStore, ids: readonly string[], visible: boolean): { ok: true; changed: boolean } | JointRefused {
  const doc = store.getSnapshot();
  for (const id of ids) if (!jointsOf(doc).some((j) => j.id === id)) return refused({ reason: "not_found", kind: "joint", id });
  const wanted = new Set(ids.filter((id) => (jointsOf(doc).find((j) => j.id === id)!.hidden !== true) !== visible));
  if (wanted.size === 0) return { ok: true, changed: false };
  store.commit(
    withJoints(
      doc,
      jointsOf(doc).map((j) => {
        if (!wanted.has(j.id)) return j;
        const { hidden: _h, ...rest } = j;
        return visible ? rest : { ...rest, hidden: true as const };
      }),
    ),
  );
  return { ok: true, changed: true };
}

/**
 * Lets a joint follow another one in a ratio, or with null on its own again, as one undo step. When it starts to follow, its value is set to ratio times the value
 * of the one it follows (both cut to their limits) and the parts move there.
 */
export async function linkJoint(store: DocumentStore, id: string, link: JointLink | null, solver: JointSolver): Promise<JointDone> {
  const before = store.getSnapshot();
  const joint = jointsOf(before).find((j) => j.id === id);
  if (!joint) return refused({ reason: "not_found", kind: "joint", id });
  const { link: _old, ...rest } = joint;
  const changed: Joint = link ? { ...rest, link: { joint: link.joint, ratio: tidyValue(link.ratio, "length") } } : rest;
  if (JSON.stringify(changed.link ?? null) === JSON.stringify(joint.link ?? null)) return { ok: true, joint: id, state: undefined, changed: false };
  const linked = withJoints(before, jointsOf(before).map((j) => (j.id === id ? changed : j)));
  if (!link) return commitValues(store, before, linked, new Set(), solver, id);
  const problems = documentProblems(linked);
  if (problems.length > 0) return refused({ reason: "invalid", problems });
  const leader = jointsOf(linked).find((j) => j.id === link.joint)!;
  const driven = drivenValues(linked, leader, leader.values);
  return commitValues(store, before, withValues(linked, driven), new Set(driven.keys()), solver, id);
}

/**
 * Where the parts would lie with these values of joints, for the view while a slider is dragged or a motion is played; nothing is committed. `frames` are those of
 * the last time the joints were followed (the values do not change them). The values are cut and linked as moveJoint does.
 */
export async function previewValues(
  doc: HalfCubeDocument,
  frames: ReadonlyMap<string, JointFrames>,
  asked: ReadonlyMap<string, readonly number[]>,
  link: Pick<EngineLink, "request">,
  options?: RequestOptions,
): Promise<{ doc: HalfCubeDocument; values: Map<string, number[]> }> {
  let next = doc;
  const all = new Map<string, number[]>();
  for (const [id, values] of asked) {
    const joint = jointsOf(next).find((j) => j.id === id);
    if (!joint) continue;
    const driven = drivenValues(next, joint, values);
    for (const [k, v] of driven) all.set(k, v);
    next = withValues(next, driven);
  }
  if (next === doc) return { doc: withJointResults(doc, await applyJoints(doc, frames, link, options)), values: all };
  const answer = await applyJoints(next, frames, link, options, new Set(all.keys()));
  return { doc: withJointResults(next, answer), values: all };
}
