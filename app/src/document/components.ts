// The components of a document: a flat list whose `parent` fields make a tree, root first. This file holds what everything else asks about them:
// the tree (children, path, subtree), what is shown (the eye of a component covers everything below it), the order of the bodies of one step, and
// the rules a list of components has to keep (componentProblems, called by documentProblems).
//
// A component with occurrences (document/occurrences.ts) has no `parent`: its occurrences say what it lies in, and that can be several components. In the tree
// here it stands once, at its first occurrence (parentOf); what has to know every one of them (a delete, the depth, circles) asks containersOf,
// containmentOf, isWithin and goneWith.
//
// The order of the bodies of a step. A step that makes several bodies (a pattern, a mirror, copies, the pieces of a split) gives its k-th result to
// the k-th body. While all of them lie in one component the order of that component's list says which one is the k-th. As soon as they lie in several
// components no list says it any more, so each of them stores its `place`. Always ask bodiesOfStep for the bodies of a step, never the lists: an
// order taken from the lists would hand the geometry of one body to another. The store keeps the places complete (settleBodyPlaces).
//
// Pure functions that import nothing of the document layer but surface.ts (which imports nothing of it), so everything there can use them; run in Node.
import { DOCUMENT_FORMAT_PLAIN, MAX_COMPONENT_DEPTH } from "../engine/generated/protocol.ts";
import { hasRichSurfaces, plainAppearance } from "./surface.ts";
import type { Body, Component, Feature, HalfCubeDocument } from "./types.ts";

export { MAX_COMPONENT_DEPTH };

/** The id of the top component every document has. */
export const ROOT_COMPONENT = "root";

type Components = Pick<HalfCubeDocument, "components" | "occurrences">;

// ------------------------------------------------------------------------------------------------ the tree

export const componentOf = (doc: Components, id: string): Component | undefined => doc.components.find((c) => c.id === id);

export const hasComponent = (doc: Components, id: string): boolean => componentOf(doc, id) !== undefined;

/** What the occurrences of a list say of each component: the components it lies in, each once, in the order of the list. Lists are immutable, so each is read once. */
const CONTAINERS = new WeakMap<object, ReadonlyMap<string, readonly string[]>>();
const NONE: ReadonlyMap<string, readonly string[]> = new Map();

function placedIn(doc: Components): ReadonlyMap<string, readonly string[]> {
  const list = doc.occurrences;
  if (list === undefined) return NONE;
  let known = CONTAINERS.get(list);
  if (!known) {
    const sets = new Map<string, Set<string>>();
    for (const o of list) sets.set(o.component, (sets.get(o.component) ?? new Set<string>()).add(o.in));
    CONTAINERS.set(list, (known = new Map([...sets].map(([id, ins]) => [id, [...ins]]))));
  }
  return known;
}

/** The ids of the components this one lies in: that of its parent, or with occurrences those its occurrences name, each once, the first occurrence first. Empty for root. */
export const containersOf = (doc: Components, component: Pick<Component, "id" | "parent">): readonly string[] =>
  component.id === ROOT_COMPONENT ? [] : (placedIn(doc).get(component.id) ?? [component.parent ?? ROOT_COMPONENT]);

/** The id of the component this one lies in, with occurrences the one its first occurrence lies in; null for root. */
export const parentOf = (doc: Components, component: Pick<Component, "id" | "parent">): string | null => containersOf(doc, component)[0] ?? null;

export interface Containment {
  /** The components that lie in no circle and below none, each after everything it lies in. */
  order: Component[];
  /** How many levels each of them lies below root, by the longest way. */
  depth: Map<string, number>;
  /** A component that lies in itself, or null. */
  circle: string | null;
}

