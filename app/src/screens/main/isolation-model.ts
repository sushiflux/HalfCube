// "Isolieren" in the browser tree: shows only the isolated body, sketch, component or selection set and hides everything
// else in the 3D view. It is a state of the view, never of the document: no undo step, nothing is saved, the eyes of the rows keep showing what the document says,
// and a new document starts without it. Pure functions on the document, tested in Node; use-isolation.ts holds the state in the window.
//
// Isolation is never decided by a distance or a threshold (neither to the middle of the selection nor to anything else): the things that stay are named by the
// target and nothing else.
//
// What the target leaves visible:
//   - a body: that body, shown even when its eye is off (the user asked for exactly this body); no sketch, no construction geometry.
//   - a sketch: its curves, shown even when its eye is off; no body.
//   - a component: its bodies and those of the components below it as their eyes say (a hidden screw of the component stays hidden; the eye of the component
//     itself does not count), no sketch.
//   - a set: the bodies, sketches and components it names (an explicit body or sketch shows even when its eye is off), and the bodies of the faces, edges and corners it names.
// The origin (planes, axes, point) and the grid are the frame of reference and stay as the eyes of the origin say. What did not exist when the isolation began (a body
// that a command makes while it holds) is shown: it is the user's new work.
import { allBodies } from "../../document/body-transparency.ts";
import { pathsOf } from "../../document/active-place.ts";
import { hiddenBodyIds, withBodyVisible } from "../../document/body-visible.ts";
import { bodiesInSubtree, componentOf, componentOfBody, componentPath, containersOf, ROOT_COMPONENT, stepsInSubtree } from "../../document/components.ts";
import { constructionStepIds } from "../../document/construction-visible.ts";
import { occurrencesOf, spaceOf } from "../../document/occurrences.ts";
import { placeNames } from "../../model/occurrence-edit.ts";
import { selectionSetsOf } from "../../document/selection-sets.ts";
import type { HalfCubeDocument, SelectionSetMember } from "../../document/types.ts";
import type { IsolationTarget } from "../../commands/workspace.ts";
import type { IsolatedPlaces } from "./scene-places.ts";
import { baseOfRowId, CONSTRUCTION_FOLDER_ID, CURVES_FOLDER_ID, inComponent, isAtOrAround, type TreeRow } from "./tree-model.ts";

export type { IsolationTarget };

/** What the isolation hides (captured when it began) and what it shows although an eye says no. */
export interface Isolation {
  target: IsolationTarget;
  /** The text the bar and the status line name it with ("Deckel", the name of the set). */
  label: string;
  /** The bodies, sketch steps and construction steps that were there when it began and are not part of the target. */
  hiddenBodies: ReadonlySet<string>;
  hiddenSketches: ReadonlySet<string>;
  hiddenConstruction: ReadonlySet<string>;
  /** The bodies and sketches the target names itself: shown although their eye is off. */
  forcedBodies: ReadonlySet<string>;
  forcedSketches: ReadonlySet<string>;
}

const sketchIds = (doc: Pick<HalfCubeDocument, "timeline">): string[] => doc.timeline.filter((f) => f.type === "sketch").map((f) => f.id);

interface Scope {
  label: string;
  /** Bodies that stay shown and, of them, the ones shown although their eye is off. */
  bodies: Set<string>;
  forcedBodies: Set<string>;
  sketches: Set<string>;
  forcedSketches: Set<string>;
}

/** A component and everything that lies in it, also a part that has its first place somewhere else. */
function componentsIn(doc: HalfCubeDocument, id: string): Set<string> {
  const out = new Set([id]);
  for (let before = 0; before !== out.size; ) {
    before = out.size;
    for (const c of doc.components) if (containersOf(doc, c).some((around) => out.has(around))) out.add(c.id);
  }
  return out;
}

/**
 * A component stays with its bodies and those below it as the eyes in it say. Its own eye and those around it do not count: the user asked for exactly
 * this component, so the bodies only these eyes hide are shown.
 */
