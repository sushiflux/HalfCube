// Giving bodies, components or single faces a surface with pictures, and changing how it lies on them: pure edits of the document. The live preview of a slider and
// the stored step come from the same function (withSurface), so what is seen while dragging is what is stored.
//
// A surface is an appearance of the document. Changing it for a part must not change another part: an appearance that something else uses too is not touched, the
// target gets one of its own. The light a part gives off (glow) is part of its appearance and is changed the same way. What nobody uses any more after the change goes with it in the same step, when nothing is lost by it: a shipped surface can be chosen
// again, and of an own picture another appearance is still there. So trying out ten surfaces does not leave ten sets of pictures in the project file.
import { allBodies, resolveTransparencyTargets } from "../document/body-transparency.ts";
import { withCurrentFormat } from "../document/create.ts";
import { groupLookup } from "../document/lights.ts";
import { linkedParts } from "../document/links.ts";
import { lockedPart, type LinkedRefusal } from "../document/link-lock.ts";
import { appearancesOf, findAppearance, findMaterial, MAX_MATERIAL_ENTRIES, withBodyAppearance, withFaceAppearances, withoutAppearance, deleteMaterial, type AppearanceInput, type DeleteResult } from "../document/materials.ts";
import type { DocumentStore } from "../document/store.ts";
import { MAX_TEXTURE_TILE_MM, MIN_TEXTURE_TILE_MM, sameSurface, storedSurface, surfaceFault, surfaceLimit, surfacePicturesOf } from "../document/surface.ts";
import type { Appearance, HalfCubeDocument, SurfaceGlow, SurfaceTexture } from "../document/types.ts";
import type { LimitDetail } from "../engine/generated/protocol.ts";
import type { Language } from "../i18n/registry.ts";
import { lookOf } from "./appearance.ts";
import type { AppearanceTarget } from "./assign-appearance.ts";
import { GLOW_DEFAULT_STRENGTH, isPlainGlow, KELVIN_DEFAULT, kelvinColor, kelvinOfColor, plainGlowAppearance } from "./glow.ts";
import { ownAppearancesOf } from "./own-look.ts";

/** How the pictures of a surface lie on a part: the values a user sets. */
export interface SurfaceSettings {
  /** Width of one repeat in mm; the height follows from the shape of the picture. */
  size: number;
  /** Degrees, counter-clockwise seen from outside. */
  rotation: number;
  /** 0 to 1: how much of the colour, the roughness and the height shows. At 0 the average colour is left. */
  strength: number;
  /** No edge shows where the picture repeats. */
  seamless: boolean;
}

/**
 * The light of a part switched off, or on: with a colour and a strength, else with what it had (on a part without light: the usual ones). `onlyGlowing`: only what
 * gives off light already is changed, and what is switched off stays so. `off`: the light is switched off or on again and keeps its colour and strength; only what
 * has a light is changed.
 */
export type GlowChange = { on: false } | { off: boolean } | { on: true; color?: string; strength?: number; onlyGlowing?: boolean };

export type SurfaceChange =
  /** A surface that is not in the document yet; one that is there already with the same values is used again. */
  | { kind: "surface"; surface: AppearanceInput; settings?: Partial<SurfaceSettings> }
  /** An appearance of the document. */
  | { kind: "appearance"; id: string; settings?: Partial<SurfaceSettings> }
  /** The surfaces with pictures the target has now, otherwise laid. */
  | { kind: "settings"; settings: Partial<SurfaceSettings> }
  /** The target is drawn as without an appearance of its own. */
  | { kind: "none" }
  /** Whether and how the target gives off light. `language`: of the name an appearance gets that is made for it. */
  | { kind: "glow"; glow: GlowChange; language?: Language };

export type SurfaceRefusal =
  | { ok: false; reason: "unknown_target"; kind: "body" | "component"; id: string }
  | { ok: false; reason: "unknown_appearance"; id: string }
  /** Nothing the target is drawn with has pictures. */
  | { ok: false; reason: "no_pictures" }
  /** A value is outside its range. `path`: which, below the appearance. */
  | { ok: false; reason: "invalid"; path: string; text: string }
  | { ok: false; reason: "too_many"; max: number }
  | { ok: false; reason: "limit"; limit: LimitDetail }
  | { ok: false; reason: "linked"; refusal: LinkedRefusal };

