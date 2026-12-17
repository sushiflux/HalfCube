// What a body looks like in the 3D view and in the tree: the appearance it is drawn with, found from the document. Pure functions, tested in Node.
//
// The order is fixed: a face with an appearance of its own, else the body's own appearance, else the appearance of the body's physical material,
// else none (the body then follows the colour of the theme, which the view decides). A theme never enters here: a body that has an appearance
// looks the same in all seven themes, light and dark, because the themes only change the colours of the interface. The result is one fixed set of
// values (colour, metalness, roughness) read by the view; nothing here depends on how the picture is made.
import { allBodies, transparencyOf } from "../document/body-transparency.ts";
import { findAppearance, findMaterial } from "../document/materials.ts";
import type { Appearance, Body, HalfCubeDocument } from "../document/types.ts";
import { glassTraits, type GlassKind, type GlassTraits } from "./glass.ts";

/** The values a surface is drawn with. Glass and clear plastic carry what they are beside them (glass.ts); it follows from the values and the library entry. */
export interface AppearanceLook extends GlassTraits {
  /** sRGB, lowercase #rrggbb. */
  color: string;
  /** 0 (not metallic) to 1 (metal). */
  metalness: number;
  /** 0 (mirror smooth) to 1 (fully rough). */
  roughness: number;
}

/** Where the look of a whole body comes from. */
export type AppearanceSource = "body" | "material";

/** The look of one body: its surface look (null = the colour of the theme) and the faces that differ from it, by face name. */
export interface EffectiveAppearance {
  /** The look of every face without an entry of its own; null when neither the body nor its material names an appearance. */
  body: AppearanceLook | null;
  /** Where `body` comes from; null together with `body`. */
  source: AppearanceSource | null;
  /** The id of the appearance behind `body`; null together with `body`. */
  appearanceId: string | null;
  /** The faces drawn with an appearance of their own, in the order of the document. */
  faces: readonly { face: string; appearanceId: string; look: AppearanceLook }[];
}

/**
 * The same look for any two appearances with the same values (a name or an id does not make a different look). An entry of the library itself brings its
 * `key`, a copy in a document its `libraryId`. `density`: of the material of the body it is on, when it has one: it tells clear plastic from glass.
 */
export function lookOf(a: Pick<Appearance, "baseColor" | "metalness" | "roughness" | "libraryId"> & { key?: string }, density?: number): AppearanceLook {
  const libraryId = a.libraryId ?? a.key;
  return { color: a.baseColor.toLowerCase(), metalness: a.metalness, roughness: a.roughness, ...glassTraits({ metalness: a.metalness, roughness: a.roughness, ...(libraryId === undefined ? {} : { libraryId }) }, density) };
}

/** A string that is equal for two looks exactly when their values are equal: the key of caches. */
export function lookKey(look: AppearanceLook): string {
  return `${look.color}|${look.metalness.toFixed(3)}|${look.roughness.toFixed(3)}${look.glass ? `|${look.glass}|${look.clear ?? ""}` : ""}`;
}

/** What the ball of an appearance is drawn with: its values and, when it is drawn as glass or clear plastic, which of the two. */
export interface BallLook {
  color: string;
  metalness: number;
  roughness: number;
  seeThrough?: GlassKind;
}

/**
 * The ball of a look. Clear entries of the library are glass by themselves; any other polished look only where a body shows it as glass (`through`: what a
 * see-through body makes of it, see glassInUse). A glossy plastic stays the solid ball it is.
 */
export function ballOf(look: AppearanceLook, through?: GlassKind): BallLook {
  const seeThrough = look.glass === undefined ? undefined : look.clear !== undefined ? look.glass : through;
  return { color: look.color, metalness: look.metalness, roughness: look.roughness, ...(seeThrough === undefined ? {} : { seeThrough }) };
}

/** The appearances of a document that a see-through body shows as glass, by id. */
export function glassInUse(doc: Pick<HalfCubeDocument, "materials" | "appearances" | "components">): ReadonlyMap<string, GlassKind> {
  const out = new Map<string, GlassKind>();
  for (const body of allBodies(doc)) {
    if (transparencyOf(body) === 0) continue;
    const { appearanceId, body: look, faces } = effectiveAppearance(doc, body);
    if (appearanceId !== null && look?.glass) out.set(appearanceId, look.glass);
    for (const f of faces) if (f.look.glass) out.set(f.appearanceId, f.look.glass);
  }
  return out;
}

