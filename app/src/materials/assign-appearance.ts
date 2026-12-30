// Drawing bodies, components or single faces with an appearance the user chose: either one the document has already, or an entry of the library, which is
// copied into the document first (the document keeps its own copy of the values, so it looks the same without the library). The whole action is one undo
// step: the copied appearance and the assignment. An entry of the library that the document has copied before is used again, not copied a second time.
import { addAppearance, findAppearance, setBodyAppearance, setFaceAppearances, type MaterialTargets } from "../document/materials.ts";
import { resolveTransparencyTargets } from "../document/body-transparency.ts";
import type { DocumentStore } from "../document/store.ts";
import { documentCopyOfAppearance } from "./assign.ts";
import { appearanceFromLibrary, libraryAppearance } from "./library.ts";
import { ownAppearance } from "./own-look.ts";
import { appearancesOfTarget, withoutLeftSurfaces } from "./surface-edit.ts";
import type { MaterialLibrary } from "./types.ts";
import type { Language } from "../i18n/registry.ts";

/** What the user picked in the list: an appearance of the document, an entry of the library, or none (the body is drawn with its material's appearance or the theme's colour again). */
export type AppearanceChoice = { from: "document"; id: string } | { from: "library"; key: string } | { from: "none" };

/** Whom the appearance is for: bodies and components (every body of a component), or some faces of one body (by the faces' names). */
export type AppearanceTarget = { kind: "bodies"; targets: MaterialTargets } | { kind: "faces"; body: string; faces: readonly string[] };

export type ApplyAppearanceResult =
  | { ok: true; changed: boolean; /** The document id of the appearance the target has now; null for none. */ appearanceId: string | null; bodies: string[] }
  | { ok: false; reason: "unknown_target"; kind: "body" | "component"; id: string }
  | { ok: false; reason: "unknown_appearance" | "unknown_library_entry"; id: string };

/**
 * Draws the target with the chosen appearance as one undo step. Nothing is changed when the target or the choice is unknown; nothing is a step when the
 * target has that appearance already (a library entry that had to be copied is a step, because the document changed).
 */
export function applyAppearance(store: DocumentStore, target: AppearanceTarget, choice: AppearanceChoice, library: MaterialLibrary, lang: Language): ApplyAppearanceResult {
  const doc = store.getSnapshot();
  if (target.kind === "bodies") {
    const resolved = resolveTransparencyTargets(doc, target.targets);
    if (!resolved.ok) return { ok: false, reason: "unknown_target", kind: resolved.kind, id: resolved.unknown };
  } else if (!doc.components.some((c) => c.bodies.some((b) => b.id === target.body))) {
    return { ok: false, reason: "unknown_target", kind: "body", id: target.body };
  }
  if (choice.from === "document" && !findAppearance(doc, choice.id)) return { ok: false, reason: "unknown_appearance", id: choice.id };
  const entry = choice.from === "library" ? libraryAppearance(library, choice.key) : undefined;
  if (choice.from === "library" && !entry) return { ok: false, reason: "unknown_library_entry", id: choice.key };
  const before = appearancesOfTarget(doc, target);
  const work = (): ApplyAppearanceResult => {
    let appearanceId: string | null = null;
    let copied = false;
    if (choice.from === "document") {
      // One of a linked part is copied first, like an entry of the library.
      appearanceId = ownAppearance(store, choice.id);
      if (appearanceId === null) return { ok: false, reason: "unknown_appearance", id: choice.id };
      copied = appearanceId !== choice.id;
    }
    else if (entry) {
      const existing = documentCopyOfAppearance(store.getSnapshot(), entry);
      if (existing !== undefined) appearanceId = existing;
      else {
        const added = addAppearance(store, appearanceFromLibrary(entry, lang));
        if (!added.ok) return { ok: false, reason: "unknown_library_entry", id: entry.key };
        appearanceId = added.id;
        copied = true;
      }
    }
    const done = target.kind === "bodies" ? setBodyAppearance(store, target.targets, appearanceId) : setFaceAppearances(store, target.body, target.faces, appearanceId);
    if (!done.ok) return done.reason === "unknown_target" ? { ok: false, reason: "unknown_target", kind: done.kind, id: done.id } : { ok: false, reason: "unknown_appearance", id: done.id };
    // The surface that was replaced and that nothing shows any more goes in the same step.
    const now = store.getSnapshot(), clean = withoutLeftSurfaces(now, before, new Set(appearanceId === null ? [] : [appearanceId]));
    if (clean !== now) store.commit(clean);
    return { ok: true, changed: done.changed || copied, appearanceId, bodies: done.bodies };
  };
  // A command runs inside an undo group of its own (every commit of it is one step); called on its own the action makes the group itself.
  return store.grouping ? work() : store.group(work);
}