function scopeOfComponent(doc: HalfCubeDocument, id: string, scope: Scope): void {
  const around = new Set(componentPath(doc, id).map((c) => c.id));
  const byEyesInside = new Set(hiddenBodyIds({ ...doc, components: doc.components.map((c) => (around.has(c.id) ? { ...c, hidden: undefined } : c)) }));
  const inside = componentsIn(doc, id);
  for (const b of doc.components.flatMap((c) => (inside.has(c.id) ? c.bodies : []))) {
    scope.bodies.add(b.id);
    if (!byEyesInside.has(b.id)) scope.forcedBodies.add(b.id);
  }
}

function scopeOfMembers(doc: HalfCubeDocument, members: readonly SelectionSetMember[], scope: Scope): void {
  const bodyIds = new Set(allBodies(doc).map((b) => b.id));
  const sketches = new Set(sketchIds(doc));
  for (const m of members) {
    if (m.kind === "component") {
      scopeOfComponent(doc, m.component, scope);
    } else if (m.kind === "sketch") {
      if (sketches.has(m.sketch)) {
        scope.sketches.add(m.sketch);
        scope.forcedSketches.add(m.sketch);
      }
    } else if (bodyIds.has(m.body)) {
      scope.bodies.add(m.body);
      scope.forcedBodies.add(m.body);
    }
  }
}

/** The isolation of a target in the document as it is now, or null when the document has no such thing (the target is gone) or the set names nothing that still exists. */
export function isolationOf(doc: HalfCubeDocument, target: IsolationTarget): Isolation | null {
  const at = placeOf(target);
  // The one place that was asked for is gone: a part with others left is not shown somewhere else instead.
  if (at !== undefined && !places(doc, target).includes(at)) return null;
  const scope: Scope = { label: "", bodies: new Set(), forcedBodies: new Set(), sketches: new Set(), forcedSketches: new Set() };
  switch (target.kind) {
    case "body": {
      const body = allBodies(doc).find((b) => b.id === target.id);
      if (!body) return null;
      scope.label = body.name;
      scope.bodies.add(body.id);
      scope.forcedBodies.add(body.id);
      break;
    }
    case "sketch": {
      const step = doc.timeline.find((f) => f.id === target.id && f.type === "sketch");
      if (!step) return null;
      scope.label = step.name;
      scope.sketches.add(step.id);
      scope.forcedSketches.add(step.id);
      break;
    }
    case "component": {
      const component = doc.components.find((c) => c.id === target.id);
      if (!component) return null;
      scope.label = component.name;
      scopeOfComponent(doc, target.id, scope);
      break;
    }
    case "set": {
      const set = selectionSetsOf(doc).find((s) => s.id === target.id);
      if (!set) return null;
      scope.label = set.name;
      scopeOfMembers(doc, set.members, scope);
      if (scope.bodies.size === 0 && scope.sketches.size === 0) return null;
      break;
    }
  }
  return {
    target,
    // One of equal parts is named by its place ("Halter:2").
    label: (target.kind === "component" && at !== undefined ? placeNames(doc).get(at.split("/").at(-1)!) : undefined) ?? scope.label,
    hiddenBodies: new Set(allBodies(doc).filter((b) => !scope.bodies.has(b.id)).map((b) => b.id)),
    hiddenSketches: new Set(sketchIds(doc).filter((id) => !scope.sketches.has(id))),
    hiddenConstruction: new Set(constructionStepIds(doc)),
    forcedBodies: scope.forcedBodies,
    forcedSketches: scope.forcedSketches,
  };
}

/** The same target in the same state? (The window keeps one object per isolation; this tells "start the one that runs already".) */
export const sameTarget = (a: IsolationTarget | null, b: IsolationTarget | null): boolean => (a === null || b === null ? a === b : a.kind === b.kind && a.id === b.id && placeOf(a) === placeOf(b));
const placeOf = (t: IsolationTarget): string | undefined => ("at" in t ? t.at : undefined);
const places = (doc: HalfCubeDocument, t: IsolationTarget): readonly string[] => pathsOf(doc, t.kind === "body" ? (componentOfBody(doc, t.id)?.id ?? "") : t.id);

