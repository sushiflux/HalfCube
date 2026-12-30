// The physical materials and appearances of the document and the bodies that name them: the lists `materials` and `appearances` of the document and
// the optional fields `material`, `appearance` and `faceAppearances` of a body. All of it is display and bookkeeping: the engine only checks the ids and
// the ranges and never builds anything from it, so none of these changes costs a rebuild or a new mesh. Pictures, clear coat and glow of an appearance
// (surface.ts) need a newer document format than the rest, so every edit of the appearances settles the format again.
//
// Every action here is one undo step for any number of bodies, and an action that changes nothing is no step (the document stays clean). Assigning to
// a component writes into all its bodies (and so is seen in every occurrence), like the see-through value (body-transparency.ts). Deleting a material or
// an appearance takes it off every body (and the material off nothing else) in the same step, so the document never names something that is gone.
// A field is written only while it has a value, and an empty list is left out, so a document has exactly one stored form. Pure functions, tested in Node.
import { MAX_MATERIAL_DENSITY, MAX_MATERIAL_ENTRIES, MAX_MATERIAL_NAME_CHARS, type LimitDetail } from "../engine/generated/protocol.ts";
import { allBodies, resolveTransparencyTargets, type TransparencyTargets } from "./body-transparency.ts";
import { withCurrentFormat } from "./create.ts";
import { lockedPart, type LinkedRefusal } from "./link-lock.ts";
import type { DocumentStore } from "./store.ts";
import { shortened, withoutHalves } from "./text.ts";
import { isRichSurface, picturesOfTexture, sameSurface, storedSurface, surfaceFault, surfaceLimit, surfacePicturesOf, surfaceProblems, type Surface } from "./surface.ts";
import type { Appearance, Body, FaceAppearance, HalfCubeDocument, PhysicalMaterial } from "./types.ts";

export { MAX_MATERIAL_DENSITY, MAX_MATERIAL_ENTRIES, MAX_MATERIAL_NAME_CHARS };

/** How many characters a name has: Unicode code points, the way the engine counts them. */
export const nameLength = (name: string): number => Array.from(name).length;

/** True for a name an entry can have: not empty, and at most MAX_MATERIAL_NAME_CHARS characters. */
export const isEntryName = (name: string): boolean => name.trim() !== "" && nameLength(name) <= MAX_MATERIAL_NAME_CHARS;

/**
 * The name an entry gets from a text that comes from outside (the name of a file): not too long and without halves of a character, which Windows allows in the name
 * of a file and which are left where a text is cut inside an emoji. A document with one cannot be saved. Empty when nothing is left.
 */
export const entryNameFrom = (text: string): string => shortened(withoutHalves(text).trim(), MAX_MATERIAL_NAME_CHARS, nameLength).trim();

/** The bodies an assignment is meant for: single bodies and whole components (as for the see-through value). */
export type MaterialTargets = TransparencyTargets;

export const materialsOf = (doc: Pick<HalfCubeDocument, "materials">): readonly PhysicalMaterial[] => doc.materials ?? [];
export const appearancesOf = (doc: Pick<HalfCubeDocument, "appearances">): readonly Appearance[] => doc.appearances ?? [];
export const findMaterial = (doc: Pick<HalfCubeDocument, "materials">, id: string): PhysicalMaterial | undefined => materialsOf(doc).find((m) => m.id === id);
export const findAppearance = (doc: Pick<HalfCubeDocument, "appearances">, id: string): Appearance | undefined => appearancesOf(doc).find((a) => a.id === id);

/** True for a colour written #rrggbb (hex digits in either case). */
export const isHexColour = (value: unknown): boolean => typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);

/** True for a density a material can have: a finite number above 0 and at most MAX_MATERIAL_DENSITY (g/cm^3). */
export const isDensity = (value: unknown): boolean => typeof value === "number" && Number.isFinite(value) && value > 0 && value <= MAX_MATERIAL_DENSITY;

const isUnit = (value: unknown): boolean => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;

/** How many bodies are made of the material (0 for an unknown id). */
export const materialUsage = (doc: Pick<HalfCubeDocument, "components">, id: string): number => allBodies(doc).filter((b) => b.material === id).length;

/** How many bodies use the appearance as their own or on a face (a material that names it is not counted). */
export const appearanceUsage = (doc: Pick<HalfCubeDocument, "components">, id: string): number =>
  allBodies(doc).filter((b) => b.appearance === id || (b.faceAppearances ?? []).some((f) => f.appearance === id)).length;

