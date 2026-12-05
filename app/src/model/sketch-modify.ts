// What a modification of a sketch is: a module in sketch-modify/ that says how one change of what is there (trim, extend, break, fillet,
// chamfer, blend, offset, move, scale, edit a pattern ...) turns the sketch into the next one. It is the counterpart of a shape (sketch-shape.ts),
// which only adds: a modification also replaces and removes elements and rewrites the references that point at them. The editor owns everything
// around it, as for a shape: it opens a draft, lets the module work on it, records the one step (when the module has one), refuses a result that
// would remove a value formulas use, solves and commits the result as one undo step (SketchEditor.modify in sketch-editor.ts). A new modification is
// a new file in sketch-modify/ that default-exports a ModifyModule; the registry (sketch-modify-registry.ts) finds it and nothing else has to be
// edited except what is new in the document itself.
//
// A module is a pure function from the draft and its input to the changed draft, so its rules are tested without an engine. What only the engine can
// tell (where curves cut each other, the approximation of an offset) the tool fetches with SketchEditor.curveOps before the click and hands over in the
// input: modify itself is synchronous in what it computes.
//
// The input is typed by the module's id, as for shapes: a module adds its entry to ModifyInputs from its own file,
//
//   declare module "../sketch-modify.ts" {
//     interface ModifyInputs { trim: TrimInput }
//   }
//
// so editor.modify("trim", input) is checked against it and no shared list has to be edited.
import type { ObjectOf, ObjectParam, ParseEnv, Shape } from "../commands/params.ts";
import { CURVE_LISTS, curveElements, type CurveList, type CurveTypes } from "../document/sketch-elements.ts";
import type {
  Dimension,
  GeometricConstraint,
  ProjectedGeometry,
  SketchArc,
  SketchCircle,
  SketchConic,
  SketchConstraint,
  SketchData,
  SketchEllipse,
  SketchEllipseArc,
  SketchLine,
  SketchPattern,
  SketchPoint,
  SketchSpline,
  SketchStep,
  SketchText,
} from "../document/types.ts";
import type { FormulaUses } from "./curve-rewrite.ts";
import { Invalid, type ShapeDraft } from "./sketch-shape.ts";

/** The input of every modification, keyed by module id. Empty here; each module under sketch-modify/ adds its own entry. */
export interface ModifyInputs {}

export type ModifyId = keyof ModifyInputs;

/** An element of the sketch the draft can put another version of in its place (the same id): points, curves, patterns, constraints and dimensions. */
export type Replaceable =
  | SketchPoint
  | SketchLine
  | SketchCircle
  | SketchArc
  | SketchEllipse
  | SketchEllipseArc
  | SketchSpline
  | SketchConic
  | SketchText
  | SketchPattern
  | SketchConstraint;

/** Which ids become which: the keys are references that point at an element that is replaced, the values the element they point at from now on. */
export type RefMap = ReadonlyMap<string, string> | Readonly<Record<string, string>>;

/**
 * The part of the editor's draft a modification may use: everything a shape may use (new points, curves, constraints and dimensions; every id
 * handed out is a member of the modification's step) and the three calls that change what is there. The draft is a copy; nothing reaches the
 * document before the editor has solved the result.
 */
export interface ModifyDraft extends ShapeDraft {
  /**
   * Puts `element` in the place of the element with the same id (a point, a curve, a pattern, a constraint or a dimension), at the same place of
   * its list. Nothing else follows: the references to it stay as they are (they still name the same id). Throws Invalid for an id the sketch
   * does not have.
   */
  replace(element: Replaceable): void;
  /**
   * Removes the elements and everything that depends on them, by the same rules as deleting them (model/sketch-removal.ts, with the removal hooks of
   * the shapes): a curve with its points, the points only they used, the constraints and dimensions that name any of them. An id the sketch does
   * not have is ignored. The editor refuses the whole modification afterwards when a dimension that formulas use is among what went.
   */
  remove(ids: readonly string[]): void;
  /**
   * Makes every reference to a key of `map` point at its value instead: the references of constraints and dimensions, the points of curves, the
   * sources, centre and copies of patterns, and the members of the steps. This is how a circle that became an arc keeps its dimensions and
   * constraints. The elements named as keys are not touched (remove them yourself).
   */
  rewriteRefs(map: RefMap): void;
  /**
   * Adds elements to a step that is in the sketch already (an element the module made for it, such as a new copy of a pattern, belongs to the
   * step of the pattern, so the timeline does not list it as a loose element). Members the step has already are skipped; the step's other
   * members stay as they are. Throws Invalid (without a code, only a command can name them) for a step the sketch does not have or an
   * element it does not have.
   */
  joinStep(stepId: string, members: readonly string[]): void;
  /**
   * The fixed edges of the face a sketch on a body face lies on (lines, circles, arcs, points; ids "@edge:...", "@vertex:...", "@center:..."), or
   * null on an origin plane. Reading only: projected geometry is never changed. A module that takes a projected edge
   * as its source reads it here (the tool hands it over as part of its input, a command or a script cannot, so the module falls back to this one).
   */
  readonly projected: ProjectedGeometry | null;
  /**
   * How the formulas of the document use the dimensions of this sketch (curve-rewrite.ts, formulaUses): the dimensions some formula uses, with
   * their names. Read from the document when first asked, as it was before the modification. A rule that removes dimensions (splitCurve) names
   * the one a formula uses (modifyFormulaInUse) from it, so every modification that cuts curves gets the named refusal, a tool, a command or a script.
   */
  readonly formulaUses: FormulaUses;
}

