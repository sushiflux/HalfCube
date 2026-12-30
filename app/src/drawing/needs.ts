// What one sheet needs from the engine, as keys and requests: the lines of its views, its sections, the places its dimensions, cutting lines and circles hang on, the facts
// of a single body, which bodies are the same part, and where the bodies that have a number can be seen. The key of an answer names the state of the shown bodies it
// belongs to, so an answer is never taken for another state. Pure functions.
import { anchorsOfDimension, anchorsOfHoleTable, anchorsOfView, isPlainView, targetOfSheet, type PlainViewKind } from "../document/drawings.ts";
import type { Drawing, DrawingAnchor, DrawingBodyRef, DrawingExplode, DrawingSheet, DrawingSketchRef, DrawingTarget, DrawingView, Feature, HalfCubeDocument, SketchData } from "../document/types.ts";
import type { DrawingAnchorRequest, DrawingAnchorResult, DrawingViewRequest } from "../engine/generated/protocol.ts";
import type { ModelView } from "../model/editors.ts";
import { auxiliaryRequest, followFacing } from "./auxiliary.ts";
import { bentSection, type BentSection } from "./bend.ts";
import { brokenOutRequest, placedBrokenOuts } from "./broken-out.ts";
import { basisForSketch, facingViewOf, followRefs, sketchAnchors, solveKey, type FollowedSketch } from "./by-hand/sketch-refs.ts";
import type { Exploded } from "./exploded.ts";
import { listRows, partBodies, type EqualBody, type PartBody } from "./parts.ts";
import { anchorRequestOf, entryOf } from "./requests.ts";
import { AXES } from "./features.ts";
import { saysHoles } from "./full-hole.ts";
import { followCut, sectionRequest, wholeEntries, type SectionRequest } from "./section.ts";
import { leftOutRefs, shownEntries, singleBody, type ShownEntry } from "./shown.ts";
import { threadPlaces, threadSources, type ThreadPlace, type ThreadSource } from "./threads.ts";
import type { BentJoin, FacingAnswer, SheetAnswers } from "./types.ts";
import { basisOfView, motherOf } from "./view-basis.ts";

/** The bodies of an exploded view where they are drawn. `key`: a short name for these places; `moved`: at least one is drawn away from where it belongs. */
export interface ExplodedParts extends Exploded {
  readonly key: string;
  readonly moved: boolean;
}

/**
 * The lines of one view: from a fixed side, from the direction of an auxiliary view, or of a section, which a view with broken-out places is as well. bent: a section whose
 * line turns off, which takes two requests and keeps one picture made of both answers. `among`: the places of the bodies the view shows among those of the sheet, when it
 * leaves some out: the engine is asked for these alone, so that what is left out hides nothing. Absent: all.
 * `moved`: the bodies of an exploded view, which lie somewhere else than those of the sheet.
 */
export type LineAsk = ({ readonly kind: "plain"; readonly view: PlainViewKind } | { readonly kind: "direction"; readonly request: DrawingViewRequest } | { readonly kind: "section"; readonly request: SectionRequest } | { readonly kind: "bent"; readonly request: BentSection }) & {
  readonly among?: readonly number[];
  readonly moved?: ExplodedParts;
};

/** Where a body can be seen in a view; `among` and `moved` as for its lines. */
export interface SpotAsk {
  readonly view: PlainViewKind;
  readonly entry: number;
  readonly among?: readonly number[];
  readonly moved?: ExplodedParts;
}

/** A face of a body in the coordinates it is built in, whatever its place in the drawing is. */
export interface BuiltFace {
  readonly body: string;
  readonly face: string;
}

/** A sketch on a view, to be solved with its edges where they are now. */
export interface SketchSolve {
  readonly sketch: SketchData;
  /** Its edges and corners where they are now. */
  readonly refs: readonly DrawingSketchRef[];
}

/** The bodies of the parts list and what the engine is asked about them. */
export interface PartsAsk {
  readonly key: string;
  readonly bodies: readonly PartBody[];
  /** The bodies drawing.parts is asked for, each once: meshes are never equal to anything. */
  readonly ids: readonly string[];
}

