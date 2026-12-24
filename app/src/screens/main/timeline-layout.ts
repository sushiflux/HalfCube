// How the timeline's steps are laid out when some of them are grouped (no React): which steps stand alone, which strips there are, where the rollback
// marker is drawn, and where a dragged step or block would land. The component draws what is decided here.
//
// A position in the timeline is a number of steps in front of a gap (0 = before the first step, steps.length = after the last); the document's order and
// the markers all speak that language. A group is a run of neighbour steps; in the list the component gets (buildTimeline) a step being made in a
// dialog (a draft) may stand inside such a run, and then it is shown with the group.
import type { TimelineGroup } from "../../document/types.ts";
import type { TimelineStep } from "./timeline-model.ts";
import type { TimelinePart } from "./timeline-parts.ts";

export interface LayoutMember {
  step: TimelineStep;
  /** The position of the step in the list of steps. */
  index: number;
}

export interface LayoutGroup {
  id: string;
  name: string;
  /** The steps shown with the group, in timeline order. */
  members: LayoutMember[];
  /** Position of the first member. */
  first: number;
  /** Position of the last member. */
  last: number;
  open: boolean;
  /** Members whose step failed and is built (a step behind the marker is not failed, it is not built). */
  failed: TimelineStep[];
  /** How many members are built: all of them, or those in front of the marker when it stands inside the group. */
  built: number;
  /** The marker stands between two members: the strip says "built von count". */
  markerInside: boolean;
  /** Set when the strip is not a group of the user but a part from a file (timeline-parts.ts). */
  part?: TimelinePart;
}

export type LayoutItem = { kind: "step"; member: LayoutMember } | { kind: "group"; group: LayoutGroup };

/**
 * The items of the track in order: a step that is in no group, or a group with its members. `position` is where the rollback marker stands (the
 * number of steps in front of it); `open` holds the ids of the groups that are unfolded. A group whose members are not in the list (it names steps
 * that are gone) is left out; the store's settling keeps that from happening, this only keeps the drawing from breaking on a odd document.
 */
export function layoutTimeline(steps: readonly TimelineStep[], groups: readonly TimelineGroup[], open: ReadonlySet<string>, position: number): LayoutItem[] {
  const at = new Map(steps.map((s, i) => [s.featureId, i]));
  const spans: { group: TimelineGroup; first: number; last: number }[] = [];
  for (const g of groups) {
    const places = g.steps.map((id) => at.get(id)).filter((i): i is number => i !== undefined);
    if (places.length === 0) continue;
    spans.push({ group: g, first: Math.min(...places), last: Math.max(...places) });
  }
  const starts = new Map(spans.map((s) => [s.first, s]));
  const items: LayoutItem[] = [];
  for (let i = 0; i < steps.length; ) {
    const span = starts.get(i);
    if (!span) {
      items.push({ kind: "step", member: { step: steps[i]!, index: i } });
      i += 1;
      continue;
    }
    const members: LayoutMember[] = [];
    for (let k = span.first; k <= span.last; k++) members.push({ step: steps[k]!, index: k });
    const inside = position > span.first && position <= span.last;
    items.push({
      kind: "group",
      group: {
        id: span.group.id,
        name: span.group.name,
        members,
        first: span.first,
        last: span.last,
        open: open.has(span.group.id),
        failed: members.filter((m) => m.step.state === "error" && m.index < position).map((m) => m.step),
        built: Math.max(0, Math.min(members.length, position - span.first)),
        markerInside: inside,
      },
    });
    i = span.last + 1;
  }
  return items;
}

/** The group a step stands in (as the layout shows it), or undefined. */
export function layoutGroupOf(items: readonly LayoutItem[], index: number): LayoutGroup | undefined {
  for (const item of items) if (item.kind === "group" && index >= item.group.first && index <= item.group.last) return item.group;
  return undefined;
}

/** What the strip of a group counts: all its steps, or "built of all" while the marker stands inside it. */
export function groupCount(group: Pick<LayoutGroup, "members" | "built" | "markerInside">): { built: number; total: number; partial: boolean } {
  return { built: group.markerInside ? group.built : group.members.length, total: group.members.length, partial: group.markerInside };
}

// ---------------------------------------------------------------------------------------------------------------------
// Where a dragged step lands

/** A place between two steps a dragged step can be put at: the position (steps in front of it) and the x of its edge in window coordinates. */
export interface Gap {
  position: number;
  x: number;
}

/** The gap nearest to the pointer; the first of two that are equally near. Null for no gaps. */
export function nearestGap(gaps: readonly Gap[], pointerX: number): Gap | null {
  let best: Gap | null = null;
  for (const g of gaps) if (best === null || Math.abs(g.x - pointerX) < Math.abs(best.x - pointerX)) best = g;
  return best;
}

/**
 * The step a gap is in front of, for the command: null for the gap after the last step. `ids` are the steps of the list in order.
 */
export const beforeOfGap = (ids: readonly string[], position: number): string | null => ids[position] ?? null;

/**
 * The gap one place to the left (-1) or right (+1) of a block of steps for the keyboard (Alt + arrow): the position it would be put at, or null at the
 * ends. The unit of one place is one item of the track: a step that stands alone, a group as a whole when the block stands outside it, a member inside
 * the group when the block is in it (so the key only ever tries what the pointer could do, and the sentence of the refusal is the same).
 */
export function keyGap(items: readonly LayoutItem[], index: number, direction: -1 | 1): number | null {
  const inGroup = layoutGroupOf(items, index);
  if (inGroup) {
    const target = index + direction;
    // One place inside the group; at its border the step would leave it, which the move refuses with its sentence.
    if (direction === -1) return target >= 0 ? target : null;
    return target + 1;
  }
  const at = items.findIndex((item) => (item.kind === "step" ? item.member.index === index : false));
  const next = items[at + direction];
  if (!next) return null;
  if (direction === -1) return next.kind === "step" ? next.member.index : next.group.first;
  return next.kind === "step" ? next.member.index + 1 : next.group.last + 1;
}

/** The same for a group moved as a whole: one item to the left or right, a neighbour group counting as one item. Null at the ends. */
export function keyGapOfGroup(items: readonly LayoutItem[], groupId: string, direction: -1 | 1): number | null {
  const at = items.findIndex((item) => item.kind === "group" && item.group.id === groupId);
  const next = items[at + direction];
  if (at < 0 || !next) return null;
  if (direction === -1) return next.kind === "step" ? next.member.index : next.group.first;
  return next.kind === "step" ? next.member.index + 1 : next.group.last + 1;
}