export type SurfaceEdit =
  | { ok: true; /** The same object when nothing changes. */ doc: HalfCubeDocument; bodies: string[]; /** The appearances the target has now, each once. */ appearances: string[] }
  | SurfaceRefusal;

/** How the pictures lie now. */
export const settingsOf = (t: SurfaceTexture): SurfaceSettings => ({ size: t.tileWidth, rotation: t.rotation, strength: t.strength ?? 1, seamless: t.seamless ?? false });

/** The sizes the pictures can have: width and height of a tile both have to stay in their limits. */
export function sizeRange(t: Pick<SurfaceTexture, "tileWidth" | "tileHeight">): { min: number; max: number } {
  const ratio = t.tileHeight / t.tileWidth;
  return { min: MIN_TEXTURE_TILE_MM * Math.max(1, 1 / ratio), max: MAX_TEXTURE_TILE_MM * Math.min(1, 1 / ratio) };
}

export function withSettings(t: SurfaceTexture, { size, rotation, strength, seamless }: Partial<SurfaceSettings>): SurfaceTexture {
  const next: SurfaceTexture = { ...t };
  if (size !== undefined && size !== t.tileWidth) {
    next.tileWidth = size;
    next.tileHeight = (size * t.tileHeight) / t.tileWidth;
  }
  if (rotation !== undefined) next.rotation = rotation;
  if (strength !== undefined) next.strength = strength;
  if (seamless !== undefined) next.seamless = seamless;
  return storedSurface({ texture: next }).texture!;
}

/** What is drawn with one appearance: a body as a whole, or a face of one. */
interface Place {
  body: string;
  face?: string;
}
const keyOf = ({ body, face }: Place): string => (face === undefined ? body : `${body} ${face}`);

/** Everything that names an appearance itself. */
function* usersOf(doc: HalfCubeDocument): Generator<{ appearance: string; key: string }> {
  for (const b of allBodies(doc)) {
    if (b.appearance !== undefined) yield { appearance: b.appearance, key: keyOf({ body: b.id }) };
    for (const f of b.faceAppearances ?? []) yield { appearance: f.appearance, key: keyOf({ body: b.id, face: f.face }) };
  }
  for (const m of doc.materials ?? []) if (m.appearance !== undefined) yield { appearance: m.appearance, key: m.id };
}

/** The appearance a place is drawn with: its own, else the body's, else the one of the material. */
function drawnWith(doc: HalfCubeDocument, { body, face }: Place): string | undefined {
  const b = allBodies(doc).find((x) => x.id === body);
  const own = face === undefined ? undefined : b?.faceAppearances?.find((f) => f.face === face)?.appearance;
  return own ?? b?.appearance ?? (b?.material === undefined ? undefined : findMaterial(doc, b.material)?.appearance);
}

const valuesOf = ({ id: _id, ...values }: Appearance): AppearanceInput => values;
/** The values without the light. */
const unlitOf = ({ glow: _glow, ...values }: AppearanceInput): AppearanceInput => values;
const samePictures = (a: Appearance, b: Appearance): boolean => {
  const of = (x: Appearance): string => JSON.stringify([x.texture?.color?.checksum, x.texture?.roughness?.checksum, x.texture?.height?.checksum]);
  return of(a) === of(b);
};
const sameValues = (a: AppearanceInput, b: AppearanceInput): boolean =>
  a.name === b.name && a.baseColor.toLowerCase() === b.baseColor.toLowerCase() && a.metalness === b.metalness && a.roughness === b.roughness && a.source === b.source && a.libraryId === b.libraryId && sameSurface(a, b);

function placesOf(doc: HalfCubeDocument, target: AppearanceTarget): { ok: true; places: Place[]; bodies: string[] } | SurfaceRefusal {
  if (target.kind === "bodies") {
    const found = resolveTransparencyTargets(doc, target.targets);
    return found.ok ? { ok: true, places: found.bodyIds.map((body) => ({ body })), bodies: found.bodyIds } : { ok: false, reason: "unknown_target", kind: found.kind, id: found.unknown };
  }
  if (!allBodies(doc).some((b) => b.id === target.body)) return { ok: false, reason: "unknown_target", kind: "body", id: target.body };
  return { ok: true, places: [...new Set(target.faces)].map((face) => ({ body: target.body, face })), bodies: [target.body] };
}

