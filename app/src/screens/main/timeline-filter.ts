// Which steps the timeline shows while a component is active, and how places in that shorter row belong to places in the document (no React).
//
// The row shows the steps of the active component and of everything below it, and the steps of other components that make, change or end one of its bodies. A
// step that only refers to something in it is not shown. With the top component active every step is shown.
//
// Everything in the timeline counts in places of the row (a number of shown steps in front of a gap). The document has more places: between two neighbours of
// the row steps of other components may stand. One place of the row therefore stands for several of the document, and this file picks the one:
//  - the rollback marker goes in front of the next step that is shown, so the steps between run along with the one before them; behind the last shown step it
//    goes to the end of the document;
//  - a moved step takes the place of the gap nearest to where it was, so it passes as few steps as possible.
// The marker itself is one for the whole document.
import { bodiesWorkedOn } from "../../document/component-steps.ts";
import { ROOT_COMPONENT, subtreeIds } from "../../document/components.ts";
import { groupsOf } from "../../document/step-groups.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { markerOf, planMove, type MovePlan } from "../../model/timeline-edit.ts";

export interface StepFilter {
  /** The component whose steps are shown. */
  readonly component: string;
  /** Every step is shown (the top component is active). */
  readonly all: boolean;
  /** The ids of the shown steps, in timeline order. */
  readonly ids: readonly string[];
  readonly visible: ReadonlySet<string>;
}

type Doc = Pick<HalfCubeDocument, "components" | "timeline">;

/** The components every step touches (its own one first), by step id. One pass over the document, for callers that ask about all steps. */
export function stepComponents(doc: Doc): Map<string, readonly string[]> {
  const home = new Map(doc.components.flatMap((c) => c.bodies.map((b) => [b.id, c.id] as const)));
  return new Map(
    doc.timeline.map((f) => {
      const out = new Set([f.component]);
      for (const body of bodiesWorkedOn(doc, f)) {
        const component = home.get(body);
        if (component !== undefined) out.add(component);
      }
      return [f.id, [...out]] as const;
    }),
  );
}

/** The steps that are shown while `component` is active. */
export function filterSteps(doc: Doc, component: string): StepFilter {
  if (component === ROOT_COMPONENT || !doc.components.some((c) => c.id === component)) {
    const ids = doc.timeline.map((f) => f.id);
    return { component: ROOT_COMPONENT, all: true, ids, visible: new Set(ids) };
  }
  const within = new Set(subtreeIds(doc, component));
  const touched = stepComponents(doc);
  const ids = doc.timeline.filter((f) => touched.get(f.id)!.some((c) => within.has(c))).map((f) => f.id);
  return { component, all: ids.length === doc.timeline.length, ids, visible: new Set(ids) };
}

// ---------------------------------------------------------------------------------------------------------------------
// The marker

/** The shown step the marker is drawn in front of, for the step it stands before in the document (null: at the end of the row). */
export function shownMarker(order: readonly string[], visible: ReadonlySet<string>, before: string | null): string | null {
  if (before === null) return null;
  const at = order.indexOf(before);
  return at < 0 ? null : (order.slice(at).find((id) => visible.has(id)) ?? null);
}

/** How many steps that are not shown lie behind the marker. */
export function hiddenBehindMarker(doc: Pick<HalfCubeDocument, "timeline" | "rollbackBefore">, visible: ReadonlySet<string>): number {
  const before = markerOf(doc);
  if (before === null) return 0;
  const order = doc.timeline.map((f) => f.id);
  return order.slice(order.indexOf(before)).filter((id) => !visible.has(id)).length;
}

// ---------------------------------------------------------------------------------------------------------------------
// Moving

export interface ShownMove {
  /** The steps that really move: the chosen ones, and the hidden members of a group that moves as a whole. */
  steps: string[];
  /** The step of the document they go in front of (null: the end). */
  before: string | null;
  /** The steps stand next to each other in the row but not in the document: the move brings them together. */
  gather: boolean;
  plan: MovePlan;
}

