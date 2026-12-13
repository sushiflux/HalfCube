// The eye of a body in the browser tree: the field `visible` of a body (it exists since the first document format, and a body is made with it
// on). A hidden body is left out of the 3D view (not drawn, not pickable, not cut by a section, not fitted), but it stays in the model: every
// step that uses it still builds, it is still in the bill of materials, and the export dialog starts with it unticked. The engine never reads
// the field (it is display only, like `transparency`), so a change of it asks the engine for nothing. Setting it is one undo step for any
// number of bodies, and setting what is set already changes nothing (no undo step, the document stays clean). A component has no eye of its
// own here: it is a shortcut for all of its bodies. Pure functions, tested in Node.
import { resolveTransparencyTargets, type TransparencyTargets } from "./body-transparency.ts";
import type { DocumentStore } from "./store.ts";
import type { HalfCubeDocument } from "./types.ts";

/** What the user asked for: single bodies and whole components (the same targets as the transparency command). */
export type BodyVisibleTargets = TransparencyTargets;

/** The ids of the bodies the document hides, in the order it lists them. */
export function hiddenBodyIds(doc: Pick<HalfCubeDocument, "components">): string[] {
  return doc.components.flatMap((c) => c.bodies.filter((b) => !b.visible).map((b) => b.id));
}

/**
 * The document with the given bodies shown or hidden. Components and bodies that do not change keep their identity; when nothing changes the
 * same document comes back, so a caller can tell "nothing changed" by identity.
 */
export function withBodyVisible(doc: HalfCubeDocument, bodyIds: readonly string[], visible: boolean): HalfCubeDocument {
  const ids = new Set(bodyIds);
  let changed = false;
  const components = doc.components.map((component) => {
    let touched = false;
    const bodies = component.bodies.map((body) => {
      if (!ids.has(body.id) || body.visible === visible) return body;
      touched = true;
      return { ...body, visible };
    });
    if (!touched) return component;
    changed = true;
    return { ...component, bodies };
  });
  return changed ? { ...doc, components } : doc;
}

export type SetBodyVisibleResult =
  | { ok: true; changed: boolean; bodies: string[]; visible: boolean }
  | { ok: false; reason: "unknown_target"; kind: "body" | "component"; id: string };

/** Shows or hides the bodies the targets stand for as one undo step; an unknown id changes nothing. */
export function setBodyVisible(store: DocumentStore, targets: BodyVisibleTargets, visible: boolean): SetBodyVisibleResult {
  const before = store.getSnapshot();
  const resolved = resolveTransparencyTargets(before, targets);
  if (!resolved.ok) return { ok: false, reason: "unknown_target", kind: resolved.kind, id: resolved.unknown };
  const next = withBodyVisible(before, resolved.bodyIds, visible);
  if (next === before) return { ok: true, changed: false, bodies: resolved.bodyIds, visible };
  store.commit(next);
  return { ok: true, changed: true, bodies: resolved.bodyIds, visible };
}