// ------------------------------------------------------------------------------------------------ the rules of the document

/**
 * What is wrong with the lists and the references of the document (empty = valid), with paths like the engine's own check: an id used twice,
 * an empty name, a density outside 0 .. MAX_MATERIAL_DENSITY, a colour that is not #rrggbb, a value outside 0 .. 1, an id that names nothing,
 * a face listed twice, an empty list that should have been left out. Tolerant of what the schema allows; for a document that matches it.
 */
export function materialsProblems(doc: HalfCubeDocument): string[] {
  const out: string[] = [];
  const used = new Set<string>();
  const claim = (id: string, path: string): void => {
    if (used.has(id)) out.push(`${path} uses the id "${id}", which is already used by another material or appearance.`);
    used.add(id);
  };
  if ((doc.appearances?.length ?? 0) > MAX_MATERIAL_ENTRIES) out.push(`document.appearances has ${doc.appearances!.length} entries; a document has at most ${MAX_MATERIAL_ENTRIES} appearances.`);
  if ((doc.materials?.length ?? 0) > MAX_MATERIAL_ENTRIES) out.push(`document.materials has ${doc.materials!.length} entries; a document has at most ${MAX_MATERIAL_ENTRIES} materials.`);
  if (doc.appearances?.length === 0) out.push("document.appearances is empty; leave the list out when there is no appearance.");
  if (doc.materials?.length === 0) out.push("document.materials is empty; leave the list out when there is no material.");
  const appearanceIds = new Set(appearancesOf(doc).map((a) => a.id));
  appearancesOf(doc).forEach((a, i) => {
    const path = `document.appearances[${i}]`;
    claim(a.id, path);
    if (a.name.trim() === "") out.push(`${path}.name (${a.id}) is empty.`);
    else if (nameLength(a.name) > MAX_MATERIAL_NAME_CHARS) out.push(`${path}.name (${a.id}) has ${nameLength(a.name)} characters; a name has at most ${MAX_MATERIAL_NAME_CHARS}.`);
    if (!isHexColour(a.baseColor)) out.push(`${path}.baseColor (${a.id}) is "${a.baseColor}"; a colour is written #rrggbb.`);
    if (!isUnit(a.metalness)) out.push(`${path}.metalness (${a.id}) is ${String(a.metalness)}; it must be from 0 to 1.`);
    if (!isUnit(a.roughness)) out.push(`${path}.roughness (${a.id}) is ${String(a.roughness)}; it must be from 0 to 1.`);
  });
  out.push(...surfaceProblems(doc));
  const materialIds = new Set(materialsOf(doc).map((m) => m.id));
  materialsOf(doc).forEach((m, i) => {
    const path = `document.materials[${i}]`;
    claim(m.id, path);
    if (m.name.trim() === "") out.push(`${path}.name (${m.id}) is empty.`);
    else if (nameLength(m.name) > MAX_MATERIAL_NAME_CHARS) out.push(`${path}.name (${m.id}) has ${nameLength(m.name)} characters; a name has at most ${MAX_MATERIAL_NAME_CHARS}.`);
    if (!isDensity(m.density)) out.push(`${path}.density (${m.id}) is ${String(m.density)}; it must be above 0 and at most ${String(MAX_MATERIAL_DENSITY)} g/cm^3.`);
    if (m.appearance !== undefined && !appearanceIds.has(m.appearance)) out.push(`${path}.appearance (${m.id}) names "${m.appearance}", which is no appearance of the document.`);
  });
  doc.components.forEach((c, ci) =>
    c.bodies.forEach((b, bi) => {
      const path = `document.components[${ci}].bodies[${bi}]`;
      if (b.material !== undefined && !materialIds.has(b.material)) out.push(`${path}.material (${b.id}) names "${b.material}", which is no material of the document.`);
      if (b.appearance !== undefined && !appearanceIds.has(b.appearance)) out.push(`${path}.appearance (${b.id}) names "${b.appearance}", which is no appearance of the document.`);
      if (b.faceAppearances?.length === 0) out.push(`${path}.faceAppearances (${b.id}) is empty; leave the field out when no face has an appearance.`);
      const faces = new Set<string>();
      (b.faceAppearances ?? []).forEach((f, fi) => {
        const at = `${path}.faceAppearances[${fi}]`;
        if (!appearanceIds.has(f.appearance)) out.push(`${at}.appearance (${b.id}) names "${f.appearance}", which is no appearance of the document.`);
        if (faces.has(f.face)) out.push(`${at}.face (${b.id}) lists the face "${f.face}" a second time.`);
        faces.add(f.face);
      });
    }),
  );
  return out;
}