/** What lies in what, every occurrence counted. Walks with lists and not with calls, so a file with any nesting is answered. Components nobody knows are left out. */
export function containmentOf(doc: Components): Containment {
  const byId = new Map(doc.components.map((c) => [c.id, c]));
  const holds = new Map<string, Component[]>();
  const open = new Map<string, number>();
  for (const c of byId.values()) {
    const containers = containersOf(doc, c).filter((id) => byId.has(id));
    open.set(c.id, containers.length);
    for (const id of containers) (holds.get(id) ?? holds.set(id, []).get(id)!).push(c);
  }
  const order = [...byId.values()].filter((c) => open.get(c.id) === 0);
  const depth = new Map(order.map((c) => [c.id, 0]));
  for (let i = 0; i < order.length; i++) {
    const at = order[i]!;
    for (const c of holds.get(at.id) ?? []) {
      depth.set(c.id, Math.max(depth.get(c.id) ?? 0, depth.get(at.id)! + 1));
      const left = open.get(c.id)! - 1;
      open.set(c.id, left);
      if (left === 0) order.push(c);
    }
  }
  if (order.length === byId.size) return { order, depth, circle: null };
  // What is left lies in a circle or below one: going up in it comes back to a component of the circle.
  const ended = new Set(order.map((c) => c.id));
  for (const id of [...depth.keys()]) if (!ended.has(id)) depth.delete(id);
  const seen = new Set<string>();
  let at = [...byId.values()].find((c) => !ended.has(c.id))!;
  while (!seen.has(at.id)) {
    seen.add(at.id);
    at = byId.get(containersOf(doc, at).find((id) => byId.has(id) && !ended.has(id))!)!;
  }
  return { order, depth, circle: at.id };
}

/** Whether a component is `id` or lies in it, at any of its occurrences and however deep. */
export function isWithin(doc: Components, id: string, component: string): boolean {
  const asked = new Set([component]);
  for (const at of asked) {
    if (at === id) return true;
    const c = componentOf(doc, at);
    if (c) for (const up of containersOf(doc, c)) asked.add(up);
  }
  return false;
}

/**
 * The ids of the components that are gone when one is: it and everything that lies only in what is gone, the component first. A component with an occurrence
 * somewhere else as well stays. Without occurrences this is the subtree. Empty for an unknown id.
 */
export function goneWith(doc: Components, id: string): string[] {
  if (doc.occurrences === undefined || !hasComponent(doc, id)) return subtreeIds(doc, id);
  const gone = new Set([id]);
  for (const c of containmentOf(doc).order) if (c.id !== ROOT_COMPONENT && containersOf(doc, c).every((up) => gone.has(up))) gone.add(c.id);
  return [...gone];
}

/** The component with another parent, in the one stored form: directly below root has no field. */
export function withParent(component: Component, parent: string): Component {
  const { parent: _parent, ...rest } = component;
  return parent === ROOT_COMPONENT ? rest : { ...rest, parent };
}

/** The components directly below one, in the order of the list. */
export const childrenOf = (doc: Components, id: string): Component[] => doc.components.filter((c) => parentOf(doc, c) === id);

/** The way from root down to a component, both included; empty for an unknown id. */
export function componentPath(doc: Components, id: string): Component[] {
  const path: Component[] = [];
  const seen = new Set<string>();
  for (let at = componentOf(doc, id); at !== undefined && !seen.has(at.id); ) {
    path.unshift(at);
    seen.add(at.id);
    const parent = parentOf(doc, at);
    at = parent === null ? undefined : componentOf(doc, parent);
  }
  return path;
}

/** How many levels a component lies below root (root: 0), with occurrences by the longest way. */
export const componentDepth = (doc: Components, id: string): number =>
  doc.occurrences === undefined ? Math.max(0, componentPath(doc, id).length - 1) : (containmentOf(doc).depth.get(id) ?? 0);

/** The ids of a component and of everything below it, the component first, then level by level; empty for an unknown id. */
export function subtreeIds(doc: Components, id: string): string[] {
  if (!hasComponent(doc, id)) return [];
  const out = [id];
  const seen = new Set(out);
  for (let i = 0; i < out.length; i++)
    for (const c of childrenOf(doc, out[i]!))
      if (!seen.has(c.id)) {
        seen.add(c.id);
        out.push(c.id);
      }
  return out;
}

export interface TreeEntry {
  component: Component;
  /** How many components lie around it (the top one: 0). */
  level: number;
  /** The ids of the components around it, the outermost first. */
  above: string[];
}

