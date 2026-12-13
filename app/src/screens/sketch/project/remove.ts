// "Projektion entfernen" and the Delete key on projected geometry. A projected element is no element of the sketch: what Delete takes away is
// the projection source it came from (the editor does the work, model/sketch-projections.ts), with everything that source brought in. Works on
// the selection of the select tool; several sources, or sources together with the sketch's own elements, are ONE undo step.
import { isProjectedId } from "../../../document/types.ts";
import type { EditOutcome, SketchEditor } from "../../../model/editors.ts";
import { projectionOf } from "../../../model/sketch-projections.ts";
import { onePerSource } from "./unlink.ts";

/**
 * Removes the projection sources of the selected projected elements; refused (removeNotProjected) when none of them came from a projection.
 * A refusal of one source (a dimension that formulas use) leaves what went before it in the same undo step, like every group: the document
 * holds exactly the edits that went through.
 */
export async function removeProjectedSelection(editor: SketchEditor, ids: readonly string[]): Promise<EditOutcome> {
  const remove = editor.removeProjected?.bind(editor);
  const targets = onePerSource(editor.getView(), ids);
  if (!remove || targets.length === 0) {
    return { ok: false, reason: "invalid", message: "Nothing selected came from a projection of the sketch.", code: "removeNotProjected" };
  }
  if (targets.length === 1) return remove(targets[0]!);
  return editor.group(() => removeSources(editor, targets));
}

/** The Delete key: the sketch's own selected elements and the projection sources of the selected projected ones, in ONE undo step. */
export async function deleteSelection(editor: SketchEditor, ids: readonly string[]): Promise<EditOutcome> {
  const own = ids.filter((id) => !isProjectedId(id));
  const view = editor.getView();
  const targets = onePerSource(view, ids);
  // Nothing from a projection: the plain removal. Only the face's own edges and corners selected: nothing can go, and the refusal says why.
  if (targets.length === 0) {
    if (own.length === 0 && ids.length > 0 && editor.removeProjected) return editor.removeProjected(ids[0]!);
    return editor.remove([...ids]);
  }
  if (own.length === 0) return removeProjectedSelection(editor, ids);
  return editor.group(async () => {
    const projections = await removeSources(editor, targets);
    if (!projections.ok) return projections;
    return editor.remove(own);
  });
}

async function removeSources(editor: SketchEditor, targets: readonly string[]): Promise<EditOutcome> {
  let last: EditOutcome = { ok: true };
  for (const id of targets) {
    // An element of a source removed a moment ago is gone with it.
    if (projectionOf(editor.getView().projected, id) === null) continue;
    last = await editor.removeProjected!(id);
    if (!last.ok) return last;
  }
  return last;
}