/** The faces of a body that have an appearance of their own: they belong to the light of the whole body. */
const ownFaces = (doc: HalfCubeDocument, bodies: readonly string[]): Place[] =>
  allBodies(doc).flatMap((b) => (bodies.includes(b.id) ? (b.faceAppearances ?? []).map((f) => ({ body: b.id, face: f.face })) : []));

/** What a place is drawn with once it has no appearance of its own any more: its body's, else its material's. */
function drawnUnder(doc: HalfCubeDocument, { body, face }: Place): string | undefined {
  if (face !== undefined) return drawnWith(doc, { body });
  const material = allBodies(doc).find((x) => x.id === body)?.material;
  return material === undefined ? undefined : findMaterial(doc, material)?.appearance;
}

/** The document with the light of the places changed. Bodies first: what a face falls back to is then settled. */
function withGlow(doc: HalfCubeDocument, places: readonly Place[], { glow, language = "en" }: Extract<SurfaceChange, { kind: "glow" }>, newId: () => string): { ok: true; doc: HalfCubeDocument; given: Set<string> } | SurfaceRefusal {
  const parts = linkedParts(doc), given = new Set<string>();
  /** The light a place has after the change that had this one before; undefined: none. */
  const changed = (had: SurfaceGlow | undefined): SurfaceGlow | undefined => {
    if ("off" in glow) return had && { color: had.color, strength: had.strength, ...(glow.off ? { off: true as const } : {}) };
    if (!glow.on || (glow.onlyGlowing && !had)) return undefined;
    return { color: (glow.color ?? had?.color ?? kelvinColor(KELVIN_DEFAULT)).toLowerCase(), strength: glow.strength ?? had?.strength ?? GLOW_DEFAULT_STRENGTH, ...(glow.onlyGlowing && had?.off ? { off: true as const } : {}) };
  };
  let next = doc;
  const put = (place: Place, id: string | undefined): void => {
    next = place.face === undefined ? withBodyAppearance(next, [place.body], id) : withFaceAppearances(next, place.body, [place.face], id);
  };
  for (const faces of [false, true]) {
    const groups = new Map<string | undefined, Place[]>();
    for (const place of places) {
      if ((place.face !== undefined) !== faces) continue;
      const id = drawnWith(next, place);
      groups.set(id, [...(groups.get(id) ?? []), place]);
    }
    for (const [fromId, group] of groups) {
      const from = fromId === undefined ? null : (findAppearance(next, fromId) ?? null);
      const light = changed(from?.glow);
      if (!from?.glow && !light) continue;
      const base: AppearanceInput = from ? valuesOf(from) : plainGlowAppearance(language);
      const plain = unlitOf(base);
      const wanted: AppearanceInput = light ? { ...plain, glow: light } : plain;
      // Asked for what it has: nothing is written, so a part that is drawn with the appearance of its material goes on following it.
      if (from && sameValues(wanted, valuesOf(from))) {
        given.add(from.id);
        continue;
      }
      // Without its light a place may look like what lies under it: then it has nothing of its own any more.
      const left: Place[] = [];
      for (const place of group) {
        const under = drawnUnder(next, place), there = under === undefined ? undefined : findAppearance(next, under);
        if (!light && (there ? sameValues(wanted, valuesOf(there)) : isPlainGlow(wanted))) put(place, undefined);
        else left.push(place);
      }
      if (left.length === 0) continue;
      const fault = surfaceFault(wanted);
      if (fault) return { ok: false, reason: "invalid", path: fault.path, text: fault.text };
      const own = from !== null && parts.outer(from.id) === null;
      const keys = new Set(left.map(keyOf));
      // Switched off: one that looks like that already is taken. Else the appearance is changed in place, when only these places use it.
      let id = light ? undefined : ownAppearancesOf(next).find((a) => a.id !== from?.id && sameValues(a, wanted))?.id;
      if (id === undefined && own && [...usersOf(next)].every((u) => u.appearance !== from.id || keys.has(u.key))) {
        id = from.id;
        next = { ...next, appearances: appearancesOf(next).map((a) => (a.id === id ? { ...wanted, id } : a)) };
      }
      id ??= ownAppearancesOf(next).find((a) => sameValues(a, wanted))?.id;
      if (id === undefined) {
        if (appearancesOf(next).length >= MAX_MATERIAL_ENTRIES) return { ok: false, reason: "too_many", max: MAX_MATERIAL_ENTRIES };
        id = newId();
        next = { ...next, appearances: [...appearancesOf(next), { ...wanted, id }] };
      }
      given.add(id);
      for (const place of left) put(place, id);
    }
  }
  return { ok: true, doc: next, given };
}

