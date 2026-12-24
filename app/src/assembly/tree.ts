// The tree walk: from the parts (their placements, which are fixed) and the joints to the placements the joints give.
//
// - It starts at the fixed parts. Without a fixed part the first part of the list counts as fixed, and the result says so.
// - Every joint is calculated the same way, the rigid one too. Nothing is ever merged into groups.
// - A joint can be walked from either side: whichever part is placed first places the other.
// - A joint that would place a part that is already placed closes a loop. It is reported and NOT applied (a loop needs a solver, which is
//   not part of this); the parts keep what the tree gave them.
// - Suppressed joints, joints with a lost reference and unusable joints are skipped and reported; their parts stay where they are.
// - The order is fixed by sorting ids, never by the order of the lists, so the same assembly always gives the same numbers.
import type { Frame } from "./frame.ts";
import { compareIds } from "./ids.ts";
import { clampValues, type LimitHit } from "./joint-limits.ts";
import { placeFromA, placeFromB, relativeJointPlacement } from "./joint-motion.ts";
import { checkJoint, jointDof, type JointProblem, type JointSpec } from "./joint-types.ts";
import type { Placement } from "./placement.ts";

export interface TreePart {
  readonly id: string;
  /** Where the part lies now; the placement of a fixed part, and of a part without a joint, stays as it is. */
  readonly placement: Placement;
  readonly fixed?: boolean;
}

export interface TreeJoint {
  readonly id: string;
  /** The part ids of side A and side B. */
  readonly a: string;
  readonly b: string;
  /** null = the reference of that side is lost. */
  readonly frameA: Frame | null;
  readonly frameB: Frame | null;
  readonly spec: JointSpec;
  readonly values: readonly number[];
  readonly suppressed?: boolean;
}

export type SkipReason = "suppressed" | "lostReference" | "unknownPart" | "samePart" | "duplicateId" | "invalid";

export interface SkippedJoint {
  readonly joint: string;
  readonly reason: SkipReason;
  /** For "invalid". */
  readonly problems?: readonly JointProblem[];
}

export interface UsedJoint {
  readonly joint: string;
  /** The part that was placed already, and the part this joint placed. */
  readonly from: string;
  readonly to: string;
  /** The values that were used (cut to the limits). */
  readonly values: readonly number[];
  readonly hits: readonly LimitHit[];
  /** True when the values given were changed by a limit. */
  readonly clamped: boolean;
}

export interface LoopJoint {
  readonly joint: string;
  readonly a: string;
  readonly b: string;
}

export interface TreeResult {
  /** Every part, in the order of the input. */
  readonly placements: ReadonlyMap<string, Placement>;
  readonly anchors: {
    readonly fixed: readonly string[];
    /** Parts that were taken as fixed because nothing fixed reaches them (the first part when no part is fixed at all). */
    readonly assumed: readonly string[];
    /** True when no part was fixed at all. */
    readonly noFixedPart: boolean;
  };
  readonly used: readonly UsedJoint[];
  readonly loops: readonly LoopJoint[];
  readonly skipped: readonly SkippedJoint[];
  readonly duplicateParts: readonly string[];
  readonly dof: TreeDof;
}

export interface TreeDof {
  /** Free values of the joints on the way from the anchor to each part. This is the count of values, not a check of the real mobility (two revolute joints on one axis count 2). */
  readonly perPart: ReadonlyMap<string, number>;
  /** All free values of the joints that were used, plus 6 for every part that has no joint and is not fixed. Loops are not counted. */
  readonly assembly: number;
  /** Parts that no joint reaches and nothing fixes: free in space (6 each). */
  readonly loose: readonly string[];
}