/**
 * A move as the user sees it (the steps `ids` in front of the shown step `before`, null: behind the last one) as a move in the document. Between the two shown
 * neighbours of the gap the place nearest to where the steps are now is taken; where a group stands there, the next place that does not split it.
 */
export function shownMove(doc: HalfCubeDocument, filter: Pick<StepFilter, "ids" | "visible">, ids: readonly string[], before: string | null): ShownMove {
  const order = doc.timeline.map((f) => f.id);
  const chosen = new Set(ids);
  for (const g of groupsOf(doc)) {
    const shown = g.steps.filter((id) => filter.visible.has(id));
    if (shown.length > 0 && shown.every((id) => chosen.has(id))) for (const id of g.steps) chosen.add(id);
  }
  const steps = order.filter((id) => chosen.has(id));
  const row = filter.ids;
  const places = row.map((id, i) => (chosen.has(id) ? i : -1)).filter((i) => i >= 0);
  const neighbours = places.every((p, i) => p === places[0]! + i);
  const apart = steps.some((id, i) => order.indexOf(id) !== order.indexOf(steps[0]!) + i);
  const gather = neighbours && apart;
  const options = gather ? { gather } : {};
  if (steps.length === 0 || (before !== null && chosen.has(before))) return { steps, before, gather, plan: planMove(doc, steps, before, options) };

  // The places between the two shown neighbours, in the document without the moved steps: in front of each of these, or at the end.
  const rest = order.filter((id) => !chosen.has(id));
  const right = before === null ? rest.length : rest.indexOf(before);
  let left = right;
  while (left > 0 && !filter.visible.has(rest[left - 1]!)) left--;
  const own = rest.filter((id) => order.indexOf(id) < order.indexOf(steps[0]!)).length;
  const spots = Array.from({ length: right - left + 1 }, (_, i) => left + i).sort((a, b) => Math.abs(a - own) - Math.abs(b - own) || a - b);
  let first: ShownMove | undefined;
  for (const spot of spots) {
    const target = rest[spot] ?? null;
    const plan = planMove(doc, steps, target, options);
    const move = { steps, before: target, gather, plan };
    if (plan.ok) return move;
    first ??= move;
    if (plan.refusal.reason !== "enters_group") break;
  }
  return first!;
}

// ---------------------------------------------------------------------------------------------------------------------
// What is not shown

export interface HiddenSteps {
  /** How many steps belong to other components. */
  count: number;
  /** How many of them lie behind the marker. */
  behind: number;
  /** The first of them that failed, with the component it belongs to, and how many of that component failed; null: none. */
  failed: { step: string; component: string; count: number } | null;
}

/** What the row says about the steps it does not show. */
export function hiddenSteps(doc: HalfCubeDocument, filter: Pick<StepFilter, "ids" | "visible">, statuses: readonly Pick<StepStatus, "featureId" | "state">[]): HiddenSteps {
  const failed = new Set(statuses.filter((s) => s.state === "error").map((s) => s.featureId));
  const out = doc.timeline.filter((f) => !filter.visible.has(f.id) && failed.has(f.id));
  const first = out[0];
  return {
    count: doc.timeline.length - filter.ids.length,
    behind: hiddenBehindMarker(doc, filter.visible),
    failed: first ? { step: first.id, component: first.component, count: out.filter((f) => f.component === first.component).length } : null,
  };
}

/** The name of a step for a sentence; a step that is not shown is named with its component, "Skizze7 (Rahmen)", so the user knows where to look. */
export function stepNameIn(doc: Doc, visible: ReadonlySet<string> | null, id: string): string {
  const step = doc.timeline.find((f) => f.id === id);
  if (!step) return id;
  if (visible === null || visible.has(id)) return step.name;
  const component = doc.components.find((c) => c.id === step.component);
  return component ? `${step.name} (${component.name})` : step.name;
}