/** The light of a target as a panel shows it. */
export interface TargetGlow {
  /** Whether all of the target gives off light, only some of it, or none. */
  state: "all" | "some" | "none";
  /** Of what glows; undefined: it differs, or nothing does. */
  color: string | undefined;
  strength: number | undefined;
  /** Whether what glows gives white light, coloured light, or some of each. */
  tone: "white" | "coloured" | "mixed";
  /** Something of it has a light that is switched off: switching it on brings back its colour and strength. */
  switchedOff: boolean;
  /** Something of the target is glass, or would be without its light: a part that gives off light is never drawn as glass. */
  glass: boolean;
  /** Everything of the target that glows is in a light group with a colour gradient, which sets its colour. */
  graded: boolean;
}

/** Whether and how the target gives off light; a light that is switched off gives none. A target of whole bodies includes their faces with an appearance of their own. */
export function glowOfTarget(doc: HalfCubeDocument, target: AppearanceTarget): TargetGlow {
  const found = placesOf(doc, target);
  const places = found.ok ? [...found.places, ...(target.kind === "bodies" ? ownFaces(doc, found.bodies) : [])] : [];
  const bodies = new Map(allBodies(doc).map((b) => [b.id, b]));
  const groups = groupLookup(doc);
  const all = places.map((place) => {
    const id = drawnWith(doc, place), a = id === undefined ? undefined : findAppearance(doc, id), body = bodies.get(place.body);
    const look = a ? lookOf(unlitOf(a), body?.material === undefined ? undefined : findMaterial(doc, body.material)?.density) : null;
    const group = place.face === undefined ? groups.body(place.body) : groups.face(place.body, place.face);
    return { glow: a?.glow?.off ? undefined : a?.glow, had: a?.glow, glass: look?.glass !== undefined && (look.clear !== undefined || (body?.transparency ?? 0) > 0), graded: group?.gradient !== undefined };
  });
  const lit = all.flatMap((p) => p.glow ?? []);
  const shared = <T>(values: T[]): T | undefined => (values.every((v) => v === values[0]) ? values[0] : undefined);
  return {
    state: lit.length === 0 ? "none" : lit.length === all.length ? "all" : "some",
    color: shared(lit.map((g) => g.color.toLowerCase())),
    strength: shared(lit.map((g) => g.strength)),
    tone: shared(lit.map((g) => (kelvinOfColor(g.color) === null ? ("coloured" as const) : ("white" as const)))) ?? (lit.length === 0 ? "white" : "mixed"),
    switchedOff: all.some((p) => p.had?.off === true),
    glass: all.some((p) => p.glass),
    graded: lit.length > 0 && all.every((p) => !p.glow || p.graded),
  };
}