/**
 * The components in the order of the tree: each one followed by everything in it, beside each other in the order of the list. A component whose parent the
 * document does not have (a part of one that is exported) stands at the top.
 */
export function inTreeOrder(doc: Components): TreeEntry[] {
  const known = new Set(doc.components.map((c) => c.id));
  const children = new Map<string | null, Component[]>();
  for (const c of doc.components) {
    const parent = parentOf(doc, c);
    const key = parent !== null && known.has(parent) ? parent : null;
    const list = children.get(key);
    if (list) list.push(c);
    else children.set(key, [c]);
  }
  const out: TreeEntry[] = [];
  const walk = (id: string | null, above: string[]): void => {
    for (const component of children.get(id) ?? []) {
      out.push({ component, level: above.length, above });
      walk(component.id, [...above, component.id]);
    }
  };
  walk(null, []);
  return out;
}

/** The ids of the components that hold a body of `test`, in themselves or below. */
export function componentsHolding(doc: Components, test: (body: Body) => boolean): Set<string> {
  const out = new Set<string>();
  for (const { component, above } of inTreeOrder(doc)) if (component.bodies.some(test)) for (const id of [component.id, ...above]) out.add(id);
  return out;
}

/** How many levels the deepest component below this one lies under it (0: it has none). */
export function subtreeHeight(doc: Components, id: string): number {
  if (doc.occurrences === undefined) {
    const own = componentDepth(doc, id);
    return Math.max(0, ...subtreeIds(doc, id).map((c) => componentDepth(doc, c) - own));
  }
  const below = new Map([[id, 0]]);
  let height = 0;
  for (const c of containmentOf(doc).order) {
    if (c.id === id) continue;
    for (const up of containersOf(doc, c)) if (below.has(up)) below.set(c.id, Math.max(below.get(c.id) ?? 0, below.get(up)! + 1));
    height = Math.max(height, below.get(c.id) ?? 0);
  }
  return height;
}

// ------------------------------------------------------------------------------------------------ bodies and steps in it

/** The bodies of a component and of the components below it, in the order of the document. Empty for an unknown id. */
export function bodiesInSubtree(doc: Components, id: string): Body[] {
  const ids = new Set(subtreeIds(doc, id));
  return doc.components.filter((c) => ids.has(c.id)).flatMap((c) => c.bodies);
}

/** The steps that belong to a component or to one below it, in timeline order. */
export function stepsInSubtree(doc: Components & Pick<HalfCubeDocument, "timeline">, id: string): Feature[] {
  const ids = new Set(subtreeIds(doc, id));
  return doc.timeline.filter((f) => ids.has(f.component));
}

/** The component that lists a body. */
export const componentOfBody = (doc: Components, bodyId: string): Component | undefined => doc.components.find((c) => c.bodies.some((b) => b.id === bodyId));

interface PlacedBody {
  readonly createdBy: string;
  readonly place?: number | undefined;
}

/** The bodies of one step in the order the step gives them its results, wherever in the components they lie. */
export function bodiesOfStep<B extends PlacedBody>(components: readonly { readonly bodies: readonly B[] }[], stepId: string): B[] {
  const listed = components.flatMap((c) => c.bodies.filter((b) => b.createdBy === stepId));
  return listed.some((b) => b.place !== undefined) ? listed.sort((a, b) => (a.place ?? Number.MAX_SAFE_INTEGER) - (b.place ?? Number.MAX_SAFE_INTEGER)) : listed;
}

/** The record with its place, or without one (undefined). The same object when it is so already. */
export function withPlace(body: Body, place: number | undefined): Body {
  if (body.place === place) return body;
  const { place: _place, ...rest } = body;
  return place === undefined ? rest : { ...rest, place };
}

/**
 * The document with the places its bodies need: bodies of a step that lie in several components have the places 0, 1, 2 ... in the order of
 * bodiesOfStep, bodies of a step that lie in one component have none and stand in that order in its list. `before` is the document the change started
 * from: a body that lost its order on the way (it was moved without a place) takes it from there. Returns the same object when nothing changes.
 */
