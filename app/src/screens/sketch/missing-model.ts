// "What is still missing" in plain words: the facts the engine reports about what is still free (SketchView.freedom) turned into
// entries of the palette - a short label ("Lage frei", "Durchmesser frei"), one complete sentence that names the shape ("Kreis 2
// lässt sich noch verschieben ...") and says what to do, and the elements to highlight - plus the state of the small chip the list
// hides behind. Pure: view and translator in, entries out.
import { curveElements } from "../../document/sketch-elements.ts";
import type { Translate } from "../../i18n/core.ts";
import type { SketchView } from "../../model/index.ts";
import { curveFacts, othersUnanalysed, type CurveFact } from "./missing-curves.ts";
import { nameOfElements } from "./shape-name.ts";

export interface MissingEntry {
  /** Stable key of the entry (kind and elements), for React and the tests. */
  key: string;
  /** What the engine reports (SketchView.freedom), or what is read from the points of a spline, a conic or a text (missing-curves.ts). */
  kind: SketchView["freedom"][number]["kind"] | CurveFact["kind"];
  label: string;
  text: string;
  /** What lights up in the view while the entry is hovered, focused or picked, and what a click brings into view. */
  elements: string[];
}

/** How many entries the palette shows before it says "and N more". */
export const MISSING_SHOWN = 4;

type Fact = SketchView["freedom"][number];

/** Whether every line in the list runs along u (horizontal) or along v (vertical) in the sketch; null for neither or a mix. */
function orientation(view: SketchView, ids: readonly string[]): "horizontal" | "vertical" | null {
  let found: "horizontal" | "vertical" | null = null;
  for (const id of ids) {
    const line = view.lines.find((l) => l.id === id);
    const a = view.points.find((p) => p.id === line?.p1);
    const b = view.points.find((p) => p.id === line?.p2);
    if (!line || !a || !b) return null;
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
    const length = Math.hypot(dx, dy);
    const now = dy <= 1e-4 * length ? "horizontal" : dx <= 1e-4 * length ? "vertical" : null;
    if (now === null || (found !== null && found !== now)) return null;
    found = now;
  }
  return found;
}

/** What the fact is about, by the names the user sees (shape-name.ts): one shape by its kind and number, several by their Form. */
function nameOf(t: Translate, view: SketchView, fact: Fact): string {
  return nameOfElements(t, view, fact.elements, t(`sketch.missing.subject.${fact.shape}`));
}

/** What a curve of a fact is: the words of the sentences differ for an arc, an ellipse and an elliptical arc. */
function curveKind(view: SketchView, id: string): "arc" | "ellipseArc" | "ellipse" | "other" {
  if (view.arcs.some((a) => a.id === id)) return "arc";
  if (view.ellipseArcs.some((e) => e.id === id)) return "ellipseArc";
  if (view.ellipses.some((e) => e.id === id)) return "ellipse";
  return "other";
}

