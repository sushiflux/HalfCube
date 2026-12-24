// The 3D view in the language of the document: the same view (view-group.ts), but everything in it is named by the ids of the document, for the steps, the
// analyses and whatever else works with the document. This is where one becomes the other:
//
//   - what is given to the view (marks, areas, construction geometry, see-through values) goes to every place the thing is shown at (placed-content.ts);
//   - what comes out of it (a pick, the hover, the selection) is named without its place, and a point on it is given in the coordinates of its space.
//
// While a step is made, only what lies in the same space as the step may be taken (setRoom): the view then hovers and picks nothing else, and this file lets
// nothing else through either. That rule stands here and nowhere else; no dialog has to know it.
//
// Which methods have to be translated is not a matter of care: the compiler makes the list (Translated) from the types, and every one of them has to be here.
import { applyPlacement, composePlacements, IDENTITY_PLACEMENT, invertPlacement, relativePlacement, type Placement } from "../assembly/placement.ts";
import type { HitEntry } from "./select-model.ts";
import type { ViewState } from "./camera.ts";
import type { Vec3 } from "./math.ts";
import { samePlace } from "./placed-frame.ts";
import { documentIdOf, documentRefOf, isOriginId, pathOfRef, sceneRefOf, type SceneId, type SceneRef } from "./scene-id.ts";
import { everywhere, placedAnalysis, placedDirection, placedPoint, placedBodies, placedByBody, placedConstruction, placedPale, placedPreview, placedProfiles, placedSketches, placedThreads, type SceneKind, type ScenePlaces } from "./placed-content.ts";
import { poseIn, startDirectionIn, viewIn } from "./view-frame.ts";
import { refKey, type CameraPose, type EntityRef, type PickResult, type Viewport, type ViewportEvents } from "./types.ts";
import type { ViewGroup } from "./view-group.ts";

/** The members of a view whose types name things: those differ between the scene and the document. (The compiler cannot look into the events of `on`.) */
type Translated = { [K in keyof Viewport]: Viewport<SceneId>[K] extends Viewport[K] ? never : K }[keyof Viewport] | "on";

export interface DocumentViewOwn {
  /** The view this one speaks for, for what has to know the places. */
  readonly scene: ViewGroup;
  /** Where things are shown now; what was given to the view before goes to the new places. */
  setPlaces(places: ScenePlaces): void;
  getPlaces(): ScenePlaces;
  /** A step is being made in the space of this component (null: none): nothing of another space can be hovered or picked. */
  setRoom(space: string | null): void;
  getRoom(): string | null;
  /**
   * The names of things in the view: at every place they are shown at. While the view tells of a click on one of them, only the place that was clicked, so
   * what answers a click by selecting the thing selects the one that was clicked.
   */
  sceneRefs(refs: readonly EntityRef[]): SceneRef[];
  /** The way to the place of a thing the view is telling of a click on, or that pick() found last. An origin plane or axis is at the place the view works in. */
  placeOf(ref: EntityRef): string;
  /**
   * What lies under a point whatever space it lies in, for what does not refer to it (a copy of its shape). `foreign`: it lies at another place than the one the
   * view works in. `shown` is its name in the view (scene.setHover).
   */
  pickAnywhere(clientX: number, clientY: number): { ref: EntityRef; path: string; shown: SceneRef; foreign: boolean } | null;
  /**
   * The same view in the coordinates of the document, for what computes with several parts: the camera, points on the screen, and the handle of the section. The
   * view itself works in the coordinates of the part that is worked on (ScenePlaces.view).
   */
  readonly inDocument: Viewport;
  /** Draws the bodies at these places (placements in the document) for the moment, by path (null: where they belong); see Viewport.setLivePlacements. What lies in a named place follows it. */
  showMoved(places: ReadonlyMap<string, Placement> | null): void;
  /** Asked for every click before it is passed on, with the thing as the document names it (ViewGroup.setPickGuard). */
  setPickGuard(guard: ((pick: PickResult) => boolean) | null): void;
}

export type DocumentView = Viewport & Pick<ViewGroup, "activeLocked" | "activateAt"> & DocumentViewOwn;

const kindOf = (ref: EntityRef): { kind: SceneKind; id: string } | null => {
  switch (ref.kind) {
    case "plane":
      return null;
    case "face":
    case "body":
    case "edge":
    case "vertex":
      return { kind: "body", id: ref.bodyId };
    case "component":
      return { kind: "component", id: ref.componentId };
    case "construction":
      return { kind: "step", id: ref.stepId };
    case "sketch":
    case "sketchPoint":
    case "profile":
      return { kind: "step", id: ref.sketchId };
  }
};

