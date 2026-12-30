// How each view of a sheet looks at the model: the fixed sides by their kind, a section across its cutting line, an auxiliary view straight at its face, a detail like the
// view it is taken from. Everything is measured on the whole model in these directions, never on something that was cut or enlarged. Pure functions.
import { isPlainView, takesSections, type PlainViewKind } from "../document/drawings.ts";
import type { DrawingView } from "../document/types.ts";
import { auxiliaryBasis } from "./auxiliary.ts";
import { sectionBasis } from "./section.ts";
import { basisOf, carriesDimensions, type ViewBasis } from "./viewspace.ts";

/** The view a section, a detail or an auxiliary view is taken from; undefined for any other view. */
export const motherOf = (view: DrawingView, views: readonly DrawingView[]): DrawingView | undefined =>
  isPlainView(view) || view.from === undefined ? undefined : views.find((v) => v.id === view.from);

/**
 * Null only for a view whose own one is missing, which no valid document has. `views`: all of its sheet. An auxiliary view looks where its face last did: whoever has asked
 * where the face looks now gives the view and those taken from it with that (followFacing).
 */
export function basisOfView(view: DrawingView, views: readonly DrawingView[]): ViewBasis | null {
  if (isPlainView(view)) return basisOf(view.kind);
  const mother = motherOf(view, views);
  if (!mother) return null;
  if (view.kind === "detail") return mother.kind === "detail" ? null : basisOfView(mother, views);
  if (!takesSections(mother.kind)) return null;
  const from = mother.kind as PlainViewKind;
  return view.cut ? sectionBasis(from, view.cut) : view.facing ? auxiliaryBasis(from, view.facing.last) : null;
}

/** Whether a view takes dimensions: a detail of the pictorial view shows lengths foreshortened like that one. */
export function takesDimensions(view: DrawingView, views: readonly DrawingView[]): boolean {
  const mother = view.kind === "detail" ? motherOf(view, views) : undefined;
  return carriesDimensions(mother ?? view) && basisOfView(view, views) !== null;
}
