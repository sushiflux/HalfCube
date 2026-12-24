// The one function that says where the parts of an assembly lie: solveAssembly. Parts whose joints form no loop are placed by the tree walk (tree.ts), here and at
// once; groups of parts with a loop, and the group a part is dragged in, go to the engine (assembly.solve). Both use the same joints, the same values and the
// same limits, and both answer in the same form, so nothing that uses the answer has to know which of them calculated it.
import type { AssemblyResult } from "../engine/generated/protocol.ts";
import type { RequestOptions } from "../engine/client.ts";
import type { EngineLink } from "../model/engine-link.ts";
import { clampValues, type LimitHit } from "./joint-limits.ts";
import type { JointSpec } from "./joint-types.ts";
import type { Placement } from "./placement.ts";
import { answeredPlacement, askAssembly, type AssemblyAsk, type DragWish, type Drive } from "./solve-request.ts";
import { solveTree, type SkippedJoint, type TreeJoint, type TreePart, type TreeResult } from "./tree.ts";

export interface AssemblyInput {
  readonly parts: readonly TreePart[];
  readonly joints: readonly TreeJoint[];
  /** The values some joints are to take, by joint id. */
  readonly drive?: ReadonlyMap<string, Drive>;
  readonly drag?: DragWish;
  /** Count the degrees of freedom (default). Off while dragging: the count costs more than the step. */
  readonly diagnose?: boolean;
}

/**
 * - solved: every joint holds and every driven value is reached
 * - redundant: the same, and a loop has more equations than it needs without contradicting itself; nothing is wrong
 * - unreachable: the joints hold, but a driven value could not be reached (`unreached`); the parts are where it ended
 * - contradictory: some joints cannot hold together (`conflicting`); their parts stayed where they were
 * - unfinished: the engine gave up at its limit of steps
 */
export type AssemblyStatus = AssemblyResult["status"];

export interface JointAnswer {
  readonly values: readonly number[];
  readonly hits: readonly LimitHit[];
  /** True when the values asked for were changed by a limit. */
  readonly clamped: boolean;
  /** How far the joint is from holding: mm and radians, about 0 unless the joints contradict each other. */
  readonly residual: { readonly distance: number; readonly angle: number };
}

export interface AssemblyAnswer {
  readonly status: AssemblyStatus;
  /** Every part, in the order of the input. */
  readonly placements: ReadonlyMap<string, Placement>;
  /** Every joint that was used, by id. */
  readonly joints: ReadonlyMap<string, JointAnswer>;
  readonly anchors: TreeResult["anchors"];
  readonly skipped: readonly SkippedJoint[];
  readonly duplicateParts: readonly string[];
  readonly dof: {
    /** Null when it was not counted, or cannot be because joints contradict each other. */
    readonly assembly: number | null;
    /** For each part the free values on the way to it, and within a loop the motions the loop leaves it. Empty for parts that were not counted. */
    readonly perPart: ReadonlyMap<string, number>;
    readonly loose: readonly string[];
  };
  /** Equations of loops that repeat others. */
  readonly redundant: number;
  readonly conflicting: AssemblyResult["conflicting"];
  readonly unreached: AssemblyResult["unreached"];
  /** Only with a drag: how far the point is from its target, mm. */
  readonly dragDistance?: number;
}

const overlaid = (j: TreeJoint, drive: Drive | undefined): TreeJoint => (drive ? { ...j, values: j.values.map((v, i) => drive[i] ?? v) } : j);

/** What is calculated where. */
export interface AssemblyPlan {
  /** The tree walk over everything; right for all parts that are not in `ask`. */
  readonly tree: TreeResult;
  /** What the engine has to solve; null when nothing. */
  readonly ask: AssemblyAsk | null;
}

export function planAssembly(input: AssemblyInput): AssemblyPlan {
  const tree = solveTree(input.parts, input.joints.map((j) => overlaid(j, input.drive?.get(j.id))));
  if (tree.loops.length === 0 && !input.drag) return { tree, ask: null };

  const parts = new Map<string, TreePart>();
  for (const p of input.parts) if (!parts.has(p.id)) parts.set(p.id, p);
  const still = new Set([...tree.anchors.fixed, ...tree.anchors.assumed]);
  const usable = new Set([...tree.used.map((u) => u.joint), ...tree.loops.map((l) => l.joint)]);
  const seen = new Set<string>();
  const joints = input.joints.filter((j) => usable.has(j.id) && !seen.has(j.id) && seen.add(j.id));

  // Parts that hang together without a part that stands still in between are one group; a group goes to the engine as a whole.
  const root = new Map<string, string>();
  const find = (id: string): string => {
    let r = id;
    while (root.has(r)) r = root.get(r)!;
    return r;
  };
  for (const j of joints) {
    if (still.has(j.a) || still.has(j.b)) continue;
    const a = find(j.a);
    const b = find(j.b);
    if (a !== b) root.set(a, b);
  }
  const groupOf = (j: TreeJoint): string => (still.has(j.a) ? (still.has(j.b) ? `joint ${j.id}` : `part ${find(j.b)}`) : `part ${find(j.a)}`);
  const looped = new Set(tree.loops.map((l) => l.joint));
  const groups = new Set(joints.filter((j) => looped.has(j.id)).map(groupOf));
  const dragged = input.drag && parts.has(input.drag.part) && !still.has(input.drag.part) ? input.drag : undefined;
  if (dragged) groups.add(`part ${find(dragged.part)}`);
  if (groups.size === 0) return { tree, ask: null };

  const sent = joints.filter((j) => groups.has(groupOf(j)));
  const needed = new Set(sent.flatMap((j) => [j.a, j.b]));
  if (dragged) needed.add(dragged.part);
  return {
    tree,
    ask: {
      parts: [...parts.values()].filter((p) => needed.has(p.id)).map((p) => ({ id: p.id, placement: p.placement, fixed: still.has(p.id) })),
      // A last value that is no number is replaced by the driven one in the walk above, so it can still be here.
      joints: sent.map((j) => (j.values.every(Number.isFinite) ? j : { ...j, values: j.values.map((v) => (Number.isFinite(v) ? v : 0)) })),
      ...(input.drive ? { drive: input.drive } : {}),
      ...(dragged ? { drag: dragged } : {}),
      ...(input.diagnose === false ? { diagnose: false } : {}),
    },
  };
}

