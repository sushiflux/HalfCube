// What deleting elements of a sketch takes with it. Pure functions on SketchData (the editor calls removeElements; see sketch-editor.ts).
//
// The rules, the same for every kind of element:
//   - A curve (line, circle, arc, ellipse, spline, conic, text) falls with every point it is made of: delete a point and the curves on it go.
//   - The points that only the fallen curves used go too, so no loose end points stay behind. A point that no curve ever used is deleted only
//     when it is asked for.
//   - A constraint or dimension falls with any element it refers to.
//   - The steps lose the ids of what is gone; a step with no member left is dropped.
//
// What happens to an element of one kind can be told otherwise by a hook (RemovalHook), one per kind of element: the spline rules (a pole
// falls out of a control point spline instead of taking the curve with it) and the pattern rules (a deleted copy suppresses its instance)
// are hooks the shape modules of those kinds bring (ShapeModule.removal, collected by sketch-shape-registry.ts). A kind without a hook
// follows the rules above; a pattern, which has no points of its own, falls as soon as anything it refers to (a source, its centre, a
// copy) is gone, so it never keeps an id that is no longer there.
import { CURVE_LISTS, curveElements, curvePoints, elementIds, patternRefs, type CurveList, type CurveTypes } from "../document/sketch-elements.ts";
import type { SketchData, SketchPattern, SketchStep } from "../document/types.ts";
import { withoutEmptyLists } from "./sketch-normalize.ts";

/** Element kinds a removal hook can be set for, with the type of the element it is asked about. */
export interface RemovableTypes {
  line: CurveTypes["lines"];
  circle: CurveTypes["circles"];
  arc: CurveTypes["arcs"];
  ellipse: CurveTypes["ellipses"];
  ellipseArc: CurveTypes["ellipseArcs"];
  spline: CurveTypes["splines"];
  conic: CurveTypes["conics"];
  text: CurveTypes["texts"];
  pattern: SketchPattern;
}
export type RemovableKind = keyof RemovableTypes;

/**
 * What becomes of an element: it stays as it is, it goes, or it stays changed (a spline without the deleted pole). A changed element may
 * take other elements with it (`remove`: ids that go as well; a pattern that suppresses an instance takes the other copies of that
 * instance with it, and the points only they used go after them).
 */
export type Fate<T> = "keep" | "remove" | { readonly replace: T; readonly remove?: readonly string[] };

export interface RemovalHook<T> {
  /**
   * What becomes of one element of the hook's kind. `removed` holds every id that is gone so far (what was deleted and what has fallen
   * with it); it grows while the removal is worked out, so the hook is asked again for an element it kept or changed. It must answer
   * "keep" for an element it has changed already (the answer for a changed element is its own, not another change). `points` are the
   * points the element is made of now ([] for a pattern).
   */
  fate(element: T, removed: ReadonlySet<string>, points: readonly string[]): Fate<T>;
  /**
   * Ids that go together with `removed` because elements that are built alike must change alike (a spline and its mirror images and pattern
   * copies lose the same point, or the engine would find the copy built differently from its source). Asked once, before the first pass,
   * with the sketch as it was and the ids named for removal; what it names is removed as if it had been named, and the hooks then decide
   * the fate of each element as usual. Absent: nothing goes along.
   */
  together?(sketch: SketchData, removed: ReadonlySet<string>): readonly string[];
}

/** The hooks of the kinds that have one (each kind at most once; sketch-shape-registry.ts refuses a second). */
export type RemovalHooks = { readonly [K in RemovableKind]?: RemovalHook<RemovableTypes[K]> };

/** The rule every kind follows unless a hook says otherwise: a curve goes with any of its points, a pattern with anything it refers to. */
export function defaultFate(element: { id: string }, removed: ReadonlySet<string>, points: readonly string[]): "keep" | "remove" {
  const refs = "instances" in element ? patternRefs(element as SketchPattern) : points;
  return refs.some((id) => removed.has(id)) ? "remove" : "keep";
}

type Item = { kind: RemovableKind; list: CurveList | "patterns"; id: string; element: { id: string }; points: readonly string[] };