function entryOf(t: Translate, view: SketchView, fact: Fact): MissingEntry {
  const key = `${fact.kind}:${fact.elements.join(",")}`;
  const name = nameOf(t, view, fact);
  const base = { key, kind: fact.kind, elements: fact.elements };
  const count = fact.elements.length;
  const first = fact.elements[0] === undefined ? "other" : curveKind(view, fact.elements[0]);
  switch (fact.kind) {
    case "position":
      return {
        ...base,
        label: t("sketch.missing.positionLabel"),
        text: fact.moves === 1 ? t("sketch.missing.positionOne", { name }) : `${t("sketch.missing.positionFirst", { name })} ${t(`sketch.missing.position.${fact.shape}`)}`,
      };
    case "rotation":
      // An arc or an ellipse alone has no line to make horizontal: its words name what turns it.
      if (fact.shape === "arc" || fact.shape === "ellipse") return { ...base, label: t("sketch.missing.rotationLabel"), text: t(`sketch.missing.rotation_${fact.shape}`, { name }) };
      return { ...base, label: t("sketch.missing.rotationLabel"), text: t("sketch.missing.rotation", { name }) };
    case "length": {
      if (fact.shape === "rectangle") {
        const direction = orientation(view, fact.elements);
        if (direction === "horizontal") return { ...base, label: t("sketch.missing.widthLabel"), text: t("sketch.missing.width", { name }) };
        if (direction === "vertical") return { ...base, label: t("sketch.missing.heightLabel"), text: t("sketch.missing.height", { name }) };
        return { ...base, label: t("sketch.missing.sideLabel"), text: t("sketch.missing.side", { name }) };
      }
      return { ...base, label: t("sketch.missing.lengthLabel"), text: count === 1 ? t("sketch.missing.lengthOne", { name }) : t("sketch.missing.lengthMany", { name, count }) };
    }
    case "direction":
      // The turn of the major axis of an ellipse or an elliptical arc against the rest of the shape.
      if (first === "ellipse" || first === "ellipseArc") return { ...base, label: t("sketch.missing.directionLabel"), text: t("sketch.missing.directionEllipse", { name }) };
      return { ...base, label: t("sketch.missing.directionLabel"), text: count === 1 ? t("sketch.missing.directionOne", { name }) : t("sketch.missing.directionMany", { name, count }) };
    case "radius": {
      const arcs = fact.elements.filter((id) => curveKind(view, id) === "arc").length;
      // Circles are told by their diameter (that is what the dimension tool measures by default), arcs by their radius.
      if (arcs === 0) return { ...base, label: t("sketch.missing.radiusLabel"), text: count === 1 ? t("sketch.missing.radiusOne", { name }) : t("sketch.missing.radiusMany", { name, count }) };
      if (arcs === count) return { ...base, label: t("sketch.missing.radiusArcLabel"), text: count === 1 ? t("sketch.missing.radiusArcOne", { name }) : t("sketch.missing.radiusArcMany", { name, count }) };
      return { ...base, label: t("sketch.missing.radiusArcLabel"), text: t("sketch.missing.radiusMixed", { name, count }) };
    }
    case "majorRadius":
      return { ...base, label: t("sketch.missing.majorRadiusLabel"), text: count === 1 ? t("sketch.missing.majorRadiusOne", { name }) : t("sketch.missing.majorRadiusMany", { name, count }) };
    case "minorRadius":
      return { ...base, label: t("sketch.missing.minorRadiusLabel"), text: count === 1 ? t("sketch.missing.minorRadiusOne", { name }) : t("sketch.missing.minorRadiusMany", { name, count }) };
    case "arcLength":
      if (first === "ellipseArc") return { ...base, label: t("sketch.missing.extentEllipseLabel"), text: t("sketch.missing.extentEllipse", { name }) };
      return { ...base, label: t("sketch.missing.arcLengthLabel"), text: count === 1 ? t("sketch.missing.arcLengthOne", { name }) : t("sketch.missing.arcLengthMany", { name, count }) };
    case "slide":
      if (first === "ellipseArc") return { ...base, label: t("sketch.missing.slideEllipseLabel"), text: t("sketch.missing.slideEllipse", { name }) };
      return { ...base, label: t("sketch.missing.slideLabel"), text: count === 1 ? t("sketch.missing.slideOne", { name }) : t("sketch.missing.slideMany", { name, count }) };
    case "point": {
      const centre =
        view.circles.some((c) => c.center === fact.elements[0]) ||
        view.arcs.some((a) => a.center === fact.elements[0]) ||
        view.ellipses.some((e) => e.center === fact.elements[0]) ||
        view.ellipseArcs.some((e) => e.center === fact.elements[0]);
      return centre
        ? { ...base, label: t("sketch.missing.centreLabel"), text: t("sketch.missing.centre", { name }) }
        : { ...base, label: t("sketch.missing.pointLabel"), text: t("sketch.missing.point", { name }) };
    }
  }
}

