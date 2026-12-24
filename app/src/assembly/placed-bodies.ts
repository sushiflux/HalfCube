// The bodies of a document at the places they are shown at, for everything that computes with more than one body: measuring, overlaps, sections, the centre of
// mass, the bill of materials and the export. A body of a component with occurrences is there once per place; it is named by its id and the way to the place
// (document/occurrences.ts), and the place goes to the engine beside the id, which then works with the moved body. Without occurrences every body is there once
// with no place at all, so nothing that is asked or remembered changes. Pure functions, tested in Node.
import { hasComponent, hiddenBodyIds, parentOf, ROOT_COMPONENT } from "../document/components.ts";
import { resolveBodiesTarget } from "../document/analysis-resolve.ts";
import { hasOwnSpace, occurrenceNames, occurrencesOf } from "../document/occurrences.ts";
import type { BodiesTarget, HalfCubeDocument } from "../document/types.ts";
import type { BoundingBox, OccurrencePlace } from "../engine/generated/protocol.ts";
import { hiddenBodiesInSpace, scenePlaces } from "../screens/main/scene-places.ts";
import { applyPlacement, type Placement } from "./placement.ts";

/** A body at one place. */
export interface PlacedBody {
  readonly body: string;
  /** The ids of the occurrences on the way ("i7/i3"); "" in the space of the document. */
  readonly path: string;
  /** Where its coordinates lie in those of the document; undefined in the space of the document. */
  readonly at: Placement | undefined;
}

/** One name for a body at a place: its id, with the way behind it where there is one ("b1@i7/i3"). */
export const placedKey = ({ body, path }: Pick<PlacedBody, "body" | "path">): string => (path === "" ? body : `${body}@${path}`);

/** The place as text for the key of a request: the same place gives the same text, "" for none. An answer is not used for a body that has moved since. */
export const placeText = (at: Placement | undefined): string => (at ? `#${[...at.move, ...at.turn].join(",")}` : "");

export function enginePlace(at: Placement | undefined): OccurrencePlace {
  if (!at) return { move: { x: 0, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } };
  const [x, y, z] = at.move;
  const [tx, ty, tz, w] = at.turn;
  return { move: { x, y, z }, turn: { x: tx, y: ty, z: tz, w } };
}

/** The field `at` of a command for a list of bodies; nothing when none of them is placed, so the command is the one of a document without occurrences. */
export const placesField = (bodies: readonly PlacedBody[]): { at?: OccurrencePlace[] } => (bodies.some((b) => b.at) ? { at: bodies.map((b) => enginePlace(b.at)) } : {});

/** What the places are worked out from. */
export type PlacesDoc = Pick<HalfCubeDocument, "components" | "occurrences"> & Partial<Pick<HalfCubeDocument, "timeline">>;
const whole = (doc: PlacesDoc): Pick<HalfCubeDocument, "components" | "occurrences" | "timeline"> => ({ ...doc, timeline: doc.timeline ?? [] });

/** The component and those in it that share its space. */
function withinSpace(doc: PlacesDoc, component: string): Set<string> {
  const out = new Set([component]);
  const byId = new Map(doc.components.map((c) => [c.id, c]));
  for (const c of doc.components) {
    const way: string[] = [];
    let at: typeof c | undefined = c;
    while (at && !out.has(at.id) && !way.includes(at.id)) {
      way.push(at.id);
      const up: string | null = hasOwnSpace(doc, at.id) ? null : parentOf(doc, at);
      at = up === null ? undefined : byId.get(up);
    }
    if (at && out.has(at.id)) for (const id of way) out.add(id);
  }
  return out;
}

export interface PlacesOptions {
  /** Only places in this component: those of its own bodies, and those of what is placed in it. */
  within?: string | undefined;
  /** The hidden ones as well. */
  hidden?: boolean;
}