/** Every curve and pattern of the sketch in the state it is in now. */
function itemsOf(s: SketchData): Item[] {
  const items: Item[] = [];
  for (const c of curveElements(s)) items.push({ kind: c.kind as RemovableKind, list: c.list, id: c.id, element: (s[c.list] as readonly { id: string }[]).find((e) => e.id === c.id)!, points: c.points });
  for (const p of s.patterns ?? []) items.push({ kind: "pattern", list: "patterns", id: p.id, element: p, points: [] });
  return items;
}

/**
 * The sketch without `ids` and everything that depends on them (the rules are at the top of this file). List order of what stays is
 * kept. `hooks` are the per-kind rules of the shape modules (none: the default rules for every kind). A list that became empty is gone
 * and not written as [] (sketch-normalize.ts).
 */
export function removeElements(s: SketchData, ids: ReadonlySet<string>, hooks: RemovalHooks = {}): SketchData {
  const removed = new Set(ids);
  // Nothing of what is named is in the sketch: nothing to do, and the very same sketch comes back (no empty undo step).
  if (!elementIds(s).some((id) => removed.has(id))) return s;
  // What has to go along with the named elements, asked of every hook on the sketch as it is now (the points they name are those of the
  // elements before any of them changes).
  const named = new Set(removed);
  for (const hook of Object.values(hooks)) for (const id of hook?.together?.(s, named) ?? []) removed.add(id);
  // Points that belonged to an element that went or changed: they go as well when nothing that stays uses them.
  const loose = new Set<string>();
  let sketch = s;
  for (let changed = true; changed; ) {
    changed = false;
    for (const item of itemsOf(sketch)) {
      if (removed.has(item.id)) continue;
      const hook = hooks[item.kind] as RemovalHook<{ id: string }> | undefined;
      const fate = hook ? hook.fate(item.element, removed, item.points) : defaultFate(item.element, removed, item.points);
      if (fate === "keep") continue;
      changed = true;
      for (const p of item.points) loose.add(p);
      if (fate === "remove") {
        removed.add(item.id);
      } else {
        for (const id of fate.remove ?? []) removed.add(id);
        const list = item.list;
        sketch = { ...sketch, [list]: (sketch[list] as readonly { id: string }[]).map((e) => (e.id === item.id ? fate.replace : e)) };
      }
    }
    // Curves that went before this pass (deleted by id) also free their points.
    for (const item of itemsOf(sketch)) if (removed.has(item.id)) for (const p of item.points) loose.add(p);
    const used = new Set<string>();
    for (const item of itemsOf(sketch)) if (!removed.has(item.id)) for (const p of item.points) used.add(p);
    for (const p of loose) {
      if (used.has(p) || removed.has(p)) continue;
      removed.add(p);
      changed = true;
    }
  }

  const out: SketchData = {
    ...sketch,
    points: sketch.points.filter((p) => !removed.has(p.id)),
    lines: sketch.lines.filter((l) => !removed.has(l.id)),
    circles: sketch.circles.filter((c) => !removed.has(c.id)),
    constraints: sketch.constraints.filter((c) => !removed.has(c.id) && !c.refs.some((r) => removed.has(r))),
  };
  for (const list of CURVE_LISTS) {
    if (list === "lines" || list === "circles") continue;
    const old = sketch[list];
    if (old) (out as unknown as Record<string, unknown>)[list] = old.filter((e) => !removed.has(e.id));
  }
  if (sketch.patterns) out.patterns = sketch.patterns.filter((p) => !removed.has(p.id));
  if (sketch.steps) {
    // Take the removed ids out of the steps; a step that has lost all its members is dropped.
    const alive = new Set<string>([...out.points, ...out.constraints, ...itemsOf(out)].map((x) => x.id));
    const steps: SketchStep[] = [];
    for (const st of sketch.steps) {
      const members = st.members.filter((m) => alive.has(m));
      if (members.length === st.members.length) steps.push(st);
      else if (members.length > 0) steps.push({ ...st, members });
    }
    out.steps = steps;
  }
  return withoutEmptyLists(out);
}

/** The points a curve of this kind uses (re-exported for hooks that rebuild an element). */
export { curvePoints };
