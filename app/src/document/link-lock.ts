// The lock of the linked parts: a part that comes from a file is changed in that file, never here. This file is the one place that decides what that means. The
// document store asks it at every commit (linkedChange), so no tool, command or dialog can change a linked part, whether it asked first or not; everything that wants
// to say no before the work starts asks the same file (lockedPart, linkedRefusal).
//
// Free are the things that belong to this document and not to the part: where the part is, what it is called and what colour it has as a whole, what is shown and how
// see-through, and how far things are dragged in the exploded view. Everything else that carries the mark of the part (document/links.ts) stays as it is, nothing is
// added to the part and nothing taken out of it. Deleting the part as a whole is free: its link goes in the same commit (settleLinks).
//
// Undo, redo and opening a file are no changes: they bring back a state that was allowed. Taking over a newer state of the file and letting go of it are, and the
// two of them pass a permit for that one part. Nothing else ever makes one; a test keeps the list of those who do.
//
// A formula is calculated again with every commit. When a number of a linked part comes out different by no more than rounding, the stored one is put back and
// nothing is refused, or a part made by another version of the program could stop every change of the document.
import { nameKey } from "./expressions.ts";
import { linkedParts, linksOf } from "./links.ts";
import { parameterName } from "./parameter-names.ts";
import { isDimension, type Body, type Component, type Feature, type FileLink, type HalfCubeDocument } from "./types.ts";

/**
 * What a refused change would have done.
 * - content: changed, added or removed something of the part (`id`);
 * - into: put something of the document into the part (`id` is that thing);
 * - order: moved the steps of the part among each other or put another step between them;
 * - marker: put the rollback marker between the steps of the part;
 * - formula: used a name of the part (`used`) in a formula of the document;
 * - look: used a material or an appearance of the part (`used`) on something else;
 * - link: changed or removed the link itself, or took away the space of its own the part has.
 */
export type LinkedWhat = "content" | "into" | "order" | "marker" | "formula" | "look" | "link";

/** Why a change was refused. Plain data, so it can travel in the answer of a command. */
export interface LinkedRefusal {
  what: LinkedWhat;
  /** The component of the linked part. */
  component: string;
  /** What the part is called here. */
  name: string;
  /** What the change was about: a step, a body, a parameter, the part itself. */
  id: string;
  /** The name or the material of the part that would have been used. */
  used?: string;
}

const SENTENCE: Record<LinkedWhat, (r: LinkedRefusal) => string> = {
  content: (r) => `"${r.id}" would change.`,
  into: (r) => `"${r.id}" would lie in it.`,
  order: (r) => `the order of its steps would change at "${r.id}".`,
  marker: () => "the rollback marker would stand between its steps.",
  formula: (r) => `a formula of "${r.id}" would use its name "${r.used ?? ""}".`,
  look: (r) => `"${r.id}" would use its material or appearance "${r.used ?? ""}".`,
  link: () => "it would no longer be the part of the file.",
};

/** The refusal in English, for logs and the technical details; the interface words it itself (model/linked-text.ts). */
export const linkedRefusalMessage = (r: LinkedRefusal): string => `The part "${r.name}" (${r.component}) comes from a file and is changed only there: ${SENTENCE[r.what](r)}`;

/** Thrown by the document store for a commit that would change a linked part. Nothing was changed. */
export class LinkedPartLocked extends Error {
  readonly refusal: LinkedRefusal;
  constructor(refusal: LinkedRefusal) {
    super(linkedRefusalMessage(refusal));
    this.name = "LinkedPartLocked";
    this.refusal = refusal;
  }
}

// ------------------------------------------------------------------------------------------------ the permit

/** Lets one commit change one linked part. Made by linkPermit only. */
export interface LinkPermit {
  readonly component: string;
}

const PERMITS = new WeakSet<LinkPermit>();

/** The permit for the two actions that change a linked part on purpose: taking over a newer state of its file, and letting go of the file. For nothing else. */
export function linkPermit(component: string): LinkPermit {
  const permit = Object.freeze({ component });
  PERMITS.add(permit);
  return permit;
}

// ------------------------------------------------------------------------------------------------ asking first

const nameOf = (doc: HalfCubeDocument, component: string): string => doc.components.find((c) => c.id === component)?.name ?? component;

/**
 * The linked part something belongs to, for a change of its content: `id` names a step, a body, a parameter, a component, a joint or anything else of the document; the
 * linked component itself counts, because what is done to its content is done to the part. Null when it can be changed here.
 */
export function lockedPart(doc: HalfCubeDocument, id: string): LinkedRefusal | null {
  if (doc.links === undefined) return null;
  const parts = linkedParts(doc);
  const component = parts.outer(id) ?? (parts.home(id) === id ? id : null);
  return component === null ? null : { what: "content", component, name: nameOf(doc, component), id };
}

