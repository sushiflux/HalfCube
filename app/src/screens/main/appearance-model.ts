// What the dialog "Darstellung" works on and says: which bodies, components or faces the selection stands for, the list of appearances it offers (the
// document's own or the library's, narrowed by the search), what the target looks like now, and the document with a previewed choice in it (which is only
// ever shown, never stored). Pure and testable; the dialog itself is AppearanceDialog.tsx.
import { allBodies, transparencyOf } from "../../document/body-transparency.ts";
import { appearancesOf, appearanceUsage, findAppearance, withBodyAppearance, withFaceAppearances } from "../../document/materials.ts";
import type { Appearance, HalfCubeDocument } from "../../document/types.ts";
import { ballOf, glassInUse, lookKey, lookOf, viewLookOf, hasAppearance, type AppearanceLook, type BallLook, type BodyViewLook } from "../../materials/appearance.ts";
import { libraryAppearance } from "../../materials/library.ts";
import type { AppearanceChoice } from "../../materials/assign-appearance.ts";
import type { MaterialLibrary } from "../../materials/types.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { targetsOf, type MaterialTargetSet, type TreeTarget } from "./material-model.ts";
import type { Language } from "../../i18n/registry.ts";
import { libraryName } from "../../i18n/core.ts";

/** The value of the entry "none" in the list: the target is drawn with the appearance of its material, else with the theme's colour. */
export const NO_APPEARANCE = "none";

const DOCUMENT_PREFIX = "doc:";
const LIBRARY_PREFIX = "lib:";

export const documentValue = (id: string): string => `${DOCUMENT_PREFIX}${id}`;
export const libraryValue = (key: string): string => `${LIBRARY_PREFIX}${key}`;

/** The choice a list value stands for; null for no choice yet (the empty value). */
export function choiceOf(value: string): AppearanceChoice | null {
  if (value === NO_APPEARANCE) return { from: "none" };
  if (value.startsWith(DOCUMENT_PREFIX) && value.length > DOCUMENT_PREFIX.length) return { from: "document", id: value.slice(DOCUMENT_PREFIX.length) };
  if (value.startsWith(LIBRARY_PREFIX) && value.length > LIBRARY_PREFIX.length) return { from: "library", key: value.slice(LIBRARY_PREFIX.length) };
  return null;
}

// ------------------------------------------------------------------------------------------------ the target

/** The bodies of the view with the names of their faces (the part of a BodyView this model reads). */
export interface ViewBodyFaces {
  readonly id: string;
  readonly faces: readonly { readonly name: string }[];
}

/** What the dialog works on: whole bodies and components, or some faces of one body. */
export type AppearanceTargetSet =
  | ({ mode: "bodies" } & MaterialTargetSet)
  | { mode: "faces"; bodyId: string; bodyName: string; /** The faces' names as the engine gives them, in the order of the selection. */ faces: readonly string[] };

/**
 * What the dialog is for: faces of one body when the selection is made of faces of that one body alone (the dialog then draws only those faces),
 * else the bodies and components the selection stands for (as the physical material dialog does), else the row selected in the browser tree.
 */
export function targetOfAppearance(doc: Pick<HalfCubeDocument, "components">, selection: readonly EntityRef[], tree: TreeTarget | null, bodies: readonly ViewBodyFaces[]): AppearanceTargetSet {
  const faceRefs = selection.filter((ref): ref is Extract<EntityRef, { kind: "face" }> => ref.kind === "face");
  if (faceRefs.length > 0 && faceRefs.length === selection.length && faceRefs.every((r) => r.bodyId === faceRefs[0]!.bodyId)) {
    const bodyId = faceRefs[0]!.bodyId;
    const body = allBodies(doc).find((b) => b.id === bodyId);
    const shown = bodies.find((b) => b.id === bodyId);
    if (body && shown) {
      const names: string[] = [];
      for (const ref of faceRefs) {
        const name = shown.faces[ref.faceId]?.name;
        if (name !== undefined && !names.includes(name)) names.push(name);
      }
      if (names.length > 0) return { mode: "faces", bodyId, bodyName: body.name, faces: names };
    }
  }
  return { mode: "bodies", ...targetsOf(doc, selection, tree) };
}