export interface SheetNeeds {
  /** What the sheet shows now (targetNow). */
  readonly target: DrawingTarget;
  /** Which body of its part the sheet shows is known only when the engine has said which bodies are equal (`parts`). */
  readonly targetOpen: boolean;
  readonly entries: readonly ShownEntry[];
  /** The shown bodies as they are now: ids, mesh keys, places. */
  readonly bodiesKey: string;
  /** By the key of the lines. */
  readonly views: ReadonlyMap<string, LineAsk>;
  /** The key of the lines of each view that has its own, by the id of the view. null: a section that waits for what its cutting line hangs on. */
  readonly lineKeys: ReadonlyMap<string, string | null>;
  /** The views that leave out every body: they have no lines, and the engine is not asked. */
  readonly blank: ReadonlySet<string>;
  /** Of the sections with a bend, by the id of the view. */
  readonly bends: ReadonlyMap<string, BentJoin>;
  /** Those whose line does not turn off where it lies on the part now: they have no lines, and the engine is not asked. */
  readonly flat: ReadonlySet<string>;
  /** How far all bodies reach, along x, y and z: the views that leave out some keep the outline and the place they have with all. Absent: no view needs it. */
  readonly extents?: readonly [string, string, string];
  /** By the key of the answer. */
  readonly anchors: ReadonlyMap<string, DrawingAnchorRequest>;
  /** The body whose facts are wanted, with its mesh key. */
  readonly facts: { readonly body: string; readonly meshKey: string } | null;
  readonly parts: PartsAsk | null;
  /** Where bodies can be seen, by the key of the answer. */
  readonly spots: ReadonlyMap<string, SpotAsk>;
  /** The views of the sheet, each auxiliary one looking where its face looks now. */
  readonly now: readonly DrawingView[];
  /** How those faces were found, by the id of the view; without an entry there is no answer yet. */
  readonly facings: ReadonlyMap<string, FacingAnswer>;
  /** By the id of the view. */
  readonly exploded: ReadonlyMap<string, ExplodedParts>;
  /** The threads of the shown bodies, when a view draws them or the text of a hole names them. Their faces are among `anchors`; `built`: by the key of the answer. */
  readonly threads: readonly ThreadPlace[];
  readonly built: ReadonlyMap<string, BuiltFace>;
  /** What the sketches on views are tied to now, by their ids; none for one that is not drawn. null: the engine has not said yet. */
  readonly sketches: ReadonlyMap<string, FollowedSketch | null>;
  /** Those that have to be solved again, by the key of the answer (solveKey). */
  readonly solves: ReadonlyMap<string, SketchSolve>;
}

/** Which bodies are asked for, and where they lie. */
export const groupKey = ({ among, moved }: Pick<LineAsk, "among" | "moved">): string => `${among ? ` of ${among.join()}` : ""}${moved ? ` at ${moved.key}` : ""}`;
export const lineKey = (bodiesKey: string, ask: LineAsk): string => `${bodiesKey}|${ask.kind === "plain" ? ask.view : `${ask.kind} ${JSON.stringify(ask.request)}`}${groupKey(ask)}`;
export const anchorKey = (bodiesKey: string, request: DrawingAnchorRequest): string => `${bodiesKey}|${JSON.stringify(request)}`;
export const factsKey = (meshKey: string): string => `facts|${meshKey}`;
export const builtKey = (bodiesKey: string, { body, face }: BuiltFace): string => `${bodiesKey}|built ${JSON.stringify([body, face])}`;
export const spotKey = (bodiesKey: string, ask: SpotAsk): string => `${bodiesKey}|spot ${ask.view} ${ask.entry}${groupKey(ask)}`;

export interface NeedsInput {
  readonly doc: HalfCubeDocument;
  readonly drawing: Drawing;
  readonly sheet: DrawingSheet;
  readonly view: ModelView;
  /** A short name for a state that is described at length. */
  readonly nameOf: (description: string) => string;
  /** What is known about an anchor by its key. */
  readonly answerOf: (key: string) => DrawingAnchorResult | undefined;
  /** What is known about equal bodies by the key of PartsAsk. */
  readonly equalOf: (key: string) => ReadonlyMap<string, EqualBody> | undefined;
  /** The bodies of an exploded view. Absent: it shows every part in its place. */
  readonly explode?: (of: { readonly target: DrawingTarget; readonly entries: readonly ShownEntry[]; readonly bodiesKey: string }, explode: DrawingExplode) => ExplodedParts;
}

