// At which places the 3D view shows the things of a document, worked out from its occurrences (document/occurrences.ts): the one place where "a body of this
// component" becomes "this body here, here and there". Also which space a thing lies in, which is all the rule needs that a step only takes what lies in its
// own. Pure functions of the document, tested in Node; viewport/document-view.ts uses the answers.
import { componentOf, parentOf, ROOT_COMPONENT } from "../../document/components.ts";
import { pathsOf } from "../../document/active-place.ts";
import { expandPlaces, hasOwnSpace, occurrencesOf, spacesOf, type Place } from "../../document/occurrences.ts";
import { IDENTITY_PLACEMENT, invertPlacement, relativePlacement, type Placement } from "../../assembly/placement.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { type SceneKind, type ScenePlaces, type ShownPlace, type ViewPlace } from "../../viewport/placed-content.ts";
import { liesInRoom } from "../../viewport/document-view.ts";
import { documentIdOf, isOriginId, namesPlace, sceneIdOf, TOP_PATH, type SceneId } from "../../viewport/scene-id.ts";
import type { EntityRef } from "../../viewport/types.ts";

type Doc = Pick<HalfCubeDocument, "components" | "occurrences" | "timeline">;

export interface SceneOptions {
  /** The component that a body or step the document does not have yet belongs to: what a running command is about to add. Root when absent. */
  draftIn?: string;
  /** What an isolation leaves (isolation-model.ts). */
  isolated?: IsolatedPlaces;
  /** The place whose coordinates the view works in (document/active-place.ts). Absent, or no place of the document: the space of the document. */
  view?: string;
  /** The place that is worked at: the other places of what lies there are pale. Absent: no part is worked on by itself. */
  worked?: string;
}

/** The places an isolation shows. */
export interface IsolatedPlaces {
  /** How many occurrences on the way to a place the user asked for: their eyes do not count. Null: the place is not shown. */
  askedFor: (place: Place) => number | null;
  /** The components whose eyes do not count: the one that was asked for and those around it. */
  eyesOff: ReadonlySet<string>;
}

const TOP: readonly ShownPlace[] = [{ path: TOP_PATH, at: undefined, hidden: false }];
const TOP_VIEW: ViewPlace = { path: TOP_PATH, at: undefined, inverse: undefined };
const NOTHING_ELSEWHERE: ScenePlaces["elsewhere"] = { bodies: [], steps: [] };

/** Everything is shown once, where it is: a document without occurrences. */
export const PLAIN: ScenePlaces = { plain: true, all: TOP, placesOf: () => TOP, spaceOf: () => ROOT_COMPONENT, spaceAt: () => ROOT_COMPONENT, view: TOP_VIEW, elsewhere: NOTHING_ELSEWHERE };

/** A step id as the view names construction geometry ("f3:xy" for a part of a coordinate system) without the part. */
const stepOf = (id: string): string => id.split(":", 1)[0]!;

/** The components that are hidden in their own space: their eye is off, or that of a component around them up to the one whose space it is, that one included. */
function hiddenInSpace(doc: Doc, unless?: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const c of doc.components) {
    const seen = new Set<string>();
    for (let at = c; !seen.has(at.id); ) {
      seen.add(at.id);
      if (at.hidden === true && !unless?.has(at.id)) {
        out.add(c.id);
        break;
      }
      const parent = hasOwnSpace(doc, at.id) ? null : parentOf(doc, at);
      const up = parent === null ? undefined : componentOf(doc, parent);
      if (!up) break;
      at = up;
    }
  }
  return out;
}

/** The places of the document with the eyes of the occurrences and of the components they lie in. */
function shownPlaces(doc: Doc, hidden: ReadonlySet<string>, options: SceneOptions, view: ViewPlace): (ShownPlace & { component: string })[] {
  const occurrence = new Map(occurrencesOf(doc).map((o) => [o.id, o]));
  const eyeOff = (id: string): boolean => {
    const o = occurrence.get(id)!;
    return o.hidden === true || hidden.has(o.in);
  };
  return expandPlaces(doc).map((p) => {
    const asked = options.isolated ? options.isolated.askedFor(p) : 0;
    return {
      path: p.path,
      component: p.component,
      // The space the view works in lies where its numbers say: nothing to place.
      at: p.path === view.path ? undefined : view.at ? relativePlacement(view.at, p.at) : p.at,
      hidden: asked === null || p.occurrences.slice(asked).some(eyeOff),
    };
  });
}

/** The place the view works in. */
function viewPlace(doc: Doc, path: string | undefined): ViewPlace {
  const place = path === undefined || path === TOP_PATH ? undefined : expandPlaces(doc).find((p) => p.path === path);
  return place ? { path: place.path, at: place.at, inverse: invertPlacement(place.at) } : TOP_VIEW;
}