/** The rule of the spaces: a step takes only what lies in the space it is made in. An origin plane belongs to the space the view works in. */
export function liesInRoom(ref: EntityRef, room: string, places: ScenePlaces): boolean {
  const thing = kindOf(ref);
  return places.spaceOf(thing?.kind ?? "step", thing?.id ?? "origin") === room;
}

/** A point of the view in the coordinates of the space that lies at a path. */
export function pointInSpace(places: ScenePlaces, path: string, point: Vec3): Vec3 {
  const at = places.all.find((p) => p.path === path)?.at;
  return at ? applyPlacement(invertPlacement(at), point) : point;
}

const unique = (refs: readonly EntityRef[]): EntityRef[] => [...new Map(refs.map((r) => [refKey(r), r])).values()];

export function createDocumentView(scene: ViewGroup, initial: ScenePlaces): DocumentView {
  let places = initial;
  /** Where things are drawn right now: the places, with those that are being moved where they are at the moment. */
  let lying = initial;
  /** The steps whose sketches and construction geometry the view has, by the name they were given under. */
  const steps = new Map<string, readonly string[]>();
  let room: string | null = null;
  /** The thing the view is telling about at this moment, with its place. */
  let touched: { key: string; ref: SceneRef } | null = null;
  /** The thing the last pick() found: hovering it means this place of it. */
  let found: { key: string; ref: SceneRef } | null = null;
  /** What was given to the view in the ids of the document, to give it again when the places change. */
  const given = new Map<string, () => void>();

  const taken = (ref: EntityRef): boolean => room === null || places.plain || liesInRoom(ref, room, places);
  const refsAt = (ref: EntityRef): SceneRef[] => {
    const thing = kindOf(ref);
    if (places.plain || thing === null || ofOrigin(ref)) return [sceneRefOf(ref, "")];
    const shown = places.placesOf(thing.kind, thing.id);
    const seen = shown.filter((p) => !p.hidden);
    return (seen.length > 0 ? seen : shown).map((p) => sceneRefOf(ref, p.path));
  };
  const sceneRefs = (refs: readonly EntityRef[]): SceneRef[] => refs.flatMap((r) => (touched !== null && touched.key === refKey(r) ? [touched.ref] : refsAt(r)));
  const documentRefs = (refs: readonly SceneRef[]): EntityRef[] => (places.plain ? refs.map(documentRefOf) : unique(refs.map(documentRefOf)));

  const ofOrigin = (ref: EntityRef): boolean => ref.kind === "plane" || (ref.kind === "construction" && isOriginId(ref.stepId));
  /** The way to the place of a thing: the origin is the one of the space the view works in. */
  const placeOf = (ref: SceneRef): string => (ofOrigin(documentRefOf(ref)) ? places.view.path : pathOfRef(ref));
  const pointOf = (pick: PickResult<SceneId>): Vec3 => (places.plain || ofOrigin(documentRefOf(pick.ref)) ? pick.point : pointInSpace(lying, pathOfRef(pick.ref), pick.point));
  const pointIn = (p: Vec3): Vec3 => placedPoint(places.view.inverse, p);

  function documentPick<P extends PickResult<SceneId>>(pick: P | null): (Omit<P, "ref"> & { ref: EntityRef }) | null {
    if (pick === null) return null;
    const ref = documentRefOf(pick.ref);
    if (!taken(ref)) return null;
    return { ...pick, ref, point: pointOf(pick) };
  }
  const documentHit = (entry: HitEntry<SceneId>): HitEntry[] => {
    const hit = documentPick(entry);
    return hit === null ? [] : [hit];
  };
  const during = (pick: PickResult<SceneId> | null, tell: () => void): void => {
    const before = touched;
    touched = pick && { key: refKey(documentRefOf(pick.ref)), ref: pick.ref };
    try {
      tell();
    } finally {
      touched = before;
    }
  };

  const give = (name: string, action: () => void): void => {
    given.set(name, action);
    action();
  };
  /** The same for what belongs to steps: it has no placement of its own in the view, so it is given again while its place is being moved. */
  const giveSteps = (name: string, ids: readonly string[], action: () => void): void => {
    steps.set(name, ids);
    give(name, action);
  };
  const lieAt = (next: ScenePlaces): void => {
    const before = new Map(lying.all.map((p) => [p.path, p.at]));
    const moved = new Set(next.all.filter((p) => !samePlace(p.at ?? null, before.get(p.path) ?? null)).map((p) => p.path));
    lying = next;
    if (moved.size === 0) return;
    for (const [name, ids] of steps) if (ids.some((id) => next.placesOf("step", id).some((p) => !p.hidden && moved.has(p.path)))) given.get(name)?.();
  };
  const on: Viewport["on"] = (event, listener) => {
    if (event === "hover") {
      const tell = listener as ViewportEvents["hover"];
      return scene.on("hover", (pick) => tell(documentPick(pick)));
    }
    if (event === "pick") {
      const tell = listener as ViewportEvents["pick"];
      return scene.on("pick", (pick, modifiers) => during(pick, () => tell(documentPick(pick), modifiers)));
    }
    if (event === "contextMenu") {
      const tell = listener as ViewportEvents["contextMenu"];
      return scene.on("contextMenu", (pick, at) => during(pick, () => tell(documentPick(pick), at)));
    }
    if (event === "hits") {
      const tell = listener as ViewportEvents["hits"];
      return scene.on("hits", (info) => {
        const entry = info && documentPick(info.entry);
        tell(info && entry ? { ...info, entry } : null);
      });
    }
    // The other events name nothing.
    return scene.on(event as "view", listener as ViewportEvents["view"]);
  };

  const opacities = new Map<string, number>();
  const giveScope = (): void => {
    const own = room;
    // The part at its other places is pale like any other part: what is taken is taken at the place the view works at, when that is a place of the room.
    const here = places.view.path;
    const roomIsHere = here !== "" && places.spaceAt(here) === own;
    const shownHere = (ref: SceneRef): boolean => !roomIsHere || placeOf(ref) === here;
    scene.setPickScope(own === null || places.plain ? null : (ref) => liesInRoom(documentRefOf(ref), own, places) && shownHere(ref));
  };
  // The selection of the view belongs to whoever set it last; given again only as long as it is still the one that was set here.
  let marked: { refs: readonly EntityRef[]; key: string } | null = null;
  const keyOf = (refs: readonly SceneRef[]): string => refs.map(refKey).join("|");
  const first = (kind: SceneKind, id: string): SceneId => everywhere(places, kind, id)[0]!;

  const own: Pick<Viewport, Translated> & Omit<DocumentViewOwn, "scene" | "inDocument"> = {
    on,
    setBodies: (bodies) =>
      give("bodies", () => {
        scene.setBodies(placedBodies(bodies, places));
      }),
    setLivePlacements: (placements) => scene.setLivePlacements(placements && placedByBody(placements, places)),
    setLiveFades: (fades) => scene.setLiveFades(fades && placedByBody(fades, places)),
    setSketches: (sketches) =>
      giveSteps(
        "sketches",
        sketches.map((s) => s.id),
        () => scene.setSketches(placedSketches(sketches, lying)),
      ),
    setPreview: (preview) => give("preview", () => scene.setPreview(placedPreview(preview, places))),
    setPreviewOutline: (ids) => give("outline", () => scene.setPreviewOutline(ids.flatMap((id) => everywhere(places, "body", id)))),
    setHoverExpander: (expand) =>
      scene.setHoverExpander(
        expand &&
          ((ref) => {
            const path = pathOfRef(ref);
            return expand(documentRefOf(ref)).map((r) => sceneRefOf(r, path));
          }),
      ),
    setProfiles: (profiles, options) =>
      giveSteps(
        "profiles",
        (profiles ?? []).map((p) => p.sketchId),
        () => scene.setProfiles(placedProfiles(profiles, lying), options),
      ),
    setAnalysis: (content) => give("analysis", () => scene.setAnalysis(placedAnalysis(content, places))),
    setBodyOpacity: (bodyId, opacity) => {
      opacities.set(bodyId, opacity);
      for (const id of everywhere(places, "body", bodyId)) scene.setBodyOpacity(id, opacity);
    },
    getBodyOpacity: (bodyId) => scene.getBodyOpacity(first("body", bodyId)),
    setPale: (pale) => give("pale", () => scene.setPale(placedPale(pale, places))),
    setBodyLooks: (looks) => give("looks", () => scene.setBodyLooks(placedByBody(looks, places))),
    getBodyLook: (bodyId) => scene.getBodyLook(first("body", bodyId)),
    setConstructionPickables: (items) =>
      giveSteps(
        "construction",
        (items ?? []).map((i) => i.stepId),
        () => scene.setConstructionPickables(placedConstruction(items, lying)),
      ),
    setCosmeticThreads: (items) => give("threads", () => scene.setCosmeticThreads(placedThreads(items, places))),
    setPickScope: (takes) => scene.setPickScope(takes && ((ref) => takes(documentRefOf(ref)))),
    offerPick: (ref) => taken(ref) && scene.offerPick(refsAt(ref)[0]!),
    hitStack: (x, y) => scene.hitStack(x, y).flatMap(documentHit),
    selectRegion: (region, options) => documentRefs(scene.selectRegion(region, options)).filter(taken),
    zoomToTarget: (target, animate) => {
      const targets = (Array.isArray(target) ? target : [target]) as readonly EntityRef[];
      return scene.zoomToTarget(targets.flatMap(refsAt) as never, animate);
    },
    pick: (x, y, withProfiles) => {
      const hit = scene.pick(x, y, withProfiles);
      found = hit && { key: refKey(documentRefOf(hit.ref)), ref: hit.ref };
      return documentPick(hit);
    },
    surfaceAt: (x, y) => {
      const hit = scene.surfaceAt(x, y);
      return hit && { ...hit, bodyId: documentIdOf(hit.bodyId).id };
    },
    setSelection: (refs) => {
      const at = sceneRefs(refs);
      marked = { refs, key: keyOf(at) };
      scene.setSelection(at);
    },
    getSelection: () => documentRefs(scene.getSelection()),
    setHover: (ref) => {
      if (ref === null) return scene.setHover(null);
      const key = refKey(ref);
      scene.setHover(found?.key === key ? found.ref : (sceneRefs([ref])[0] ?? null));
    },
    getHover: () => {
      const ref = scene.getHover();
      return ref && documentRefOf(ref);
    },
    getPlaces: () => places,
    setPlaces: (next) => {
      if (next === places || (next.plain && places.plain)) return;
      const before = places.view;
      places = next;
      lying = next;
      found = null;
      // The view goes on in other coordinates: the camera first, so whoever hears of it finds the places as they are now.
      if (!samePlace(before.at ?? null, next.view.at ?? null)) {
        const from = before.at ?? IDENTITY_PLACEMENT, to = next.view.at ?? IDENTITY_PLACEMENT;
        scene.changeFrame(relativePlacement(to, from), next.view.inverse?.turn ?? IDENTITY_PLACEMENT.turn);
      }
      // The marks may stand on bodies that come with the new places, so they are last.
      const mark = marked !== null && marked.key === keyOf(scene.getSelection()) ? marked.refs : null;
      for (const action of given.values()) action();
      for (const [id, opacity] of opacities) for (const at of everywhere(places, "body", id)) scene.setBodyOpacity(at, opacity);
      giveScope();
      if (mark !== null) own.setSelection(mark);
    },
    getRoom: () => room,
    setRoom: (space) => {
      if (space === room) return;
      room = space;
      giveScope();
    },
    sceneRefs,
    showMoved: (asked) => {
      const { at } = places.view;
      const moved = asked && at ? new Map([...asked].map(([path, to]) => [path, relativePlacement(at, to)])) : asked;
      scene.setLivePlacements(moved && movedBodies(scene.bodyIds(), places, moved));
      lieAt(moved ? movedPlaces(places, moved) : places);
    },
    placeOf: (ref) => {
      const at = [touched, found].find((known) => known?.key === refKey(ref));
      return at ? placeOf(at.ref) : ofOrigin(ref) ? places.view.path : "";
    },
    pickAny: (x, y) => {
      const hit = scene.pickAny(x, y);
      return hit && { ...hit, ref: documentRefOf(hit.ref), point: pointOf(hit) };
    },
    pickAnywhere: (x, y) => {
      const hit = scene.pickAny(x, y);
      return hit && { ref: documentRefOf(hit.ref), path: placeOf(hit.ref), shown: hit.ref, foreign: !places.plain && (placeOf(hit.ref) !== places.view.path || !taken(documentRefOf(hit.ref))) };
    },
    setPickGuard: (guard) =>
      scene.setPickGuard(
        guard &&
          ((pick) => {
            const named = documentPick(pick);
            return named === null || guard(named);
          }),
      ),
  };

  // Everything else says nothing about things, so the view itself answers it.
  const over = <T extends object>(base: T, own: object, more: (name: string | symbol) => unknown): T =>
    new Proxy(base, {
      get: (target, name) => {
        const given = more(name);
        if (given !== undefined) return given;
        if (Object.hasOwn(own, name)) return own[name as keyof typeof own];
        const value = Reflect.get(target, name, target) as unknown;
        return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      },
    });
  const view: DocumentView = over(scene as unknown as DocumentView, own, (name) => (name === "scene" ? scene : name === "inDocument" ? document : undefined));

  // ---- the same in the coordinates of the document
  const outward = (): Placement => places.view.at ?? IDENTITY_PLACEMENT;
  const inward = (): Placement => places.view.inverse ?? IDENTITY_PLACEMENT;
  const inDocument: Pick<Viewport, "worldToClient" | "getView" | "getTargetView" | "setView" | "getCameraPose" | "setCameraPose" | "setStartDirection" | "setSectionHandle"> = {
    worldToClient: (p) => scene.worldToClient(pointIn(p)),
    getView: () => viewIn(outward(), scene.getView()),
    getTargetView: () => viewIn(outward(), scene.getTargetView()),
    setView: (to, animate) => scene.setView(viewIn(inward(), to), animate),
    getCameraPose: () => poseIn(outward(), scene.getCameraPose()),
    setCameraPose: (pose, animate) => scene.setCameraPose(poseIn(inward(), pose), animate),
    setStartDirection: (start) => scene.setStartDirection(start && startDirectionIn(inward(), start)),
    setSectionHandle: (handle) =>
      give("sectionHandle", () => scene.setSectionHandle(handle && { ...handle, point: pointIn(handle.point), normal: placedDirection(places.view.inverse, handle.normal) })),
  };
  const document: Viewport = over<Viewport>(view, inDocument, () => undefined);
  return view;
}