/** The threads of the model, worked out once for as long as it stays as it is. */
let sourcesOf: { readonly of: readonly [readonly Feature[], ModelView["steps"], ModelView["bodies"]]; readonly sources: readonly ThreadSource[] } | undefined;

function sources(doc: HalfCubeDocument, { steps, bodies }: ModelView): readonly ThreadSource[] {
  const of = [doc.timeline, steps, bodies] as const;
  if (!sourcesOf || of.some((x, i) => x !== sourcesOf!.of[i])) sourcesOf = { of, sources: threadSources(...of) };
  return sourcesOf.sources;
}

/** The threads of the shown bodies, and what has to be asked about them: where their faces lie in the drawing, and of those whose thread ends earlier where it was cut. */
export function threadsShown(doc: HalfCubeDocument, view: ModelView, entries: readonly ShownEntry[]): { places: ThreadPlace[]; shown: Extract<DrawingAnchorRequest, { kind: "face" }>[]; built: BuiltFace[] } {
  const places = threadPlaces(sources(doc, view), entries, view.bodies);
  const drawn = places.filter(({ source }) => !source.modelled);
  return {
    places,
    shown: drawn.map(({ entry, faces }) => ({ kind: "face", entry, face: faces[0]! })),
    built: drawn.flatMap(({ source }) => (!source.whole && source.built ? [source.built] : [])),
  };
}

/** The shown bodies in the state they are in, described for `nameOf`. */
export function describeBodies(entries: readonly ShownEntry[], view: Pick<ModelView, "bodies">): string {
  const keys = new Map(view.bodies.map((b) => [b.id, b.meshKey]));
  return JSON.stringify(entries.map((e) => [e.body, e.path.join("/"), keys.get(e.body) ?? "", e.place ?? null]));
}

/** The first sheet with views that shows all of the drawing: the numbers go there. */
export const mainSheet = (drawing: Drawing): DrawingSheet | undefined => drawing.sheets.find((s) => !s.target && !s.list && s.views.length > 0);

/**
 * What the parts list of a drawing leaves out: what was left out when it was made. A list made before that was stored goes by its main sheet, and so does a drawing without a
 * list, for which it is what a new one will leave out.
 */
export function leftOutOfList(drawing: Drawing): DrawingBodyRef[] {
  if (drawing.leftOut) return [...drawing.leftOut];
  const main = mainSheet(drawing);
  return main ? leftOutRefs(main) : [];
}

/** The bodies the parts list of a drawing is about: all it shows, without those left out of the list. */
export function partsAsk({ doc, drawing, view, nameOf }: Pick<NeedsInput, "doc" | "drawing" | "view" | "nameOf">): PartsAsk {
  const shown = shownEntries(doc, drawing.target, view, leftOutOfList(drawing));
  const bodies = partBodies(doc, shown, new Set(view.bodies.filter((b) => b.kind === "mesh").map((b) => b.id)));
  const ids = bodies.filter((b) => !b.mesh).map((b) => b.id);
  const keys = new Map(view.bodies.map((b) => [b.id, b.meshKey]));
  return { key: `parts|${nameOf(JSON.stringify(["parts", ids.map((id) => [id, keys.get(id) ?? ""])]))}`, bodies, ids };
}

/**
 * What a sheet shows now. The sheet of a part names one of its bodies; when that one is gone it shows the next body its row of the parts list names and still has: nothing is
 * looked for by its shape. "open": the engine has not said yet which bodies the row still has.
 */