/** The answers for a document as it is now. Cheap for one without occurrences, which is nearly every one. */
export function scenePlaces(doc: Doc, options: SceneOptions = {}): ScenePlaces {
  if (occurrencesOf(doc).length === 0) return PLAIN;
  const hidden = hiddenInSpace(doc, options.isolated?.eyesOff);
  const view = viewPlace(doc, options.view);
  const all = shownPlaces(doc, hidden, options, view);
  const bySpace = new Map<string, ShownPlace[]>();
  for (const p of all) (bySpace.get(p.component) ?? bySpace.set(p.component, []).get(p.component)!).push(p);
  const spaces = spacesOf(doc);
  const draft = options.draftIn ?? ROOT_COMPONENT;
  const componentOfBody = new Map(doc.components.flatMap((c) => c.bodies.map((b) => [b.id, c.id] as const)));
  const componentOfStep = new Map(doc.timeline.map((f) => [f.id, f.component]));
  const componentFor = (kind: SceneKind, id: string): string => {
    if (kind === "component") return id;
    if (kind === "body") return componentOfBody.get(id) ?? draft;
    return componentOfStep.get(stepOf(id)) ?? draft;
  };
  // What is named by its place already ("b1@i1", drawn by the checks for one place: assembly/scene-adapter.ts) is in the coordinates of the document: it is shown
  // where it is, once, as long as its place is.
  const placed = (id: string): { id: string; path: string } | null => (namesPlace(id) ? documentIdOf(id as unknown as SceneId) : null);
  const hiddenPaths = new Set(all.filter((p) => p.hidden).map((p) => p.path));
  const spaceByPath = new Map(all.map((p) => [p.path, p.component]));
  const spaceOf = (kind: SceneKind, id: string): string =>
    // The planes, axes and the point of the origin belong to the view, so to the space it works in.
    kind === "step" && isOriginId(id) ? (spaceByPath.get(view.path) ?? ROOT_COMPONENT) : (spaces.get(componentFor(kind, placed(id)?.id ?? id)) ?? ROOT_COMPONENT);
  // What the checks draw for one place comes in the coordinates of the document.
  const ofDocument: ShownPlace = { ...TOP[0]!, at: view.inverse };
  const { worked } = options;
  const beside = worked === undefined ? [] : all.filter((p) => p.path !== worked && !p.path.startsWith(`${worked}/`));
  const placesBeside = (kind: SceneKind, id: string): SceneId[] => {
    const space = spaceOf(kind, id);
    return beside.filter((p) => p.component === space).map((p) => sceneIdOf(id, p.path));
  };
  return {
    plain: false,
    all,
    placesOf: (kind, id) => {
      if (kind === "step" && isOriginId(id)) return TOP;
      const named = placed(id);
      return named ? [{ ...ofDocument, hidden: hiddenPaths.has(named.path) }] : (bySpace.get(spaceOf(kind, id)) ?? TOP);
    },
    spaceOf,
    spaceAt: (path) => spaceByPath.get(path),
    view,
    elsewhere:
      beside.length === 0
        ? NOTHING_ELSEWHERE
        : { bodies: [...componentOfBody.keys()].flatMap((id) => placesBeside("body", id)), steps: doc.timeline.flatMap((f) => (f.type === "sketch" ? placesBeside("step", f.id) : [])) },
  };
}

/** The bodies whose own eye, or that of a component around them in their space, is off: hidden at every place. The eyes of the places themselves are in ScenePlaces. */
export function hiddenBodiesInSpace(doc: Pick<HalfCubeDocument, "components" | "occurrences" | "timeline">): string[] {
  const hidden = hiddenInSpace(doc);
  return doc.components.flatMap((c) => c.bodies.filter((b) => !b.visible || hidden.has(c.id)).map((b) => b.id));
}

/** The steps in components that are hidden in their own space: not drawn at any place. The eyes of the places are in ScenePlaces. */
export function hiddenStepsInSpace(doc: Doc): Set<string> {
  const hidden = hiddenInSpace(doc);
  return new Set(hidden.size === 0 ? [] : doc.timeline.filter((f) => hidden.has(f.component)).map((f) => f.id));
}

/** Where the part an occurrence shows lies in the document, by path, when nothing is placed there: the identity. */
export const placementAt = (scene: ScenePlaces, path: string): Placement => scene.all.find((p) => p.path === path)?.at ?? IDENTITY_PLACEMENT;

/** What of a selection lies in the space a component lies in: what a step in that component may start from. */
export function withinSpaceOf(doc: Doc, component: string, refs: readonly EntityRef[]): readonly EntityRef[] {
  if (occurrencesOf(doc).length === 0) return refs;
  // The view works in the space of the component then, so the origin that is chosen is the one of that space.
  const places = scenePlaces(doc, { view: pathsOf(doc, component)[0]! });
  const room = places.spaceOf("component", component);
  return refs.filter((ref) => liesInRoom(ref, room, places));
}
