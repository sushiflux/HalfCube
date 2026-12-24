// Moving a joint by its values: the limits a value may not leave, the rest position, and the joints that follow another one in a ratio. Pure, in the units of the
// document (mm for a distance, degrees for an angle), so what comes out can be written as it is.
//
// Moving is purely geometric: a value is cut at its limit and the part simply stands there; nothing is turned into a force or carries on by itself. A joint that
// follows another one (Joint.link) has its one value at ratio times the one value of the joint it follows, and moving either moves the other: the whole group is
// cut together, so no member of it ever leaves its limits.
import { JOINT_VALUE_COUNT } from "../document/joint-rules.ts";
import type { HalfCubeDocument, Joint, JointLimit } from "../document/types.ts";
import { snapDegrees, snapLength } from "./placement.ts";
import { VALUE_KINDS, type ValueKind } from "./joint-types.ts";

/** A closed range of one value; an open end is -Infinity or Infinity. */
export interface ValueRange {
  readonly min: number;
  readonly max: number;
}

/** The unit kind of each value of a joint. */
export const valueKindsOf = (joint: Pick<Joint, "kind">): readonly ValueKind[] => VALUE_KINDS[joint.kind];

/** A number as it is written into the document: twelve significant digits (no 3.3000000000000007 from a ratio or a slider) and no noise around 0. */
export function tidyValue(value: number, kind: ValueKind): number {
  if (!Number.isFinite(value)) return value;
  const short = Number(value.toPrecision(12));
  return (kind === "length" ? snapLength(short) : snapDegrees(short)) + 0;
}

/** The stored limit of one value, or undefined. */
export const limitOf = (joint: Pick<Joint, "limits">, index: number): JointLimit | undefined => joint.limits?.[index];

/** The range a value may take by its own limits. */
export function rangeOf(joint: Pick<Joint, "limits">, index: number): ValueRange {
  const l = limitOf(joint, index);
  return { min: l?.min ?? -Infinity, max: l?.max ?? Infinity };
}

export const cut = (value: number, range: ValueRange): number => Math.min(range.max, Math.max(range.min, value));

/** The values cut to the joint's own limits. */
export const clampToLimits = (joint: Pick<Joint, "limits">, values: readonly number[]): number[] => values.map((v, i) => cut(v, rangeOf(joint, i)));

/** The values of the rest position: the stored rest of each value, else 0, cut to its limits. A ball rests at no turn. */
export function restValuesOf(joint: Pick<Joint, "kind" | "limits">): number[] {
  const count = JOINT_VALUE_COUNT[joint.kind];
  return Array.from({ length: count }, (_, i) => cut(limitOf(joint, i)?.rest ?? 0, rangeOf(joint, i)));
}

/** Two values that are the same for the user: within the noise of the arithmetic. */
const same = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** The joint stands in its rest position. */
export const atRest = (joint: Pick<Joint, "kind" | "limits" | "values">): boolean => restValuesOf(joint).every((v, i) => same(v, joint.values[i] ?? 0));

/** The joint can be moved: it has values and holds something. */
export const movable = (joint: Pick<Joint, "kind" | "suppressed">): boolean => JOINT_VALUE_COUNT[joint.kind] > 0 && joint.suppressed !== true;

// ------------------------------------------------------------------------------------------------ links

/** The joint a joint follows, when the document has it. */
export const leaderOf = (doc: Pick<HalfCubeDocument, "joints">, joint: Pick<Joint, "link">): Joint | undefined =>
  joint.link ? (doc.joints ?? []).find((j) => j.id === joint.link!.joint) : undefined;

/** The joints that follow `id`, in the order of the document. */
export const followersOf = (doc: Pick<HalfCubeDocument, "joints">, id: string): Joint[] => (doc.joints ?? []).filter((j) => j.link?.joint === id);

/** A joint that can follow or be followed: it has exactly one value. */
export const linkable = (joint: Pick<Joint, "kind">): boolean => JOINT_VALUE_COUNT[joint.kind] === 1;

/** A group of linked joints: the one they follow (or the joint alone) and the ratio of each member to it. */
interface Group {
  readonly leader: Joint;
  readonly members: readonly { readonly joint: Joint; readonly ratio: number }[];
}

function groupOf(doc: Pick<HalfCubeDocument, "joints">, joint: Joint): Group {
  const leader = leaderOf(doc, joint) ?? joint;
  if (!linkable(leader)) return { leader, members: [{ joint: leader, ratio: 1 }] };
  return { leader, members: [{ joint: leader, ratio: 1 }, ...followersOf(doc, leader.id).filter(linkable).map((j) => ({ joint: j, ratio: j.link!.ratio }))] };
}

/** The range of the leader's value in which every member of the group stays within its limits. Empty (min above max) when the limits do not overlap. */
function leaderRange(group: Group): ValueRange {
  let range = rangeOf(group.leader, 0);
  for (const { joint, ratio } of group.members) {
    if (joint === group.leader || ratio === 0) continue;
    const own = rangeOf(joint, 0);
    const a = own.min / ratio;
    const b = own.max / ratio;
    const lo = ratio > 0 ? a : b;
    const hi = ratio > 0 ? b : a;
    range = { min: Math.max(range.min, Number.isNaN(lo) ? -Infinity : lo), max: Math.min(range.max, Number.isNaN(hi) ? Infinity : hi) };
  }
  return range;
}

