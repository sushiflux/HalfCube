// Whether a number of a file still means the same thing in another state of it. The document points into a linked part by the numbers of its things, and a number is
// given once and never again, so the same number is the same thing. That holds for one file that goes on. It does not hold for two copies that went on apart (saved under
// another name, then both changed): from the point where they parted, each gave the same numbers to things of its own. It does not hold either for files of a version
// that gave numbers away again after an undo. Taken over like that, a joint would hold on to a lid because the peg it was made for had the number of the lid.
//
// Two answers, from the two states alone:
//
// - Proven (otherThings). The things of a document share one counter, whatever they are: a step, a body, a line. So a number that is a box in one state and a sketch in
//   the other, a body of another step, or a line of another sketch, was given twice, and the states parted before it. Then every number from there on was given in both
//   apart, and whatever has one is another thing, also when it looks alike. None of this can come from editing: no change makes a step another kind of step, gives a body
//   to another step or moves a line to another sketch.
// - Doubtful (doubtsBetween). Below that nothing is proven, because the same can be the work of the user: a thing of the same kind that has another name and another
//   content, or that stands on something entirely else than before. It keeps what points at it and is named, for the user to look at. A new name alone and new values
//   alone say nothing.
import { idNumber, markNumber } from "../document/id-number.ts";
import { alike, FREE } from "../document/link-lock.ts";
import { partMark } from "../document/links.ts";
import { jointsOf } from "../document/joints.ts";
import { appearancesOf, materialsOf } from "../document/materials.ts";
import { occurrencesOf } from "../document/occurrences.ts";
import { groupsOf } from "../document/step-groups.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { TakeOverDoubt } from "./link-types.ts";

// ------------------------------------------------------------------------------------------------ proven

/** Where an id stands in the counters: every mark is a counter of its own, and the mark itself was made from a number of the counter around it. */
interface Place {
  /** The marks before the number, "" for the counter of the file itself. */
  counter: string;
  number: number;
  /** The numbers its marks were made from, each with the counter it came from. */
  around: readonly { counter: string; number: number }[];
}

function placeOf(id: string): Place | null {
  const number = idNumber(id);
  if (number === null) return null;
  const marks = id.slice(1).match(/[a-y]+z/g) ?? [];
  const around = marks.map((mark, i) => ({ counter: marks.slice(0, i).join(""), number: markNumber(mark) }));
  return { counter: marks.join(""), number, around };
}

/** What each number of each counter was given to. `own` gives the id in the file, or null for what is not of the part. */
function givenIn(doc: HalfCubeDocument, own: (id: string) => string | null): Map<string, Map<number, Set<string>>> {
  const out = new Map<string, Map<number, Set<string>>>();
  /** `what`: what a thing with this letter can never change (the kind of a step, the step of a body, the sketch of a line). */
  const give = (id: string, what = ""): void => {
    const inFile = own(id);
    const place = inFile === null ? null : placeOf(inFile);
    if (inFile === null || place === null) return;
    const counter = out.get(place.counter) ?? new Map<number, Set<string>>();
    out.set(place.counter, counter);
    counter.set(place.number, (counter.get(place.number) ?? new Set()).add(`${inFile.slice(0, 1)} ${what}`));
  };
  for (const list of [doc.components, occurrencesOf(doc), jointsOf(doc), groupsOf(doc), doc.parameters, materialsOf(doc), appearancesOf(doc)]) for (const { id } of list) give(id);
  for (const l of doc.lamps ?? []) give(l.id, "lamp");
  for (const g of doc.lightGroups ?? []) give(g.id, "light group");
  for (const c of doc.components) for (const b of c.bodies) give(b.id, own(b.createdBy) ?? b.createdBy);
  for (const f of doc.timeline) {
    give(f.id, f.type);
    if (f.type !== "sketch") continue;
    const sketch = own(f.id) ?? f.id;
    const elements = (node: unknown): void => {
      if (node === null || typeof node !== "object") return;
      const { id } = node as { id?: unknown };
      if (typeof id === "string") give(id, sketch);
      for (const child of Object.values(node)) elements(child);
    };
    elements(f.sketch);
  }
  return out;
}

/**
 * The things of the part `component` that are something else in this state of its file, as a question about an id of the document. Only for a state of the same
 * project; see the top of this file for what is proof.
 */
