// The quick key of the Extrude command: which key event is it, when must it be left alone, and what the user has selected that the
// command starts with. Decided here, once, for the window's key handler (use-extrude-key.ts); pure, no React and no DOM.
import type { BodyFaceRef } from "../../document/types.ts";
import type { EntityRef } from "../../viewport/types.ts";
import type { ExtrudeStart } from "./extrude-command.ts";
import { choosePreselect, type CatalogueEntry, type ProfileRef } from "./profile-catalogue.ts";

/** The key label shown in the tooltip of the toolbar button (the physical key is KeyE, see isExtrudeKey). */
export const EXTRUDE_KEY_LABEL = "E";

export interface ExtrudeKeyEvent {
  /** The physical key (KeyboardEvent.code): the letter stays on the same key on every keyboard layout, like the selection keys. */
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  defaultPrevented: boolean;
}

export interface ExtrudeKeyContext {
  /** The key belongs to a text field, a select or a dialog (ui/typing-target.ts): typing a value has priority. */
  keysBelongToTarget: boolean;
  /** A modal dialog covers the window (the page behind is inert). */
  inert: boolean;
  /** A menu or a list of choices is open (its keys are its own). */
  menuOpen: boolean;
}

/**
 * True when the key event starts the extrusion: a plain E. Ctrl, Alt, Meta and Shift make it another shortcut (AltGr counts as
 * Alt); a key a field, a dialog, a menu or an earlier handler already took, and a key held down, are never ours.
 */
export function isExtrudeKey(event: ExtrudeKeyEvent, context: ExtrudeKeyContext): boolean {
  if (event.code !== "KeyE") return false;
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
  if (event.defaultPrevented || event.repeat) return false;
  return !(context.inert || context.keysBelongToTarget || context.menuOpen);
}

/** An open menu or list in the page: the keys of the window leave it alone. */
export function menuIsOpen(root: ParentNode): boolean {
  return root.querySelector("[role='menu'],[role='listbox']") !== null;
}

/** The face of a body as the view names it (body id and index in BodyView.faces) looked up to what the document stores: its persistent name and whether it is flat. */
export type FaceLookup = (bodyId: string, faceId: number) => { name: string; plane?: unknown } | undefined;

/**
 * What the extrusion starts with, from what the user selected beforehand.
 * Its kinds are the same as the command's starts (extrude-command.ts, ExtrudeStart), plus "none".
 */
export type ExtrudeSeed =
  /** One closed area: the command opens at once with its preview. */
  | { kind: "profile"; profile: ProfileRef }
  /** One flat face of a body: the command opens at once, joining the extruded part to that body. */
  | { kind: "face"; face: BodyFaceRef }
  /**
   * Nothing usable (or several areas to choose from): the command opens and asks. refused: the one thing selected was a face that
   * cannot be extruded because it is not flat; the window says so instead of starting.
   */
  | { kind: "none"; refused?: "notPlanar" };

const NONE: ExtrudeSeed = { kind: "none" };

/**
 * The area to start with, from the selection in the 3D view and the step selected in the browser tree or the timeline.
 *
 * The 3D view wins when it names a sketch or an area (the same order as "Zoom auf Auswahl"); otherwise the selected step counts.
 *  - one area selected (it must be in the catalogue): that area
 *  - lines of exactly one sketch selected, or that sketch's step selected: its area when it has exactly one closed area; with several
 *    the command asks, and offers them all (choosing for the user would be a guess)
 *  - lines of several sketches, or nothing of the kind: the command asks
 */
export function extrudeSeed(entries: readonly CatalogueEntry[], treeStepId: string | null, viewSelection: readonly EntityRef[], faces?: FaceLookup): ExtrudeSeed {
  // Faces of bodies: exactly one selected face (and nothing else) is the start; it has to be flat. Anything else with a face in it asks.
  if (viewSelection.some((r) => r.kind === "face")) {
    const [only, ...more] = viewSelection;
    if (only?.kind !== "face" || more.length > 0) return NONE;
    const face = faces?.(only.bodyId, only.faceId);
    if (!face) return NONE;
    return face.plane ? { kind: "face", face: { body: only.bodyId, face: face.name } } : { kind: "none", refused: "notPlanar" };
  }
  const profiles = viewSelection.filter((r) => r.kind === "profile");
  if (profiles.length > 0) {
    const [only, ...more] = profiles;
    if (only?.kind === "profile" && more.length === 0) {
      const known = entries.find((e) => e.sketchId === only.sketchId)?.profiles.some((p) => p.key === only.regionId);
      if (known) return { kind: "profile", profile: { sketchId: only.sketchId, regionId: only.regionId } };
    }
    return NONE;
  }
  const sketches = new Set<string>();
  for (const ref of viewSelection) if (ref.kind === "sketch") sketches.add(ref.sketchId);
  const chosen = sketches.size > 0 ? (sketches.size === 1 ? [...sketches][0]! : null) : treeStepId;
  const profile = choosePreselect(entries, chosen);
  return profile ? { kind: "profile", profile } : NONE;
}

/** The part of the extrude command the key E from a sketch uses: it starts, and says whether it is running. */
export interface ExtrudeStarter {
  begin(start: ExtrudeStart | null): void;
  readonly active: boolean;
}

/**
 * Starts the command from the sketch the user just left and, only when it really started, turns the camera. The command quietly does
 * nothing when the workspace refuses it (another dialog, a gesture or a waiting command holds the preview), and then the view stays
 * where it is: a turned camera with no dialog would look like a bug. Returns whether the command is running.
 */
export function beginFromSketch(command: ExtrudeStarter, start: ExtrudeStart | null, turnCamera: (() => void) | null): boolean {
  command.begin(start);
  if (!command.active) return false;
  turnCamera?.();
  return true;
}
