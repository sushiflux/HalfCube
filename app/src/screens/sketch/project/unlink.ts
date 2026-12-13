// "Verknüpfung lösen" (a projection is linked by default; unlinking turns what it brought in into own fixed geometry of the
// sketch). Works on the selection of the select tool: every selected projected element that came from a projection unlinks the source it
// came from (the editor does the work, model/sketch-projections.ts); several sources are ONE undo step.
import type { EditOutcome, SketchEditor, SketchView } from "../../../model/editors.ts";
import { projectionOf } from "../../../model/sketch-projections.ts";

/** The selected ids that came from a projection of the sketch (the face's own edges and corners did not), in selection order. */
export function unlinkableIds(view: SketchView, ids: readonly string[]): string[] {
  return ids.filter((id) => projectionOf(view.projected, id) !== null);
}

/** One selected id per projection source (the elements of one source are handled together), in selection order. */
export function onePerSource(view: SketchView, ids: readonly string[]): string[] {
  const seen = new Set<string>();
  return unlinkableIds(view, ids).filter((id) => {
    const at = projectionOf(view.projected, id)!;
    const key = `${at.projection}/${at.source}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Unlinks the sources of the selected projected elements; refused (unlinkNotLinked) when none of them came from a projection. */
export async function unlinkSelection(editor: SketchEditor, ids: readonly string[]): Promise<EditOutcome> {
  const unlink = editor.unlinkProjected?.bind(editor);
  const targets = onePerSource(editor.getView(), ids);
  if (!unlink || targets.length === 0) {
    return { ok: false, reason: "invalid", message: "Nothing selected came from a projection of the sketch.", code: "unlinkNotLinked" };
  }
  if (targets.length === 1) return unlink(targets[0]!);
  return editor.group(async () => {
    let last: EditOutcome = { ok: true };
    for (const id of targets) {
      // An element of a source unlinked a moment ago is no longer projected.
      if (projectionOf(editor.getView().projected, id) === null) continue;
      last = await unlink(id);
      if (!last.ok) return last;
    }
    return last;
  });
}