/**
 * How a modification is offered as a command (the generic command sketch.<word>.modify, defined once for every module that has this; the module adds
 * no command file). Made with defineModifyCommand so the parameters and what is built from them stay typed together.
 */
export interface ModifyCommand<K extends ModifyId = ModifyId> {
  /** The parameters of the command (the checks and the description of the command list come from them). */
  readonly params: ObjectParam<Shape>;
  /** The input of the module from the checked parameters; env reads values with units and formulas (resolveQuantity of commands/params.ts). */
  input(params: Record<string, unknown>, env: ParseEnv): ModifyInputs[K];
}

/** Makes the command description of a modification: the parameters and the function that turns them into the module's input. */
export function defineModifyCommand<K extends ModifyId, S extends Shape>(def: { params: ObjectParam<S>; input(params: ObjectOf<S>, env: ParseEnv): ModifyInputs[K] }): ModifyCommand<K> {
  return def;
}

/**
 * A constraint or dimension of the sketch that a modification took away by its rules (a line's length after a trim, the middle of an arc, a
 * tangency at a joint that is gone), as the user knew it before the change. The element is no longer in the sketch, so everything a tool needs to
 * name it is here: a dimension by its name (d3) and kind, a constraint by its kind and what it held together.
 */
export type DroppedItem =
  | { readonly id: string; readonly what: "dimension"; readonly kind: Dimension["kind"]; readonly name: string }
  | { readonly id: string; readonly what: "constraint"; readonly kind: GeometricConstraint["kind"]; readonly refs: readonly string[] };

/**
 * What a modification wants the user to know after it was made (the status line of the tool, the answer of a command). Nothing here is a
 * refusal: the change was made, and nothing was taken away without saying so.
 *   - dropped: constraints and dimensions the rules of curve-rewrite.ts took away (extent falls with what it measured).
 *   - offsetOpen: an offset without a link whose copies do not meet at a corner of the chain (an approximated copy next to a sharp corner); the
 *     contour of the copies is not closed there. `curves` are the source curves of the chain at the open corners, in pairs.
 */
export type ModifyNote = { readonly kind: "dropped"; readonly items: readonly DroppedItem[] } | { readonly kind: "offsetOpen"; readonly curves: readonly string[] };

/** What a module may hand back from apply: the notes of the change (absent or empty: nothing to say). */
export interface ModifyResult {
  readonly notes?: readonly ModifyNote[];
}

/** The three states of the sketch a module's check after solving reads (ModifyModule.verify). */
export interface VerifyContext {
  /** The sketch before the modification. */
  readonly before: SketchData;
  /**
   * The sketch the module made, as it was proposed to the solver: its formulas calculated (the dimensions that follow a changed value hold their new
   * values) and in normal form (SketchEditor.solveAndCommit passes `proposed`).
   */
  readonly asked: SketchData;
  /** The sketch as the solver returned it, in its normal form: what would be committed. */
  readonly solved: SketchData;
}

export interface ModifyModule<K extends ModifyId = ModifyId> {
  readonly id: K;
  /**
   * The kind of the one sketch step the editor records for the modification (it also names it: "Trim 2"). Absent for a modification that is no
   * step of its own (move and scale, like dragging): the editor records nothing and commits nothing when it changed nothing.
   */
  readonly step?: SketchStep["kind"];
  /**
   * Changes the draft. Throws Invalid when the input cannot be applied (with the code that says why; a rule that does not cover a case refuses it).
   * A MalformedInput means the input itself is malformed (an unknown id, pieces out of order): only a command or a script can send that, and a
   * command answers it as invalid parameters. A plain Error means the module's own invariant broke (a fault of the program): it is never taken
   * here as an input error: the editor answers it as a failure with the error itself. May return notes for the user (ModifyResult).
   */
  apply(draft: ModifyDraft, input: ModifyInputs[K]): void | ModifyResult;
  /**
   * Checks the solved result before it is committed (optional). The checks of apply look at the sketch before it is solved; the solver is the last
   * judge and may move what the module put somewhere (a constraint the module cannot measure). Throws Invalid with a code when the result is not
   * what the module asked for; then nothing is committed and the refusal comes back as the outcome of the modification.
   */
  verify?(context: VerifyContext, input: ModifyInputs[K]): void;
  /** Offers the modification as the command sketch.<id>.modify. Absent: no generic command. */
  readonly command?: ModifyCommand<K>;
}