/**
 * At which places the isolated thing is shown, for a document with components at several places: at the one that was asked for, otherwise wherever it is, but
 * a part that also lies somewhere else is not shown there. Undefined when the isolation says nothing about places.
 */
export function isolatedPlaces(isolation: Isolation | null, doc: HalfCubeDocument): IsolatedPlaces | undefined {
  const target = isolation?.target;
  if (!target || (target.kind !== "body" && target.kind !== "component") || occurrencesOf(doc).length === 0) return undefined;
  const component = target.kind === "component" ? target.id : componentOfBody(doc, target.id)?.id;
  if (component === undefined) return undefined;
  const eyesOff = new Set(componentPath(doc, component).map((c) => c.id));
  const { at } = target;
  if (at !== undefined) return { eyesOff, askedFor: (p) => (p.path === at || p.path.startsWith(`${at}/`) ? at.split("/").length : null) };
  const space = spaceOf(doc, component);
  // What lies in the component without a space of its own: an occurrence in one of these is a place inside the component.
  const inside = new Set(target.kind === "component" ? [...componentsIn(doc, component)].filter((c) => spaceOf(doc, c) === space) : []);
  const inComponent = new Map(occurrencesOf(doc).map((o) => [o.id, o.in]));
  return {
    eyesOff,
    askedFor: (p) => {
      if (p.component === space) return p.occurrences.length;
      const first = p.occurrences.findIndex((id) => inside.has(inComponent.get(id)!));
      return first < 0 ? null : first;
    },
  };
}


/** The bodies the 3D view leaves out: the ones whose eye is off (but not the ones the target names itself) and the ones the isolation hides. */
export function hiddenBodiesUnder(isolation: Isolation | null, eyeHidden: readonly string[]): string[] {
  if (!isolation) return [...eyeHidden];
  const out = new Set(eyeHidden.filter((id) => !isolation.forcedBodies.has(id)));
  for (const id of isolation.hiddenBodies) out.add(id);
  return [...out];
}

/**
 * The document as the 3D view shows its bodies: the eye of every body is what the view uses (the ones the isolation hides are off, the ones its target names
 * are on). What the analyses draw is resolved against this document (visibleOnly), so an analysis never draws on a body the view leaves out. The same document
 * comes back without an isolation or when it changes no eye; never given back to the store.
 */
export function docShownUnder(isolation: Isolation | null, doc: HalfCubeDocument): HalfCubeDocument {
  if (!isolation) return doc;
  const hidden = new Set(hiddenBodiesUnder(isolation, hiddenBodyIds(doc)));
  const all = allBodies(doc).map((b) => b.id);
  // The eyes of the components are part of what was worked out; left in, they would hide a body the target names.
  const plain = doc.components.some((c) => c.hidden) ? { ...doc, components: doc.components.map(({ hidden: _hidden, ...c }) => c) } : doc;
  return withBodyVisible(withBodyVisible(plain, all.filter((id) => hidden.has(id)), false), all.filter((id) => !hidden.has(id)), true);
}

/** Whether the 3D view draws a finished sketch: its eye is on (or the target names it) and the isolation does not hide it. */
export function sketchShownUnder(isolation: Isolation | null, sketch: { id: string; visible: boolean }): boolean {
  if (!isolation) return sketch.visible;
  if (isolation.hiddenSketches.has(sketch.id)) return false;
  return sketch.visible || isolation.forcedSketches.has(sketch.id);
}

/** What a body's count says in the bar: how many bodies the isolation hides in the document as it is now (the ones that are hidden by it, not by an eye). */
export function hiddenCount(isolation: Isolation | null, doc: Pick<HalfCubeDocument, "components">): number {
  if (!isolation) return 0;
  const present = new Set(allBodies(doc).map((b) => b.id));
  let n = 0;
  for (const id of isolation.hiddenBodies) if (present.has(id)) n += 1;
  return n;
}

