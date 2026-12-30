// Making bodies of a material the user chose: either one the document has already, or an entry of the library, which is copied into the document first
// (the document keeps its own copy of the values, so it weighs and looks the same without the library). The whole action is one undo step: the copied
// appearance, the copied material and the assignment.
//
// An entry of the library that the document has copied before is used again, not copied a second time: the copy counts as the same while it still has
// the library entry's values. A copy the user has edited is another material, so choosing the library entry again adds a fresh copy. The materials of linked parts
// are never used again: a body of the document gets one of its own with the same values (own-look.ts).
import {
  addAppearance,
  addMaterial,
  findMaterial,
  setBodyMaterial,
  type MaterialTargets,
} from "../document/materials.ts";
import { resolveTransparencyTargets } from "../document/body-transparency.ts";
import type { DocumentStore } from "../document/store.ts";
import { isRichSurface } from "../document/surface.ts";
import type { Appearance, HalfCubeDocument } from "../document/types.ts";
import { appearanceFromLibrary, libraryAppearance, libraryMaterial, materialFromLibrary } from "./library.ts";
import { ownAppearancesOf, ownMaterial, ownMaterialsOf } from "./own-look.ts";
import type { LibraryAppearance, LibraryMaterial, MaterialLibrary } from "./types.ts";
import type { Language } from "../i18n/registry.ts";

/** What the user picked in the list. */
export type MaterialChoice = { from: "document"; id: string } | { from: "library"; key: string } | { from: "none" };

export type ApplyResult =
  | { ok: true; changed: boolean; /** The document id of the material the bodies have now; null for none. */ materialId: string | null; bodies: string[] }
  | { ok: false; reason: "unknown_target"; kind: "body" | "component"; id: string }
  | { ok: false; reason: "unknown_material" | "unknown_library_entry"; id: string };

// The entries of the library are plain values, so a copy that was given pictures, a clear coat or a glow is another appearance.
const sameAppearance = (a: Appearance, e: LibraryAppearance): boolean =>
  !isRichSurface(a) && a.baseColor.toLowerCase() === e.baseColor.toLowerCase() && a.metalness === e.metalness && a.roughness === e.roughness;

/** The appearance of the document that is the copy of this library appearance, when there is one. */
export function documentCopyOfAppearance(doc: Pick<HalfCubeDocument, "appearances" | "links">, entry: LibraryAppearance): string | undefined {
  return ownAppearancesOf(doc).find((a) => a.libraryId === entry.key && sameAppearance(a, entry))?.id;
}

/** The material of the document that is the copy of this library material, when there is one. */
export function documentCopyOfMaterial(doc: Pick<HalfCubeDocument, "materials" | "appearances" | "links">, entry: LibraryMaterial, library: MaterialLibrary): string | undefined {
  const appearance = entry.appearance === undefined ? undefined : libraryAppearance(library, entry.appearance);
  const wantedAppearance = appearance === undefined ? undefined : documentCopyOfAppearance(doc, appearance);
  return ownMaterialsOf(doc).find((m) => m.libraryId === entry.key && m.density === entry.density && (appearance === undefined || m.appearance === wantedAppearance))?.id;
}

/**
 * Makes the bodies the targets stand for (a component: all its bodies) of the chosen material, as one undo step. Nothing is changed when the targets or
 * the choice are unknown; nothing is a step when the bodies have that material already.
 */
export function applyMaterial(store: DocumentStore, targets: MaterialTargets, choice: MaterialChoice, library: MaterialLibrary, lang: Language): ApplyResult {
  const doc = store.getSnapshot();
  const resolved = resolveTransparencyTargets(doc, targets);
  if (!resolved.ok) return { ok: false, reason: "unknown_target", kind: resolved.kind, id: resolved.unknown };
  if (choice.from === "none") {
    const done = setBodyMaterial(store, targets, null);
    return done.ok ? { ok: true, changed: done.changed, materialId: null, bodies: done.bodies } : { ok: false, reason: "unknown_target", kind: done.reason === "unknown_target" ? done.kind : "body", id: done.id };
  }
  if (choice.from === "document") {
    if (!findMaterial(doc, choice.id)) return { ok: false, reason: "unknown_material", id: choice.id };
    const assign = (): ApplyResult => {
      const id = ownMaterial(store, choice.id);
      const done = id === null ? null : setBodyMaterial(store, targets, id);
      return id !== null && done?.ok ? { ok: true, changed: done.changed || id !== choice.id, materialId: id, bodies: done.bodies } : { ok: false, reason: "unknown_material", id: choice.id };
    };
    return store.grouping ? assign() : store.group(assign);
  }
  const entry = libraryMaterial(library, choice.key);
  if (!entry) return { ok: false, reason: "unknown_library_entry", id: choice.key };
  // A command runs inside an undo group of its own (every commit of it is one step); called on its own the action makes the group itself.
  const work = (): ApplyResult => {
    let materialId = documentCopyOfMaterial(store.getSnapshot(), entry, library);
    let copied = false;
    if (materialId === undefined) {
      copied = true;
      const appearanceEntry = entry.appearance === undefined ? undefined : libraryAppearance(library, entry.appearance);
      let appearanceId: string | undefined;
      if (appearanceEntry) {
        appearanceId = documentCopyOfAppearance(store.getSnapshot(), appearanceEntry);
        if (appearanceId === undefined) {
          const added = addAppearance(store, appearanceFromLibrary(appearanceEntry, lang));
          if (!added.ok) return { ok: false, reason: "unknown_library_entry", id: choice.key };
          appearanceId = added.id;
        }
      }
      const added = addMaterial(store, materialFromLibrary(entry, lang, appearanceId));
      if (!added.ok) return { ok: false, reason: "unknown_library_entry", id: choice.key };
      materialId = added.id;
    }
    const done = setBodyMaterial(store, targets, materialId);
    if (!done.ok) return { ok: false, reason: "unknown_material", id: materialId };
    return { ok: true, changed: done.changed || copied, materialId, bodies: done.bodies };
  };
  return store.grouping ? work() : store.group(work);
}