/** Why the store would refuse this change, or null. For a caller that has the changed document in hand and wants to answer instead of failing. */
export function linkedRefusal(before: HalfCubeDocument, after: HalfCubeDocument): LinkedRefusal | null {
  try {
    linkedChange(before, after);
    return null;
  } catch (error) {
    if (error instanceof LinkedPartLocked) return error.refusal;
    throw error;
  }
}

// ------------------------------------------------------------------------------------------------ the lock

/** Results this close are the same value (the settling of the formulas takes the same). */
const sameNumber = (a: number, b: number): boolean => a === b || Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-3);

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object";

/** The same content: a field that is undefined counts as absent, and numbers may differ by rounding. */
export function alike(a: unknown, b: unknown, except: readonly string[] = []): boolean {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number") return sameNumber(a, b);
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => alike(v, b[i]));
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) if (!except.includes(key) && !alike(a[key], b[key])) return false;
  return true;
}

/** The old thing with the free fields of the new one; the old object itself when they are the same. Null when anything else changed. */
function kept<T extends object>(old: T, next: T, free: readonly string[]): T | null {
  if (old === next) return old;
  if (!alike(old, next, free)) return null;
  const from = old as Record<string, unknown>;
  const to = next as Record<string, unknown>;
  if (free.every((f) => alike(from[f], to[f]))) return old;
  const out: Record<string, unknown> = { ...from };
  for (const f of free) {
    if (to[f] === undefined) delete out[f];
    else out[f] = to[f];
  }
  return out as T;
}

/** What can be set here on something inside a linked part; a newer state of the file leaves it as it is (files/link-project.ts). */
export const FREE = {
  /** The eye of a sketch and of a construction step. */
  step: ["visible"],
  body: ["visible", "transparency", "explode"],
  component: ["hidden"],
  occurrence: ["hidden", "explode"],
  joint: ["hidden"],
  none: [],
} as const;

/** The linked component itself: all of it but its bodies belongs to the document. */
const FREE_TOP = ["name", "color", "hidden", "parent"] as const;

const IDENTIFIERS = /[\p{L}_][\p{L}\p{N}_]*/gu;

/** The names in the text of a formula, as they are compared (nameKey); words of the language of formulas are among them. */
const wordsOf = (formula: string): string[] => (formula.match(IDENTIFIERS) ?? []).map(nameKey);

/** The names the formulas in a step or a parameter use, as they are compared (nameKey). */
export const formulaWords = (thing: unknown): Set<string> => new Set(formulasIn(thing).flatMap(wordsOf));

/** The texts of the formulas in a step or a parameter. */
function formulasIn(node: unknown, out: string[] = []): string[] {
  if (!isObject(node)) return out;
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === "string") {
      if (/expression$/i.test(key)) out.push(value);
    } else formulasIn(value, out);
  }
  return out;
}

/** The names a formula can use of each linked part: its parameters and the numbers of its dimensions. */
function namesOfParts(doc: HalfCubeDocument, partOf: (id: string) => string | null): Map<string, { part: string; name: string }> {
  const out = new Map<string, { part: string; name: string }>();
  for (const p of doc.parameters) {
    const part = partOf(p.id);
    if (part !== null) out.set(nameKey(p.name), { part, name: p.name });
  }
  for (const f of doc.timeline) {
    if (f.type !== "sketch") continue;
    const part = partOf(f.id);
    if (part === null) continue;
    for (const c of f.sketch.constraints) {
      if (!isDimension(c) || c.number === undefined) continue;
      const name = parameterName(c.number);
      out.set(nameKey(name), { part, name });
    }
  }
  return out;
}

const byId = <T extends { id: string }>(list: readonly T[]): Map<string, T> => new Map(list.map((x) => [x.id, x]));

/**
 * The document as it may be committed after `before`: `after`, with the numbers of linked parts that differ by rounding put back. Throws LinkedPartLocked when it
 * would change a linked part of `before`. Both are whole documents in the form the store keeps them, `after` with its links settled. Costs nothing without links.
 */
