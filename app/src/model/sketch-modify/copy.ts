// Copies what is selected, turned and shifted (the Move tool with the switch "copy"): new points and curves of the same kinds, laid at the target.
// The copy takes along the constraints and dimensions whose every reference is among the copied elements and that still hold on the moved copy
// (a horizontal line turned by 30 degrees is no longer horizontal, so that constraint stays behind), and every reference dimension among them (it
// binds nothing); those to the rest of the sketch stay with the source. A dimension keeps its value and its formula; a formula that names a dimension that is copied too names the copy of it, so the copy follows
// its own dimensions and, for any other name, the same parameter or dimension as the source. A pattern that is selected whole is copied as a
// new pattern with its own copies; a copy of a pattern that is chosen without its source is copied as an ordinary element. Projected geometry is
// copied as ordinary geometry. The copy is the step "copy" of the sketch.
import { dimensionName } from "../../document/parameter-names.ts";
import { nameKey, parseExpression } from "../../document/expressions.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import { isDimension, type Dimension, type GeometricConstraint, type Quantity, type SketchPattern } from "../../document/types.ts";
import type { ProjectedGeometry } from "../../engine/generated/protocol.ts";
import { patternRoom, MAX_PATTERN_COPIED_VALUES } from "../pattern-values.ts";
import type { ModifyDraft, ModifyModule } from "../sketch-modify.ts";
import { defineModifyCommand } from "../sketch-modify.ts";
import { circularInstances, copySources, rectangularInstances, type Transform } from "../sketch-relations.ts";
import { Invalid } from "../sketch-shape.ts";
import { checkMotion, chooseElements, isStill, moveBy, place, type P } from "../sketch-transform.ts";
import { motionOfMove, moveInput, moveParams, type MoveInput } from "./move.ts";
import { array, object, string } from "../../commands/params.ts";

export interface CopyInput extends MoveInput {
  /** The edges of the face the sketch lies on, when projected geometry is among the ids (the tool takes them from its view). Without them it is refused. */
  projected?: ProjectedGeometry;
}

declare module "../sketch-modify.ts" {
  interface ModifyInputs {
    copy: CopyInput;
  }
}

const IDENTITY: Transform = { kind: "translate", dx: 0, dy: 0 };

/** The expression with the names of dimensions that were copied replaced by the names of their copies (positions of the other names stay). */
function renamed(expression: string, names: ReadonlyMap<string, string>): string {
  const parsed = parseExpression(expression);
  if (!parsed.ok) return expression;
  let text = expression;
  for (const r of [...parsed.references].sort((a, b) => b.position - a.position)) {
    const to = names.get(r.key);
    if (to !== undefined) text = `${text.slice(0, r.position)}${to}${text.slice(r.position + r.length)}`;
  }
  return text;
}

const keepFormula = (q: Quantity, names: ReadonlyMap<string, string>): Quantity => (q.expression === undefined ? { ...q } : { ...q, expression: renamed(q.expression, names) });

