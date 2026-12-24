// The inner steps of a sketch as the timeline lists them (a sketch is ONE timeline step; what is inside it is listed under it, in the order
// it was made). The document records them (sketch.steps), so a rectangle is one inner step, not four lines and four constraints.
import { idNumber } from "../../document/id-number.ts";
import { isDimension } from "../../document/index.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import type { ShapeKind } from "../../document/shape-names.ts";
import type { ConstraintKind, SketchConstraint, SketchData, SketchFeature, SketchLine } from "../../document/types.ts";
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

const orderOf = (id: string): number => idNumber(id) ?? Number.MAX_SAFE_INTEGER;

/** The elements of one sketch by id: naming its inner steps must not search the lists again for each of them. */
interface Lookup {
  lines: ReadonlyMap<string, SketchLine>;
  circles: ReadonlySet<string>;
  /** The other curves, each with its number among those of its kind (the number it has when no step names it). */
  curves: ReadonlyMap<string, { kind: ShapeKind; number: number }>;
  constraints: ReadonlyMap<string, SketchConstraint>;
  /** The number each recorded step has among those of its kind, for a step that carries none. */
  steps: ReadonlyMap<string, number>;
}

function lookupOf(s: SketchData): Lookup {
  const curves = new Map<string, { kind: ShapeKind; number: number }>();
  const curveCount = new Map<string, number>();
  for (const c of curveElements(s)) {
    const number = (curveCount.get(c.kind) ?? 0) + 1;
    curveCount.set(c.kind, number);
    curves.set(c.id, { kind: c.kind as ShapeKind, number });
  }
  const steps = new Map<string, number>();
  const stepCount = new Map<string, number>();
  for (const step of s.steps ?? []) {
    const number = (stepCount.get(step.kind) ?? 0) + 1;
    stepCount.set(step.kind, number);
    steps.set(step.id, number);
  }
  return { lines: new Map(s.lines.map((l) => [l.id, l])), circles: new Set(s.circles.map((c) => c.id)), curves, constraints: new Map(s.constraints.map((c) => [c.id, c])), steps };
}

/** One entry for an element that belongs to no recorded step (documents from before the steps were recorded). */
function elementSubStep(s: SketchData, lookup: Lookup, id: string, text: TimelineText): SubStep | null {
  const line = lookup.lines.get(id);
  if (line) return line.construction ? { id, kind: "construction", glyph: "line", label: text.construction } : { id, kind: "line", glyph: "line", label: text.line };
  if (lookup.circles.has(id)) return { id, kind: "circle", glyph: "circle", label: text.circle };
  // Arcs, ellipses and the others exist only in documents that have steps; an element of theirs without one is listed by its kind.
  const curve = lookup.curves.get(id);
  if (curve) return { id, kind: curve.kind, glyph: glyphOfShape[curve.kind], label: text.shape(curve.kind, curve.number) };
  const c = lookup.constraints.get(id);
  if (!c) return null;
  if (isDimension(c)) return { id, kind: c.driving ? "dimension" : "reference", glyph: "dimension", label: text.dimension(c) };
  return { id, kind: "constraint", glyph: constraintGlyph[c.kind] ?? "cFix", label: text.constraint(s, c.kind, c.refs) };
}

// Every change lists the whole timeline again, and naming the inner steps of a large sketch takes long: a sketch that did not change
// keeps its list. The key is the words (another language or other document units are another text object) and the sketch data:
// documents are never changed in place, so a sketch that changed, also through a parameter or a formula, is another object.
const listed = new WeakMap<TimelineText, WeakMap<SketchData, SubStep[]>>();

/**
 * The steps inside a sketch, in the order they were made. The document records them (sketch.steps): a rectangle is ONE step
 * with its four lines and constraints as members. Elements that no step knows (older documents, which have no record) are
 * listed one entry each, in the order of their ids; the id numbers come from one counter that never goes backwards.
 */
export function sketchSubSteps(feature: SketchFeature, text: TimelineText): SubStep[] {
  let bySketch = listed.get(text);
  if (!bySketch) listed.set(text, (bySketch = new WeakMap()));
  let subs = bySketch.get(feature.sketch);
  if (!subs) bySketch.set(feature.sketch, (subs = listSubSteps(feature.sketch, text)));
  return subs;
}

function listSubSteps(s: SketchData, text: TimelineText): SubStep[] {
  const lookup = lookupOf(s);
  const keyed: { key: number; sub: SubStep }[] = [];
  const covered = new Set<string>();
  for (const step of s.steps ?? []) {
    for (const m of step.members) covered.add(m);
    const key = Math.min(...step.members.map(orderOf), orderOf(step.id));
    const first = (letter: string) => step.members.find((m) => m.startsWith(letter));
    let sub: SubStep | null = null;
    switch (step.kind) {
      case "line": {
        const id = first("l");
        const line = id ? lookup.lines.get(id) : undefined;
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
        const number = step.number ?? lookup.steps.get(step.id)!;
        sub = { id: step.id, kind, glyph: glyphOfShape[kind], label: text.shape(kind, number) };
        break;
      }
      case "constraint": {
        const id = step.members.find((m) => {
          const c = lookup.constraints.get(m);
          return c !== undefined && !isDimension(c);
        });
        const c = id === undefined ? undefined : lookup.constraints.get(id);
        if (c) sub = { id: step.id, kind: "constraint", glyph: constraintGlyph[c.kind] ?? "cFix", label: text.constraint(s, c.kind, c.refs) };
        break;
      }
      case "dimension": {
        const id = step.members.find((m) => {
          const c = lookup.constraints.get(m);
          return c !== undefined && isDimension(c);
        });
        const e = id ? elementSubStep(s, lookup, id, text) : null;
        if (e) sub = { ...e, id: step.id };
        break;
      }
    }
    if (sub) keyed.push({ key, sub });
  }
  const loose = [...curveElements(s).map((c) => c.id), ...s.constraints.map((c) => c.id)].filter((id) => !covered.has(id));
  for (const id of loose) {
    const sub = elementSubStep(s, lookup, id, text);
    if (sub) keyed.push({ key: orderOf(id), sub });
  }
  return keyed.sort((a, b) => a.key - b.key).map((k) => k.sub);
}
