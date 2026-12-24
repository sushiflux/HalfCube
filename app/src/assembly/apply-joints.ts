// The joints of a document applied: where every occurrence they reach lies, worked out from the joints' frames and values by solveAssembly (solve.ts: the tree
// walk here, loops and drags in the engine). One assembly per space: the occurrences that lie in a space are its parts, plus the geometry of the space itself,
// which never moves. The places of the occurrences are relative to the component they lie in, so the spaces are independent of each other.
//
// What holds, and what follows: the fixed occurrences, the geometry of a space and the values of the joints are what is true; the stored place of a part a joint
// leads is only where it was last. So a rebuild that moves a reference (a dimension changed) moves the parts with it when this runs again, and a joint whose
// reference is lost leaves its parts where they are. Every joint is solved the same way, a rigid one too; parts are never merged into rigid groups.
//
// Units: the document stores lengths in mm and angles in degrees (a ball's turn as axis times angle in degrees); the maths works in radians. The conversion is
// here and nowhere else.
import type { EngineLink } from "../model/engine-link.ts";
import type { RequestOptions } from "../engine/client.ts";
import { sidePart, spaceLookup, withJoints } from "../document/joints.ts";
import { linkedParts } from "../document/links.ts";
import { placementOf, storedPlace, withOccurrences } from "../document/occurrences.ts";
import type { HalfCubeDocument, Joint, Occurrence } from "../document/types.ts";
import { compareIds } from "./ids.ts";
import type { JointFrames, LostReason } from "./joint-frames.ts";
import { VALUE_KINDS, type JointSpec } from "./joint-types.ts";
import { IDENTITY_PLACEMENT, placementsClose, snapPlacement, SNAP_TOLERANCE, type Placement } from "./placement.ts";
import { solveAssembly, type AssemblyAnswer } from "./solve.ts";
import type { SkipReason, TreeJoint, TreePart } from "./tree.ts";

const RAD = Math.PI / 180;

/** The values of a joint as the maths takes them: the angles in radians. */
export const valuesForSolving = (kind: Joint["kind"], values: readonly number[]): number[] => values.map((v, i) => (VALUE_KINDS[kind][i] === "angle" ? v * RAD : v));

/** The values as the document stores them: the angles in degrees. */
export const valuesForDocument = (kind: Joint["kind"], values: readonly number[]): number[] => values.map((v, i) => (VALUE_KINDS[kind][i] === "angle" ? v / RAD : v));

/** Two values that differ by no more than the way to radians and back: the same. */
const sameValue = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));

/** The solved values, with the stored ones where they were reached, so a joint that held is not written again for the noise of the conversion. */
const keptValues = (stored: readonly number[], solved: readonly number[]): readonly number[] =>
  solved.length === stored.length && solved.every((v, i) => sameValue(v, stored[i]!)) ? stored : solved;

/** What the maths needs of a joint besides its frames and values. */
export function jointSpecOf(joint: Pick<Joint, "kind" | "flip" | "offset" | "angle" | "asBuilt">): JointSpec {
  return {
    type: joint.kind,
    ...(joint.flip ? { flip: true } : {}),
    ...(joint.asBuilt
      ? { asBuilt: placementOf({ place: joint.asBuilt }) }
      : { ...(joint.offset ? { offset: joint.offset } : {}), ...(joint.angle ? { angle: joint.angle * RAD } : {}) }),
  };
}

/** The id the geometry of a space has as a part: the id of the space's component (ids are unique in the whole document, so it is no occurrence's). */
export const groundOf = (space: string): string => space;

/**
 * What became of a joint:
 * - applied: it holds; `values` is where it stands (the stored ones, or for a joint in a loop the ones the loop gives it);
 * - lostReference: a side's geometry is not there ("Bezug fehlt"); its parts stay where they are;
 * - conflicting: it cannot hold together with the other joints of its loop; its parts stay where they are;
 * - skipped: the maths could not use it (reason of the tree walk);
 * - suppressed: it is switched off and holds nothing; its parts stay where they are stored.
 */