/** Radians: a ball joint this near to its limit stands at it. Its three values say the turn only up to rounding. */
const AT_BALL_LIMIT = 1e-8;

/** The limits at the values of the engine. `wanted`: what the joint was asked to take; when the values are just that, cut to the limits, it says by how much it was cut. */
function limitsAt(spec: JointSpec, values: readonly number[], wanted: readonly number[]): Pick<JointAnswer, "hits" | "clamped"> {
  const cut = clampValues(spec, wanted);
  if (cut.changed && cut.values.every((v, i) => Math.abs(v - values[i]!) <= AT_BALL_LIMIT)) return { hits: cut.hits, clamped: true };
  if (spec.type !== "ball" || !spec.ball) return { hits: clampValues(spec, values).hits, clamped: false };
  const { cone, twistMin, twistMax } = spec.ball;
  const tighter = { ...(cone === undefined ? {} : { cone: cone - AT_BALL_LIMIT }), ...(twistMin === undefined ? {} : { twistMin: twistMin + AT_BALL_LIMIT }), ...(twistMax === undefined ? {} : { twistMax: twistMax - AT_BALL_LIMIT }) };
  return { hits: clampValues({ ...spec, ball: tighter }, values).hits.map((h) => ({ ...h, excess: 0 })), clamped: false };
}

/** The answer of the tree walk alone. */
function treeAnswer(tree: TreeResult): AssemblyAnswer {
  return {
    status: "solved",
    placements: tree.placements,
    joints: new Map(tree.used.map((u) => [u.joint, { values: u.values, hits: u.hits, clamped: u.clamped, residual: { distance: 0, angle: 0 } }])),
    anchors: tree.anchors,
    skipped: tree.skipped,
    duplicateParts: tree.duplicateParts,
    dof: tree.dof,
    redundant: 0,
    conflicting: [],
    unreached: [],
  };
}

/** The answer of the engine for the groups it solved, put into that of the tree walk for the rest. */
export function mergeAnswer(input: AssemblyInput, plan: AssemblyPlan, solved: AssemblyResult): AssemblyAnswer {
  const { tree } = plan;
  const ask = plan.ask!;
  const base = treeAnswer(tree);
  const placements = new Map(tree.placements);
  const perPart = new Map(tree.dof.perPart);
  const sentParts = new Map(ask.parts.map((p) => [p.id, p]));
  for (const p of solved.parts) {
    const sent = sentParts.get(p.id)!;
    placements.set(p.id, answeredPlacement(p.place, sent.placement));
    if (sent.fixed) continue;
    if (p.dof === undefined) perPart.delete(p.id);
    else perPart.set(p.id, p.dof);
  }
  const sentJoints = new Map(ask.joints.map((j) => [j.id, j]));
  const joints = new Map([...base.joints].filter(([id]) => !sentJoints.has(id)));
  for (const s of solved.joints) {
    const j = sentJoints.get(s.id)!;
    joints.set(s.id, { values: s.values, ...limitsAt(j.spec, s.values, overlaid(j, input.drive?.get(s.id)).values), residual: { distance: s.distance, angle: s.angle } });
  }
  // The tree walk counted every group; those of the engine are taken out again. A loose part is in the engine's only when it is dragged.
  const ofTree =
    tree.used.reduce((sum, u) => (sentJoints.has(u.joint) ? sum : sum + u.values.length), 0) + 6 * tree.dof.loose.filter((id) => !sentParts.has(id)).length;
  return {
    ...base,
    status: solved.status,
    placements,
    joints,
    dof: { assembly: solved.dof === undefined ? null : ofTree + solved.dof, perPart, loose: tree.dof.loose },
    redundant: solved.redundant ?? 0,
    conflicting: solved.conflicting,
    unreached: solved.unreached,
    ...(solved.dragDistance === undefined ? {} : { dragDistance: solved.dragDistance }),
  };
}

/**
 * Where the parts lie so that the joints hold. The joints keep their values, or take those of `drive`; a joint in a loop gets the values the loop gives it, from
 * where the parts are now. Rejects only with the errors of an engine request (EngineCrashedError, EngineSupersededError ...), and never when there is no loop and
 * no drag: then no engine is asked.
 */
export async function solveAssembly(input: AssemblyInput, link: Pick<EngineLink, "request">, options?: RequestOptions): Promise<AssemblyAnswer> {
  const plan = planAssembly(input);
  return plan.ask ? mergeAnswer(input, plan, await askAssembly(link, plan.ask, options)) : treeAnswer(plan.tree);
}