/** The places of these bodies, in the order of the bodies and of the places of the document. Without occurrences each body is there once. */
export function placesOfBodies(doc: PlacesDoc, bodies: readonly string[], { within, hidden = false }: PlacesOptions = {}): PlacedBody[] {
  const scene = scenePlaces(whole(doc));
  const off = new Set(hidden ? [] : hiddenBodiesInSpace(whole(doc)));
  const inside = within === undefined || within === ROOT_COMPONENT || scene.plain ? null : withinSpace(doc, within);
  const componentOf = new Map(doc.components.flatMap((c) => c.bodies.map((b) => [b.id, c.id] as const)));
  const liesIn = new Map(occurrencesOf(doc).map((o) => [o.id, o.in]));
  return bodies.flatMap((body) => {
    if (off.has(body)) return [];
    const ownHere = inside === null || inside.has(componentOf.get(body) ?? "");
    return scene
      .placesOf("body", body)
      .filter((p) => (hidden || !p.hidden) && (ownHere || p.path.split("/").some((id) => inside.has(liesIn.get(id) ?? ""))))
      .map(({ path, at }): PlacedBody => ({ body, path, at }));
  });
}

/** The bodies that are shown nowhere: hidden, or hidden at every place they are at. */
export function bodiesNotShown(doc: PlacesDoc): string[] {
  if (occurrencesOf(doc).length === 0) return hiddenBodyIds(doc);
  const all = doc.components.flatMap((c) => c.bodies.map((b) => b.id));
  const shown = new Set(placesOfBodies(doc, all).map((p) => p.body));
  return all.filter((id) => !shown.has(id));
}

/** What an entry about whole bodies covers, as it is shown: every shown place of its bodies. A list of bodies and "all bodies" mean all places of them. */
export function placesOfTarget(doc: HalfCubeDocument, target: BodiesTarget): PlacedBody[] {
  if (occurrencesOf(doc).length === 0) return resolveBodiesTarget(doc, target, { visibleOnly: true }).bodies.map((body) => ({ body, path: "", at: undefined }));
  if (target.kind === "component" && !hasComponent(doc, target.component)) return [];
  // Whether a body is hidden, and whether it lies in the component, is a matter of each place here, so neither is asked of the document as a whole.
  const bodies = target.kind === "bodies" ? resolveBodiesTarget(doc, target).bodies : doc.components.flatMap((c) => c.bodies.map((b) => b.id));
  return placesOfBodies(doc, bodies, { within: target.kind === "component" ? target.component : undefined });
}

/** The names of the occurrences of a document, worked out once for it: a list asks for them once per line. */
const namesOf = new WeakMap<HalfCubeDocument, Map<string, string>>();
function occurrenceNamesOf(doc: HalfCubeDocument): Map<string, string> {
  const known = namesOf.get(doc) ?? occurrenceNames(doc);
  namesOf.set(doc, known);
  return known;
}

/** The name of a body at a place for a list: the body's own, with the names of the occurrences on the way where it has some ("Platte (Halter:2)"). */
export function placedName(doc: HalfCubeDocument, { path }: Pick<PlacedBody, "path">, name: string): string {
  if (path === "") return name;
  const names = occurrenceNamesOf(doc);
  return `${name} (${path.split("/").map((id) => names.get(id) ?? id).join(" / ")})`;
}

/** The box around a placed box, along the axes of the document. */
export function placedBox(box: BoundingBox, at: Placement | undefined): BoundingBox {
  if (!at) return box;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let corner = 0; corner < 8; corner++) {
    const p = applyPlacement(at, [corner & 1 ? box.max.x : box.min.x, corner & 2 ? box.max.y : box.min.y, corner & 4 ? box.max.z : box.min.z]);
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, p[k]!);
      max[k] = Math.max(max[k]!, p[k]!);
    }
  }
  return { min: { x: min[0]!, y: min[1]!, z: min[2]! }, max: { x: max[0]!, y: max[1]!, z: max[2]! } };
}