export function settleBodyPlaces<D extends Components>(doc: D, before?: Components): D {
  // One component and no places: the lists say everything.
  if (doc.components.filter((c) => c.bodies.length > 0).length <= 1 && !doc.components.some((c) => c.bodies.some((b) => b.place !== undefined))) return doc;
  const home = new Map<string, Set<string>>();
  const placed = new Set<string>();
  for (const c of doc.components)
    for (const b of c.bodies) {
      const homes = home.get(b.createdBy) ?? new Set<string>();
      home.set(b.createdBy, homes.add(c.id));
      if (b.place !== undefined) placed.add(b.createdBy);
    }
  // The records of every step that has to change, by body id, and for the steps of one component the order in its list.
  const records = new Map<string, Body>();
  const queues = new Map<string, Body[]>();
  for (const [step, homes] of home) {
    if (homes.size === 1 && !placed.has(step)) continue;
    const old = new Map((before ? bodiesOfStep(before.components, step) : []).map((b, i) => [b.id, i]));
    const key = (b: Body): number => b.place ?? old.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    const ordered = doc.components.flatMap((c) => c.bodies.filter((b) => b.createdBy === step)).sort((a, b) => key(a) - key(b));
    const next = ordered.map((b, i) => withPlace(b, homes.size > 1 ? i : undefined));
    if (homes.size > 1) for (const b of next) records.set(b.id, b);
    else queues.set(step, next);
  }
  let changed = false;
  const components = doc.components.map((c) => {
    let touched = false;
    const bodies = c.bodies.map((b) => {
      const next = queues.get(b.createdBy)?.shift() ?? records.get(b.id) ?? b;
      if (next !== b) touched = true;
      return next;
    });
    if (!touched) return c;
    changed = true;
    return { ...c, bodies };
  });
  return changed ? { ...doc, components } : doc;
}

// ------------------------------------------------------------------------------------------------ what is shown

/** The components that are not shown: their own eye is off, or the one of a component above them. */
export function hiddenComponentIds(doc: Components): Set<string> {
  const out = new Set<string>();
  for (const c of doc.components) if (c.hidden === true) for (const id of subtreeIds(doc, c.id)) out.add(id);
  return out;
}

/** Whether a component is shown: its own eye and those of every component above it are on. */
export const isComponentShown = (doc: Components, id: string): boolean => componentPath(doc, id).every((c) => c.hidden !== true);

/** The ids of the bodies that are not shown, in the order of the document: the body's own eye is off, or the one of a component around it. */
export function hiddenBodyIds(doc: Components): string[] {
  const hidden = hiddenComponentIds(doc);
  return doc.components.flatMap((c) => c.bodies.filter((b) => !b.visible || hidden.has(c.id)).map((b) => b.id));
}

/** The ids of the steps in a component that is not shown (what a sketch or construction step draws is hidden with it, whatever its own eye says). */
export function stepsInHiddenComponents(doc: Components & Pick<HalfCubeDocument, "timeline">): Set<string> {
  const hidden = hiddenComponentIds(doc);
  return new Set(hidden.size === 0 ? [] : doc.timeline.filter((f) => hidden.has(f.component)).map((f) => f.id));
}

// ------------------------------------------------------------------------------------------------ the rules

const listing = (path: string, c: Component): string => `${path} (${c.id})`;