export function linkedChange(before: HalfCubeDocument, after: HalfCubeDocument, permit?: LinkPermit): HalfCubeDocument {
  if (before.links === undefined || before === after) return after;
  const parts = linkedParts(before);
  const freed = permit !== undefined && PERMITS.has(permit) ? permit.component : null;
  const stop = (what: LinkedWhat, component: string, id: string, used?: string): never => {
    throw new LinkedPartLocked({ what, component, name: nameOf(before, component), id, ...(used === undefined ? {} : { used }) });
  };

  // The parts to keep: the ones this document linked itself. What is linked inside one of them is part of its content.
  const components = new Set(after.components.map((c) => c.id));
  const locked = new Map<string, FileLink>();
  const deleted = new Set<string>();
  const now = new Map(linksOf(after).map((l) => [l.component, l]));
  for (const link of before.links) {
    const { component } = link;
    if (parts.owner(component) !== null || component === freed) continue;
    if (!components.has(component)) {
      deleted.add(component);
      continue;
    }
    const next = now.get(component);
    if (next === undefined || !alike(link, next)) stop("link", component, component);
    locked.set(component, link);
  }
  if (locked.size === 0 && deleted.size === 0) return after;

  /** The locked part an id belongs to, and null for the ids of the document and of a part that may change. */
  const partOf = (id: string): string | null => {
    const part = parts.outer(id);
    return part !== null && (locked.has(part) || deleted.has(part)) ? part : null;
  };
  /** The locked part whose content lies in a component. */
  const homeOf = (component: string): string | null => (locked.has(component) ? component : partOf(component));

  /** Everything of the parts is there, in its order, and as it was; `outside` looks at each other thing that is new or changed. */
  const settle = <T extends { id: string }>(old: readonly T[], next: readonly T[], free: readonly string[], outside: (thing: T, was: T | undefined) => void = () => {}): readonly T[] => {
    if (old === next) return next;
    const was = byId(old);
    let changed = false;
    const inParts = new Map<string, string[]>();
    const out = next.map((thing) => {
      const part = partOf(thing.id);
      const same = was.get(thing.id);
      if (part === null || deleted.has(part)) {
        if (thing !== same) outside(thing, same);
        return thing;
      }
      (inParts.get(part) ?? inParts.set(part, []).get(part)!).push(thing.id);
      const keep = same === undefined ? null : kept(same, thing, free);
      if (keep === null) return stop("content", part, thing.id);
      if (keep !== thing) changed = true;
      return keep;
    });
    const had = new Map<string, string[]>();
    for (const { id } of old) {
      const part = partOf(id);
      if (part !== null && locked.has(part)) (had.get(part) ?? had.set(part, []).get(part)!).push(id);
    }
    for (const [part, ids] of had) {
      const here = inParts.get(part) ?? [];
      const there = new Set(here);
      const gone = ids.find((id) => !there.has(id));
      if (gone !== undefined) stop("content", part, gone);
      const moved = ids.find((id, i) => here[i] !== id);
      if (moved !== undefined) stop("order", part, moved);
    }
    return changed ? out : next;
  };

  /** Nothing of a part that was deleted stays where it could be seen; a parameter or a material may, it is one of the document from then on. */
  const allGone = (things: readonly { id: string }[]): void => {
    if (deleted.size === 0) return;
    for (const { id } of things) {
      const part = partOf(id);
      if (part !== null && deleted.has(part)) stop("link", part, id);
    }
  };

  const into = (container: string | undefined, id: string): void => {
    const home = container === undefined ? null : homeOf(container);
    if (home !== null) stop("into", home, id);
  };

  // The names are only collected when a formula of the document changed.
  let names: ReturnType<typeof namesOfParts> | null = null;
  const formulas = (thing: { id: string }, was: { id: string } | undefined): void => {
    const known = new Set(formulasIn(was));
    for (const text of formulasIn(thing)) {
      if (known.has(text)) continue;
      names ??= namesOfParts(before, partOf);
      for (const word of wordsOf(text)) {
        const of = names.get(word);
        if (of !== undefined && locked.has(of.part)) stop("formula", of.part, thing.id, of.name);
      }
    }
  };

  const look = (id: string, used: string | undefined): void => {
    const part = used === undefined ? null : partOf(used);
    if (part !== null && locked.has(part)) stop("look", part, id, used);
  };
  const looks = (b: Body): void => {
    look(b.id, b.material);
    look(b.id, b.appearance);
    for (const f of b.faceAppearances ?? []) look(b.id, f.appearance);
  };

  const timeline = settle<Feature>(before.timeline, after.timeline, FREE.step, (step, was) => {
    if (step.component !== was?.component) into(step.component, step.id);
    formulas(step, was);
  });
  allGone(timeline);
  if (timeline !== before.timeline) {
    // Nothing new stands between the steps of a part, so it stays one piece of the time line.
    const span = (list: readonly Feature[]): Map<string, Set<string>> => {
      const ends = new Map<string, { first: number; last: number }>();
      list.forEach((f, i) => {
        const part = partOf(f.id);
        if (part === null || !locked.has(part)) return;
        const at = ends.get(part);
        if (at) at.last = i;
        else ends.set(part, { first: i, last: i });
      });
      return new Map([...ends].map(([part, { first, last }]) => [part, new Set(list.slice(first, last + 1).flatMap((f) => (partOf(f.id) === part ? [] : [f.id])))]));
    };
    const old = span(before.timeline);
    for (const [part, between] of span(timeline)) for (const id of between) if (!old.get(part)?.has(id)) stop("order", part, id);
  }
  if (after.rollbackBefore !== undefined && after.rollbackBefore !== before.rollbackBefore) {
    const part = partOf(after.rollbackBefore);
    if (part !== null && timeline.find((f) => partOf(f.id) === part)?.id !== after.rollbackBefore) stop("marker", part, after.rollbackBefore);
  }

  let list = after.components;
  if (before.components !== after.components) {
    const was = byId(before.components);
    // First the bodies, each list by itself: which of them lie in a component is part of what the component is.
    const withBodies = after.components.map((c): Component => {
      const old = was.get(c.id);
      if (c === old) return c;
      const home = homeOf(c.id);
      if (home !== null && deleted.has(home)) return c;
      if (home === null) {
        for (const b of c.bodies) {
          const part = partOf(b.id);
          if (part !== null) stop("content", part, b.id);
        }
        const bodies = byId(old?.bodies ?? []);
        for (const b of c.bodies) if (b !== bodies.get(b.id)) looks(b);
        return c;
      }
      if (old === undefined) return c;
      const bodies = settle(old.bodies, c.bodies, FREE.body, (b) => stop("into", home, b.id));
      return bodies === c.bodies ? c : { ...c, bodies: [...bodies] };
    });
    list = settle(before.components, withBodies, [...FREE.component, "bodies"], (c, old) => {
      if (!locked.has(c.id)) {
        if (c.parent !== old?.parent) into(c.parent, c.id);
        return;
      }
      if (old !== undefined && !alike(old, c, [...FREE_TOP, "bodies"])) stop("content", c.id, c.id);
      into(c.parent, c.id);
    }) as Component[];
    if (list.every((c, i) => c === after.components[i])) list = after.components;
  }
  allGone(list);

  const occurrences = settle(before.occurrences ?? [], after.occurrences ?? [], FREE.occurrence, (o, was) => {
    if (o.in !== was?.in) into(o.in, o.id);
    const part = partOf(o.component);
    if (part !== null && locked.has(part)) stop("content", part, o.component);
  });
  allGone(occurrences);
  for (const component of locked.keys()) if (!occurrences.some((o) => o.component === component)) stop("link", component, component);

  const joints = settle(before.joints ?? [], after.joints ?? [], FREE.joint, (j, was) => {
    if (j.in !== was?.in) into(j.in, j.id);
  });
  allGone(joints);

  const parameters = settle(before.parameters, after.parameters, FREE.none, formulas);
  const materials = settle(before.materials ?? [], after.materials ?? [], FREE.none, (m) => look(m.id, m.appearance));
  const appearances = settle(before.appearances ?? [], after.appearances ?? [], FREE.none);
  const selectionSets = settle(before.selectionSets ?? [], after.selectionSets ?? [], FREE.none);
  // A lamp of the document may stand on a part and shine at it; it only never belongs to it.
  const lamps = settle(before.lamps ?? [], after.lamps ?? [], FREE.none, (l, was) => {
    if (l.in !== was?.in) into(l.in, l.id);
  });
  const lightGroups = settle(before.lightGroups ?? [], after.lightGroups ?? [], FREE.none);
  const stepGroups = settle(before.stepGroups ?? [], after.stepGroups ?? [], FREE.none, (g) => {
    // A group of the document holds a part as a whole or not at all.
    const held = new Map<string, number>();
    for (const id of g.steps) {
      const part = partOf(id);
      if (part !== null && locked.has(part)) held.set(part, (held.get(part) ?? 0) + 1);
    }
    for (const [part, n] of held) if (n !== timeline.filter((f) => partOf(f.id) === part).length) stop("order", part, g.id);
  });

  // The links inside a part change only with it.
  const old = new Map(before.links.map((l) => [l.component, l]));
  for (const component of new Set([...old.keys(), ...now.keys()])) {
    const part = partOf(component);
    if (part !== null && locked.has(part) && !alike(old.get(component), now.get(component))) stop("link", part, component);
  }

  const next: HalfCubeDocument = { ...after };
  let changed = false;
  const put = <K extends "timeline" | "components" | "occurrences" | "joints" | "parameters" | "materials" | "appearances" | "selectionSets" | "stepGroups" | "lamps" | "lightGroups">(key: K, value: readonly unknown[]): void => {
    if (after[key] === undefined || value === after[key]) return;
    (next as unknown as Record<string, unknown>)[key] = [...value];
    changed = true;
  };
  put("timeline", timeline);
  put("components", list);
  put("occurrences", occurrences);
  put("joints", joints);
  put("parameters", parameters);
  put("materials", materials);
  put("appearances", appearances);
  put("selectionSets", selectionSets);
  put("stepGroups", stepGroups);
  put("lamps", lamps);
  put("lightGroups", lightGroups);
  return changed ? next : after;
}