/**
 * The input of a modification is malformed (a count that is no whole number, a value of the wrong unit, a cut without its parameter): only a command
 * or a script can send such an input, the tools never do. It is an Invalid without a code (a tool would show it like any refusal), and a command
 * answers it as invalid parameters. A module throws it for an input it is given, never for a state of its own code that should not happen: that
 * stays a plain Error, which is a fault of the program and is reported as one (see ModifyModule.apply).
 */
export class MalformedInput extends Invalid {}

/** Whether an error thrown by a module (or while its input was built) says the input is malformed. A plain Error does not: it is a fault of the program. */
export function isMalformedInput(e: unknown): e is MalformedInput {
  return e instanceof MalformedInput;
}

/** The notes of a change with the same kinds merged (two cut curves of a fillet give one list of what was dropped) and empty ones left out. */
export function mergeNotes(notes: readonly ModifyNote[]): ModifyNote[] {
  const dropped = new Map<string, DroppedItem>();
  const open: string[] = [];
  for (const n of notes) {
    if (n.kind === "dropped") for (const item of n.items) dropped.set(item.id, item);
    else open.push(...n.curves);
  }
  return [...(dropped.size > 0 ? [{ kind: "dropped" as const, items: [...dropped.values()] }] : []), ...(open.length > 0 ? [{ kind: "offsetOpen" as const, curves: open }] : [])];
}

// ---------------------------------------------------------------------------------------------------------------------
// The pure parts of the draft's three calls (tested on their own)

const entriesOf = (map: RefMap): ReadonlyMap<string, string> => (map instanceof Map ? map : new Map(Object.entries(map)));

/** The same object when every field of the patch is what it has already, else a copy with the patch. */
function patched<T extends object>(item: T, patch: Partial<T>): T {
  const record = item as Record<string, unknown>;
  return Object.keys(patch).every((k) => record[k] === (patch as Record<string, unknown>)[k]) ? item : { ...item, ...patch };
}

/** The same array when every element is what it was, else a new one. */
function sameOrMapped<T>(items: readonly T[], f: (item: T) => T): T[] {
  let changed = false;
  const out = items.map((item) => {
    const next = f(item);
    if (next !== item) changed = true;
    return next;
  });
  return (changed ? out : items) as T[];
}

type Rewrite = (id: string) => string;

/** How the references to points are rewritten in the elements of each curve list (the points a curve is made of, see curvePoints). */
const rewriteCurve: { readonly [L in CurveList]: (curve: CurveTypes[L], f: Rewrite) => CurveTypes[L] } = {
  lines: (l, f) => patched(l, { p1: f(l.p1), p2: f(l.p2) }),
  circles: (c, f) => patched(c, { center: f(c.center) }),
  arcs: (a, f) => patched(a, { center: f(a.center), start: f(a.start), end: f(a.end) }),
  ellipses: (e, f) => patched(e, { center: f(e.center), majorEnd: f(e.majorEnd), minorEnd: f(e.minorEnd) }),
  ellipseArcs: (e, f) => patched(e, { center: f(e.center), majorEnd: f(e.majorEnd), minorEnd: f(e.minorEnd), start: f(e.start), end: f(e.end) }),
  splines: (n, f) =>
    patched(n, {
      poles: sameOrMapped(n.poles, f),
      ...(n.fit ? { fit: sameOrMapped(n.fit, (p) => patched(p, { point: f(p.point) })) } : {}),
    }),
  conics: (o, f) => patched(o, { start: f(o.start), apex: f(o.apex), end: f(o.end) }),
  texts: (t, f) => patched(t, { anchor: f(t.anchor), direction: f(t.direction) }),
};

/**
 * The sketch with every reference to a key of `map` pointing at its value (see ModifyDraft.rewriteRefs). The same sketch comes back when nothing
 * refers to a key. References are those of constraints and dimensions, of the curves to their points, of the patterns and of the steps' members.
 */