// ------------------------------------------------------------------------------------------------ pure edits of the document

/** The document with `fn` applied to the bodies with these ids; a body `fn` returns unchanged keeps its identity, and so does everything around it. */
function mapBodies(doc: HalfCubeDocument, ids: ReadonlySet<string>, fn: (body: Body) => Body): HalfCubeDocument {
  let changed = false;
  const components = doc.components.map((component) => {
    let touched = false;
    const bodies = component.bodies.map((body) => {
      if (!ids.has(body.id)) return body;
      const next = fn(body);
      if (next !== body) touched = true;
      return next;
    });
    if (!touched) return component;
    changed = true;
    return { ...component, bodies };
  });
  return changed ? { ...doc, components } : doc;
}

/** The body with the optional string field set (to a value) or taken out (undefined); the same object when it is as asked already. */
function withField(body: Body, field: "material" | "appearance", value: string | undefined): Body {
  if (body[field] === value) return body;
  const next: Body = { ...body };
  if (value === undefined) delete next[field];
  else next[field] = value;
  return next;
}

/** The document with the lists in their one stored form: a list that is empty is left out. */
function tidyLists(doc: HalfCubeDocument): HalfCubeDocument {
  const next: HalfCubeDocument = { ...doc };
  if (next.materials?.length === 0) delete next.materials;
  if (next.appearances?.length === 0) delete next.appearances;
  return next;
}

/** The document with these bodies made of the material (undefined: of none). The same document when nothing changes. */
export function withBodyMaterial(doc: HalfCubeDocument, bodyIds: readonly string[], materialId: string | undefined): HalfCubeDocument {
  return mapBodies(doc, new Set(bodyIds), (b) => withField(b, "material", materialId));
}

/** The document with these bodies drawn with the appearance (undefined: with their material's, else the theme's). The same document when nothing changes. */
export function withBodyAppearance(doc: HalfCubeDocument, bodyIds: readonly string[], appearanceId: string | undefined): HalfCubeDocument {
  return mapBodies(doc, new Set(bodyIds), (b) => withField(b, "appearance", appearanceId));
}

/**
 * The body's faces set to the appearance (undefined: the faces go back to the body's own). Entries of other faces stay, in their order; a face that
 * had none is added at the end; the field is left out when the list ends up empty.
 */
export function withFaceAppearances(doc: HalfCubeDocument, bodyId: string, faces: readonly string[], appearanceId: string | undefined): HalfCubeDocument {
  return mapBodies(doc, new Set([bodyId]), (body) => {
    const wanted = new Set(faces);
    const before = body.faceAppearances ?? [];
    let list: FaceAppearance[];
    if (appearanceId === undefined) {
      list = before.filter((f) => !wanted.has(f.face));
    } else {
      list = before.map((f) => (wanted.has(f.face) ? { ...f, appearance: appearanceId } : f));
      for (const face of wanted) if (!before.some((f) => f.face === face)) list.push({ face, appearance: appearanceId });
    }
    const same = list.length === before.length && list.every((f, i) => f.face === before[i]!.face && f.appearance === before[i]!.appearance);
    if (same) return body;
    const next: Body = { ...body };
    if (list.length === 0) delete next.faceAppearances;
    else next.faceAppearances = list;
    return next;
  });
}

/** The document without the material: taken off every body that was made of it, in the same document. The same document for an unknown id. */
export function withoutMaterial(doc: HalfCubeDocument, materialId: string): HalfCubeDocument {
  if (!findMaterial(doc, materialId)) return doc;
  const users = new Set(allBodies(doc).filter((b) => b.material === materialId).map((b) => b.id));
  const cleaned = mapBodies(doc, users, (b) => withField(b, "material", undefined));
  return tidyLists({ ...cleaned, materials: materialsOf(cleaned).filter((m) => m.id !== materialId) });
}

/**
 * The document without the appearance: taken off every body (its own and its face entries) and off every material that names it, in the same
 * document. The same document for an unknown id.
 */