/** A camera of the view, which works in the coordinates of the part that is worked on, in those of the document: what is kept while the part may change. */
export const viewInDocument = (viewport: Viewport, view: ViewState): ViewState => {
  const at = (viewport as Partial<DocumentView>).getPlaces?.().view.at;
  return at ? viewIn(at, view) : view;
};
/** The other way round. */
export const viewFromDocument = (viewport: Viewport, view: ViewState): ViewState => {
  const inverse = (viewport as Partial<DocumentView>).getPlaces?.().view.inverse;
  return inverse ? viewIn(inverse, view) : view;
};

/** A pose of one pane, which works in the coordinates of the view, in those of the document. */
export const poseInDocument = (viewport: Viewport | null, pose: CameraPose): CameraPose => {
  const at = (viewport as Partial<DocumentView> | null)?.getPlaces?.().view.at;
  return at ? poseIn(at, pose) : pose;
};

/** The view in the coordinates of the document; a view that knows no places is in them already. */
export const inDocument = (viewport: Viewport): Viewport => (viewport as Partial<DocumentView>).inDocument ?? viewport;

/** Where a place ends up when one it lies in goes from `before` to `to`. */
const carried = (to: Placement, before: Placement = IDENTITY_PLACEMENT, at: Placement = IDENTITY_PLACEMENT): Placement => composePlacements(to, relativePlacement(before, at));

