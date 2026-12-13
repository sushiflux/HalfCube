// "Als Referenzmaß" / "Als treibendes Maß": which selected dimension the card under the hint line can switch, and what it says. Pure.
import type { SketchDimensionView, SketchView } from "../../model/index.ts";

/**
 * The dimension the switch card acts on: the selection is exactly one dimension. An offset dimension is never offered, it always drives
 * (it is the distance a copy was made at, SketchEditor.setDriving refuses it as a reference dimension).
 */
export function switchableDimension(view: SketchView, selection: readonly string[]): SketchDimensionView | null {
  if (selection.length !== 1) return null;
  const d = view.dimensions.find((x) => x.id === selection[0]);
  return d && d.kind !== "offset" ? d : null;
}

/** The card's texts for a dimension: a driving one is offered as reference dimension and the other way round. */
export function switchTexts(d: Pick<SketchDimensionView, "driving">): { label: "sketch.dim.asReference" | "sketch.dim.asDriving"; hint: "sketch.dim.asReferenceHint" | "sketch.dim.asDrivingHint" } {
  return d.driving ? { label: "sketch.dim.asReference", hint: "sketch.dim.asReferenceHint" } : { label: "sketch.dim.asDriving", hint: "sketch.dim.asDrivingHint" };
}
