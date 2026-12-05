// The inner steps of a sketch as the timeline lists them (a sketch is ONE timeline step; what is inside it is listed under it, in the order
// it was made). The document records them (sketch.steps), so a rectangle is one inner step, not four lines and four constraints.
import { isDimension } from "../../document/index.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import type { ShapeKind } from "../../document/shape-names.ts";
import type { ConstraintKind, SketchFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";
import type { SubStep, TimelineText } from "../../screens/main/timeline-model.ts";

const glyphOfConstraint = {
  coincident: "cCoincident",
  pointOnCurve: "cOnCurve",
  horizontal: "cHorizontal",
  vertical: "cVertical",
  parallel: "cParallel",
  perpendicular: "cPerpendicular",
  equal: "cEqual",
  fix: "cFix",
  tangent: "conTangent",
  midpoint: "conMidpoint",
  concentric: "conConcentric",
  collinear: "conCollinear",
  symmetric: "conSymmetric",
  curvature: "conCurvature",
  polygon: "conPolygon",
} as const satisfies Record<ConstraintKind, GlyphName>;
/** The symbol of each constraint kind (a kind the protocol adds does not compile until it has one). Indexed by any string: an unknown kind has none. */
export const constraintGlyph: Readonly<Record<string, GlyphName>> = glyphOfConstraint;

/**
 * The symbol of each kind of shape step in the timeline: the symbol of the tool that draws it (a line, rectangle and circle have their
 * own). One table, so a new kind of shape needs one entry here and no case below.
 */
const glyphOfShape = {
  line: "line",
  rectangle: "rectangle",
  circle: "circle",
  centerline: "toolCenterline",
  arc: "toolArc3P",
  polygon: "toolPolygonOuter",
  slot: "toolSlotCenters",
  ellipse: "toolEllipse",
  spline: "toolSplineFit",
  conic: "toolConic",
  point: "toolPoint",
  text: "toolText",
  mirror: "toolSketchMirror",
  pattern: "toolSketchPatternRect",
  trim: "toolTrim",
  extend: "toolExtend",
  break: "toolBreak",
  fillet: "toolSketchFillet",
  chamfer: "toolSketchChamfer",
  blend: "toolBlend",
  offset: "toolOffset",
  // Copy has its own symbol: the original stays solid, the copy is accent.
  copy: "toolSketchCopy",
  // The elliptical arc has its own symbol.
  ellipseArc: "toolEllipseArc",
} as const satisfies Record<ShapeKind, GlyphName>;

const idNumber = (id: string): number => {
  const n = Number(id.slice(1));
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
};

/** One entry for an element that belongs to no recorded step (documents from before the steps were recorded). */
function elementSubStep(feature: SketchFeature, id: string, text: TimelineText): SubStep | null {
  const s = feature.sketch;
  const line = s.lines.find((l) => l.id === id);
  if (line) return line.construction ? { id, kind: "construction", glyph: "line", label: text.construction } : { id, kind: "line", glyph: "line", label: text.line };
  if (s.circles.some((c) => c.id === id)) return { id, kind: "circle", glyph: "circle", label: text.circle };
  // Arcs, ellipses and the others exist only in documents that have steps; an element of theirs without one is listed by its kind.
  const curve = curveElements(s).find((c) => c.id === id);
  if (curve) {
    const kind = curve.kind as ShapeKind;
    return { id, kind, glyph: glyphOfShape[kind], label: text.shape(kind, 1 + curveElements(s).filter((c) => c.kind === curve.kind).findIndex((c) => c.id === id)) };
  }
  const c = s.constraints.find((x) => x.id === id);
  if (!c) return null;
  if (isDimension(c)) return { id, kind: c.driving ? "dimension" : "reference", glyph: "dimension", label: text.dimension(c) };
  return { id, kind: "constraint", glyph: constraintGlyph[c.kind] ?? "cFix", label: text.constraint(s, c.kind, c.refs) };
}

/**
 * The steps inside a sketch, in the order they were made. The document records them (sketch.steps): a rectangle is ONE step
 * with its four lines and constraints as members. Elements that no step knows (older documents, which have no record) are
 * listed one entry each, in the order of their ids; the id numbers come from one counter that never goes backwards.
 */
export function sketchSubSteps(feature: SketchFeature, text: TimelineText): SubStep[] {
  const s = feature.sketch;
  const keyed: { key: number; sub: SubStep }[] = [];
  const covered = new Set<string>();
  for (const step of s.steps ?? []) {
    for (const m of step.members) covered.add(m);
    const key = Math.min(...step.members.map(idNumber), idNumber(step.id));
    const first = (letter: string) => step.members.find((m) => m.startsWith(letter));
    let sub: SubStep | null = null;
    switch (step.kind) {
      case "line": {
        const id = first("l");
        const line = id ? s.lines.find((l) => l.id === id) : undefined;
        const name = step.number !== undefined ? text.shape("line", step.number) : null;
        sub = line?.construction
          ? { id: step.id, kind: "construction", glyph: "line", label: name ? text.constructionNamed(name) : text.construction }
          : { id: step.id, kind: "line", glyph: "line", label: name ?? text.line };
        break;
      }
      case "rectangle":
        sub = { id: step.id, kind: "rectangle", glyph: "rectangle", label: step.number !== undefined ? text.shape("rectangle", step.number) : text.rectangle };
        break;
      case "circle":
        sub = { id: step.id, kind: "circle", glyph: "circle", label: step.number !== undefined ? text.shape("circle", step.number) : text.circle };
        break;
      case "centerline":
      case "arc":
      case "polygon":
      case "slot":
      case "ellipse":
      case "spline":
      case "conic":
      case "point":
      case "text":
      case "mirror":
      case "pattern":
      case "trim":
      case "extend":
      case "break":
      case "fillet":
      case "chamfer":
      case "blend":
      case "offset":
      case "copy":
      case "ellipseArc": {
        // Every other shape: its tool's symbol and its numbered name. These kinds are always numbered when the editor writes them; a step
        // without a number takes its place among the steps of its kind, the number the document would give it.
        const kind = step.kind;
        const number = step.number ?? 1 + (s.steps ?? []).filter((x) => x.kind === kind).findIndex((x) => x.id === step.id);
        sub = { id: step.id, kind, glyph: glyphOfShape[kind], label: text.shape(kind, number) };
        break;
      }
      case "constraint": {
        const id = step.members.find((m) => s.constraints.some((c) => c.id === m && !isDimension(c)));
        const c = s.constraints.find((x) => x.id === id);
        if (c) sub = { id: step.id, kind: "constraint", glyph: constraintGlyph[c.kind] ?? "cFix", label: text.constraint(s, c.kind, c.refs) };
        break;
      }
      case "dimension": {
        const id = step.members.find((m) => s.constraints.some((c) => c.id === m && isDimension(c)));
        const e = id ? elementSubStep(feature, id, text) : null;
        if (e) sub = { ...e, id: step.id };
        break;
      }
    }
    if (sub) keyed.push({ key, sub });
  }
  const loose = [...curveElements(s).map((c) => c.id), ...s.constraints.map((c) => c.id)].filter((id) => !covered.has(id));
  for (const id of loose) {
    const sub = elementSubStep(feature, id, text);
    if (sub) keyed.push({ key: idNumber(id), sub });
  }
  return keyed.sort((a, b) => a.key - b.key).map((k) => k.sub);
}