/** How many things the target is: bodies and components for the bodies mode, faces for the faces mode. */
export const targetCount = (target: AppearanceTargetSet): number => (target.mode === "faces" ? target.faces.length : target.bodyIds.length);

// ------------------------------------------------------------------------------------------------ the list

/** One row of the list: the appearance with the values it is drawn with. */
export interface AppearanceRow {
  value: string;
  name: string;
  look: AppearanceLook;
  /** What its ball is drawn with: glass where a body shows it as glass. */
  ball: BallLook;
  /** An entry the user made (not copied from the library); only entries of the document can be. */
  own: boolean;
  /** How many bodies use it as their own or on a face (always 0 for an entry of the library). */
  usage: number;
}

/** The two groups of the list: what the document holds, then the shipped library. */
export interface AppearanceGroups {
  document: AppearanceRow[];
  library: AppearanceRow[];
}

const matches = (name: string, query: string): boolean => query.trim() === "" || name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());

/** Both groups of the list narrowed by the search; the document's in its own order, the library's in the library's. */
export function appearanceGroups(doc: Pick<HalfCubeDocument, "materials" | "appearances" | "components">, library: MaterialLibrary, query: string, lang: Language): AppearanceGroups {
  const glass = glassInUse(doc);
  return {
    document: appearancesOf(doc)
      .filter((a) => matches(a.name, query))
      .map((a) => ({ value: documentValue(a.id), name: a.name, look: lookOf(a), ball: ballOf(lookOf(a), glass.get(a.id)), own: a.source === "custom", usage: appearanceUsage(doc, a.id) })),
    library: library.appearances
      .map((a) => ({ a, name: libraryName("appearances", a, lang) }))
      .filter(({ name }) => matches(name, query))
      .map(({ a, name }) => ({ value: libraryValue(a.key), name, look: lookOf(a), ball: ballOf(lookOf(a)), own: false, usage: 0 })),
  };
}

/** The list values in the order the list shows them (the entry "none" first, then the document's group, then the library's), for the arrow keys. */
export const listValues = (groups: AppearanceGroups): string[] => [NO_APPEARANCE, ...groups.document.map((r) => r.value), ...groups.library.map((r) => r.value)];

/** The values a list value stands for; null for "none", an unknown entry or no choice. */
export function lookOfChoice(doc: Pick<HalfCubeDocument, "appearances">, library: MaterialLibrary, value: string): AppearanceLook | null {
  const choice = choiceOf(value);
  if (choice?.from === "document") {
    const a = findAppearance(doc, choice.id);
    return a ? lookOf(a) : null;
  }
  if (choice?.from === "library") {
    const a = libraryAppearance(library, choice.key);
    return a ? lookOf(a) : null;
  }
  return null;
}

/** The ball of a list value, the same as in its row; null for "none", an unknown entry or no choice. */
export function ballOfChoice(doc: Pick<HalfCubeDocument, "materials" | "appearances" | "components">, library: MaterialLibrary, value: string): BallLook | null {
  const look = lookOfChoice(doc, library, value), choice = choiceOf(value);
  return look === null ? null : ballOf(look, choice?.from === "document" ? glassInUse(doc).get(choice.id) : undefined);
}

/** The name of the entry a list value stands for ("" for none, an unknown entry or no choice). */
export function nameOfChoice(doc: Pick<HalfCubeDocument, "appearances">, library: MaterialLibrary, value: string, lang: Language): string {
  const choice = choiceOf(value);
  if (choice?.from === "document") return findAppearance(doc, choice.id)?.name ?? "";
  const shipped = choice?.from === "library" ? libraryAppearance(library, choice.key) : undefined;
  if (shipped) return libraryName("appearances", shipped, lang);
  return "";
}

// ------------------------------------------------------------------------------------------------ what the target has now

/**
 * The list value the target is drawn with now, so the dialog opens on it: the appearance all bodies (all chosen faces) have of their own, "none"
 * when none of them has one, and the empty value (nothing chosen) for a mixture.
 */