export type JointState =
  | { readonly state: "applied"; readonly values: readonly number[] }
  | { readonly state: "suppressed" }
  | { readonly state: "lostReference"; readonly sides: readonly { readonly side: "a" | "b"; readonly reason: LostReason }[] }
  | { readonly state: "conflicting" }
  | { readonly state: "skipped"; readonly reason: SkipReason };

export interface JointsAnswer {
  /** Where the occurrences lie that a joint placed somewhere else than they are stored (beyond rounding noise), in the component they lie in, by occurrence id; the noise is taken out. */
  readonly placements: ReadonlyMap<string, Placement>;
  /** Every joint of the document, by id. */
  readonly joints: ReadonlyMap<string, JointState>;
  /** The answer of each space that has joints, by the space's component, for what the window shows of an assembly (status, degrees of freedom, anchors). */
  readonly spaces: ReadonlyMap<string, AssemblyAnswer>;
}

/** One assembly per space: its parts and joints as the maths takes them. */
export interface SpaceAssembly {
  readonly space: string;
  readonly parts: TreePart[];
  readonly joints: TreeJoint[];
}

/**
 * The assemblies of the document. The parts are listed so that, in a group of joints that nothing holds, the staying side of the joint with the lowest id comes
 * first: the tree walk keeps the first part of such a group where it is.
 */
export function spaceAssemblies(doc: Pick<HalfCubeDocument, "components" | "occurrences" | "joints">, frames: ReadonlyMap<string, JointFrames>): SpaceAssembly[] {
  const spaceOf = spaceLookup(doc);
  const occurrences = new Map((doc.occurrences ?? []).map((o) => [o.id, o]));
  const bySpace = new Map<string, Joint[]>();
  for (const j of doc.joints ?? []) {
    // A suppressed joint holds nothing: the maths never sees it.
    if (j.suppressed) continue;
    const space = spaceOf(j.in);
    if (space !== undefined) (bySpace.get(space) ?? bySpace.set(space, []).get(space)!).push(j);
  }
  const out: SpaceAssembly[] = [];
  for (const [space, joints] of bySpace) {
    const parts = new Map<string, TreePart>();
    const take = (part: string | null): string => {
      const id = part ?? groundOf(space);
      if (!parts.has(id)) {
        const o: Occurrence | undefined = part === null ? undefined : occurrences.get(part);
        parts.set(id, { id, placement: o ? placementOf(o) : IDENTITY_PLACEMENT, ...(part === null || o?.fixed ? { fixed: true } : {}) });
      }
      return id;
    };
    const sorted = [...joints].sort((x, y) => compareIds(x.id, y.id));
    const tree: TreeJoint[] = sorted.map((j) => {
      const staying = j.moves === "a" ? j.b : j.a;
      const moving = j.moves === "a" ? j.a : j.b;
      take(sidePart(staying));
      take(sidePart(moving));
      const f = frames.get(j.id);
      return {
        id: j.id,
        a: sidePart(j.a) ?? groundOf(space),
        b: sidePart(j.b) ?? groundOf(space),
        frameA: f?.a.state === "ok" ? f.a.frame : null,
        frameB: f?.b.state === "ok" ? f.b.frame : null,
        spec: jointSpecOf(j),
        values: valuesForSolving(j.kind, j.values),
      };
    });
    out.push({ space, parts: [...parts.values()], joints: tree });
  }
  return out;
}

/**
 * Where the parts lie so that the joints hold, for every space with joints. Asks the engine only where joints form a loop (solve.ts); rejects only with the errors of
 * such a request. `frames` from joint-frames.ts (resolveJointFrames): a joint without frames counts as lost.
 *
 * A joint outside a loop always stands at its stored values. A joint in a loop gets the values the loop gives it from where the parts lie now, because the stored
 * values of a loop only agree with each other as far as the last solve left them; `drive` names the joints whose stored values are to be reached in a loop too
 * (a joint that was just made or changed), in the units of the document.
 */