/** What is wrong with the tree, the places of the bodies and the components the steps name (empty: fine). The engine's twin is checkComponentTree and checkBodyPlaces. */
export function componentProblems(doc: Pick<HalfCubeDocument, "components" | "timeline">): string[] {
  const out: string[] = [];
  const byId = new Map(doc.components.map((c) => [c.id, c]));
  if (!byId.has(ROOT_COMPONENT)) return [`document.components has no component "${ROOT_COMPONENT}"; every document has its top component root.`];
  if (doc.components[0]!.id !== ROOT_COMPONENT) out.push(`document.components[0] is "${doc.components[0]!.id}"; the top component root stands first.`);
  doc.components.forEach((c, i) => {
    const where = listing(`document.components[${i}]`, c);
    if (c.id === ROOT_COMPONENT) {
      if (c.parent !== undefined) out.push(`${where} is the top component and lies in no other one, but names the parent "${c.parent}".`);
      return;
    }
    const seen = new Set([c.id]);
    let depth = 1;
    for (let up = c; up.parent !== undefined && up.parent !== ROOT_COMPONENT; depth++) {
      const parent = byId.get(up.parent);
      if (!parent) {
        // The component with the unknown parent is named; those below it are fine once it is.
        if (up === c) out.push(`${where} lies in the component "${up.parent}", which the document does not have.`);
        return;
      }
      if (seen.has(parent.id)) {
        out.push(`${where} lies in itself: the parents of the components form a circle through "${parent.id}".`);
        return;
      }
      seen.add(parent.id);
      up = parent;
    }
    if (depth > MAX_COMPONENT_DEPTH) out.push(`${where} lies ${depth} levels below root; at most ${MAX_COMPONENT_DEPTH} are allowed.`);
  });
  out.push(...placeProblems(doc));
  doc.timeline.forEach((f, i) => {
    if (!byId.has(f.component)) out.push(`document.timeline[${i}] (${f.id}) belongs to the unknown component "${f.component}".`);
  });
  return out;
}