/** The document with the change made to the target. `newId` gives the id of an appearance that is added. */
export function withSurface(doc: HalfCubeDocument, target: AppearanceTarget, change: SurfaceChange, newId: () => string): SurfaceEdit {
  const found = placesOf(doc, target);
  if (!found.ok) return found;
  const { places, bodies } = found;
  for (const body of bodies) {
    const refusal = lockedPart(doc, body);
    if (refusal) return { ok: false, reason: "linked", refusal };
  }

  if (change.kind === "glow") {
    const lit = target.kind === "bodies" ? [...places, ...ownFaces(doc, bodies)] : places;
    const before = new Set(lit.map((p) => drawnWith(doc, p)));
    const made = withGlow(doc, lit, change, newId);
    if (!made.ok) return made;
    if (made.doc === doc) return { ok: true, doc, bodies, appearances: [...made.given] };
    return { ok: true, doc: withCurrentFormat(withoutLeftSurfaces(made.doc, before, made.given)), bodies, appearances: [...made.given] };
  }

  // What the places get, those with the same together. `from`: the appearance of the document it is made of.
  const groups: { from: Appearance | null; wanted: AppearanceInput | null; places: Place[] }[] = [];
  const settled = (a: AppearanceInput, settings: Partial<SurfaceSettings> | undefined): AppearanceInput => (settings && a.texture ? { ...a, texture: withSettings(a.texture, settings) } : a);
  if (change.kind === "none") groups.push({ from: null, wanted: null, places });
  else if (change.kind === "surface") groups.push({ from: null, wanted: settled({ ...change.surface, ...storedSurface(change.surface) }, change.settings), places });
  else if (change.kind === "appearance") {
    const from = findAppearance(doc, change.id);
    if (!from) return { ok: false, reason: "unknown_appearance", id: change.id };
    groups.push({ from, wanted: settled(valuesOf(from), change.settings), places });
  } else {
    const byAppearance = new Map<string, Place[]>();
    for (const place of places) {
      const id = drawnWith(doc, place);
      if (id !== undefined) byAppearance.set(id, [...(byAppearance.get(id) ?? []), place]);
    }
    for (const [id, group] of byAppearance) {
      const from = findAppearance(doc, id);
      if (from?.texture) groups.push({ from, wanted: settled(valuesOf(from), change.settings), places: group });
    }
    if (groups.length === 0) return { ok: false, reason: "no_pictures" };
  }

  const before = new Set(places.map((p) => drawnWith(doc, p)));
  const parts = linkedParts(doc);
  let next = doc;
  const given = new Set<string>();
  for (const { from, wanted, places: group } of groups) {
    // Laid as before: nothing is written, so a part that is drawn with the surface of its material goes on following it.
    if (change.kind === "settings" && from && wanted && sameValues(wanted, valuesOf(from))) {
      given.add(from.id);
      continue;
    }
    let id: string | undefined;
    if (wanted) {
      const fault = surfaceFault(wanted);
      if (fault) return { ok: false, reason: "invalid", path: fault.path, text: fault.text };
      const own = from !== null && parts.outer(from.id) === null;
      const keys = new Set(group.map(keyOf));
      if (own && sameValues(wanted, valuesOf(from))) id = from.id;
      else if (own && [...usersOf(next)].every((u) => u.appearance !== from.id || keys.has(u.key))) {
        id = from.id;
        next = { ...next, appearances: appearancesOf(next).map((a) => (a.id === id ? { ...wanted, id } : a)) };
      } else id = ownAppearancesOf(next).find((a) => sameValues(a, wanted))?.id;
      if (id === undefined) {
        if (appearancesOf(next).length >= MAX_MATERIAL_ENTRIES) return { ok: false, reason: "too_many", max: MAX_MATERIAL_ENTRIES };
        id = newId();
        next = { ...next, appearances: [...appearancesOf(next), { ...wanted, id }] };
      }
      given.add(id);
    }
    if (target.kind === "bodies") next = withBodyAppearance(next, group.map((p) => p.body), id);
    else next = withFaceAppearances(next, target.body, group.map((p) => p.face!), id);
  }
  if (next === doc) return { ok: true, doc, bodies, appearances: [...given] };

  next = withoutLeftSurfaces(next, before, given);
  // Counted at the end: the pictures of what goes in this step make room.
  const limit = surfaceLimit(surfacePicturesOf(next));
  if (limit) return { ok: false, reason: "limit", limit };
  return { ok: true, doc: withCurrentFormat(next), bodies, appearances: [...given] };
}

/** What the places of the target are drawn with now, by id. */
export function appearancesOfTarget(doc: HalfCubeDocument, target: AppearanceTarget): Set<string | undefined> {
  const found = placesOf(doc, target);
  return new Set(found.ok ? found.places.map((p) => drawnWith(doc, p)) : []);
}

