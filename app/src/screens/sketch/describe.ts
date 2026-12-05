// Names of sketch elements in messages, tooltips and labels: "Parallel: Rechteck 1, Linie 3", "d3 · 40 mm". Shapes carry their numbered
// names (shape-name.ts), dimensions their automatic name d<number>; an internal element id (l4, k5, d12) is never part of a text.
// The describer works on the small structural shape both the live view (SketchView) and a stored sketch (describeSketchData) have.
import { angleNumberText, lengthNumberText } from "../../document/display.ts";
import { formatQuantity, formsOf, isDimension, parameterName, shapesOf, type Form, type Shape } from "../../document/index.ts";
import type { DimensionKind, DocumentSettings, HalfCubeDocument, Quantity, SketchData } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { elementIds } from "../../document/sketch-elements.ts";
import { formatNumber } from "./geometry.ts";
import { refsText } from "./shape-name.ts";

export function dimensionKindLabel(t: Translate, kind: DimensionKind): string {
  return t(`sketch.dim.${kind}`);
}

/** What the describer needs of a sketch. SketchView satisfies it as it is. */
export interface DescribedSketch {
  shapes: readonly Shape[];
  forms: readonly Form[];
  constraints: readonly { id: string; kind: string; refs: readonly string[] }[];
  dimensions: readonly DescribedDimension[];
}

export interface DescribedDimension {
  id: string;
  kind: DimensionKind;
  refs: readonly string[];
  number?: number | undefined;
  value: Quantity;
  driving: boolean;
  /** Reference dimensions: the measured value (mm or deg). */
  measured?: number | undefined;
}

/** A stored sketch (document) in the shape the describer reads. */
export function describeSketchData(sketch: SketchData): DescribedSketch {
  return {
    shapes: shapesOf(sketch),
    forms: formsOf(sketch),
    constraints: sketch.constraints.filter((c) => !isDimension(c)),
    dimensions: sketch.constraints.filter(isDimension),
  };
}

/**
 * The text of a dimension label: "60", "30°", "Ø40", "R5"; a reference dimension in brackets. With the document settings the length is
 * in the document unit (no unit symbol: the label stays short) with the document's decimals.
 */
export function dimensionText(kind: DimensionKind, value: number, decimalComma: boolean, reference: boolean, settings?: DocumentSettings): string {
  const n = settings ? (kind === "angle" ? angleNumberText(value, settings, decimalComma) : lengthNumberText(value, settings, decimalComma)) : formatNumber(value, decimalComma);
  const text = kind === "angle" ? `${n}°` : kind === "diameter" ? `Ø${n}` : kind === "radius" ? `R${n}` : n;
  return reference ? `(${text})` : text;
}

/**
 * "40 mm", "30°", "Ø40 mm", "R5 mm"; a reference dimension in brackets. With the document settings the length is in the document
 * unit and both numbers have the document's decimals ("1,575 in"); without them it is mm with up to three decimals.
 */
export function dimensionValueText(d: Pick<DescribedDimension, "kind" | "value" | "driving" | "measured">, decimalComma: boolean, settings?: DocumentSettings): string {
  const value = d.driving ? d.value.value : (d.measured ?? d.value.value);
  const prefix = d.kind === "diameter" ? "Ø" : d.kind === "radius" ? "R" : "";
  let text: string;
  if (settings) {
    text = `${prefix}${formatQuantity({ value, unit: d.kind === "angle" ? "deg" : "mm" }, decimalComma, settings)}`;
  } else {
    const n = formatNumber(value, decimalComma);
    text = d.kind === "angle" ? `${n}°` : `${prefix}${n} mm`;
  }
  return d.driving ? text : `(${text})`;
}

/** The name of a dimension for the user: d3, never its id (a dimension that is not numbered yet is named by its kind). */
export function dimensionLabelName(t: Translate, d: Pick<DescribedDimension, "kind" | "number">): string {
  return d.number !== undefined ? parameterName(d.number) : dimensionKindLabel(t, d.kind);
}

/** "d3 · 40 mm": the text of a dimension in the timeline, in tooltips and in messages. */
export function dimensionLabel(t: Translate, d: DescribedDimension, decimalComma: boolean, settings?: DocumentSettings): string {
  return `${dimensionLabelName(t, d)} · ${dimensionValueText(d, decimalComma, settings)}`;
}

/**
 * A constraint in words, with what it holds together: "Parallel: Rechteck 1, Linie 3". A polygon names its circle and every side (up to a hundred
 * lines): each name is told once, so a polygon of one shape reads "Polygon: Polygon 1" and not a list of its sides.
 */
export function constraintLabel(t: Translate, sketch: Pick<DescribedSketch, "shapes" | "forms">, kind: string, refs: readonly string[]): string {
  const word = t(`main.timeline.constraints.${kind as "coincident"}`);
  const named = kind === "polygon" ? onePerName(t, sketch, refs) : refs;
  const what = refsText(t, sketch, named);
  return what === "" ? word : `${word}: ${what}`;
}

/** The references with the ones that would be named the same left out (the first of each name stays). */
function onePerName(t: Translate, sketch: Pick<DescribedSketch, "shapes" | "forms">, refs: readonly string[]): string[] {
  const seen = new Set<string>();
  return refs.filter((id) => {
    const name = refsText(t, sketch, [id]);
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}

/** Whether the sketch knows this constraint or dimension (the engine names the proposed dimension while solving, before it exists). */
export function knowsConstraint(sketch: Pick<DescribedSketch, "constraints" | "dimensions">, id: string): boolean {
  return sketch.constraints.some((c) => c.id === id) || sketch.dimensions.some((d) => d.id === id);
}

export function describeElement(t: Translate, sketch: DescribedSketch, id: string, decimalComma: boolean, settings?: DocumentSettings): string {
  const constraint = sketch.constraints.find((c) => c.id === id);
  if (constraint) return constraintLabel(t, sketch, constraint.kind, constraint.refs);
  const dimension = sketch.dimensions.find((d) => d.id === id);
  if (dimension) return dimensionLabel(t, dimension, decimalComma, settings);
  // A point, line or circle: the name of the shape that owns it; the fixed references and anything unknown by their kind word.
  return refsText(t, sketch, [id]);
}

/**
 * Any id of the document in words, for problems that name elements of other steps: a timeline step by its name, an element of a
 * sketch by the same names the sketch uses (ids are unique in the whole document). An id the document does not know is named by
 * its kind, never shown.
 */
export function describeDocumentId(t: Translate, doc: HalfCubeDocument, id: string, decimalComma: boolean): string {
  const feature = doc.timeline.find((f) => f.id === id);
  if (feature) return feature.name;
  for (const f of doc.timeline) {
    if (f.type !== "sketch") continue;
    const s = f.sketch;
    const there = elementIds(s).includes(id);
    if (there) return describeElement(t, describeSketchData(s), id, decimalComma, doc.settings);
  }
  return refsText(t, { shapes: [], forms: [] }, [id]);
}