export async function applyJoints(
  doc: Pick<HalfCubeDocument, "components" | "occurrences" | "joints">,
  frames: ReadonlyMap<string, JointFrames>,
  link: Pick<EngineLink, "request">,
  options?: RequestOptions,
  drive: ReadonlySet<string> = new Set(),
): Promise<JointsAnswer> {
  const occurrences = new Map((doc.occurrences ?? []).map((o) => [o.id, o]));
  const byId = new Map((doc.joints ?? []).map((j) => [j.id, j]));
  const placements = new Map<string, Placement>();
  const joints = new Map<string, JointState>();
  const spaces = new Map<string, AssemblyAnswer>();
  for (const assembly of spaceAssemblies(doc, frames)) {
    const driven = new Map(assembly.joints.filter((j) => drive.has(j.id)).map((j) => [j.id, j.values]));
    const answer = await solveAssembly({ parts: assembly.parts, joints: assembly.joints, ...(driven.size > 0 ? { drive: driven } : {}) }, link, options);
    spaces.set(assembly.space, answer);
    for (const [id, placement] of answer.placements) {
      const o = occurrences.get(id);
      // Only what really moved: a new place within the rounding noise of the stored one is the stored one (it would only write 1e-13 where there is 0), and what
      // is written has the noise taken out of it.
      if (o && !placementsClose(placement, placementOf(o), SNAP_TOLERANCE)) placements.set(id, snapPlacement(placement));
    }
    const conflicting = new Set(answer.conflicting.map((c) => c.joint));
    for (const tj of assembly.joints) {
      const j = byId.get(tj.id)!;
      const solved = answer.joints.get(tj.id);
      if (conflicting.has(tj.id)) joints.set(tj.id, { state: "conflicting" });
      else if (solved) joints.set(tj.id, { state: "applied", values: keptValues(j.values, valuesForDocument(j.kind, solved.values)) });
      else {
        const skip = answer.skipped.find((s) => s.joint === tj.id);
        if (skip?.reason === "lostReference") {
          const f = frames.get(tj.id);
          const sides = (["a", "b"] as const).flatMap((side) => {
            const s = f?.[side];
            return s?.state === "ok" ? [] : [{ side, reason: s?.state === "lost" ? s.reason : ("missing" as const) }];
          });
          joints.set(tj.id, { state: "lostReference", sides });
        } else joints.set(tj.id, { state: "skipped", reason: skip?.reason ?? "invalid" });
      }
    }
  }
  for (const j of doc.joints ?? []) if (j.suppressed) joints.set(j.id, { state: "suppressed" });
  return { placements, joints, spaces };
}

/**
 * The document with what the joints gave: the occurrences at their new places and the joints at their new values (only a joint in a loop gets new ones). The same
 * object when nothing is different. Fixed occurrences are never moved; they are anchors of the walk and never in `placements`.
 */
export function withJointResults(doc: HalfCubeDocument, answer: JointsAnswer): HalfCubeDocument {
  let next = doc;
  if (answer.placements.size > 0) {
    const moved = (doc.occurrences ?? []).map((o): Occurrence => {
      const p = answer.placements.get(o.id);
      if (!p || o.fixed) return o;
      const { place: _place, ...rest } = o;
      const place = storedPlace(p);
      return place === undefined ? rest : { ...rest, place };
    });
    next = withOccurrences(next, moved);
  }
  const changed = (doc.joints ?? []).map((j) => {
    const s = answer.joints.get(j.id);
    if (s?.state !== "applied" || (s.values.length === j.values.length && s.values.every((v, i) => sameValue(v, j.values[i]!)))) return j;
    return { ...j, values: [...s.values] };
  });
  if (changed.some((j, i) => j !== doc.joints![i])) {
    const values = new Map(changed.map((j) => [j.id, j]));
    next = withJoints(next, (next.joints ?? []).map((j) => values.get(j.id) ?? j));
  }
  return next;
}

/**
 * withJointResults for a document that is going to be stored: what lies inside a linked part keeps its place and its values. They are content of its file, and a
 * joint made around the part must not change them. The view takes withJointResults, where the joints in the part move it like any other (an animation of them).
 */
export function withStoredJointResults(doc: HalfCubeDocument, answer: JointsAnswer): HalfCubeDocument {
  if (doc.links === undefined) return withJointResults(doc, answer);
  const { owner } = linkedParts(doc);
  const ours = <T>(results: ReadonlyMap<string, T>): Map<string, T> => new Map([...results].filter(([id]) => owner(id) === null));
  return withJointResults(doc, { ...answer, placements: ours(answer.placements), joints: ours(answer.joints) });
}
