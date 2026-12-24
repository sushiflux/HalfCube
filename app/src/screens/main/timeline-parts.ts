// The parts from a file in the timeline (no React): which steps belong to one, how a run of them folds into one sign, and where the rollback marker may
// not stand. The steps of such a part stay together and in their order, so the sign moves, and the marker passes it, as a whole.
import { componentOf } from "../../document/components.ts";
import { directLinks, linkedPartOf } from "../../document/links.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { LayoutGroup, LayoutItem, LayoutMember } from "./timeline-layout.ts";
import type { StepFilter } from "./timeline-filter.ts";

export interface TimelinePart {
  component: string;
  /** What the part is called here. */
  name: string;
  /** The file it comes from. */
  file: string;
}

/** For every step of a part from a file (by step id): that part. Empty for a document without any. */
export function timelinePartsOf(doc: HalfCubeDocument): ReadonlyMap<string, TimelinePart> {
  const out = new Map<string, TimelinePart>();
  if (doc.links === undefined) return out;
  const parts = new Map(directLinks(doc).map((l) => [l.component, { component: l.component, name: componentOf(doc, l.component)?.name ?? l.component, file: l.file }]));
  for (const f of doc.timeline) {
    const component = linkedPartOf(doc, f.id);
    const part = component === null ? undefined : parts.get(component);
    if (part) out.set(f.id, part);
  }
  return out;
}

export type MemberRun = { kind: "step"; member: LayoutMember } | { kind: "part"; group: LayoutGroup };

/** The members of a row or a strip with every run of steps of one part taken together. */
export function partRuns(members: readonly LayoutMember[], parts: ReadonlyMap<string, TimelinePart>, open: ReadonlySet<string>, position: number): MemberRun[] {
  const out: MemberRun[] = [];
  for (let i = 0; i < members.length; ) {
    const part = parts.get(members[i]!.step.featureId);
    if (!part) {
      out.push({ kind: "step", member: members[i]! });
      i += 1;
      continue;
    }
    let end = i + 1;
    while (end < members.length && parts.get(members[end]!.step.featureId)?.component === part.component) end += 1;
    const run = members.slice(i, end);
    const first = run[0]!.index;
    const last = run[run.length - 1]!.index;
    out.push({
      kind: "part",
      group: {
        id: part.component,
        name: part.name,
        part,
        members: run,
        first,
        last,
        open: open.has(part.component),
        failed: run.filter((m) => m.step.state === "error" && m.index < position).map((m) => m.step),
        built: Math.max(0, Math.min(run.length, position - first)),
        markerInside: position > first && position <= last,
      },
    });
    i = end;
  }
  return out;
}

/** The items of the track with the steps of each part that stand alone folded into one; a part inside a group of the user stays in that group. */
export function foldParts(items: readonly LayoutItem[], parts: ReadonlyMap<string, TimelinePart>, open: ReadonlySet<string>, position: number): LayoutItem[] {
  if (parts.size === 0) return [...items];
  const out: LayoutItem[] = [];
  let alone: LayoutMember[] = [];
  const flush = (): void => {
    for (const run of partRuns(alone, parts, open, position)) out.push(run.kind === "step" ? { kind: "step", member: run.member } : { kind: "group", group: run.group });
    alone = [];
  };
  for (const item of items) {
    if (item.kind === "step") alone.push(item.member);
    else {
      flush();
      out.push(item);
    }
  }
  flush();
  return out;
}

/** The positions (steps in front of a gap) the marker may not take: those between two steps of one part. */
export function positionsInParts(ids: readonly string[], parts: ReadonlyMap<string, TimelinePart>): ReadonlySet<number> {
  const out = new Set<number>();
  for (let i = 1; i < ids.length; i++) {
    const part = parts.get(ids[i]!);
    if (part && parts.get(ids[i - 1]!)?.component === part.component) out.add(i);
  }
  return out;
}

/** The next position the marker may take on the way from `position` to `wanted`. */
export function positionPastParts(position: number, wanted: number, blocked: ReadonlySet<number>): number {
  const step = wanted < position ? -1 : 1;
  let at = wanted;
  while (blocked.has(at)) at += step;
  return at;
}

/** The steps the marker goes to one by one (playing, the step buttons): a part counts as one, by its first step. */
export function markerSteps(doc: HalfCubeDocument, filter: StepFilter): StepFilter {
  if (doc.links === undefined) return filter;
  const parts = timelinePartsOf(doc);
  const inside = positionsInParts(doc.timeline.map((f) => f.id), parts);
  const skipped = new Set(doc.timeline.filter((_, i) => inside.has(i)).map((f) => f.id));
  return skipped.size === 0 ? filter : { ...filter, ids: filter.ids.filter((id) => !skipped.has(id)) };
}