export function otherThings(doc: HalfCubeDocument, component: string, file: HalfCubeDocument): (id: string) => boolean {
  const mark = partMark(component)!;
  const inFile = (id: string): string | null => (id.startsWith(mark, 1) ? `${id.slice(0, 1)}${id.slice(1 + mark.length)}` : null);
  const now = givenIn(file, (id) => id);
  /** The first number of each counter that was given twice. */
  const parted = new Map<string, number>();
  for (const [counter, numbers] of givenIn(doc, inFile)) {
    for (const [number, before] of numbers) {
      const after = now.get(counter)?.get(number);
      if (after !== undefined && [...after].every((what) => !before.has(what)) && number < (parted.get(counter) ?? Infinity)) parted.set(counter, number);
    }
  }
  if (parted.size === 0) return () => false;
  const known = new Map<string, boolean>();
  return (id) => {
    let other = known.get(id);
    if (other === undefined) {
      const own = inFile(id);
      const place = own === null ? null : placeOf(own);
      other = place !== null && [place, ...place.around].some((p) => p.number >= (parted.get(p.counter) ?? Infinity));
      known.set(id, other);
    }
    return other;
  };
}

// ------------------------------------------------------------------------------------------------ doubtful

type Fields = Readonly<Record<string, unknown>>;

interface Thing {
  /** The name the user knows it by; what has none of its own has that of what it belongs to. */
  name: string;
  /** What its content is told by. Another step for a body: what it is follows from the step that makes it. */
  content?: () => unknown;
  /** The things it stands on or was made from. */
  base?: () => ReadonlySet<string>;
  /** The elements it consists of (a sketch). */
  elements?: () => ReadonlySet<string>;
  /** The step that makes it (a body). */
  madeBy?: string;
}

/** What says nothing about the content: names, notes and folders, the texts of formulas (their values count), and the numbers dimensions are called by. */
const NO_CONTENT: ReadonlySet<string> = new Set(["id", "name", "component", "comment", "expression", "count1Expression", "count2Expression", "sidesExpression", "number", ...FREE.step]);