/**
 * The document without the surfaces of `before` that nothing uses any more: the copy of a shipped one, one whose pictures another surface shows too, and one that was
 * only made to carry a light (a plain one, or a lit copy of one that is still there). A picture of the user stays in the project. `keep`: what was just given. The same object when nothing goes.
 */
export function withoutLeftSurfaces(doc: HalfCubeDocument, before: Iterable<string | undefined>, keep: ReadonlySet<string> = new Set()): HalfCubeDocument {
  const parts = linkedParts(doc);
  let next = doc;
  for (const id of before) {
    const old = id === undefined || keep.has(id) || parts.outer(id) !== null ? undefined : findAppearance(next, id);
    if (!old || [...usersOf(next)].some((u) => u.appearance === old.id)) continue;
    const again = old.texture !== undefined && (old.source === "library" || ownAppearancesOf(next).some((a) => a.id !== old.id && samePictures(a, old)));
    const lit = old.glow !== undefined && ownAppearancesOf(next).some((a) => a.id !== old.id && sameValues(valuesOf(a), unlitOf(valuesOf(old))));
    if (again || lit || isPlainGlow(old)) next = withoutAppearance(next, old.id);
  }
  return next === doc ? doc : withCurrentFormat(next);
}

/** Deletes a material of the document as one undo step, and with it the surface it was drawn with when nothing uses that any more (withoutLeftSurfaces). */
export function deleteMaterialAndSurface(store: DocumentStore, id: string): DeleteResult {
  const appearance = findMaterial(store.getSnapshot(), id)?.appearance;
  return deleteMaterial(store, id, (doc) => withoutLeftSurfaces(doc, [appearance]));
}

const pictureBytes = (doc: HalfCubeDocument): number => surfacePicturesOf(doc).reduce((sum, p) => sum + p.bytes, 0);

/**
 * Makes the change as one undo step; none when nothing changes. `tooLarge`: the limit the project would break with everything in it. Only pictures that are added are
 * refused for it: in a project that is too large already, a surface can still be laid otherwise or taken away.
 */
export function applySurface(store: DocumentStore, target: AppearanceTarget, change: SurfaceChange, tooLarge: (doc: HalfCubeDocument) => LimitDetail | null = () => null): { ok: true; changed: boolean; bodies: string[]; appearances: string[] } | SurfaceRefusal {
  const doc = store.getSnapshot(), edit = withSurface(doc, target, change, () => store.newId("y"));
  if (!edit.ok) return edit;
  const limit = pictureBytes(edit.doc) > pictureBytes(doc) ? tooLarge(edit.doc) : null;
  if (limit) return { ok: false, reason: "limit", limit };
  if (edit.doc !== doc) store.commit(edit.doc);
  return { ok: true, changed: edit.doc !== doc, bodies: edit.bodies, appearances: edit.appearances };
}

/** The settings of the pictures the target is drawn with, for the sliders: null without pictures, a value that differs within the target is undefined. */
export function settingsOfTarget(doc: HalfCubeDocument, target: AppearanceTarget): { [K in keyof SurfaceSettings]: SurfaceSettings[K] | undefined } | null {
  const found = placesOf(doc, target);
  const textures = found.ok ? [...new Set(found.places.map((p) => drawnWith(doc, p)))].flatMap((id) => (id === undefined ? [] : (findAppearance(doc, id)?.texture ?? []))) : [];
  if (textures.length === 0) return null;
  const all = textures.map(settingsOf);
  const shared = <K extends keyof SurfaceSettings>(key: K): SurfaceSettings[K] | undefined => (all.every((s) => s[key] === all[0]![key]) ? all[0]![key] : undefined);
  return { size: shared("size"), rotation: shared("rotation"), strength: shared("strength"), seamless: shared("seamless") };
}

/** The texture shown at a face of a body, or without `face` the one the body as a whole is drawn with; null without pictures. */
export function textureAt(doc: HalfCubeDocument, body: string, face?: string): SurfaceTexture | null {
  const id = drawnWith(doc, face === undefined ? { body } : { body, face });
  return id === undefined ? null : (findAppearance(doc, id)?.texture ?? null);
}