/** What moves together when one value of a joint moves, and how far. */
export interface DriveGroup {
  readonly leader: Joint;
  readonly members: readonly { readonly joint: Joint; readonly ratio: number }[];
  /** The values the leader can take; when the limits of the group leave no common one, those of its own limits. */
  readonly range: ValueRange;
}

/** The joints one value of a joint drives: the whole group for a linked joint, otherwise the joint alone. */
export function driveGroup(doc: Pick<HalfCubeDocument, "joints">, joint: Joint, index: number): DriveGroup {
  if (index !== 0 || !linkable(joint)) return { leader: joint, members: [{ joint, ratio: 1 }], range: rangeOf(joint, index) };
  const group = groupOf(doc, joint);
  const range = leaderRange(group);
  return { ...group, range: range.min <= range.max ? range : rangeOf(group.leader, 0) };
}

/**
 * The range one value of a joint can really take: its own limits, and for a joint in a group of linked ones also those of every other member. Empty when the
 * limits of the group leave no common value (min above max); a value is then cut to the nearest end and the others follow.
 */
export function reachableRange(doc: Pick<HalfCubeDocument, "joints">, joint: Joint, index: number): ValueRange {
  if (index !== 0 || !linkable(joint)) return rangeOf(joint, index);
  const group = groupOf(doc, joint);
  if (group.members.length < 2) return rangeOf(joint, 0);
  const lead = leaderRange(group);
  const ratio = group.members.find((m) => m.joint.id === joint.id)?.ratio ?? 1;
  const a = lead.min * ratio;
  const b = lead.max * ratio;
  return ratio > 0 ? { min: a, max: b } : { min: b, max: a };
}

/**
 * The values to write when `joint` is asked to stand at `values`: cut to what it can reach, and for a linked joint the values of every member of its group.
 * The map holds every joint whose values differ from the stored ones (none when nothing moves), tidied for the document.
 */
export function drivenValues(doc: Pick<HalfCubeDocument, "joints">, joint: Joint, values: readonly number[]): Map<string, number[]> {
  const kinds = valueKindsOf(joint);
  const out = new Map<string, number[]>();
  const put = (j: Joint, next: readonly number[]): void => {
    const tidy = next.map((v, i) => tidyValue(v, valueKindsOf(j)[i] ?? "length"));
    if (tidy.length !== j.values.length || tidy.some((v, i) => !same(v, j.values[i]!))) out.set(j.id, tidy);
  };
  if (!linkable(joint)) {
    put(joint, clampToLimits(joint, values).map((v, i) => tidyValue(v, kinds[i] ?? "length")));
    return out;
  }
  const group = driveGroup(doc, joint, 0);
  const ratio = group.members.find((m) => m.joint.id === joint.id)?.ratio ?? 1;
  const lead = cut((values[0] ?? 0) / ratio, group.range);
  for (const m of group.members) put(m.joint, [lead * m.ratio]);
  return out;
}

/** The document with these values; the same object when the map is empty. */
export function withValues(doc: HalfCubeDocument, values: ReadonlyMap<string, readonly number[]>): HalfCubeDocument {
  if (values.size === 0 || !doc.joints) return doc;
  return { ...doc, joints: doc.joints.map((j) => (values.has(j.id) ? { ...j, values: [...values.get(j.id)!] } : j)) };
}

// ------------------------------------------------------------------------------------------------ the stretch a value is shown on

/** The stretch a slider or a rail shows when a value has no limit on a side: half a turn each way, or the size of the part each way from where it stands. */
export function shownRange(joint: Pick<Joint, "kind" | "limits" | "values">, index: number, partSize: number): ValueRange {
  const own = rangeOf(joint, index);
  const kind = valueKindsOf(joint)[index] ?? "length";
  const now = joint.values[index] ?? 0;
  if (kind === "angle") {
    const min = Number.isFinite(own.min) ? own.min : Number.isFinite(own.max) ? Math.min(own.max - 360, now) : Math.min(-180, now);
    const max = Number.isFinite(own.max) ? own.max : Math.max(min + 360, now);
    return { min, max };
  }
  const reach = Math.max(10, Number.isFinite(partSize) && partSize > 0 ? partSize : 100);
  const min = Number.isFinite(own.min) ? own.min : Math.min(0, now) - reach;
  const max = Number.isFinite(own.max) ? own.max : Math.max(0, now) + reach;
  return { min, max: Math.max(max, min) };
}

/** The limits as they are stored: an entry per value, without the fields that say nothing, and none at all when no entry says anything. */
export function storedLimits(kind: Joint["kind"], limits: readonly (JointLimit | null | undefined)[]): JointLimit[] | undefined {
  const count = JOINT_VALUE_COUNT[kind];
  if (kind === "ball" || count === 0) return undefined;
  const units = VALUE_KINDS[kind];
  const out = Array.from({ length: count }, (_, i): JointLimit => {
    const l = limits[i] ?? {};
    const tidy = (v: number | undefined) => (v === undefined ? undefined : tidyValue(v, units[i] ?? "length"));
    const min = tidy(l.min);
    const max = tidy(l.max);
    const rest = tidy(l.rest);
    return { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(rest !== undefined && rest !== 0 ? { rest } : {}) };
  });
  return out.some((l) => Object.keys(l).length > 0) ? out : undefined;
}