/** Where a path leads while some places are moved; null when nothing on the way to it moves. */
function placementsDuring(places: ScenePlaces, moved: ReadonlyMap<string, Placement>): (path: string) => Placement | null {
  const before = new Map(places.all.map((p) => [p.path, p.at]));
  const now = new Map<string, Placement | null>();
  return (path) => {
    const known = now.get(path);
    if (known !== undefined) return known;
    // The longest moved place on the way decides: a place moved inside another moved one is given where it ends up.
    let over = path;
    while (over !== "" && !moved.has(over)) over = over.includes("/") ? over.slice(0, over.lastIndexOf("/")) : "";
    const to = over === "" ? null : moved.get(over)!;
    const answer = to === null ? null : over === path ? to : carried(to, before.get(over), before.get(path));
    now.set(path, answer);
    return answer;
  };
}

/** Where every body lies while some places are moved: one in a moved place, or in a place that lies in one, moves with it. Bodies that stay are not named. */
export function movedBodies(bodies: readonly SceneId[], places: ScenePlaces, moved: ReadonlyMap<string, Placement>): Map<SceneId, Placement> {
  const placementOf = placementsDuring(places, moved);
  const out = new Map<SceneId, Placement>();
  for (const id of bodies) {
    const at = placementOf(documentIdOf(id).path);
    if (at) out.set(id, at);
  }
  return out;
}

/** The places while some of them are moved. */
export function movedPlaces(places: ScenePlaces, moved: ReadonlyMap<string, Placement>): ScenePlaces {
  if (places.plain) return places;
  const placementOf = placementsDuring(places, moved);
  const now = new Map(
    places.all.map((p) => {
      const at = placementOf(p.path);
      return [p.path, at ? { ...p, at } : p] as const;
    }),
  );
  return { ...places, all: [...now.values()], placesOf: (kind, id) => places.placesOf(kind, id).map((p) => now.get(p.path) ?? p) };
}