export function withoutAppearance(doc: HalfCubeDocument, appearanceId: string): HalfCubeDocument {
  if (!findAppearance(doc, appearanceId)) return doc;
  const users = new Set(allBodies(doc).filter((b) => b.appearance === appearanceId || (b.faceAppearances ?? []).some((f) => f.appearance === appearanceId)).map((b) => b.id));
  const cleaned = mapBodies(doc, users, (body) => {
    let next = withField(body, "appearance", body.appearance === appearanceId ? undefined : body.appearance);
    const faces = (next.faceAppearances ?? []).filter((f) => f.appearance !== appearanceId);
    if (faces.length !== (next.faceAppearances ?? []).length) {
      next = { ...next };
      if (faces.length === 0) delete next.faceAppearances;
      else next.faceAppearances = faces;
    }
    return next;
  });
  const materials = materialsOf(cleaned).map((m) => {
    if (m.appearance !== appearanceId) return m;
    const next: PhysicalMaterial = { ...m };
    delete next.appearance;
    return next;
  });
  return tidyLists({ ...cleaned, ...(cleaned.materials ? { materials } : {}), appearances: appearancesOf(cleaned).filter((a) => a.id !== appearanceId) });
}

// ------------------------------------------------------------------------------------------------ edits through the store

export type AssignResult =
  | { ok: true; changed: boolean; bodies: string[] }
  | { ok: false; reason: "unknown_target"; kind: "body" | "component"; id: string }
  | { ok: false; reason: "unknown_material" | "unknown_appearance"; id: string };

/** Commits `next` as one undo step unless it is the document itself. */
function commitIfChanged(store: DocumentStore, next: HalfCubeDocument): boolean {
  if (next === store.getSnapshot()) return false;
  store.commit(next);
  return true;
}

/**
 * Makes the bodies the targets stand for (a component: all its bodies) of the material, or of none with null, as one undo step. Setting what is set
 * already changes nothing (no undo step, the document is not marked as changed).
 */
export function setBodyMaterial(store: DocumentStore, targets: MaterialTargets, materialId: string | null): AssignResult {
  const doc = store.getSnapshot();
  if (materialId !== null && !findMaterial(doc, materialId)) return { ok: false, reason: "unknown_material", id: materialId };
  const resolved = resolveTransparencyTargets(doc, targets);
  if (!resolved.ok) return { ok: false, reason: "unknown_target", kind: resolved.kind, id: resolved.unknown };
  return { ok: true, changed: commitIfChanged(store, withBodyMaterial(doc, resolved.bodyIds, materialId ?? undefined)), bodies: resolved.bodyIds };
}

/** Draws the bodies the targets stand for with the appearance, or with their material's with null, as one undo step. */
export function setBodyAppearance(store: DocumentStore, targets: MaterialTargets, appearanceId: string | null): AssignResult {
  const doc = store.getSnapshot();
  if (appearanceId !== null && !findAppearance(doc, appearanceId)) return { ok: false, reason: "unknown_appearance", id: appearanceId };
  const resolved = resolveTransparencyTargets(doc, targets);
  if (!resolved.ok) return { ok: false, reason: "unknown_target", kind: resolved.kind, id: resolved.unknown };
  return { ok: true, changed: commitIfChanged(store, withBodyAppearance(doc, resolved.bodyIds, appearanceId ?? undefined)), bodies: resolved.bodyIds };
}

/** Draws faces of one body with the appearance (null: with the body's own again) as one undo step. The face names are not checked against the engine. */
export function setFaceAppearances(store: DocumentStore, bodyId: string, faces: readonly string[], appearanceId: string | null): AssignResult {
  const doc = store.getSnapshot();
  if (appearanceId !== null && !findAppearance(doc, appearanceId)) return { ok: false, reason: "unknown_appearance", id: appearanceId };
  if (!allBodies(doc).some((b) => b.id === bodyId)) return { ok: false, reason: "unknown_target", kind: "body", id: bodyId };
  return { ok: true, changed: commitIfChanged(store, withFaceAppearances(doc, bodyId, faces, appearanceId ?? undefined)), bodies: [bodyId] };
}

export type MaterialInput = Pick<PhysicalMaterial, "name" | "density" | "source"> & Partial<Pick<PhysicalMaterial, "libraryId" | "appearance">>;
export type AppearanceInput = Pick<Appearance, "name" | "baseColor" | "metalness" | "roughness" | "source"> & Partial<Pick<Appearance, "libraryId">> & Surface;