/** True when both looks have the same values (null is "no look"). */
export function sameLook(a: AppearanceLook | null, b: AppearanceLook | null): boolean {
  if (a === null || b === null) return a === b;
  return a.color === b.color && a.metalness === b.metalness && a.roughness === b.roughness && a.glass === b.glass && a.clear === b.clear;
}

/**
 * How the body is drawn: its faces with an own appearance, else its own appearance, else the one of its material, else none. An id that names
 * nothing in the document (a document that does not pass the check) is skipped, never guessed: the next source in the order answers.
 */
export function effectiveAppearance(doc: Pick<HalfCubeDocument, "materials" | "appearances">, body: Pick<Body, "material" | "appearance" | "faceAppearances">): EffectiveAppearance {
  let own = body.appearance === undefined ? undefined : findAppearance(doc, body.appearance);
  let source: AppearanceSource | null = own ? "body" : null;
  if (!own && body.material !== undefined) {
    const viaMaterial = findMaterial(doc, body.material)?.appearance;
    own = viaMaterial === undefined ? undefined : findAppearance(doc, viaMaterial);
    if (own) source = "material";
  }
  const density = body.material === undefined ? undefined : findMaterial(doc, body.material)?.density;
  const faces: { face: string; appearanceId: string; look: AppearanceLook }[] = [];
  const seen = new Set<string>();
  for (const f of body.faceAppearances ?? []) {
    const a = findAppearance(doc, f.appearance);
    if (!a || seen.has(f.face)) continue;
    seen.add(f.face);
    faces.push({ face: f.face, appearanceId: a.id, look: lookOf(a, density) });
  }
  return { body: own ? lookOf(own, density) : null, source: own ? source : null, appearanceId: own ? own.id : null, faces };
}

/** The look of a body as a whole, for a place that draws one thing per body (the dot in the tree, a 3MF colour): the faces are not asked. */
export function bodyLookOf(doc: Pick<HalfCubeDocument, "materials" | "appearances">, body: Pick<Body, "material" | "appearance">): AppearanceLook | null {
  return effectiveAppearance(doc, { ...body, faceAppearances: [] }).body;
}

/**
 * The faces of a body by the engine's face index (the number the view calls a face id), from the names the document stores. `names` is the
 * list of the body's face names in the engine's order. A name the body no longer has stays unmatched (it is returned in `lost`, so the
 * dialog can say so) and draws nothing.
 */
export function faceLooksByIndex(effective: EffectiveAppearance, names: readonly string[]): { byIndex: ReadonlyMap<number, AppearanceLook>; lost: readonly string[] } {
  const index = new Map<string, number>();
  names.forEach((name, i) => index.set(name, i));
  const byIndex = new Map<number, AppearanceLook>();
  const lost: string[] = [];
  for (const f of effective.faces) {
    const i = index.get(f.face);
    if (i === undefined) lost.push(f.face);
    else byIndex.set(i, f.look);
  }
  return { byIndex, lost };
}

/** The look a body and its faces are drawn with in the view, with the face entries already turned into face indexes. */
export interface BodyViewLook {
  body: AppearanceLook | null;
  /** The faces with a look of their own, by the engine's face index; a face with the same values as the body is left out. */
  faces: ReadonlyMap<number, AppearanceLook>;
}

/** The look the view draws for a body: the effective one with its face names resolved against the body's current faces. */
export function viewLookOf(doc: Pick<HalfCubeDocument, "materials" | "appearances">, body: Pick<Body, "material" | "appearance" | "faceAppearances">, faceNames: readonly string[]): BodyViewLook {
  const effective = effectiveAppearance(doc, body);
  const { byIndex } = faceLooksByIndex(effective, faceNames);
  const faces = new Map<number, AppearanceLook>();
  for (const [i, look] of byIndex) if (!sameLook(look, effective.body)) faces.set(i, look);
  return { body: effective.body, faces };
}

/** True when both are the same look: the same values for the body and for every face with a look of its own (null is no look). */
export function sameViewLook(a: BodyViewLook | null, b: BodyViewLook | null): boolean {
  if (a === null || b === null) return a === b;
  if (!sameLook(a.body, b.body) || a.faces.size !== b.faces.size) return false;
  for (const [face, look] of a.faces) if (!sameLook(look, b.faces.get(face) ?? null)) return false;
  return true;
}

/** True when a body has a look of its own anywhere (a whole body or a face); a body without one follows the theme. */
export const hasAppearance = (look: BodyViewLook): boolean => look.body !== null || look.faces.size > 0;