export function solveTree(partsIn: readonly TreePart[], jointsIn: readonly TreeJoint[]): TreeResult {
  const parts = new Map<string, TreePart>();
  const duplicateParts: string[] = [];
  for (const p of partsIn) {
    if (parts.has(p.id)) duplicateParts.push(p.id);
    else parts.set(p.id, p);
  }

  const skipped: SkippedJoint[] = [];
  const active: TreeJoint[] = [];
  const seenJoints = new Set<string>();
  for (const j of jointsIn) {
    if (seenJoints.has(j.id)) skipped.push({ joint: j.id, reason: "duplicateId" });
    else {
      seenJoints.add(j.id);
      const why = skipReason(j, parts);
      if (why) skipped.push(why);
      else active.push(j);
    }
  }
  active.sort((x, y) => compareIds(x.id, y.id));
  skipped.sort((x, y) => compareIds(x.joint, y.joint));

  // Joints per part, in the order of the joint ids.
  const touching = new Map<string, TreeJoint[]>();
  for (const j of active) for (const end of [j.a, j.b]) (touching.get(end) ?? touching.set(end, []).get(end)!).push(j);

  const placed = new Map<string, Placement>();
  const dof = new Map<string, number>();
  const handled = new Set<string>();
  const used: UsedJoint[] = [];
  const loops: LoopJoint[] = [];

  const run = (starts: readonly string[]): void => {
    const queue = [...starts];
    for (const s of starts) {
      placed.set(s, parts.get(s)!.placement);
      dof.set(s, 0);
    }
    for (let head = 0; head < queue.length; head++) {
      const from = queue[head]!;
      for (const j of touching.get(from) ?? []) {
        if (handled.has(j.id)) continue;
        handled.add(j.id);
        const fromIsA = j.a === from;
        const to = fromIsA ? j.b : j.a;
        if (placed.has(to)) {
          loops.push({ joint: j.id, a: j.a, b: j.b });
          continue;
        }
        const clamped = clampValues(j.spec, j.values);
        const rel = relativeJointPlacement(j.spec, clamped.values, j.frameA!, j.frameB!);
        const base = placed.get(from)!;
        placed.set(to, fromIsA ? placeFromA(base, rel) : placeFromB(base, rel));
        dof.set(to, dof.get(from)! + jointDof(j.spec.type));
        used.push({ joint: j.id, from, to, values: clamped.values, hits: clamped.hits, clamped: clamped.changed });
        queue.push(to);
      }
    }
  };

  const fixed = [...parts.values()].filter((p) => p.fixed).map((p) => p.id).sort(compareIds);
  const assumed: string[] = [];
  const noFixedPart = fixed.length === 0;
  if (noFixedPart) {
    const first = parts.keys().next();
    if (!first.done) assumed.push(first.value);
  }
  run(fixed.length > 0 ? fixed : assumed);
  // Parts that fixed parts do not reach but that have joints form their own groups; the first of each, in list order, is the anchor.
  for (;;) {
    const next = [...parts.keys()].find((id) => !placed.has(id) && touching.has(id));
    if (next === undefined) break;
    assumed.push(next);
    run([next]);
  }

  const loose: string[] = [];
  const placements = new Map<string, Placement>();
  const perPart = new Map<string, number>();
  for (const [id, p] of parts) {
    placements.set(id, placed.get(id) ?? p.placement);
    if (!placed.has(id)) loose.push(id);
    perPart.set(id, dof.get(id) ?? 6);
  }
  const assembly = used.reduce((sum, u) => sum + u.values.length, 0) + loose.length * 6;

  return {
    placements,
    anchors: { fixed, assumed, noFixedPart },
    used,
    loops,
    skipped,
    duplicateParts,
    dof: { perPart, assembly, loose },
  };
}

function skipReason(j: TreeJoint, parts: ReadonlyMap<string, TreePart>): SkippedJoint | null {
  if (j.suppressed) return { joint: j.id, reason: "suppressed" };
  if (!parts.has(j.a) || !parts.has(j.b)) return { joint: j.id, reason: "unknownPart" };
  if (j.a === j.b) return { joint: j.id, reason: "samePart" };
  if (!j.frameA || !j.frameB) return { joint: j.id, reason: "lostReference" };
  const problems = checkJoint(j.spec, j.values);
  return problems.length > 0 ? { joint: j.id, reason: "invalid", problems } : null;
}