export type EditField = "name" | "density" | "baseColor" | "metalness" | "roughness" | "source" | "appearance" | keyof Surface;
export type EntryResult =
  | { ok: true; id: string; changed: boolean }
  | { ok: false; reason: "invalid"; field: EditField }
  | { ok: false; reason: "unknown_entry" | "unknown_appearance"; id: string }
  /** The list already holds MAX_MATERIAL_ENTRIES entries: nothing more is added. */
  | { ok: false; reason: "too_many"; max: number }
  /** The pictures of all appearances together would break this limit. */
  | { ok: false; reason: "limit"; limit: LimitDetail }
  /** The entry belongs to a part that comes from a file (link-lock.ts). */
  | { ok: false; reason: "linked"; refusal: LinkedRefusal };

const isSource = (value: unknown): boolean => value === "library" || value === "custom";

function materialField(m: Pick<PhysicalMaterial, "name" | "density" | "source">): EditField | null {
  if (!isEntryName(m.name)) return "name";
  if (!isDensity(m.density)) return "density";
  return isSource(m.source) ? null : "source";
}

function appearanceField(a: Pick<Appearance, "name" | "baseColor" | "metalness" | "roughness" | "source"> & Surface): EditField | null {
  if (!isEntryName(a.name)) return "name";
  if (!isHexColour(a.baseColor)) return "baseColor";
  if (!isUnit(a.metalness)) return "metalness";
  if (!isUnit(a.roughness)) return "roughness";
  const fault = surfaceFault(a);
  if (fault) return fault.field;
  return isSource(a.source) ? null : "source";
}

/** Adds a material to the document as one undo step; its id comes from the store's counter (kind letter x). */
export function addMaterial(store: DocumentStore, input: MaterialInput): EntryResult {
  const bad = materialField(input);
  if (bad) return { ok: false, reason: "invalid", field: bad };
  if (materialsOf(store.getSnapshot()).length >= MAX_MATERIAL_ENTRIES) return { ok: false, reason: "too_many", max: MAX_MATERIAL_ENTRIES };
  if (input.appearance !== undefined && !findAppearance(store.getSnapshot(), input.appearance)) return { ok: false, reason: "unknown_appearance", id: input.appearance };
  const id = store.newId("x");
  const entry: PhysicalMaterial = { id, name: input.name, density: input.density, source: input.source };
  if (input.libraryId !== undefined) entry.libraryId = input.libraryId;
  if (input.appearance !== undefined) entry.appearance = input.appearance;
  store.commit((d) => ({ ...d, materials: [...materialsOf(d), entry] }));
  return { ok: true, id, changed: true };
}

/** The limit the pictures of the document break together with those of an appearance that is added or changed; null: none. */
const limitWith = (doc: HalfCubeDocument, a: Surface, without?: string): LimitDetail | null =>
  a.texture === undefined ? null : surfaceLimit([...picturesOfTexture(a.texture), ...surfacePicturesOf({ appearances: appearancesOf(doc).filter((b) => b.id !== without) })]);

/** Adds an appearance to the document as one undo step; its id comes from the store's counter (kind letter y). */
export function addAppearance(store: DocumentStore, input: AppearanceInput): EntryResult {
  const bad = appearanceField(input);
  if (bad) return { ok: false, reason: "invalid", field: bad };
  if (appearancesOf(store.getSnapshot()).length >= MAX_MATERIAL_ENTRIES) return { ok: false, reason: "too_many", max: MAX_MATERIAL_ENTRIES };
  const limit = limitWith(store.getSnapshot(), input);
  if (limit) return { ok: false, reason: "limit", limit };
  const id = store.newId("y");
  const entry: Appearance = { id, name: input.name, baseColor: input.baseColor, metalness: input.metalness, roughness: input.roughness, source: input.source };
  if (input.libraryId !== undefined) entry.libraryId = input.libraryId;
  Object.assign(entry, storedSurface(input));
  const added = (d: HalfCubeDocument): HalfCubeDocument => ({ ...d, appearances: [...appearancesOf(d), entry] });
  store.commit((d) => (isRichSurface(entry) ? withCurrentFormat(added(d)) : added(d)));
  return { ok: true, id, changed: true };
}

export type MaterialPatch = Partial<Pick<PhysicalMaterial, "name" | "density">> & { appearance?: string | null };
/** null takes the pictures, the clear coat or the glow away. */
export type AppearancePatch = Partial<Pick<Appearance, "name" | "baseColor" | "metalness" | "roughness">> & { [K in keyof Surface]?: Surface[K] | null };

