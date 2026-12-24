// Which part a thing in the 3D view belongs to. In an assembly a click is about the part that lies directly in the active component: it is what is chosen, moved, held
// and copied there. What lies in the active component itself is chosen as before (a face, an edge, a body), and what lies outside of it is pale and only looked at.
// Pure functions of the document, tested in Node.
import { activePlaceOf, pathsOf } from "../../document/active-place.ts";
import { ROOT_COMPONENT } from "../../document/components.ts";
import { occurrencesOf } from "../../document/occurrences.ts";
import type { HalfCubeDocument, Occurrence } from "../../document/types.ts";
import { placeNames } from "../../model/occurrence-edit.ts";
import { pathOfRef, documentRefOf, sceneRefOf, type SceneRef } from "../../viewport/scene-id.ts";
import { wayUp } from "./tree-model.ts";

/** A component at one of its places. */
export interface PartPlaceRef {
  component: string;
  path: string;
}

type Doc = Pick<HalfCubeDocument, "components" | "occurrences">;

/** Where a thing lies: directly in the active component (null), in a part of it, or outside (pale). */
export type PickedPart = { kind: "part"; part: PartPlaceRef } | { kind: "pale"; part: PartPlaceRef } | null;

const componentsOfBodies = new WeakMap<readonly unknown[], Map<string, string>>();
function componentOfBodyId(doc: Doc, body: string): string | undefined {
  let known = componentsOfBodies.get(doc.components);
  if (!known) componentsOfBodies.set(doc.components, (known = new Map(doc.components.flatMap((c) => c.bodies.map((b) => [b.id, c.id] as const)))));
  return known.get(body);
}

/** The component a body, something on it, or a component itself belongs to; undefined for sketches, planes and construction geometry, which are no part. */
export function solidComponentOf(doc: Doc, ref: SceneRef): string | undefined {
  const plain = documentRefOf(ref);
  if (plain.kind === "component") return plain.componentId;
  return plain.kind === "body" || plain.kind === "face" || plain.kind === "edge" || plain.kind === "vertex" ? componentOfBodyId(doc, plain.bodyId) : undefined;
}

export function partOfRef(doc: Doc, ref: SceneRef, active: PartPlaceRef): PickedPart {
  const component = solidComponentOf(doc, ref);
  if (component === undefined) return null;
  return partUnder(doc, { component, path: pathOfRef(ref) }, active);
}

/** The part directly in the active component on the way up from a component at a place. */
export function partUnder(doc: Doc, at: PartPlaceRef, active: PartPlaceRef): PickedPart {
  const way = wayUp(doc, at.component, at.path);
  const i = way.findIndex((w) => w.component === active.component && w.place === active.path);
  if (i === 0) return null;
  const found = way[Math.max(0, i - 1)]!;
  return { kind: i < 0 ? "pale" : "part", part: { component: found.component, path: found.place } };
}

export const samePart = (a: PartPlaceRef, b: PartPlaceRef): boolean => a.component === b.component && a.path === b.path;

/** The occurrence that puts the part where it is, or null for one without a place of its own. */
export function occurrenceOfPart(doc: Doc, part: PartPlaceRef): Occurrence | null {
  const last = part.path.split("/").at(-1);
  return occurrencesOf(doc).find((o) => o.id === last && o.component === part.component) ?? null;
}

/** Whether a component at a place is the part or lies in it. */
const liesIn = (doc: Doc, at: PartPlaceRef, part: PartPlaceRef): boolean => wayUp(doc, at.component, at.path).some((w) => w.component === part.component && w.place === part.path);

/** The components with bodies a part consists of, each at its place: itself and everything in it. */
export function membersOfPart(doc: Doc, part: PartPlaceRef): PartPlaceRef[] {
  return doc.components.flatMap((c) =>
    c.bodies.length === 0
      ? []
      : pathsOf(doc, c.id)
          .map((path) => ({ component: c.id, path }))
          .filter((at) => liesIn(doc, at, part)),
  );
}

/** What is selected in the view when a part is chosen. */
export const refsOfPart = (doc: Doc, part: PartPlaceRef): SceneRef[] => membersOfPart(doc, part).map((at) => sceneRefOf({ kind: "component", componentId: at.component }, at.path));

/** The parts a selection of the view stands for, or an empty list when it holds anything that is no part here. */
export function partsOfRefs(doc: Doc, refs: readonly SceneRef[], active: PartPlaceRef): PartPlaceRef[] {
  const out: PartPlaceRef[] = [];
  for (const ref of refs) {
    const found = partOfRef(doc, ref, active);
    if (found?.kind !== "part") return [];
    if (!out.some((p) => samePart(p, found.part))) out.push(found.part);
  }
  return out;
}

/** What the status bar says about chosen parts: the one by the name of its place, several by their number. */
export function partsText(doc: Doc, parts: readonly PartPlaceRef[], t: (key: "steps.occurrence.statusOne" | "steps.occurrence.statusMany", values: { name?: string; count?: number }) => string): string {
  if (parts.length !== 1) return t("steps.occurrence.statusMany", { count: parts.length });
  const part = parts[0]!;
  const own = occurrenceOfPart(doc, part);
  const name = (own ? placeNames(doc).get(own.id) : undefined) ?? doc.components.find((c) => c.id === part.component)?.name ?? part.component;
  return t("steps.occurrence.statusOne", { name });
}

/** A part as it is in the document now: at its place, or at the nearest one when that is gone; null when the part is gone. */
export const partNow = (doc: Doc, part: PartPlaceRef): PartPlaceRef | null => (part.component !== ROOT_COMPONENT && doc.components.some((c) => c.id === part.component) ? { component: part.component, path: activePlaceOf(doc, part.component, part.path) } : null);