export function currentChoice(doc: Pick<HalfCubeDocument, "components">, target: AppearanceTargetSet): string {
  const bodies = allBodies(doc);
  const own: (string | undefined)[] =
    target.mode === "faces"
      ? target.faces.map((face) => bodies.find((b) => b.id === target.bodyId)?.faceAppearances?.find((f) => f.face === face)?.appearance)
      : bodies.filter((b) => target.bodyIds.includes(b.id)).map((b) => b.appearance);
  if (own.length === 0) return "";
  const first = own[0];
  if (!own.every((id) => id === first)) return "";
  return first === undefined ? NO_APPEARANCE : documentValue(first);
}

/** What the target is drawn with now, for the dialog's note: the body's effective look (own or material's), or null for the theme's colour. */
export function currentLookOfTarget(doc: HalfCubeDocument, target: AppearanceTargetSet, bodies: readonly ViewBodyFaces[]): AppearanceLook | null {
  const looks = looksForView(doc, bodies);
  const id = target.mode === "faces" ? target.bodyId : target.bodyIds[0];
  if (id === undefined) return null;
  const body = looks.get(id);
  if (!body) return null;
  if (target.mode === "faces") {
    const index = bodies.find((b) => b.id === id)?.faces.findIndex((f) => f.name === target.faces[0]) ?? -1;
    return body.faces.get(index) ?? body.body;
  }
  return body.body;
}

/** The ball of currentLookOfTarget: glass when the target is see-through. */
export function currentBallOfTarget(doc: HalfCubeDocument, target: AppearanceTargetSet, bodies: readonly ViewBodyFaces[]): BallLook | null {
  const look = currentLookOfTarget(doc, target, bodies);
  if (look === null) return null;
  const id = target.mode === "faces" ? target.bodyId : target.bodyIds[0];
  const body = allBodies(doc).find((b) => b.id === id);
  return ballOf(look, body && transparencyOf(body) > 0 ? look.glass : undefined);
}

// ------------------------------------------------------------------------------------------------ the preview

/** The id the previewed appearance has in the document the view is drawn from; no document keeps it. */
export const PREVIEW_APPEARANCE_ID = "yPreview";

/** What the view shows while the dialog is open: the values of the highlighted row, "none" for the entry that takes the own appearance away. */
export type PreviewedChoice = AppearanceLook | "none";

/**
 * The document with the previewed choice applied to the target, for drawing only. The target's own appearance (or its faces') is replaced, so
 * the rules of the document hold unchanged: a face keeps its look over the body's, a body's own over its material's.
 */
export function previewedDocument(doc: HalfCubeDocument, target: AppearanceTargetSet, choice: PreviewedChoice): HalfCubeDocument {
  const ids = target.mode === "faces" ? [target.bodyId] : target.bodyIds;
  if (ids.length === 0) return doc;
  let base = doc;
  let id: string | undefined;
  if (choice !== "none") {
    const temp: Appearance = { id: PREVIEW_APPEARANCE_ID, name: "", baseColor: choice.color, metalness: choice.metalness, roughness: choice.roughness, source: "custom", ...(choice.clear === undefined ? {} : { libraryId: choice.clear }) };
    base = { ...doc, appearances: [...appearancesOf(doc), temp] };
    id = temp.id;
  }
  return target.mode === "faces" ? withFaceAppearances(base, target.bodyId, target.faces, id) : withBodyAppearance(base, ids, id);
}

/** The looks the view draws, by body id: only the bodies that have an appearance of their own or through their material (the others follow the theme). */
export function looksForView(doc: HalfCubeDocument, bodies: readonly ViewBodyFaces[]): Map<string, BodyViewLook> {
  const looks = new Map<string, BodyViewLook>();
  const shown = new Map(bodies.map((b) => [b.id, b] as const));
  for (const body of allBodies(doc)) {
    const names = shown.get(body.id)?.faces.map((f) => f.name) ?? [];
    const look = viewLookOf(doc, body, names);
    if (hasAppearance(look)) looks.set(body.id, look);
  }
  return looks;
}

/** A key that changes when what the view draws changes (the host applies the looks only then). */
export function looksKey(looks: ReadonlyMap<string, BodyViewLook>): string {
  const parts: string[] = [];
  for (const [id, look] of looks) {
    const faces = [...look.faces].map(([i, l]) => `${i}=${lookKey(l)}`).join(";");
    parts.push(`${id}|${look.body ? lookKey(look.body) : "-"}|${faces}`);
  }
  return parts.join("\n");
}
