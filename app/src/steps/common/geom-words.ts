// The words a function dialog shows for a stored reference (ui/feature-dialog GeomWords): bodies and steps by their names, the origin by the
// names of the browser tree, and an element of a sketch by the name the sketch itself gives it ("Linie 5", "Kreis 3", "Linie in Rechteck 1").
// An internal id (l25, c24, b3) is never part of a text the user sees; one place, so every dialog of the step kinds says it the same way.
import { formOfShapes, formsOf, shapesOf, shapesOfElements } from "../../document/shape-names.ts";
import { elementKindOfId, type ElementKind } from "../../document/element-kind.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { elementWord } from "../../model/index.ts";
import { systemPartName } from "../coordinateSystem/part-words.ts";
import { formName, shapeName } from "../../screens/sketch/shape-name.ts";
import type { GeomWords } from "../../ui/feature-dialog/index.ts";

/** The element kind a shape of one kind is itself (a line shape is its line); the other shapes are made of elements of other kinds. */
const SHAPE_ELEMENT: Readonly<Record<string, ElementKind>> = {
  line: "line",
  centerline: "line",
  circle: "circle",
  arc: "arc",
  ellipse: "ellipse",
  ellipseArc: "ellipseArc",
  spline: "spline",
  conic: "conic",
  point: "point",
  text: "text",
};

/**
 * An element of a sketch in words: the shape when the element is the whole shape ("Linie 5", "Kreis 3"), else its kind in the shape or
 * Form that owns it ("Linie in Rechteck 1", "Punkt in Kreis 3"), else its kind word alone ("Linie"). Fixed and projected references by
 * what they are ("Kante der Fläche").
 */
export function sketchElementName(t: Translate, doc: Pick<HalfCubeDocument, "timeline">, sketchId: string, id: string): string {
  const word = elementWord(t, id);
  const step = doc.timeline.find((f) => f.id === sketchId);
  if (step?.type !== "sketch" || id.startsWith("@")) return word;
  const owners = shapesOfElements(shapesOf(step.sketch), [id]);
  if (owners.length === 1) {
    const owner = owners[0]!;
    const name = shapeName(t, owner);
    return SHAPE_ELEMENT[owner.kind] === elementKindOfId(id) ? name : `${word} ${t("sketch.element.within", { name })}`;
  }
  const form = owners.length > 1 ? formOfShapes(formsOf(step.sketch), owners) : undefined;
  return form ? `${word} ${t("sketch.element.within", { name: formName(t, form.number) })}` : word;
}

/** The name of a timeline step; a step the document does not have is named by its kind, never by its id. */
export function stepNameOf(t: Translate, doc: Pick<HalfCubeDocument, "timeline">, id: string): string {
  return doc.timeline.find((f) => f.id === id)?.name ?? elementWord(t, id);
}

/** The name of a body; a body the document does not have is named by the word for a body, never by its id. */
export function bodyNameOf(t: Translate, doc: Pick<HalfCubeDocument, "components">, id: string): string {
  return doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? t("featureDialog.kind.body");
}

/** The words of the references in the fields of a function dialog. */
export function stepGeomWords(t: Translate, doc: Pick<HalfCubeDocument, "timeline" | "components">): GeomWords {
  const stepName = (id: string) => stepNameOf(t, doc, id);
  return {
    bodyName: (id) => bodyNameOf(t, doc, id),
    stepName,
    kindWord: (kind) => t(`featureDialog.kind.${kind}`),
    originName: (ref) =>
      ref.kind === "originPlane"
        ? t(ref.plane === "xy" ? "main.tree.planeXy" : ref.plane === "xz" ? "main.tree.planeXz" : "main.tree.planeYz")
        : ref.kind === "originAxis"
          ? t(ref.axis === "x" ? "main.tree.axisX" : ref.axis === "y" ? "main.tree.axisY" : "main.tree.axisZ")
          : t("main.tree.origin"),
    systemPartName: (step, part) => systemPartName(t, stepName(step), part),
    sketchName: (sketch, element) => `${stepName(sketch)} · ${sketchElementName(t, doc, sketch, element)}`,
  };
}