/** Changes fields of a material as one undo step (appearance: null takes the link off). A patch that changes nothing is no step. */
export function updateMaterial(store: DocumentStore, id: string, patch: MaterialPatch): EntryResult {
  const doc = store.getSnapshot();
  const current = findMaterial(doc, id);
  if (!current) return { ok: false, reason: "unknown_entry", id };
  const linked = lockedPart(doc, id);
  if (linked) return { ok: false, reason: "linked", refusal: linked };
  const next: PhysicalMaterial = { ...current };
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.density !== undefined) next.density = patch.density;
  const bad = materialField(next);
  if (bad) return { ok: false, reason: "invalid", field: bad };
  if (patch.appearance === null) delete next.appearance;
  else if (patch.appearance !== undefined) {
    if (!findAppearance(doc, patch.appearance)) return { ok: false, reason: "unknown_appearance", id: patch.appearance };
    next.appearance = patch.appearance;
  }
  const same = next.name === current.name && next.density === current.density && next.appearance === current.appearance;
  if (same) return { ok: true, id, changed: false };
  store.commit((d) => ({ ...d, materials: materialsOf(d).map((m) => (m.id === id ? next : m)) }));
  return { ok: true, id, changed: true };
}

/** Changes fields of an appearance as one undo step. A patch that changes nothing is no step; a colour written in other letter case is the same colour. */
export function updateAppearance(store: DocumentStore, id: string, patch: AppearancePatch): EntryResult {
  const current = findAppearance(store.getSnapshot(), id);
  if (!current) return { ok: false, reason: "unknown_entry", id };
  const linked = lockedPart(store.getSnapshot(), id);
  if (linked) return { ok: false, reason: "linked", refusal: linked };
  const { texture, clearcoat, glow, ...plain } = patch;
  const { texture: t, clearcoat: c, glow: g, ...rest } = current;
  const after = <T>(asked: T | null | undefined, now: T | undefined): T | undefined => (asked === undefined ? now : (asked ?? undefined));
  const surface = { texture: after(texture, t), clearcoat: after(clearcoat, c), glow: after(glow, g) } as Surface;
  const bad = appearanceField({ ...rest, ...plain, ...surface });
  if (bad) return { ok: false, reason: "invalid", field: bad };
  const next: Appearance = { ...rest, ...plain, ...storedSurface(surface) };
  const limit = limitWith(store.getSnapshot(), next, id);
  if (limit) return { ok: false, reason: "limit", limit };
  if (next.name === current.name && next.baseColor.toLowerCase() === current.baseColor.toLowerCase() && next.metalness === current.metalness && next.roughness === current.roughness && sameSurface(next, current)) return { ok: true, id, changed: false };
  const changed = (d: HalfCubeDocument): HalfCubeDocument => ({ ...d, appearances: appearancesOf(d).map((a) => (a.id === id ? next : a)) });
  store.commit((d) => (isRichSurface(current) || isRichSurface(next) ? withCurrentFormat(changed(d)) : changed(d)));
  return { ok: true, id, changed: true };
}

export type DeleteResult = { ok: true; bodies: number } | { ok: false; reason: "unknown_entry"; id: string } | { ok: false; reason: "linked"; refusal: LinkedRefusal };

/** Deletes a material and takes it off every body as one undo step; `bodies` is how many bodies lost it (what the dialog asked about). */
export function deleteMaterial(store: DocumentStore, id: string, tidy: (doc: HalfCubeDocument) => HalfCubeDocument = (d) => d): DeleteResult {
  const doc = store.getSnapshot();
  if (!findMaterial(doc, id)) return { ok: false, reason: "unknown_entry", id };
  const linked = lockedPart(doc, id);
  if (linked) return { ok: false, reason: "linked", refusal: linked };
  const bodies = materialUsage(doc, id);
  store.commit(tidy(withoutMaterial(doc, id)));
  return { ok: true, bodies };
}

/** Deletes an appearance and takes it off every body, face and material as one undo step; `bodies` is how many bodies lost it. */
export function deleteAppearance(store: DocumentStore, id: string): DeleteResult {
  const doc = store.getSnapshot();
  if (!findAppearance(doc, id)) return { ok: false, reason: "unknown_entry", id };
  const linked = lockedPart(doc, id);
  if (linked) return { ok: false, reason: "linked", refusal: linked };
  const bodies = appearanceUsage(doc, id);
  const next = withoutAppearance(doc, id);
  store.commit(isRichSurface(findAppearance(doc, id)!) ? withCurrentFormat(next) : next);
  return { ok: true, bodies };
}