export function targetNow({ doc, drawing, sheet, view, equalOf }: Pick<NeedsInput, "doc" | "drawing" | "sheet" | "view" | "equalOf">, ask: PartsAsk | null): DrawingTarget | "open" {
  const target = targetOfSheet(drawing, sheet);
  if (sheet.target?.kind !== "body" || !ask || shownEntries(doc, target, view).length > 0) return target;
  const { body } = sheet.target;
  const part = drawing.parts?.find((p) => p.bodies.includes(body));
  if (!part) return target;
  const equal = ask.ids.length === 0 ? new Map<string, EqualBody>() : equalOf(ask.key);
  if (!equal) return "open";
  const row = listRows({ parts: drawing.parts!, bodies: ask.bodies, equal }).rows.find((r) => r.part === part.id);
  const next = row?.state === "lost" ? undefined : row?.bodies.find((b) => part.bodies.includes(b));
  return next === undefined ? target : { kind: "body", body: next };
}

/**
 * The places of the bodies a view shows among those of its sheet; undefined: all of them. A detail is a piece of another view and leaves out what that one leaves out.
 */
export function shownIn(view: DrawingView, views: readonly DrawingView[], entries: readonly ShownEntry[]): readonly number[] | undefined {
  const mother = view.kind === "detail" ? motherOf(view, views) : undefined;
  const out = new Set([view, ...(mother ? [mother] : [])].flatMap((v) => v.omitted.flatMap((l) => (l.kind === "body" ? (entryOf(l.at, entries) ?? []) : []))));
  return out.size === 0 ? undefined : entries.flatMap((_, i) => (out.has(i) ? [] : [i]));
}

/**
 * The bodies a section of this sheet leaves whole, by their places among the shown ones. Drawing.whole counts its ways from what the drawing shows; on a sheet that shows
 * a component of it they are longer than here by the way to that component, so a body is whole here when it is at any of the places of that component.
 */
export function wholeOnSheet(drawing: Drawing, sheet: DrawingSheet, entries: readonly ShownEntry[]): number[] {
  if (!sheet.target) return wholeEntries(drawing.whole, entries);
  if (!drawing.whole?.length) return [];
  const byBody = new Map<string, DrawingBodyRef[]>();
  for (const ref of drawing.whole) {
    const own = byBody.get(ref.body);
    if (own) own.push(ref);
    else byBody.set(ref.body, [ref]);
  }
  // The ends of the ways that are as long as those of the shown bodies, worked out once for each length: a drawing can name tens of thousands of bodies.
  const ends = new Map<string, ReadonlySet<string>>();
  const endsOf = (body: string, length: number): ReadonlySet<string> => {
    const key = `${length} ${body}`;
    let own = ends.get(key);
    if (!own) ends.set(key, (own = new Set((byBody.get(body) ?? []).flatMap(({ path = [] }) => (path.length >= length ? [JSON.stringify(path.slice(path.length - length))] : [])))));
    return own;
  };
  const refs = entries.filter((e) => endsOf(e.body, e.path.length).has(JSON.stringify(e.path))).map((e): DrawingBodyRef => ({ body: e.body, ...(e.path.length ? { path: [...e.path] } : {}) }));
  return wholeEntries(refs, entries);
}

/** The answers to what a view hangs on: its cutting line, its circle, its broken-out places, the face it looks at, in the order of anchorsOfView. An anchor whose body is not shown is lost. */
export const holdAnswers = (view: DrawingView, entries: readonly ShownEntry[], answerTo: (anchor: DrawingAnchor) => DrawingAnchorResult | undefined): (DrawingAnchorResult | undefined)[] =>
  anchorsOfView(view).map((anchor) => (entries.length === 0 ? { state: "lost" } : answerTo(anchor)));

/** How far all bodies reach, from the answers for x, y and z; undefined while one is missing or when a body is not built. */
export function extentFrom(answers: readonly (DrawingAnchorResult | undefined)[]): NonNullable<SheetAnswers["extent"]> | undefined {
  const [x, y, z] = answers.map((a) => (a?.state === "ok" && a.shape.kind === "range" ? a.shape : undefined));
  return x && y && z ? { low: { x: x.low, y: y.low, z: z.low }, high: { x: x.high, y: y.high, z: z.high } } : undefined;
}

