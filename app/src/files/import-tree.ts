// The components an import makes: how the nesting a file holds (the engine's list of components, parents first) becomes components of the document below the
// one the import goes into. Two steps, so the dialog can tell before the import what it will do: planComponents says which components there will be and where
// every body goes, placeBodies puts that into a document.
//
// - keep: the nesting of the file. Where it would lie deeper than a document allows, the levels too deep are joined with the last one that fits.
// - one: one new component with every body of the file, named like the file.
// - flat: no component; every body goes into the target itself.
//
// Names come from a foreign file: control characters go, long names are cut, and a name a sibling has already gets a number.
import { COMPONENT_COLOR_COUNT, MAX_COMPONENT_DEPTH, childrenOf, componentColors, settleBodyPlaces, withParent } from "../document/components.ts";
import { withCurrentFormat } from "../document/create.ts";
import { occurrenceNames, placementOf, storedPlace } from "../document/occurrences.ts";
import { groupNameKey } from "../document/step-groups.ts";
import type { Body, Component, HalfCubeDocument, Occurrence } from "../document/types.ts";
import type { ImportedComponent, ImportedOccurrence } from "../engine/generated/protocol.ts";
import { MAX_NAME_LENGTH } from "../model/timeline-edit.ts";

export const IMPORT_LAYOUTS = ["keep", "one", "flat"] as const;
export type ImportLayout = (typeof IMPORT_LAYOUTS)[number];

/** The nesting of a file: its components and, by body, the one it lies in (undefined: none). */
export interface FileTree {
  components: readonly ImportedComponent[];
  bodies: readonly (number | undefined)[];
  /** The places of the components that have some of their own (a file read with places); such a component names no parent. */
  occurrences?: readonly ImportedOccurrence[] | undefined;
}

export interface TreeOptions {
  layout: ImportLayout;
  /** The name of the one component of the layout "one". */
  fileName: string;
  /** How many levels the target lies below the top component of the document. */
  depth: number;
  /** The document is a fresh one: a single component that holds the whole file becomes the document's top component itself. */
  fresh: boolean;
}

export interface TreePlan {
  /** The new components, each after the one it lies in; parent null: it lies in the target. The names are as in the file. */
  nodes: { name: string; parent: number | null }[];
  /** By body: its component in nodes, null for the target itself. */
  bodies: (number | null)[];
  /** The name the target takes over (fresh documents only). */
  targetName: string | null;
  /** How many of the components are further places of a part or an assembly the file repeats. */
  repeated: number;
  /** How many components of the file were joined with the one above them because they lie too deep. */
  folded: number;
  /** Only with occurrences: by component of the file, the one it became in nodes (null: the target). */
  nodeOf?: (number | null)[];
}

export function planComponents(tree: FileTree, options: TreeOptions): TreePlan {
  const { components } = tree;
  if (options.layout === "flat" || (options.layout === "keep" && components.length === 0))
    return { nodes: [], bodies: tree.bodies.map(() => null), targetName: null, repeated: 0, folded: 0 };
  if (options.layout === "one") {
    // A target on the deepest level has no room for a component below it.
    if (options.depth >= MAX_COMPONENT_DEPTH) return { nodes: [], bodies: tree.bodies.map(() => null), targetName: null, repeated: 0, folded: 1 };
    return { nodes: [{ name: options.fileName, parent: null }], bodies: tree.bodies.map(() => 0), targetName: null, repeated: 0, folded: 0 };
  }
  const placed = new Set(tree.occurrences?.map((o) => o.component));
  const isTop = (c: ImportedComponent, i: number): boolean => c.parent === undefined && !placed.has(i);
  const whole = options.fresh && components.filter(isTop).length === 1 && tree.bodies.every((b) => b !== undefined) && (tree.occurrences ?? []).every((o) => o.in !== undefined);
  const nodes: TreePlan["nodes"] = [];
  const at: (number | null)[] = [];
  const depths: number[] = [];
  let repeated = 0;
  let folded = 0;
  let targetName: string | null = null;
  components.forEach((c, i) => {
    const parent = c.parent === undefined ? null : (at[c.parent] ?? null);
    if (whole && isTop(c, i)) {
      targetName = c.name;
      at[i] = null;
      return;
    }
    const depth = (parent === null ? options.depth : (depths[parent] ?? options.depth)) + 1;
    if (depth > MAX_COMPONENT_DEPTH) {
      folded++;
      at[i] = parent;
      return;
    }
    if (c.repeated === true) repeated++;
    depths.push(depth);
    at[i] = nodes.push({ name: c.name, parent }) - 1;
  });
  return { nodes, bodies: tree.bodies.map((b) => (b === undefined ? null : (at[b] ?? null))), targetName, repeated, folded, ...(tree.occurrences ? { nodeOf: at } : {}) };
}

/** A name of the file as a component can have it: one line, no control characters, at most MAX_NAME_LENGTH; empty when nothing is left. */
export function fittingName(text: string, max: number = MAX_NAME_LENGTH): string {
  let out = "";
  for (const char of text.replace(/\p{Cc}+/gu, " ").trim()) {
    if (out.length + char.length > max) break;
    out += char;
  }
  return out.trim();
}