const copy: ModifyModule<"copy"> = {
  id: "copy",
  step: "copy",
  apply(draft: ModifyDraft, input) {
    const sketch = draft.sketch;
    const chosen = chooseElements(sketch, input.ids, "copy");
    const motion = motionOfMove(input);
    // A copy on its source: its points would lie on the points that are there.
    if (isStill(motion)) throw new Invalid("A copy needs a shift or a turn, else it lies on its source.", "copyNoMove");
    const verdicts = checkMotion(sketch, chosen, motion);
    const constraints = [...sketch.constraints];
    const at = new Map(sketch.points.map((p) => [p.id, [p.x, p.y] as P] as const));

    // 1. The copies of the points and curves, first on their sources, then moved to the target.
    const made = copySources(draft, chosen.sources, IDENTITY, { mirror: false }) as string[];
    const curves = new Map(curveElements(sketch).map((c) => [c.id, c] as const));
    const idMap = new Map<string, string>();
    const pointMap = new Map<string, string>();
    chosen.sources.forEach((source, i) => {
      const copyId = made[i]!;
      idMap.set(source, copyId);
      const a = curves.get(source);
      const b = curves.get(copyId);
      if (a && b) a.points.forEach((p, k) => pointMap.set(p, b.points[k]!));
      else pointMap.set(source, copyId);
    });
    place(sketch, new Map([...pointMap].map(([old, now]) => [now, moveBy(motion, at.get(old)!)] as const)));

    // The tool hands the face's edges over; a command or a script cannot, so the draft's own are read (the same edges of the same face).
    copyProjected(draft, chosen.projected, input.projected ?? draft.projected ?? undefined, (p) => moveBy(motion, p));

    // 2. The constraints and dimensions that lie wholly inside the selection and hold on the moved copy, and the reference dimensions that lie
    //    wholly inside it (they bind nothing, the engine only measures them, so they always go along).
    const refOf = (id: string): string | undefined => idMap.get(id) ?? pointMap.get(id);
    const goesAlong = (c: (typeof constraints)[number]): boolean => verdicts.kept.has(c.id) || (isDimension(c) && !c.driving);
    const inside = constraints.filter((c) => c.refs.length > 0 && goesAlong(c) && c.refs.every((r) => refOf(r) !== undefined));
    const names = new Map<string, string>();
    const dimensions: { old: Dimension; id: string }[] = [];
    /** The polygons whose sides follow a formula: it names the copied dimensions once those have their names. */
    const counted: string[] = [];
    for (const c of inside) {
      const refs = c.refs.map((r) => refOf(r)!);
      if (!isDimension(c)) {
        const id = draft.constraint(c.kind, refs, c.sidesExpression === undefined ? {} : { sidesExpression: c.sidesExpression });
        if (c.sidesExpression !== undefined) counted.push(id);
        continue;
      }
      const id = draft.dimension(c.kind, refs, { value: c.value.value, unit: c.value.unit }, { x: 0, y: 0 });
      dimensions.push({ old: c, id });
    }
    for (const { old, id } of dimensions) {
      const now = draft.sketch.constraints.find((k) => k.id === id) as Dimension;
      if (old.number !== undefined && now.number !== undefined) names.set(nameKey(dimensionName(old)), dimensionName(now));
    }
    for (const { old, id } of dimensions) {
      const now = draft.sketch.constraints.find((k) => k.id === id) as Dimension;
      draft.replace({
        ...now,
        driving: old.driving,
        label: { ...old.label },
        value: keepFormula(old.value, names),
        ...(old.reverse ? { reverse: [...old.reverse] } : {}),
      });
    }

    for (const id of counted) {
      const now = draft.sketch.constraints.find((k) => k.id === id) as GeometricConstraint;
      draft.replace({ ...now, sidesExpression: renamed(now.sidesExpression!, names) });
    }

    // 3. The patterns that are selected whole become patterns of their own on the copies.
    for (const pattern of chosen.patterns) copyPattern(draft, pattern, refOf, names);
  },
  command: defineModifyCommand({
    params: object(
      { ...moveParams, ids: array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the points, curves and patterns of the open sketch to copy." }) },
      { description: "Copies points, curves and patterns of the open sketch, turned about the pivot and shifted. Constraints and dimensions among the copied elements go along." },
    ),
    input: (p) => moveInput(p as Parameters<typeof moveInput>[0]),
  }),
};

/** Copies projected geometry as ordinary points, lines, circles and arcs at the moved places. Refused without the geometry. */
function copyProjected(draft: ModifyDraft, ids: readonly string[], projected: ProjectedGeometry | undefined, f: (p: P) => P): void {
  if (ids.length === 0) return;
  const points = new Map<string, string>();
  const pointOf = (id: string): string => {
    let made = points.get(id);
    if (made === undefined) {
      const p = projected?.points.find((q) => q.id === id);
      if (!p) throw new Invalid(`The face has no projected point "${id}".`, "modifyProjected");
      const to = f([p.x, p.y]);
      made = draft.newPoint(to[0], to[1]);
      points.set(id, made);
    }
    return made;
  };
  for (const id of ids) {
    const line = projected?.lines.find((l) => l.id === id);
    const circle = projected?.circles.find((c) => c.id === id);
    const arc = projected?.arcs.find((a) => a.id === id);
    if (line) draft.line(pointOf(line.p1), pointOf(line.p2));
    else if (circle) draft.circle(pointOf(circle.center), circle.radius);
    else if (arc) draft.arc(pointOf(arc.center), pointOf(arc.start), pointOf(arc.end));
    else pointOf(id);
  }
}

/** A new pattern of the same kind and values on the copies of the sources, with the copies of every place that is not suppressed. */
function copyPattern(draft: ModifyDraft, p: SketchPattern, refOf: (id: string) => string | undefined, names: ReadonlyMap<string, string>): void {
  const sources = p.sources.map((s) => refOf(s));
  if (sources.some((s) => s === undefined)) return;
  const newSources = sources as string[];
  const places = p.instances.filter((i) => !i.suppressed).length + 1;
  const room = patternRoom(draft.sketch, newSources);
  if (places > room.maxPlaces) {
    throw room.maxPlaces < 2
      ? new Invalid(`No pattern of these sources fits in this sketch: the other patterns and one place of these sources already copy more than ${MAX_PATTERN_COPIED_VALUES} values.`, "patternNoRoom", { max: MAX_PATTERN_COPIED_VALUES })
      : new Invalid(`A pattern of these sources may have at most ${room.maxPlaces} places in this sketch (each place copies ${room.perPlace} values, at most ${MAX_PATTERN_COPIED_VALUES} per sketch), got ${places}.`, "patternValues", {
          places: room.maxPlaces,
          perPlace: room.perPlace,
          max: MAX_PATTERN_COPIED_VALUES,
        });
  }
  // The centre of a circular pattern goes along when it was copied too; else the copy turns about the same centre.
  const centre = p.center === undefined ? undefined : (refOf(p.center) ?? p.center);
  const centrePlace = (): P => {
    const q = draft.position(centre!);
    return [q.x, q.y];
  };
  const transforms = new Map(
    (p.kind === "rectangular"
      ? rectangularInstances({
          count1: p.count1,
          count2: p.count2 ?? 1,
          direction1: p.direction1?.value ?? 0,
          spacing1: p.spacing1?.value ?? 0,
          direction2: p.direction2?.value ?? 0,
          spacing2: p.spacing2?.value ?? 0,
        })
      : circularInstances(p.count1, p.angle?.value ?? 360, centrePlace())
    ).map((i) => [i.index.join(","), i.transform] as const),
  );
  const instances = p.instances.map((i) => {
    if (i.suppressed) return { index: [...i.index], copies: [], suppressed: true as const };
    const transform = transforms.get(i.index.join(","));
    if (!transform) throw new Invalid("A place of the pattern has no position; the pattern is not as the editor makes it.", "patternTooFew");
    return { index: [...i.index], copies: copySources(draft, newSources, transform, { mirror: false }) as string[] };
  });
  draft.pattern({
    kind: p.kind,
    sources: newSources,
    count1: p.count1,
    ...(p.count1Expression !== undefined ? { count1Expression: renamed(p.count1Expression, names) } : {}),
    ...(p.count2 !== undefined ? { count2: p.count2 } : {}),
    ...(p.count2Expression !== undefined ? { count2Expression: renamed(p.count2Expression, names) } : {}),
    ...(p.direction1 ? { direction1: keepFormula(p.direction1, names) } : {}),
    ...(p.spacing1 ? { spacing1: keepFormula(p.spacing1, names) } : {}),
    ...(p.direction2 ? { direction2: keepFormula(p.direction2, names) } : {}),
    ...(p.spacing2 ? { spacing2: keepFormula(p.spacing2, names) } : {}),
    ...(centre !== undefined ? { center: centre } : {}),
    ...(p.angle ? { angle: keepFormula(p.angle, names) } : {}),
    instances,
  });
}

export default copy;