/**
 * Whether a tree row is shown pale while the isolation is on: the things it hides (a body, a sketch, construction geometry), and a component or a folder
 * whose content is hidden altogether. The eyes of the rows are not touched: they keep saying what the document says.
 */
export function rowPale(isolation: Isolation | null, row: TreeRow, doc: Pick<HalfCubeDocument, "components" | "timeline">): boolean {
  if (!isolation) return false;
  const { target } = isolation;
  // One place is isolated: the rows of the others are pale, whatever they show.
  const at = placeOf(target);
  if (at !== undefined && row.place !== undefined && row.places === undefined && !isAtOrAround(row.place, at) && !isAtOrAround(at, row.place)) return true;
  switch (row.kind) {
    case "body":
      return row.bodyId !== undefined && isolation.hiddenBodies.has(row.bodyId);
    case "sketch":
      return row.featureId !== undefined && isolation.hiddenSketches.has(row.featureId);
    case "datum":
      return row.featureId !== undefined && isolation.hiddenConstruction.has(row.featureId);
    case "component": {
      if (target.kind === "component" && target.id === row.componentId) return false;
      const component = doc.components.find((c) => c.id === row.componentId);
      if (!component) return false;
      // A component row is pale when nothing in the component or below it stays, neither a body nor a sketch.
      const anyBody = bodiesInSubtree(doc, component.id).some((b) => !isolation.hiddenBodies.has(b.id));
      const anySketch = stepsInSubtree(doc, component.id).some((f) => f.type === "sketch" && !isolation.hiddenSketches.has(f.id));
      return !anyBody && !anySketch;
    }
    case "folder": {
      // A folder is about the component it lies in.
      const component = row.component ?? ROOT_COMPONENT;
      const steps = doc.timeline.filter((f) => f.component === component);
      const id = baseOfRowId(row.id);
      if (id === inComponent("folder:sketches", component)) {
        const all = steps.filter((f) => f.type === "sketch");
        return all.length > 0 && all.every((f) => isolation.hiddenSketches.has(f.id));
      }
      if (id === inComponent("folder:bodies", component)) {
        const all = componentOf(doc, component)?.bodies ?? [];
        return all.length > 0 && all.every((b) => isolation.hiddenBodies.has(b.id));
      }
      if (id === inComponent(CONSTRUCTION_FOLDER_ID, component) || id === inComponent(CURVES_FOLDER_ID, component)) {
        const all = constructionStepIds({ timeline: steps });
        return all.length > 0 && all.every((id) => isolation.hiddenConstruction.has(id));
      }
      return false;
    }
    case "analyses":
    case "analysis":
    case "animation":
    case "animations":
    case "axis":
    case "drawing":
    case "drawingView":
    case "drawings":
    case "joint":
    case "lamp":
    case "lamps":
    case "massUnits":
    case "projection":
    case "origin":
    case "plane":
    case "selectionSet":
    case "selectionSets":
    case "settings":
    case "units":
    case "view":
    case "views":
      return false;
  }
}

/** What a tree row can be isolated as: a body, a sketch or a component (not a body a step used up), else null. */
export function isolationTargetOfRow(row: TreeRow): IsolationTarget | null {
  // A row of something that is there several times is about the place it stands for; the row of equal parts is about all of them.
  const at = row.place === undefined || row.place === "" || row.places !== undefined || !row.id.includes("@") ? {} : { at: row.place };
  if (row.kind === "body" && row.bodyId !== undefined && row.endedBy === undefined) return { kind: "body", id: row.bodyId, ...at };
  if (row.kind === "sketch" && row.featureId !== undefined) return { kind: "sketch", id: row.featureId };
  if (row.kind === "component" && row.componentId !== undefined) return { kind: "component", id: row.componentId, ...at };
  return null;
}

/** The status line while isolated: what is isolated, how many bodies are out, how to leave. */
export function isolationStatus(isolation: Isolation, hidden: number, text: { isolated: string; hidden: (count: number) => string; leave: string }): string {
  return [`${text.isolated} ${isolation.label}`, text.hidden(hidden), text.leave].join(" · ");
}