/** The entry of a fact about a spline, a conic or a text (missing-curves.ts): the curve and the points that are free light up, a click centres them. */
function curveEntryOf(t: Translate, view: SketchView, fact: CurveFact): MissingEntry {
  const fallback = t(fact.kind === "conicPoints" ? "sketch.element.conic" : fact.kind === "textPosition" || fact.kind === "textRotation" ? "sketch.element.text" : "sketch.element.spline");
  const name = nameOfElements(t, view, [fact.curve], fallback);
  const free = fact.kind === "splineShape" ? [] : fact.free;
  const elements = [fact.curve, ...free];
  const base = { key: `${fact.kind}:${elements.join(",")}`, kind: fact.kind, elements };
  switch (fact.kind) {
    case "splinePoints": {
      const text = fact.free.length === 1 ? t("sketch.missing.splinePointsOne", { name }) : fact.free.length === fact.total ? t("sketch.missing.splinePointsAll", { name, count: fact.total }) : t("sketch.missing.splinePointsMany", { name, count: fact.free.length, total: fact.total });
      return { ...base, label: t("sketch.missing.splinePointsLabel"), text };
    }
    case "splineShape":
      return { ...base, label: t("sketch.missing.splineShapeLabel"), text: t("sketch.missing.splineShape", { name }) };
    case "conicPoints":
      return { ...base, label: t("sketch.missing.conicPointsLabel"), text: t("sketch.missing.conicPoints", { name, roles: fact.roles.map((role) => t(`sketch.missing.conicRole.${role}`)).join(", ") }) };
    case "textPosition":
      return { ...base, label: t("sketch.missing.textPositionLabel"), text: t("sketch.missing.textPosition", { name }) };
    case "textRotation":
      return { ...base, label: t("sketch.missing.textRotationLabel"), text: t("sketch.missing.textRotation", { name }) };
  }
}

/** All entries: what the engine reports in its order, then the splines, conics and texts (missing-curves.ts). Empty for a sketch that is fully defined, drawn nothing or not analysed. */
export function missingEntries(t: Translate, view: SketchView): MissingEntry[] {
  return [...view.freedom.map((fact) => entryOf(t, view, fact)), ...curveFacts(view).map((fact) => curveEntryOf(t, view, fact))];
}

export interface MissingList {
  /** Shape and size are fully determined and only the position (moving, turning) is free: said first, as one positive line. */
  onlyPosition: boolean;
  entries: MissingEntry[];
}

export function missingList(t: Translate, view: SketchView): MissingList {
  const entries = missingEntries(t, view);
  return { onlyPosition: view.freedom.length > 0 && view.freedom.every((f) => f.kind === "position" || f.kind === "rotation"), entries };
}

/**
 * Whether the sketch holds splines, conics or text. The engine's analysis of what is free leaves a sketch with one of these three whole
 * unanalysed (no facts at all), so their entries are read from their points (missing-curves.ts) and the other shapes get no entry here.
 * Construction curves count: they are as free as any other.
 */
export function hasUncoveredCurves(view: SketchView): boolean {
  return view.splines.length + view.conics.length + view.texts.length > 0;
}

/**
 * Whether the list owes the note that it cannot say what is missing for the other shapes (sketch.missing.uncovered): the sketch holds a spline,
 * a conic or a text and some other shape can still move without a fact naming it. A sketch of only those curves needs no note, its entries are complete.
 */
export function needsUncoveredNote(view: SketchView): boolean {
  return hasUncoveredCurves(view) && othersUnanalysed(view);
}

/**
 * Whether something is free that the list cannot name: the sketch is solved with degrees of freedom left and the engine reported no fact (a shape
 * too large to analyse, or a constraint the analysis has no equation for). The list then says that and gives the number the chip shows
 * (sketch.missing.notAnalysed). Not for a sketch with splines, conics or text: it has its own sentence.
 */
export function isNotAnalysed(view: SketchView): boolean {
  // Not while a drag or a typed value shows a live state: the engine reports no facts for it.
  return chipState(view).kind === "open" && view.freedom.length === 0 && !hasUncoveredCurves(view) && view.drag === undefined && !view.preview;
}

/**
 * The compact chip the list hides behind (collapsed by default): a neutral count while something is still free, a check when
 * everything is determined, a warning only for a real problem (constraints that contradict or repeat each other, a sketch that
 * cannot be solved). "Position free" is no error, so it never gets the warning. None: nothing drawn yet, no chip.
 */
export type ChipState = { kind: "none" } | { kind: "open"; count: number } | { kind: "full" } | { kind: "problem" };

export function chipState(view: SketchView): ChipState {
  if (view.status === "conflicting" || view.status === "redundant" || view.status === "failed") return { kind: "problem" };
  if (view.points.length === 0 && curveElements(view).length === 0) return { kind: "none" };
  if (view.dof === 0) return { kind: "full" };
  // The entries of the list; with none (an engine without the facts, a sketch it does not analyse) it still says that something is open: count its degrees of freedom.
  const entries = view.freedom.length + curveFacts(view).length;
  return { kind: "open", count: entries > 0 ? entries : view.dof };
}