/** Gives names that no sibling has. The next number to try is remembered by name, so a thousand parts of one name are numbered in one pass. */
class SiblingNames {
  private readonly taken: Set<string>;
  private readonly next = new Map<string, number>();
  private readonly base: string;
  constructor(taken: readonly string[], base: string) {
    this.taken = new Set(taken.map(groupNameKey));
    this.base = base;
  }
  take(wanted: string): string {
    const name = fittingName(wanted);
    if (name !== "" && this.keep(name)) return name;
    const key = name === "" ? "" : groupNameKey(name);
    for (let k = this.next.get(key) ?? (name === "" ? 1 : 2); ; k++) {
      const tail = name === "" ? `${k}` : ` ${k}`;
      const candidate = fittingName(name === "" ? this.base : name, MAX_NAME_LENGTH - tail.length) + tail;
      if (!this.keep(candidate)) continue;
      this.next.set(key, k + 1);
      return candidate;
    }
  }
  private keep(name: string): boolean {
    const key = groupNameKey(name);
    if (this.taken.has(key)) return false;
    this.taken.add(key);
    return true;
  }
}

export interface PlacedImport {
  components: Component[];
  /** By component of the plan: its id. */
  ids: string[];
  /** By body: the id of the component it lies in. */
  componentOf: string[];
}

/**
 * The components of `base` with the planned ones and the bodies in them. `newId` gives the id of a new component; `baseName` is the word for a component the
 * file gives no name ("Komponente"). Bodies of one step that end up in several components get their places, in the order of `bodies`.
 */
export function placeBodies(base: HalfCubeDocument, target: string, plan: TreePlan, bodies: readonly Body[], newId: () => string, baseName: string): PlacedImport {
  const uses = new Array<number>(COMPONENT_COLOR_COUNT).fill(0);
  if (plan.nodes.length > 0) for (const color of componentColors(base).values()) if (color !== null) uses[color]!++;
  const ids = plan.nodes.map(() => newId());
  const idOf = (node: number | null): string => (node === null ? target : ids[node]!);
  const names = new Map<string, SiblingNames>();
  const namesIn = (parent: string): SiblingNames => {
    let known = names.get(parent);
    if (known === undefined) names.set(parent, (known = new SiblingNames(parent === target ? childrenOf(base, target).map((c) => c.name) : [], baseName)));
    return known;
  };
  const held = new Map<string, Body[]>();
  const perStep = new Map<string, number>();
  bodies.forEach((body, i) => {
    const place = perStep.get(body.createdBy) ?? 0;
    perStep.set(body.createdBy, place + 1);
    const id = idOf(plan.bodies[i] ?? null);
    const list = held.get(id) ?? [];
    list.push({ ...body, place });
    held.set(id, list);
  });
  const added = plan.nodes.map((node, i): Component => {
    const parent = idOf(node.parent);
    const color = uses.indexOf(Math.min(...uses));
    uses[color]!++;
    return withParent({ id: ids[i]!, name: namesIn(parent).take(node.name), color, bodies: held.get(ids[i]!) ?? [] }, parent);
  });
  const targetName = fittingName(plan.targetName ?? "");
  const components = base.components.map((c) => (c.id === target ? { ...c, ...(targetName === "" ? {} : { name: targetName }), bodies: [...c.bodies, ...(held.get(target) ?? [])] } : c));
  const settled = settleBodyPlaces({ ...base, components: [...components, ...added] });
  return { components: settled.components, ids, componentOf: bodies.map((_, i) => idOf(plan.bodies[i] ?? null)) };
}

/**
 * The document with the occurrences of a file that was read with its places: the components that have some get a space of their own instead of a parent. A place
 * keeps the name the file gives it, unless it is the one it would have without (document/occurrences.ts numbers them).
 */
export function withPlacesOfFile(doc: HalfCubeDocument, target: string, tree: FileTree, plan: TreePlan, ids: readonly string[], newId: () => string): HalfCubeDocument {
  const idOf = (component: number | undefined): string => {
    const node = component === undefined ? null : (plan.nodeOf?.[component] ?? null);
    return node === null ? target : ids[node]!;
  };
  const added = (tree.occurrences ?? []).map((o): Occurrence => {
    const place = o.at === undefined ? undefined : storedPlace(placementOf({ place: o.at }));
    const name = fittingName(o.name ?? "");
    return { id: newId(), component: idOf(o.component), in: idOf(o.in), ...(place === undefined ? {} : { place }), ...(name === "" ? {} : { name }) };
  });
  const own = new Set(added.map((o) => o.component));
  const components = doc.components.map((c) => {
    if (!own.has(c.id)) return c;
    const { parent: _parent, ...rest } = c;
    return rest;
  });
  const before = doc.occurrences ?? [];
  const unnamed = occurrenceNames({ ...doc, components, occurrences: [...before, ...added.map(({ name: _name, ...o }) => o)] });
  const named = added.map(({ name, ...o }): Occurrence => (name === undefined || name === unnamed.get(o.id) ? o : { ...o, name }));
  return withCurrentFormat({ ...doc, components, occurrences: [...before, ...named] });
}