export function needsOf(input: NeedsInput): SheetNeeds {
  const { doc, drawing, sheet, view, nameOf, answerOf } = input;
  const parts = drawing.parts !== undefined || sheet.list ? partsAsk(input) : null;
  const now = targetNow(input, parts);
  const target = now === "open" ? targetOfSheet(drawing, sheet) : now;
  const entries = sheet.list || now === "open" ? [] : shownEntries(doc, target, view, leftOutRefs(sheet));
  const bodiesKey = nameOf(describeBodies(entries, view));
  const views = new Map<string, LineAsk>();
  const lineKeys = new Map<string, string | null>();
  const anchors = new Map<string, DrawingAnchorRequest>();
  const blank = new Set<string>();
  const bends = new Map<string, BentJoin>();
  const flat = new Set<string>();
  const spots = new Map<string, SpotAsk>();
  const facings = new Map<string, FacingAnswer>();
  const exploded = new Map<string, ExplodedParts>();
  const built = new Map<string, BuiltFace>();
  const sketches = new Map<string, FollowedSketch | null>();
  const solves = new Map<string, SketchSolve>();
  const none: SheetNeeds = { target, targetOpen: now === "open", entries, bodiesKey, views, lineKeys, blank, bends, flat, anchors, facts: null, parts, spots, now: sheet.views, facings, exploded, threads: [], built, sketches, solves };
  if (entries.length === 0) return none;

  // A section or a detail that is off the sheet costs nothing, unless a detail on the sheet shows a piece of it.
  const asking = sheet.views.filter((v) => isPlainView(v) || !v.off || sheet.views.some((d) => d.kind === "detail" && !d.off && d.from === v.id));
  const ask = (request: DrawingAnchorRequest | null): void => {
    if (request) anchors.set(anchorKey(bodiesKey, request), request);
  };
  for (const anchor of [...asking.flatMap(anchorsOfView), ...sheet.dimensions.flatMap(anchorsOfDimension), ...(sheet.centres ?? []).flatMap((c) => [c.a, ...(c.b ? [c.b] : []), ...(c.more ?? [])]), ...(sheet.holeTables ?? []).flatMap(anchorsOfHoleTable), ...sketchAnchors(sheet.sketches, sheet.views)]) ask(anchorRequestOf(anchor, entries));
  // A detail draws the threads of its view.
  const threads = sheet.views.some((v) => v.kind !== "pictorial" && v.kind !== "detail" && !v.noThreads) || saysHoles(sheet.dimensions) || sheet.holeTables ? threadsShown(doc, view, entries) : { places: [], shown: [], built: [] };
  threads.shown.forEach(ask);
  for (const face of threads.built) built.set(builtKey(bodiesKey, face), face);
  const answerTo = (anchor: DrawingAnchor): DrawingAnchorResult | undefined => {
    const request = anchorRequestOf(anchor, entries);
    return request ? answerOf(anchorKey(bodiesKey, request)) : { state: "lost" };
  };
  const extentRequests = AXES.map((axis): DrawingAnchorRequest => ({ kind: "extent", axis }));
  const extentKeys = extentRequests.map((request) => anchorKey(bodiesKey, request)) as [string, string, string];
  let extents = false;
  // An auxiliary view goes on looking where its face last did, until there is an answer.
  const looking = sheet.views.map((v) => {
    if (!v.facing || !asking.includes(v)) return v;
    const answer = answerTo(v.facing.face), { facing, state } = followFacing(v.facing, answer);
    if (state !== "pending") facings.set(v.id, { state, ...(answer?.state === "ok" ? { shape: answer.shape } : {}) });
    return facing.last === v.facing.last ? v : { ...v, facing };
  });
  for (const x of sheet.sketches ?? []) {
    const on = basisForSketch(x, looking), refs = x.refs ?? [];
    if (!on) continue;
    const answers = refs.map((r) => answerTo(r.anchor)), facing = facingViewOf(on.view, looking);
    // Where an auxiliary view looks says where everything lies in it.
    const open = answers.includes(undefined) || (facing !== undefined && !facings.has(facing.id));
    const followed = open ? null : followRefs(refs, on.basis, answers as DrawingAnchorResult[]);
    sketches.set(x.id, followed);
    // Edges in their old places do not say that the sketch holds: it may have been edited while one was gone, or stand in a damaged file.
    if (followed?.state === "same" || followed?.state === "moved") solves.set(solveKey(x.sketch, followed.refs), { sketch: x.sketch, refs: followed.refs });
  }
  const whole = wholeOnSheet(drawing, sheet, entries);
  /** What a view that is no detail asks for; null: it waits for what its cutting line, its broken-out places or its direction hang on. */
  const askOf = (v: DrawingView): LineAsk | null | undefined => {
    if (isPlainView(v)) {
      if (v.explode && input.explode) {
        const parts = exploded.get(v.id) ?? input.explode({ target, entries, bodiesKey }, v.explode);
        exploded.set(v.id, parts);
        return { kind: "plain", view: v.kind, ...(parts.moved ? { moved: parts } : {}) };
      }
      if (!v.brokenOut) return { kind: "plain", view: v.kind };
      extents = true;
      const reach = extentKeys.map(answerOf);
      if (reach.includes(undefined)) return null;
      const places = placedBrokenOuts(v.brokenOut, v.kind, holdAnswers(v, entries, answerTo), extentFrom(reach));
      if (places.some((p) => p.outline === "pending" || p.depth === "pending")) return null;
      const open = places.filter((p) => !p.issue).map((p) => p.brokenOut);
      return open.length ? { kind: "section", request: brokenOutRequest(v.kind, open, whole) } : { kind: "plain", view: v.kind };
    }
    if (v.facing) {
      const basis = basisOfView(v, looking);
      return !basis ? undefined : facings.has(v.id) ? { kind: "direction", request: auxiliaryRequest(basis) } : null;
    }
    if (v.kind !== "section" || !v.cut) return undefined;
    const mother = motherOf(v, looking), basis = mother && basisOfView(mother, looking);
    if (!mother || !isPlainView(mother) || !basis || !basisOfView(v, looking)) return undefined;
    const { cut, states } = followCut(v.cut, basis, holdAnswers(v, entries, answerTo));
    if (states.includes("pending")) return null;
    if (!cut.bend) return { kind: "section", request: sectionRequest(mother.kind, cut, whole) };
    const bent = bentSection(mother.kind, cut, whole);
    if (bent) bends.set(v.id, bent.join);
    else flat.add(v.id);
    return bent ? { kind: "bent", request: bent } : undefined;
  };
  for (const v of asking.map((a) => looking[sheet.views.indexOf(a)]!)) {
    const among = shownIn(v, sheet.views, entries);
    let of = v;
    if (v.kind === "detail") {
      // A detail takes the lines of its view, unless it leaves out more than that one.
      const mother = motherOf(v, looking);
      if (!mother || !among || among.length === (shownIn(mother, sheet.views, entries) ?? entries).length) continue;
      of = mother;
    }
    const wanted = askOf(of);
    if (wanted === undefined) continue;
    if (among && isPlainView(v) && v.kind !== "pictorial") extents = true;
    if (among?.length === 0) {
      blank.add(v.id);
      continue;
    }
    if (wanted === null) {
      lineKeys.set(v.id, null);
      continue;
    }
    const own: LineAsk = among ? { ...wanted, among } : wanted;
    const key = lineKey(bodiesKey, own);
    lineKeys.set(v.id, key);
    views.set(key, own);
  }
  if (extents) extentRequests.forEach(ask);

  const kinds = new Map(sheet.views.map((v) => [v.id, v]));
  for (const b of sheet.balloons ?? []) {
    const on = kinds.get(b.view);
    const entry = entryOf(b.at, entries);
    // A line whose end the user moved needs no visible place.
    if (b.tip || entry === undefined || !on || on.off || !isPlainView(on)) continue;
    const among = shownIn(on, sheet.views, entries);
    if (among && !among.includes(entry)) continue;
    const parts = exploded.get(on.id);
    const spot: SpotAsk = { view: on.kind, entry, ...(among ? { among } : {}), ...(parts?.moved ? { moved: parts } : {}) };
    spots.set(spotKey(bodiesKey, spot), spot);
  }

  const single = singleBody(entries);
  const body = single && view.bodies.find((b) => b.id === single.body);
  return { ...none, now: looking, threads: threads.places, ...(extents ? { extents: extentKeys } : {}), facts: body && body.kind !== "mesh" ? { body: body.id, meshKey: body.meshKey } : null };
}
