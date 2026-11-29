// Which parts of the origin the user has hidden with the eyes of the browser node "Ursprung": the eye of the node and the eye of
// each origin plane and axis below it. It is stored in the document as the optional field `originHidden`; a document without the
// field shows the whole origin. The field is only there while something is hidden, so "nothing hidden" has exactly one form (no
// field), and two documents that show the same things are equal in this respect.
//
// Every edit is one undo step and marks the document as changed, like the saved views (views.ts): the eyes are part of what the user
// saved. The engine never reads the field. Pure functions, tested in Node.
import type { DocumentStore } from "./store.ts";
import type { HalfCubeDocument, OriginHidden, OriginPlane } from "./types.ts";

export type OriginAxisName = "x" | "y" | "z";

/** The planes and the axes in the order the document stores them and the tree lists them. */
export const ORIGIN_PLANES: readonly OriginPlane[] = ["xy", "xz", "yz"];
export const ORIGIN_AXES: readonly OriginAxisName[] = ["x", "y", "z"];

/** What an eye belongs to: the node "Ursprung", one of its planes, or one of its axes. */
export type OriginPart = { kind: "origin" } | { kind: "plane"; plane: OriginPlane } | { kind: "axis"; axis: OriginAxisName };

/** The id of a part as the commands and the tree rows write it: "origin", "plane:xz", "axis:y". */
export function originPartId(part: OriginPart): string {
  return part.kind === "origin" ? "origin" : part.kind === "plane" ? `plane:${part.plane}` : `axis:${part.axis}`;
}

/** The part an id names ("origin", "plane:xz", "axis:y"), or null for anything else. */
export function originPartOf(id: string): OriginPart | null {
  if (id === "origin") return { kind: "origin" };
  const [kind, name] = id.split(":");
  if (kind === "plane" && (ORIGIN_PLANES as readonly string[]).includes(name ?? "")) return { kind: "plane", plane: name as OriginPlane };
  if (kind === "axis" && (ORIGIN_AXES as readonly string[]).includes(name ?? "")) return { kind: "axis", axis: name as OriginAxisName };
  return null;
}

/** The ids a command accepts for `part`. */
export const ORIGIN_PART_IDS: readonly string[] = ["origin", ...ORIGIN_PLANES.map((p) => `plane:${p}`), ...ORIGIN_AXES.map((a) => `axis:${a}`)];

/** What is hidden in the document (an empty record for a document that hides nothing). */
export const originHiddenOf = (doc: Pick<HalfCubeDocument, "originHidden">): OriginHidden => doc.originHidden ?? {};

/** What the 3D view and the tree show: every part with its own state, and the node's state apart from them. */
export interface OriginVisibility {
  /** The node's own eye. When it is off nothing of the origin is drawn, whatever the eyes below say. */
  origin: boolean;
  /** The own eye of each plane and axis (shown or not, as long as the node is shown). */
  planes: Readonly<Record<OriginPlane, boolean>>;
  axes: Readonly<Record<OriginAxisName, boolean>>;
}

export function originVisibilityOf(doc: Pick<HalfCubeDocument, "originHidden">): OriginVisibility {
  const h = originHiddenOf(doc);
  const planes = h.planes ?? [];
  const axes = h.axes ?? [];
  return {
    origin: h.origin !== true,
    planes: { xy: !planes.includes("xy"), xz: !planes.includes("xz"), yz: !planes.includes("yz") },
    axes: { x: !axes.includes("x"), y: !axes.includes("y"), z: !axes.includes("z") },
  };
}

/** True when the part is drawn: its own eye is on and the node's eye is on (the node's own part only needs itself). */
export function isOriginPartShown(visibility: OriginVisibility, part: OriginPart): boolean {
  if (part.kind === "origin") return visibility.origin;
  if (!visibility.origin) return false;
  return part.kind === "plane" ? visibility.planes[part.plane] : visibility.axes[part.axis];
}

/** What is wrong with the field, one text per problem (empty = valid). Paths are relative to `path`. */
export function originHiddenProblems(hidden: OriginHidden | undefined, path = "document.originHidden"): string[] {
  if (hidden === undefined) return [];
  const out: string[] = [];
  if (hidden.origin === false) out.push(`${path}.origin is false; a shown node is written by leaving the field out.`);
  const list = (name: "planes" | "axes", order: readonly string[]) => {
    const values = hidden[name];
    if (values === undefined) return;
    if (values.length === 0) out.push(`${path}.${name} is empty; leave the field out when nothing of it is hidden.`);
    const seen = new Set<string>();
    let last = -1;
    values.forEach((v, i) => {
      if (seen.has(v)) out.push(`${path}.${name}[${i}] "${v}" is listed twice.`);
      seen.add(v);
      const at = order.indexOf(v);
      if (at < last) out.push(`${path}.${name}[${i}] "${v}" is out of order; the order is ${order.join(", ")}.`);
      last = Math.max(last, at);
    });
  };
  list("planes", ORIGIN_PLANES);
  list("axes", ORIGIN_AXES);
  if (hidden.origin === undefined && hidden.planes === undefined && hidden.axes === undefined) out.push(`${path} is empty; leave the field out when nothing is hidden.`);
  return out;
}

/** The field with one part hidden or shown, in its one canonical form (undefined when nothing is hidden any more). */
export function withOriginPart(hidden: OriginHidden | undefined, part: OriginPart, hide: boolean): OriginHidden | undefined {
  const origin = part.kind === "origin" ? hide : hidden?.origin === true;
  const toggle = <T extends string>(list: readonly T[] | undefined, order: readonly T[], value: T): T[] => {
    const set = new Set(list ?? []);
    if (hide) set.add(value);
    else set.delete(value);
    return order.filter((v) => set.has(v));
  };
  const planes = part.kind === "plane" ? toggle(hidden?.planes, ORIGIN_PLANES, part.plane) : [...(hidden?.planes ?? [])];
  const axes = part.kind === "axis" ? toggle(hidden?.axes, ORIGIN_AXES, part.axis) : [...(hidden?.axes ?? [])];
  const next: OriginHidden = {};
  if (origin) next.origin = true;
  if (planes.length > 0) next.planes = planes;
  if (axes.length > 0) next.axes = axes;
  return Object.keys(next).length === 0 ? undefined : next;
}

export type SetOriginHiddenResult = { ok: true; changed: boolean; hidden: boolean } | { ok: false; reason: "node_hidden"; part: OriginPart };

/**
 * Hides or shows one part of the origin as one undo step. Setting what is set already changes nothing (no undo step, the document stays
 * clean). A plane or an axis cannot be switched while its node is hidden: its eye is off and out of reach then (the node comes first).
 */
export function setOriginPartHidden(store: DocumentStore, part: OriginPart, hide: boolean): SetOriginHiddenResult {
  const doc = store.getSnapshot();
  if (part.kind !== "origin" && originHiddenOf(doc).origin === true) return { ok: false, reason: "node_hidden", part };
  const next = withOriginPart(doc.originHidden, part, hide);
  const same = JSON.stringify(next ?? null) === JSON.stringify(doc.originHidden ?? null);
  if (same) return { ok: true, changed: false, hidden: hide };
  store.commit((d) => {
    const rest = { ...d };
    delete rest.originHidden;
    return next ? { ...rest, originHidden: next } : rest;
  });
  return { ok: true, changed: true, hidden: hide };
}