function placeProblems(doc: Components): string[] {
  const out: string[] = [];
  const steps = new Map<string, { body: Body; component: string; where: string }[]>();
  doc.components.forEach((c, ci) =>
    c.bodies.forEach((body, bi) => {
      const listed = steps.get(body.createdBy) ?? [];
      listed.push({ body, component: c.id, where: `document.components[${ci}].bodies[${bi}] (${body.id})` });
      steps.set(body.createdBy, listed);
    }),
  );
  for (const [step, listed] of steps) {
    if (listed.every((l) => l.body.place === undefined)) {
      if (listed.some((l) => l.component !== listed[0]!.component))
        out.push(`${listed[0]!.where} has no place, but the bodies of step "${step}" lie in several components; each of them needs its place then.`);
      continue;
    }
    const used = new Set<number>();
    for (const { body, where } of listed) {
      const place = body.place;
      if (place === undefined) out.push(`${where} has no place, but another body of step "${step}" has one; either all of them have it or none.`);
      else if (place >= listed.length) out.push(`${where} has the place ${place}, but step "${step}" has ${listed.length} bodies; the places count from 0.`);
      else if (used.has(place)) out.push(`${where} has the place ${place}, which another body of step "${step}" has already.`);
      else used.add(place);
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ the colours

/** How many colours the row of the themes has; a component stores a number, the theme says which colour it is. */
export const COMPONENT_COLOR_COUNT = 12;

/**
 * The number of the colour of every component, by id; root has none (null), it is drawn neutral. A stored number counts; a component without one
 * (automatic) takes the first number no other component has, in the order of the list, and once all are used the one used least.
 */
export function componentColors(doc: Components): Map<string, number | null> {
  const uses = new Array<number>(COMPONENT_COLOR_COUNT).fill(0);
  const out = new Map<string, number | null>();
  for (const c of doc.components) if (c.id !== ROOT_COMPONENT && c.color !== undefined) uses[c.color % COMPONENT_COLOR_COUNT]!++;
  for (const c of doc.components) {
    if (c.id === ROOT_COMPONENT) out.set(c.id, null);
    else if (c.color !== undefined) out.set(c.id, c.color % COMPONENT_COLOR_COUNT);
    else {
      const color = leastUsed(uses);
      uses[color]!++;
      out.set(c.id, color);
    }
  }
  return out;
}

const leastUsed = (uses: readonly number[]): number => uses.indexOf(Math.min(...uses));

/** The number a new component gets: the first one no component shows yet, then the one shown least. It is stored, so the colour stays when others come and go. */
export function nextComponentColor(doc: Components): number {
  const uses = new Array<number>(COMPONENT_COLOR_COUNT).fill(0);
  for (const color of componentColors(doc).values()) if (color !== null) uses[color]!++;
  return leastUsed(uses);
}

// ------------------------------------------------------------------------------------------------ what the engine builds

/**
 * The document as the engine builds it: one component with every body, in the order of the steps that make them and of their places, and every step in
 * it, and no occurrences, joints and animations. Components change nothing about the geometry, so the engine is not told about them: naming, nesting, colouring, placing and hiding a
 * component or moving bodies and steps between them gives the engine the same input, and nothing is built again. The same object when the document is so already.
 */
export function withoutComponents<D extends Components & Pick<HalfCubeDocument, "timeline" | "format" | "appearances">>(doc: D): D {
  const known = FLAT.get(doc);
  if (known) return known as D;
  const bodies = flatBodies(doc);
  const root = doc.components[0];
  const plain = doc.components.length === 1 && root !== undefined && root.color === undefined && root.hidden === undefined && root.bodies.length === bodies.length && root.bodies.every((b, i) => b === bodies[i]);
  const timeline = doc.timeline.every((f) => f.component === ROOT_COMPONENT) ? doc.timeline : doc.timeline.map((f) => flatStep(f));
  const unplaced = withoutOccurrences(doc);
  const flat = plain && timeline === doc.timeline ? unplaced : { ...unplaced, components: plain ? doc.components : [{ id: ROOT_COMPONENT, name: root?.name ?? "", bodies }], timeline };
  FLAT.set(doc, flat);
  if (flat !== doc) FLAT.set(flat, flat);
  return flat;
}

/**
 * The document without its occurrences, joints, animations, links, the setup of its pictures, its lamps, light groups and drawings, the projection method of these and the pictures, coats and glows of its appearances, and with the format
 * version it has then, so placing, joining, animating or covering something for the first time is no other input either.
 */
function withoutOccurrences<D extends Components & Pick<HalfCubeDocument, "format" | "joints" | "animations" | "links" | "render" | "appearances" | "lamps" | "lightGroups" | "drawings"> & { settings?: HalfCubeDocument["settings"] }>(doc: D): D {
  const rich = hasRichSurfaces(doc);
  if (doc.occurrences === undefined && doc.joints === undefined && doc.animations === undefined && doc.links === undefined && doc.render === undefined && doc.lamps === undefined && doc.lightGroups === undefined && doc.drawings === undefined && doc.settings?.projection === undefined && !rich && doc.format <= DOCUMENT_FORMAT_PLAIN) return doc;
  const out: D = { ...doc, format: Math.min(doc.format, DOCUMENT_FORMAT_PLAIN) };
  delete out.occurrences;
  delete out.joints;
  delete out.animations;
  delete out.links;
  delete out.render;
  delete out.lamps;
  delete out.lightGroups;
  delete out.drawings;
  if (doc.settings?.projection !== undefined) {
    const { projection: _projection, ...settings } = doc.settings;
    out.settings = settings;
  }
  if (rich) out.appearances = doc.appearances!.map(plainAppearance);
  return out;
}

/** Snapshots are immutable, so each is worked out once. */
const FLAT = new WeakMap<object, object>();

/** One object per step, so the steps two snapshots share are shared in what the engine is sent as well. */
const FLAT_STEPS = new WeakMap<Feature, Feature>();

function flatStep(step: Feature): Feature {
  if (step.component === ROOT_COMPONENT) return step;
  let flat = FLAT_STEPS.get(step);
  if (!flat) FLAT_STEPS.set(step, (flat = { ...step, component: ROOT_COMPONENT }));
  return flat;
}

/** The body without its offset of the exploded view, which needs a newer format than what the engine is sent. */
function withoutExplode(body: Body): Body {
  if (body.explode === undefined) return body;
  const { explode: _explode, ...rest } = body;
  return rest;
}

function flatBodies(doc: Pick<HalfCubeDocument, "components" | "timeline">): Body[] {
  const order = new Map(doc.timeline.map((f, i) => [f.id, i]));
  const key = (b: Body): number => order.get(b.createdBy) ?? Infinity;
  return doc.components
    .flatMap((c) => c.bodies)
    .map((body, i) => ({ body, i }))
    .sort((a, b) => compare(key(a.body), key(b.body)) || compare(a.body.place ?? a.i, b.body.place ?? b.i) || a.i - b.i)
    .map(({ body }) => withoutExplode(withPlace(body, undefined)));
}

// Not a difference: Infinity - Infinity is no number.
const compare = (a: number, b: number): number => (a < b ? -1 : a > b ? 1 : 0);