export function rewriteRefs(s: SketchData, map: RefMap): SketchData {
  const table = entriesOf(map);
  if (table.size === 0) return s;
  const f: Rewrite = (id) => table.get(id) ?? id;
  let out: SketchData = s;
  const set = (patch: Partial<SketchData>): void => {
    out = { ...out, ...patch };
  };
  const constraints = sameOrMapped(s.constraints, (c) => {
    const refs = sameOrMapped(c.refs, f);
    return refs === c.refs ? c : { ...c, refs };
  });
  if (constraints !== s.constraints) set({ constraints });
  for (const list of CURVE_LISTS) {
    const old = s[list] as readonly CurveTypes[CurveList][] | undefined;
    if (!old) continue;
    const next = sameOrMapped(old, (curve) => (rewriteCurve[list] as (c: CurveTypes[CurveList], f: Rewrite) => CurveTypes[CurveList])(curve, f));
    if (next !== old) set({ [list]: next });
  }
  if (s.patterns) {
    const patterns = sameOrMapped(s.patterns, (p) =>
      patched(p, {
        sources: sameOrMapped(p.sources, f),
        ...(p.center !== undefined ? { center: f(p.center) } : {}),
        instances: sameOrMapped(p.instances, (i) => patched(i, { copies: sameOrMapped(i.copies, f) })),
      }),
    );
    if (patterns !== s.patterns) set({ patterns });
  }
  if (s.steps) {
    // Every element belongs to exactly one step. A member that is rewritten to an element some step has already (two corner points that become
    // one) is dropped instead of being listed twice; one rewritten to an element no step has yet (the arc that took a circle's place) takes the
    // place in its step, and the editor leaves it out of the modification's own step (Draft.finish).
    const owned = new Set(s.steps.flatMap((step) => step.members));
    const steps = sameOrMapped(s.steps, (step) => {
      if (!step.members.some((m) => table.has(m))) return step;
      const members: string[] = [];
      for (const m of step.members) {
        const to = f(m);
        if (to !== m && owned.has(to)) continue;
        if (!members.includes(to)) members.push(to);
      }
      return { ...step, members };
    });
    // A step that lost its last member goes, as when its elements are deleted (model/sketch-removal.ts).
    if (steps !== s.steps) set({ steps: steps.filter((step) => step.members.length > 0) });
  }
  return out;
}

/** The lists that hold elements an id can be looked up in, in the order they are searched: points, every curve list, patterns, constraints and dimensions. */
const ELEMENT_LISTS = ["points", ...CURVE_LISTS, "patterns", "constraints"] as const;

/** The sketch with `element` in the place of the one that has its id, or null when the sketch has no such element. */
export function replaceElement(s: SketchData, element: Replaceable): SketchData | null {
  for (const list of ELEMENT_LISTS) {
    const old = s[list] as readonly { id: string }[] | undefined;
    const at = old?.findIndex((e) => e.id === element.id) ?? -1;
    if (old && at >= 0) return { ...s, [list]: old.map((e, i) => (i === at ? element : e)) };
  }
  return null;
}

/** The sketch with `members` added to the step `stepId` (see ModifyDraft.joinStep). The same sketch comes back when the step has them all. */
export function joinStepMembers(s: SketchData, stepId: string, members: readonly string[]): SketchData {
  const step = s.steps?.find((x) => x.id === stepId);
  if (!s.steps || !step) throw new Invalid(`The sketch has no step "${stepId}".`);
  const known = elementIdsOf(s);
  for (const m of members) if (!known.has(m)) throw new Invalid(`The sketch has no element "${m}" to add to the step "${stepId}".`);
  const added = [...new Set(members)].filter((m) => !step.members.includes(m));
  if (added.length === 0) return s;
  return { ...s, steps: s.steps.map((x) => (x === step ? { ...x, members: [...x.members, ...added] } : x)) };
}

/** Whether two sketches hold the very same elements in the same lists (the steps, counters and forms are not compared). */
export function sameElements(a: SketchData, b: SketchData): boolean {
  for (const list of ELEMENT_LISTS) {
    const x = (a[list] ?? []) as readonly unknown[];
    const y = (b[list] ?? []) as readonly unknown[];
    if (x.length !== y.length || x.some((e, i) => e !== y[i])) return false;
  }
  return true;
}

/** Every id a curve list or the other lists hold: what `replace` and `rewriteRefs` can name. */
export function elementIdsOf(s: SketchData): Set<string> {
  return new Set([...s.points.map((p) => p.id), ...curveElements(s).map((c) => c.id), ...(s.patterns ?? []).map((p) => p.id), ...s.constraints.map((c) => c.id)]);
}
