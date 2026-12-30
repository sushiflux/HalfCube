// Which things of the view get a look. A click in the render workspace means: the whole body, because that is what gets a surface. Another click on the same body takes the face under the pointer; with
// Shift or Ctrl more faces of it follow. Pure.
import { combineSelection, type CombineMode } from "../../../viewport/select-model.ts";
import type { SceneRef } from "../../../viewport/scene-id.ts";
import { refKey } from "../../../viewport/types.ts";

export function wholeBody(hit: SceneRef, before: readonly SceneRef[], mode: CombineMode): readonly SceneRef[] {
  if (hit.kind !== "face" && hit.kind !== "edge" && hit.kind !== "vertex") return [hit];
  const own = before.length > 0 && before.every((r) => (r.kind === "face" || (r.kind === "body" && mode === "replace")) && r.bodyId === hit.bodyId);
  return hit.kind === "face" && own ? [hit] : [{ kind: "body", bodyId: hit.bodyId }];
}

/** The selection as the looks take it: faces of one body stay faces, anything else of a body stands for the whole body. The same list when nothing changes. */
export function wholeBodies(refs: readonly SceneRef[]): readonly SceneRef[] {
  const first = refs[0];
  if (first?.kind === "face" && refs.every((r) => r.kind === "face" && r.bodyId === first.bodyId)) return refs;
  if (!refs.some((r) => r.kind === "face" || r.kind === "edge" || r.kind === "vertex")) return refs;
  const whole = refs.map((r): SceneRef => (r.kind === "face" || r.kind === "edge" || r.kind === "vertex" ? { kind: "body", bodyId: r.bodyId } : r));
  return combineSelection([], whole, "replace");
}

/** Another click with Ctrl or Shift: what is there already goes, what is not is added. */
export function toggled(before: readonly SceneRef[], refs: readonly SceneRef[]): SceneRef[] {
  const have = new Set(before.map(refKey));
  return combineSelection(before, refs, refs.every((r) => have.has(refKey(r))) ? "remove" : "add");
}
