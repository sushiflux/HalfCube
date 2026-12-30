// The bodies a drawing shows, at the places it shows them at, in the order the engine gets them: a single body as it was built, or a component with everything in it, seen
// in the coordinates of the space the component lies in. A body inside it that is placed several times is there once per place. Pure functions.
//
// The eye does not change a finished drawing. What it hides when a drawing is made is written into the drawing (the `omitted` lists of its views); afterwards only
// those lists count. A body every view leaves out is no part of the drawing: it covers nothing, counts for no outer size and takes no dimension.
import { componentOf, parentOf, ROOT_COMPONENT } from "../document/components.ts";
import { bodyPlaces, bodyRefKey as keyOf } from "../document/drawing-places.ts";
import { hasOwnSpace, occurrencesOf } from "../document/occurrences.ts";
import { placedName } from "../assembly/placed-bodies.ts";
import type { Body, DrawingBodyRef, DrawingSheet, DrawingTarget, HalfCubeDocument } from "../document/types.ts";
import type { OccurrencePlace } from "../engine/generated/protocol.ts";
import type { ModelView } from "../model/editors.ts";
import type { ShownBody } from "./types.ts";

/** A shown body, with where it lies when that is not where it was built. */
export interface ShownEntry extends ShownBody {
  readonly place?: OccurrencePlace;
}

/** What of the computed model decides whether a body is there at all. */
export type ModelState = Pick<ModelView, "endedBodies" | "steps">;

const NOT_MOVED: OccurrencePlace = { move: { x: 0, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } };

/** A body at one place inside the drawn component, and whether an eye hides it there now. */
interface Inside {
  readonly body: Body;
  readonly path: readonly string[];
  readonly name: string;
  readonly place?: OccurrencePlace | undefined;
  readonly hidden: boolean;
}

/** Every body of the component at every place it has inside it, hidden or not. */
function inside(doc: HalfCubeDocument, target: string): Inside[] {
  const occurrences = new Map(occurrencesOf(doc).map((o) => [o.id, o]));
  // The eyes of a component and of those around it up to the space it lies in or up to the drawn component, which is excluded: what the user drew is shown.
  const eyeOff = (component: string): boolean => {
    const seen = new Set<string>();
    for (let at = component; at !== target && !seen.has(at); ) {
      seen.add(at);
      const c = componentOf(doc, at);
      if (!c) return false;
      if (c.hidden === true) return true;
      if (hasOwnSpace(doc, at)) return false;
      at = parentOf(doc, c) ?? ROOT_COMPONENT;
    }
    return false;
  };
  return bodyPlaces(doc, target).map(({ component, body, path, place }) => {
    const wayHidden = path.some((id) => occurrences.get(id)!.hidden === true || eyeOff(occurrences.get(id)!.in));
    return { body, path, name: placedName(doc, { path: path.join("/") }, body.name), place, hidden: wayHidden || eyeOff(component) || !body.visible };
  });
}

/** What the eye hides inside the target now: what a drawing made at this moment leaves out. A single body is drawn whatever the eye says. */
export function hiddenRefs(doc: HalfCubeDocument, target: DrawingTarget): DrawingBodyRef[] {
  if (target.kind === "body") return [];
  return inside(doc, target.component)
    .filter((i) => i.hidden)
    .map((i) => ({ body: i.body.id, ...(i.path.length > 0 ? { path: [...i.path] } : {}) }));
}

/** The bodies every view of a sheet leaves out. */
export function leftOutRefs(sheet: Pick<DrawingSheet, "views">): DrawingBodyRef[] {
  const [first, ...rest] = sheet.views.map((v) => new Map(v.omitted.flatMap((l) => (l.kind === "body" ? [[keyOf(l.at.body, l.at.path), l.at] as const] : []))));
  return first ? [...first].filter(([key]) => rest.every((view) => view.has(key))).map(([, at]) => at) : [];
}

/**
 * The bodies of a drawing without those left out of it. A body the model consumed, or one whose step is switched off or lies past the marker, is not there. A body whose
 * step failed stays, so that the engine can say it was not built.
 */
export function shownEntries(doc: HalfCubeDocument, target: DrawingTarget, model: ModelState, leftOut: readonly DrawingBodyRef[] = []): ShownEntry[] {
  const ended = new Set(model.endedBodies.map((e) => e.body));
  const off = new Set(model.steps.filter((s) => s.state === "suppressed" || s.state === "rolledBack").map((s) => s.featureId));
  const out = new Set(leftOut.map((r) => keyOf(r.body, r.path)));
  const present = (body: Body, path: readonly string[]): boolean => !ended.has(body.id) && !off.has(body.createdBy) && !out.has(keyOf(body.id, path));
  if (target.kind === "body") {
    const body = doc.components.flatMap((c) => c.bodies).find((b) => b.id === target.body);
    return body && present(body, []) ? [{ body: body.id, path: [], name: body.name }] : [];
  }
  return inside(doc, target.component)
    .filter((i) => present(i.body, i.path))
    .map((i) => ({ body: i.body.id, path: [...i.path], name: i.name, ...(i.place ? { place: i.place } : {}) }));
}

/** The fields `bodies` and `at` of an engine request: `at` only when something is moved or a body is there twice, so that the request is the plain one else. */
export function engineBodies(entries: readonly ShownEntry[]): { bodies: string[]; at?: OccurrencePlace[] } {
  const bodies = entries.map((e) => e.body);
  const moved = entries.some((e) => e.place) || new Set(bodies).size < bodies.length;
  return { bodies, ...(moved ? { at: entries.map((e) => e.place ?? NOT_MOVED) } : {}) };
}

/** The entries at these places; undefined: all of them. */
export const entriesAmong = (entries: readonly ShownEntry[], among: readonly number[] | undefined): readonly ShownEntry[] => (among ? among.map((i) => entries[i]!) : entries);

/** Places in the whole list as places in the list of entriesAmong; those that are not in it are left out. */
export const placesAmong = (places: readonly number[], among: readonly number[] | undefined): number[] => (among ? places.flatMap((p) => (among.includes(p) ? [among.indexOf(p)] : [])) : [...places]);

/** The one body of a drawing that is shown where it was built, or undefined: only of such a body can the engine say facts that describe the picture. */
export const singleBody = (entries: readonly ShownEntry[]): ShownEntry | undefined => (entries.length === 1 && !entries[0]!.place ? entries[0] : undefined);