const contentOf = (node: unknown): unknown => {
  if (node === null || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(contentOf);
  return Object.fromEntries(Object.entries(node).flatMap(([key, value]) => (NO_CONTENT.has(key) ? [] : [[key, contentOf(value)]])));
};

const IDS = /(?<![a-z])[a-z](?:[a-y]+z)*\d+(?![a-z\d])/g;

/** The ids of the document in the texts of a node, also those inside the names of faces and edges; not what the user wrote. */
export function idsNamedIn(node: unknown, out = new Set<string>()): Set<string> {
  if (typeof node === "string") for (const [id] of node.matchAll(IDS)) out.add(id);
  else if (Array.isArray(node)) for (const child of node) idsNamedIn(child, out);
  else if (node !== null && typeof node === "object") for (const [key, child] of Object.entries(node)) if (key === "id" || !NO_CONTENT.has(key)) idsNamedIn(child, out);
  return out;
}

const elementsOf = (node: unknown, out = new Set<string>()): Set<string> => {
  if (node === null || typeof node !== "object") return out;
  const { id } = node as { id?: unknown };
  if (typeof id === "string") out.add(id);
  for (const child of Object.values(node)) elementsOf(child, out);
  return out;
};

/** What a step stands on: the things it names but does not make, and the planes, axes and the point of the origin. */
function baseOf(step: Fields, made: ReadonlySet<string>): Set<string> {
  const { id, component: _component, sketch, ...rest } = step;
  // The elements of a sketch are its own; what it stands on is its plane.
  const named = idsNamedIn(typeof sketch === "string" ? { ...rest, sketch } : rest);
  named.delete(String(id));
  for (const body of made) named.delete(body);
  const origins = (node: unknown): void => {
    if (node === null || typeof node !== "object") return;
    const { kind } = node as Fields;
    if (typeof kind === "string" && kind.startsWith("origin")) named.add(JSON.stringify(node));
    for (const child of Object.values(node)) origins(child);
  };
  origins(rest);
  return named;
}

/** Every thing of a document that something else can point at, by its id. */
function thingsOf(doc: HalfCubeDocument): Map<string, Thing> {
  const out = new Map<string, Thing>();
  const made = new Map<string, Set<string>>();
  for (const c of doc.components) for (const b of c.bodies) made.set(b.createdBy, (made.get(b.createdBy) ?? new Set()).add(b.id));
  for (const f of doc.timeline) {
    out.set(f.id, {
      name: f.name,
      content: () => contentOf(f),
      base: () => baseOf(f as unknown as Fields, made.get(f.id) ?? new Set()),
      ...(f.type === "sketch" ? { elements: () => elementsOf(f.sketch) } : {}),
    });
  }
  for (const c of doc.components) {
    out.set(c.id, { name: c.name, elements: () => new Set(c.bodies.map((b) => b.id)) });
    for (const b of c.bodies) out.set(b.id, { ...out.get(b.createdBy), name: b.name, madeBy: b.createdBy });
  }
  const names = new Map(doc.components.map((c) => [c.id, c.name]));
  for (const o of occurrencesOf(doc)) out.set(o.id, { name: o.name ?? names.get(o.component) ?? o.id });
  for (const j of jointsOf(doc)) out.set(j.id, { name: j.name, content: () => contentOf({ kind: j.kind, a: j.a, b: j.b }) });
  return out;
}

const apart = (a: ReadonlySet<string> | undefined, b: ReadonlySet<string> | undefined): boolean => a !== undefined && b !== undefined && a.size > 0 && b.size > 0 && [...a].every((x) => !b.has(x));

/** Whether the thing could be another one than before; both have the same id and the same kind. */
function isDoubtful(before: Thing, after: Thing, renamed: boolean): boolean {
  if (apart(before.base?.(), after.base?.())) return true;
  if (apart(before.elements?.(), after.elements?.())) return true;
  return renamed && before.content !== undefined && after.content !== undefined && !alike(before.content(), after.content());
}

/**
 * What of the document points at something in the part `component` that could be another thing than before, or that was gone and is there again. `other` says what is
 * proven to be another thing: nothing points at that any more (link-project.ts).
 */
export function doubtsBetween(before: HalfCubeDocument, after: HalfCubeDocument, component: string, other: (id: string) => boolean): TakeOverDoubt[] {
  const mark = partMark(component)!;
  const inside = (id: string): boolean => id.startsWith(mark, 1);
  const was = thingsOf(before);
  const is = thingsOf(after);
  const known = new Map<string, TakeOverDoubt["things"][number] | null>();
  const doubt = (id: string): TakeOverDoubt["things"][number] | null => {
    let found = known.get(id);
    if (found !== undefined) return found;
    const old = was.get(id);
    const now = is.get(id);
    found = null;
    if (inside(id) && !other(id) && now !== undefined) {
      const step = (things: ReadonlyMap<string, Thing>, thing: Thing): string | undefined => (thing.madeBy === undefined ? undefined : things.get(thing.madeBy)?.name);
      if (old === undefined) found = { after: now.name };
      else if (isDoubtful(old, now, old.name !== now.name || step(was, old) !== step(is, now))) found = { before: old.name, after: now.name };
    }
    known.set(id, found);
    return found;
  };
  const out: TakeOverDoubt[] = [];
  const look = (kind: TakeOverDoubt["kind"], thing: { id: string; name: string }, refs: unknown): void => {
    const ids = [...idsNamedIn(refs)];
    // A body and the step that made it are one thing for the user; the names of its faces hold the step.
    const told = new Set(ids.flatMap((id) => (doubt(id) === null ? [] : [is.get(id)?.madeBy ?? ""])));
    const things = ids.flatMap((id) => (told.has(id) ? [] : (doubt(id) ?? [])));
    if (things.length > 0) out.push({ kind, id: thing.id, name: thing.name, things });
  };
  for (const j of jointsOf(after)) if (!inside(j.id)) look("joint", j, [j.a, j.b, j.link]);
  for (const a of after.animations ?? []) look("animation", a, a.moves.map(({ id: _id, ...move }) => move));
  for (const s of after.selectionSets ?? []) if (!inside(s.id)) look("selectionSet", s, s.members);
  for (const { id, name, ...analysis } of after.analyses ?? []) look("analysis", { id, name }, analysis);
  return out;
}
