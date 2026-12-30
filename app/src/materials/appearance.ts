// What a body looks like in the 3D view and in the tree: the appearance it is drawn with, found from the document. Pure functions, tested in Node.
//
// The order is fixed: a face with an appearance of its own, else the body's own appearance, else the appearance of the body's physical material,
// else none (the body then follows the colour of the theme, which the view decides). A theme never enters here: a body that has an appearance
// looks the same in all seven themes, light and dark, because the themes only change the colours of the interface. The result is one fixed set of
// values (colour, metalness, roughness, and when there are any pictures, clear coat and glow) read by the view and by a rendered picture; nothing here depends on how the picture is made.
import { allBodies, transparencyOf } from "../document/body-transparency.ts";
import { findAppearance, findMaterial } from "../document/materials.ts";
import { isRichSurface, litSurface, sameSurface, storedSurface, type Surface } from "../document/surface.ts";
import { groupFactor, groupLookup } from "../document/lights.ts";
import type { Appearance, Body, HalfCubeDocument } from "../document/types.ts";
import { glassTraits, type GlassKind, type GlassTraits } from "./glass.ts";

/**
 * The values a surface is drawn with. Glass and clear plastic carry what they are beside them (glass.ts); it follows from the values and the library entry.
 * A surface with pictures, a clear coat or a glow is never glass.
 */
export interface AppearanceLook extends GlassTraits, Surface {
  /** sRGB, lowercase #rrggbb. */
  color: string;
  /** 0 (not metallic) to 1 (metal). */
  metalness: number;
  /** 0 (mirror smooth) to 1 (fully rough). */
  roughness: number;
}

/** What a rendered picture draws for a part without any appearance: a neutral light grey, as matt as a plain plastic. */
export const PLAIN_LOOK: Readonly<Pick<AppearanceLook, "color" | "metalness" | "roughness">> = { color: "#b8bec6", metalness: 0, roughness: 0.5 };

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
 * `key`, a copy in a document its `libraryId`. `factor`: what a light group makes of its light. `density`: of the material of the body it is on, when it has one: it tells clear plastic from glass.
 */
export function lookOf(a: Pick<Appearance, "baseColor" | "metalness" | "roughness" | "libraryId"> & Surface & { key?: string }, density?: number, factor = 1): AppearanceLook {
  const plain = { color: a.baseColor.toLowerCase(), metalness: a.metalness, roughness: a.roughness };
  const surface = litSurface(a, factor);
  if (isRichSurface(surface)) return { ...plain, ...surface };
  const libraryId = a.libraryId ?? a.key;
  return { ...plain, ...glassTraits({ metalness: a.metalness, roughness: a.roughness, ...(libraryId === undefined ? {} : { libraryId }) }, density) };
}

/** A string that is equal for two looks exactly when their values are equal: the key of caches. */
export function lookKey(look: AppearanceLook): string {
  return `${look.color}|${look.metalness.toFixed(3)}|${look.roughness.toFixed(3)}${look.glass ? `|${look.glass}|${look.clear ?? ""}` : ""}${isRichSurface(look) ? `|${JSON.stringify(storedSurface(look))}` : ""}`;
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
  return a.color === b.color && a.metalness === b.metalness && a.roughness === b.roughness && a.glass === b.glass && a.clear === b.clear && sameSurface(a, b);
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

/** What the looks of bodies are read from: with its components and light groups, each light is as its group has it. */
export type LookDocument = Pick<HalfCubeDocument, "materials" | "appearances"> & Partial<Pick<HalfCubeDocument, "components" | "occurrences" | "lightGroups">>;

/**
 * The look the view draws for a body: the effective one with its face names resolved against the body's current faces, and every light as it shines now. A part
 * that only got a look to carry a light has none while that is switched off, so it looks like before. `tints`: the colours that the gradients of light groups give
 * glowing bodies ("body:<id>") and faces ("face:<body>:<face>"), in place of their own (lights/world-lights.ts, gradientColours).
 */
export function viewLookOf(doc: LookDocument, body: Pick<Body, "material" | "appearance" | "faceAppearances"> & Partial<Pick<Body, "id">>, faceNames: readonly string[], tints?: ReadonlyMap<string, string>): BodyViewLook {
  return doc.lightGroups !== undefined || switchesOff(doc) ? litLookOf(doc, body, faceNames, tints) : storedLookOf(doc, body, faceNames);
}

const OFF = new WeakMap<readonly Appearance[], boolean>();
/** Whether a light of the document is switched off by itself. */
function switchesOff({ appearances }: LookDocument): boolean {
  if (appearances === undefined) return false;
  let known = OFF.get(appearances);
  if (known === undefined) OFF.set(appearances, (known = appearances.some((a) => a.glow?.off)));
  return known;
}

function litLookOf(doc: LookDocument, body: Parameters<typeof viewLookOf>[1], faceNames: readonly string[], tints?: ReadonlyMap<string, string>): BodyViewLook {
  const { appearanceId, faces: own } = effectiveAppearance(doc, body);
  const groups = groupLookup({ components: doc.components ?? [], occurrences: doc.occurrences, lightGroups: doc.lightGroups });
  const density = body.material === undefined ? undefined : findMaterial(doc, body.material)?.density;
  const { id = "" } = body;
  const lit = (appearance: string | null | undefined, factor: number, tint: string | undefined): AppearanceLook | null => {
    const stored = appearance === null || appearance === undefined ? undefined : findAppearance(doc, appearance);
    if (!stored) return null;
    const a = tint !== undefined && stored.glow ? { ...stored, glow: { ...stored.glow, color: tint } } : stored;
    const look = lookOf(a, density, factor);
    return a.glow && !isRichSurface(look) && a.source === "custom" && look.color === PLAIN_LOOK.color && look.metalness === PLAIN_LOOK.metalness && look.roughness === PLAIN_LOOK.roughness ? null : look;
  };
  const bodyTint = tints?.get(`body:${id}`);
  const main = lit(appearanceId, groupFactor(groups.body(id)), bodyTint);
  const glows = appearanceId !== null && findAppearance(doc, appearanceId)?.glow !== undefined;
  const byFace = new Map(own.map((f) => [f.face, f.appearanceId]));
  const faces = new Map<number, AppearanceLook>();
  faceNames.forEach((face, i) => {
    const appearance = byFace.get(face), faceTint = tints?.get(`face:${id}:${face}`);
    // A face that is in a group by itself can shine otherwise than the body it takes its look from.
    if (appearance === undefined && faceTint === undefined && !(glows && groups.face(id, face) !== groups.body(id))) return;
    // Without a group of its own it has the colour of the body.
    const look = lit(appearance ?? appearanceId, groupFactor(groups.face(id, face)), faceTint ?? (appearance === undefined && groups.face(id, face) === groups.body(id) ? bodyTint : undefined));
    if (!sameLook(look, main)) faces.set(i, look ?? PLAIN_LOOK);
  });
  return { body: main, faces };
}

function storedLookOf(doc: LookDocument, body: Pick<Body, "material" | "appearance" | "faceAppearances">, faceNames: readonly string[]): BodyViewLook {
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

/** True when a picture lies on the body or on one of its faces. */
export const hasPicture = (look: BodyViewLook | null): boolean => look !== null && (look.body?.texture !== undefined || [...look.faces.values()].some((l) => l.texture !== undefined));
