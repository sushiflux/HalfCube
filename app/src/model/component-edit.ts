// Editing the components of a document: making, naming, nesting, colouring and hiding them, moving bodies between them, making one of a group of steps,
// taking one apart and deleting one with everything in it. Pure functions of the document (plan...) plus thin wrappers that commit the result to the
// store as exactly one undo step; the commands component.* and the menus of the browser tree all call these.
//
// Nothing here changes geometry or the order of the steps. A component is only a place things belong to, so everything but a delete leaves the engine's
// work as it is (document/components.ts, withoutComponents).
import { pruneAnalyses } from "../document/analysis-targets.ts";
import { bodiesWorkedOn, servedBodies } from "../document/component-steps.ts";
import {
  childrenOf,
  COMPONENT_COLOR_COUNT,
  componentDepth,
  componentOf,
  componentOfBody,
  goneWith,
  hasComponent,
  isWithin,
  MAX_COMPONENT_DEPTH,
  nextComponentColor,
  parentOf,
  ROOT_COMPONENT,
  settleBodyPlaces,
  subtreeHeight,
  withParent,
} from "../document/components.ts";
import { bodiesEndedBy, bodiesMadeBy } from "../document/kinds/derive.ts";
import { hasOwnSpace, occurrencesOfComponent, takeOwnSpace, withOccurrencesMoved, withoutOccurrencesOf } from "../document/occurrences.ts";
import { crossingSteps } from "../document/occurrence-rules.ts";
import { groupNameKey, groupsOf } from "../document/step-groups.ts";
import type { DocumentStore } from "../document/store.ts";
import { shortened } from "../document/text.ts";
import type { Component, HalfCubeDocument } from "../document/types.ts";
import { MAX_NAME_LENGTH, nameProblem, normalizeName, planDelete, type DeleteImpact, type DeleteRefusal, type NameError } from "./timeline-edit.ts";

/**
 * Why something cannot be done to a component; nothing is changed then.
 * - not_found: the document has no component, body or group of steps with this id;
 * - root: the top component lies in no other one, has no colour, and is neither deleted nor taken apart;
 * - name: the name is not usable (duplicate: another component with the same parent has it);
 * - cycle: the component would lie in itself or in one below it;
 * - too_deep: it would lie deeper than MAX_COMPONENT_DEPTH levels below root;
 * - placed: it has occurrences, which say what it lies in: it is not moved as a whole, and its content cannot go into the space around it while it is there more
 *   than once, or moved or turned;
 * - other_space: it would go into (or out of) a part that has places of its own, and steps would then work across its border, which no step does;
 * - color: no number of a colour;
 * - formula_in_use: a formula that stays uses a value of a step that would go with the component.
 */
export type ComponentRefusal =
  | { reason: "not_found"; kind: "component" | "body" | "group"; id: string }
  | { reason: "root" }
  | { reason: "name"; error: NameError; name: string }
  | { reason: "cycle"; id: string; parent: string }
  | { reason: "too_deep"; depth: number }
  | { reason: "placed"; id: string; occurrences: number }
  | { reason: "other_space"; steps: string[] }
  | { reason: "color"; color: number }
  | Extract<DeleteRefusal, { reason: "formula_in_use" }>;

export type Refused = { ok: false; refusal: ComponentRefusal };

const refused = (refusal: ComponentRefusal): Refused => ({ ok: false, refusal });
const unknown = (id: string): Refused => refused({ reason: "not_found", kind: "component", id });

/** The refusal of a document in which steps would work across the border of a part with places of its own, or null. Asked before a commit, which would throw. */
function crossingRefusal(doc: HalfCubeDocument): ComponentRefusal | null {
  const steps = crossingSteps(doc);
  return steps.length > 0 ? { reason: "other_space", steps } : null;
}

const withComponent = (doc: HalfCubeDocument, id: string, change: (c: Component) => Component): HalfCubeDocument => ({ ...doc, components: doc.components.map((c) => (c.id === id ? change(c) : c)) });

// ---------------------------------------------------------------------------------------------------------------------
// Names: unique among the components with the same parent

/** What is wrong with a name for a component below `parent` (null: fine; parent null: for root, which has nothing beside it). */
export const componentNameError = (doc: HalfCubeDocument, parent: string | null, text: string, exceptId?: string): NameError | null =>
  nameProblem(parent === null ? [] : childrenOf(doc, parent), text, exceptId);

/** The first free default name "<base>1", "<base>2" ... below `parent`. base is the word of the UI language ("Komponente"). */
export function freeComponentName(doc: HalfCubeDocument, parent: string, base: string): string {
  let k = 1;
  while (componentNameError(doc, parent, `${base}${k}`) === "duplicate") k++;
  return `${base}${k}`;
}

/** The name, or with the next free number behind it ("Halter 2") when a component below `parent` has it already. */
function numberedName(taken: readonly { id: string; name: string }[], wanted: string): string {
  const keys = new Set(taken.map((c) => groupNameKey(c.name)));
  let name = wanted;
  for (let k = 2; keys.has(groupNameKey(name)); k++) {
    const tail = ` ${k}`;
    name = shortened(wanted, MAX_NAME_LENGTH - tail.length).trimEnd() + tail;
  }
  return name;
}

/** A name like this one that no component below `parent` has: the name itself, or with the next free number behind it. */
export const freeComponentNameLike = (doc: HalfCubeDocument, parent: string, wanted: string): string => numberedName(childrenOf(doc, parent), normalizeName(wanted));

// ---------------------------------------------------------------------------------------------------------------------
// Moving what belongs to a component

/** The document with the bodies and steps belonging to `target`: the bodies at the end of its list, in their order before. */
function moved(doc: HalfCubeDocument, bodies: ReadonlySet<string>, steps: ReadonlySet<string>, target: string): HalfCubeDocument {
  const coming = doc.components.filter((c) => c.id !== target).flatMap((c) => c.bodies.filter((b) => bodies.has(b.id)));
  const next: HalfCubeDocument = {
    ...doc,
    timeline: doc.timeline.map((f) => (steps.has(f.id) && f.component !== target ? { ...f, component: target } : f)),
    components: doc.components.map((c) => {
      if (c.id === target) return coming.length === 0 ? c : { ...c, bodies: [...c.bodies, ...coming] };
      return c.bodies.some((b) => bodies.has(b.id)) ? { ...c, bodies: c.bodies.filter((b) => !bodies.has(b.id)) } : c;
    }),
  };
  return settleBodyPlaces(next, doc);
}

export interface MoveBodiesImpact {
  /** The bodies that go to the other component: those asked for and the ones a step that goes along uses up (the tools of a combine). */
  bodies: string[];
  /** The steps that go along because they are there for these bodies only, in timeline order. */
  steps: string[];
  /** The steps these bodies need that stay where they are, because bodies that do not move need them too, in timeline order. */
  sharedSteps: string[];
}

export type MoveBodiesPlan = { ok: true; changed: boolean; doc: HalfCubeDocument; impact: MoveBodiesImpact } | Refused;

/**
 * The document with the bodies in another component. Only what belongs where changes, never geometry or the order of the steps. The steps, sketches and
 * construction geometry that serve nothing but these bodies and lie in the component a body leaves go along; those other bodies need as well stay, and
 * the impact names both. Bodies that lie in the component already count as moved and change nothing.
 */
export function planMoveBodies(doc: HalfCubeDocument, bodyIds: readonly string[], target: string): MoveBodiesPlan {
  if (!hasComponent(doc, target)) return unknown(target);
  for (const id of bodyIds) if (!componentOfBody(doc, id)) return refused({ reason: "not_found", kind: "body", id });
  const going = new Set(bodyIds.filter((id) => componentOfBody(doc, id)!.id !== target));
  if (going.size === 0) return { ok: true, changed: false, doc, impact: { bodies: [], steps: [], sharedSteps: [] } };
  const sources = new Set([...going].map((id) => componentOfBody(doc, id)!.id));

  // A step that works only for bodies that go takes the bodies it uses up along (nothing is left of them but the record). One step can make the next one
  // qualify, so until nothing is added any more.
  const worked = new Map(doc.timeline.map((f) => [f.id, bodiesWorkedOn(doc, f)]));
  for (let before = -1; before !== going.size; ) {
    before = going.size;
    for (const f of doc.timeline) {
      const ended = new Set(bodiesEndedBy(f));
      const others = [...worked.get(f.id)!].filter((b) => !ended.has(b));
      if (others.length === 0 || others.some((b) => !going.has(b))) continue;
      for (const b of ended) if (sources.has(componentOfBody(doc, b)?.id ?? "")) going.add(b);
    }
  }

  const served = servedBodies(doc);
  const steps: string[] = [];
  const sharedSteps: string[] = [];
  for (const f of doc.timeline) {
    const bodies = [...served.get(f.id)!];
    if (f.component === target || !sources.has(f.component) || !bodies.some((b) => going.has(b))) continue;
    (bodies.every((b) => going.has(b)) ? steps : sharedSteps).push(f.id);
  }
  const next = moved(doc, going, new Set(steps), target);
  const crossing = crossingRefusal(next);
  if (crossing) return refused(crossing);
  return { ok: true, changed: true, doc: next, impact: { bodies: doc.components.flatMap((c) => c.bodies).filter((b) => going.has(b.id)).map((b) => b.id), steps, sharedSteps } };
}

export type MoveBodiesResult = { ok: true; changed: boolean; impact: MoveBodiesImpact } | Refused;

/** Moves bodies to another component as one undo step (see planMoveBodies). */
export function moveBodies(store: DocumentStore, bodyIds: readonly string[], target: string): MoveBodiesResult {
  const plan = planMoveBodies(store.getSnapshot(), bodyIds, target);
  if (!plan.ok) return plan;
  if (plan.changed) store.commit(plan.doc);
  return { ok: true, changed: plan.changed, impact: plan.impact };
}

// ---------------------------------------------------------------------------------------------------------------------
// Making one

export interface NewComponent {
  /** The name; absent: the first free "<base>1" style name. */
  name?: string | undefined;
  /** The word of the UI language the default name is made of. */
  base?: string | undefined;
  /** The component it lies in; absent: the active one. */
  parent?: string | undefined;
  /** Bodies it starts with, taken from where they are (planMoveBodies). */
  bodies?: readonly string[] | undefined;
}

/** The document with a new, empty component, or why there can be none. `name` is checked, `id` has to be a new one. */
function added(doc: HalfCubeDocument, id: string, name: string, parent: string): { ok: true; doc: HalfCubeDocument } | Refused {
  if (!hasComponent(doc, parent)) return unknown(parent);
  const depth = componentDepth(doc, parent) + 1;
  if (depth > MAX_COMPONENT_DEPTH) return refused({ reason: "too_deep", depth });
  const error = componentNameError(doc, parent, name);
  if (error) return refused({ reason: "name", error, name });
  const component: Component = withParent({ id, name, color: nextComponentColor(doc), bodies: [] }, parent);
  return { ok: true, doc: { ...doc, components: [...doc.components, component] } };
}

export type CreateResult = { ok: true; component: Component; moved: MoveBodiesImpact } | Refused;

/**
 * The document with a new component in `parent` that holds `bodies` and what is there for them only (planMoveBodies), not yet committed. The id comes from
 * the store; `doc` is its document or a change of it that is still to be committed.
 */
export function withNewComponent(
  store: DocumentStore,
  doc: HalfCubeDocument,
  options: Omit<NewComponent, "parent"> & { parent: string },
): { ok: true; doc: HalfCubeDocument; id: string; moved: MoveBodiesImpact } | Refused {
  const { parent } = options;
  if (!hasComponent(doc, parent)) return unknown(parent);
  const name = options.name === undefined ? freeComponentName(doc, parent, options.base ?? "Component") : normalizeName(options.name);
  // Checked under an id of its own first, so a refusal costs no number.
  const check = added(doc, "", name, parent);
  if (!check.ok) return check;
  const id = store.newId("h");
  const made = added(doc, id, name, parent);
  if (!made.ok) return made;
  const plan = planMoveBodies(made.doc, options.bodies ?? [], id);
  return plan.ok ? { ok: true, doc: plan.doc, id, moved: plan.impact } : plan;
}

/** Makes a component as one undo step and makes it the active one. It takes the first colour no other component has. */
export function createComponent(store: DocumentStore, options: NewComponent = {}): CreateResult {
  const made = withNewComponent(store, store.getSnapshot(), { ...options, parent: options.parent ?? store.activeComponent });
  if (!made.ok) return made;
  const next = store.commit(made.doc);
  store.activateComponent(made.id);
  return { ok: true, component: componentOf(next, made.id)!, moved: made.moved };
}

export type FromGroupResult = { ok: true; component: Component; steps: string[]; bodies: string[] } | Refused;

/**
 * Makes a component of a group of timeline steps as one undo step: the steps and the bodies they make belong to it, the group goes, its name stays (with a
 * number behind it when a component beside it has the name). It lies in `parent` (absent: the active component) and becomes the active one.
 */
export function componentFromGroup(store: DocumentStore, groupId: string, parent: string = store.activeComponent): FromGroupResult {
  const doc = store.getSnapshot();
  const group = groupsOf(doc).find((g) => g.id === groupId);
  if (!group) return refused({ reason: "not_found", kind: "group", id: groupId });
  if (!hasComponent(doc, parent)) return unknown(parent);
  const name = numberedName(childrenOf(doc, parent), normalizeName(group.name));
  const check = added(doc, "", name, parent);
  if (!check.ok) return check;
  const id = store.newId("h");
  const made = added(doc, id, name, parent);
  if (!made.ok) return made;
  const steps = doc.timeline.filter((f) => group.steps.includes(f.id));
  const bodies = new Set(steps.flatMap((f) => bodiesMadeBy(f, doc)));
  const next = { ...moved(made.doc, bodies, new Set(steps.map((f) => f.id)), id) };
  const groups = groupsOf(doc).filter((g) => g.id !== groupId);
  if (groups.length > 0) next.stepGroups = groups;
  else delete next.stepGroups;
  const crossing = crossingRefusal(next);
  if (crossing) return refused(crossing);
  const committed = store.commit(next);
  store.activateComponent(id);
  return { ok: true, component: componentOf(committed, id)!, steps: steps.map((f) => f.id), bodies: [...bodies] };
}

// ---------------------------------------------------------------------------------------------------------------------
// Naming, nesting, colouring, hiding

export type ChangeResult = { ok: true; changed: boolean } | Refused;

/** Commits the change of one component unless it is none. */
function change(store: DocumentStore, id: string, same: (c: Component) => boolean, next: (c: Component) => Component): ChangeResult {
  const doc = store.getSnapshot();
  const component = componentOf(doc, id);
  if (!component) return unknown(id);
  if (same(component)) return { ok: true, changed: false };
  store.commit(withComponent(doc, id, next));
  return { ok: true, changed: true };
}

/** Gives a component (root too) a new name as one undo step. The same name again changes nothing. */
export function renameComponent(store: DocumentStore, id: string, text: string): { ok: true; changed: boolean; name: string } | Refused {
  const doc = store.getSnapshot();
  const component = componentOf(doc, id);
  if (!component) return unknown(id);
  const name = normalizeName(text);
  if (name === component.name) return { ok: true, changed: false, name };
  const error = componentNameError(doc, parentOf(doc, component), text, id);
  if (error) return refused({ reason: "name", error, name });
  const result = change(store, id, () => false, (c) => ({ ...c, name }));
  return result.ok ? { ...result, name } : result;
}

/** Why a component cannot lie in `parent`, or null when it can (the tree asks while something is dragged over a row). */
export function parentRefusal(doc: HalfCubeDocument, id: string, parent: string): ComponentRefusal | null {
  const component = componentOf(doc, id);
  if (!component) return { reason: "not_found", kind: "component", id };
  if (!hasComponent(doc, parent)) return { reason: "not_found", kind: "component", id: parent };
  if (id === ROOT_COMPONENT) return { reason: "root" };
  if (hasOwnSpace(doc, id)) return { reason: "placed", id, occurrences: occurrencesOfComponent(doc, id).length };
  if (parentOf(doc, component) === parent) return null;
  if (isWithin(doc, id, parent)) return { reason: "cycle", id, parent };
  const depth = componentDepth(doc, parent) + 1 + subtreeHeight(doc, id);
  if (depth > MAX_COMPONENT_DEPTH) return { reason: "too_deep", depth };
  const error = componentNameError(doc, parent, component.name, id);
  if (error === "duplicate") return { reason: "name", error, name: component.name };
  return crossingRefusal(withComponent(doc, id, (c) => withParent(c, parent)));
}

/** Puts a component with everything below it into another one, as one undo step. */
export function setComponentParent(store: DocumentStore, id: string, parent: string): ChangeResult {
  const refusal = parentRefusal(store.getSnapshot(), id, parent);
  if (refusal) return refused(refusal);
  return change(store, id, (c) => (c.parent ?? ROOT_COMPONENT) === parent, (c) => withParent(c, parent));
}

/** Gives a component a colour of the row (its number), or with null the automatic one, as one undo step. Root has none. */
export function setComponentColor(store: DocumentStore, id: string, color: number | null): ChangeResult {
  if (!hasComponent(store.getSnapshot(), id)) return unknown(id);
  if (id === ROOT_COMPONENT) return refused({ reason: "root" });
  if (color !== null && !(Number.isInteger(color) && color >= 0 && color < COMPONENT_COLOR_COUNT)) return refused({ reason: "color", color });
  return change(store, id, (c) => (c.color ?? null) === color, ({ color: _color, ...rest }) => (color === null ? rest : { ...rest, color }));
}

/** Switches the eyes of components on or off as one undo step. The eyes of what is in them stay as they are. */
export function setComponentsVisible(store: DocumentStore, ids: readonly string[], visible: boolean): ChangeResult {
  const doc = store.getSnapshot();
  for (const id of ids) if (!hasComponent(doc, id)) return unknown(id);
  const wanted = new Set(ids.filter((id) => (componentOf(doc, id)!.hidden !== true) !== visible));
  if (wanted.size === 0) return { ok: true, changed: false };
  store.commit({ ...doc, components: doc.components.map((c) => (wanted.has(c.id) ? shown(c, visible) : c)) });
  return { ok: true, changed: true };
}

function shown({ hidden: _hidden, ...rest }: Component, visible: boolean): Component {
  return visible ? rest : { ...rest, hidden: true };
}

// ---------------------------------------------------------------------------------------------------------------------
// Taking apart and deleting

export interface DissolveImpact {
  /** The component the content goes to. */
  parent: string;
  bodies: string[];
  steps: string[];
  /** The components that lay directly in it. */
  components: string[];
  /** Those of them that got another name, because a component beside their new place has theirs. */
  renamed: { id: string; from: string; to: string }[];
  /** Analysis entries that went because they were about the component itself. */
  removedAnalyses: string[];
}

export type DissolvePlan = { ok: true; doc: HalfCubeDocument; impact: DissolveImpact } | Refused;

/**
 * The document without the component, with everything that was in it one level up. One with a space of its own gives it up first, which only goes when it is
 * there once and neither moved nor turned: everything else would put its content somewhere else.
 */
export function planDissolve(before: HalfCubeDocument, id: string): DissolvePlan {
  const component = componentOf(before, id);
  if (!component) return unknown(id);
  const parent = parentOf(before, component);
  if (parent === null) return refused({ reason: "root" });
  let doc = before;
  if (hasOwnSpace(before, id)) {
    const back = takeOwnSpace(before, id);
    if (!back.ok) return refused({ reason: "placed", id, occurrences: occurrencesOfComponent(before, id).length });
    doc = back.doc;
  }
  const steps = doc.timeline.filter((f) => f.component === id).map((f) => f.id);
  const bodies = component.bodies.map((b) => b.id);
  let next = moved(doc, new Set(bodies), new Set(steps), parent);
  next = withOccurrencesMoved({ ...next, components: next.components.filter((c) => c.id !== id) }, id, parent);
  const renamed: DissolveImpact["renamed"] = [];
  const children = childrenOf(doc, id);
  for (const child of children) {
    // Its occurrences went up with withOccurrencesMoved.
    if (hasOwnSpace(doc, child.id)) continue;
    const name = numberedName(childrenOf(next, parent), child.name);
    if (name !== child.name) renamed.push({ id: child.id, from: child.name, to: name });
    next = withComponent(next, child.id, (c) => withParent({ ...c, name }, parent));
  }
  const pruned = pruneAnalyses(next);
  return { ok: true, doc: pruned.doc, impact: { parent, bodies, steps, components: children.map((c) => c.id), renamed, removedAnalyses: pruned.removed } };
}

export type DissolveResult = { ok: true; impact: DissolveImpact } | Refused;

/** Takes a component apart as one undo step; what was in it is kept. When it was active, the one its content went to is. */
export function dissolveComponent(store: DocumentStore, id: string): DissolveResult {
  const plan = planDissolve(store.getSnapshot(), id);
  if (!plan.ok) return plan;
  const wasActive = store.activeComponent === id;
  store.commit(plan.doc);
  if (wasActive) store.activateComponent(plan.impact.parent);
  return { ok: true, impact: plan.impact };
}

export interface DeleteComponentImpact extends DeleteImpact {
  /** The component and everything below it. */
  components: string[];
  /** The steps of other components that go too: they depend on something that goes, or worked for nothing else. In timeline order. */
  foreignSteps: string[];
  /** The bodies of other components that go too, because a step that goes made them. */
  foreignBodies: string[];
  /** Bodies that lay in it but stay, in the component of their step: the step lies outside and makes other bodies too (one copy of a pattern). */
  returnedBodies: string[];
}

export type DeleteComponentPlan = { ok: true; doc: HalfCubeDocument; impact: DeleteComponentImpact } | Refused;

/**
 * The document without the component, everything below it, their steps and bodies and whatever depends on those (planDelete), and what that takes, for
 * the question before it and the answer after it. A step outside that works for nothing but bodies in it goes as well. Refused for root, and when a formula
 * that stays uses a value of a step that would go. A component that has an occurrence somewhere else as well stays there; the occurrences in what goes go.
 */
export function planDeleteComponent(doc: HalfCubeDocument, id: string): DeleteComponentPlan {
  if (!hasComponent(doc, id)) return unknown(id);
  if (id === ROOT_COMPONENT) return refused({ reason: "root" });
  const gone = new Set(goneWith(doc, id));
  const inside = new Set(doc.components.filter((c) => gone.has(c.id)).flatMap((c) => c.bodies.map((b) => b.id)));
  const own = new Set(doc.timeline.filter((f) => gone.has(f.component)).map((f) => f.id));
  const workers = doc.timeline.filter((f) => {
    if (own.has(f.id) || bodiesMadeBy(f, doc).length === 0) return false;
    return [...bodiesWorkedOn(doc, f)].every((b) => inside.has(b));
  });
  const plan = planDelete(doc, [...own, ...workers.map((f) => f.id)]);
  if (!plan.ok) {
    if (plan.refusal.reason === "formula_in_use") return refused(plan.refusal);
    throw new Error(`The step "${plan.refusal.id}" of the component "${id}" is not in the timeline.`);
  }
  const { impact } = plan;
  // What is left in it was made by a step that stays, so it belongs to that step's component again.
  let next = plan.doc;
  const returnedBodies = next.components.filter((c) => gone.has(c.id)).flatMap((c) => c.bodies);
  for (const b of returnedBodies) next = moved(next, new Set([b.id]), new Set(), next.timeline.find((f) => f.id === b.createdBy)?.component ?? ROOT_COMPONENT);
  next = withoutOccurrencesOf(settleBodyPlaces({ ...next, components: next.components.filter((c) => !gone.has(c.id)) }, doc), gone);
  const pruned = pruneAnalyses(next);
  const steps = new Set([...impact.requested, ...impact.dependents]);
  return {
    ok: true,
    doc: pruned.doc,
    impact: {
      ...impact,
      removedAnalyses: [...impact.removedAnalyses, ...pruned.removed],
      trimmedAnalyses: [...new Set([...impact.trimmedAnalyses, ...pruned.trimmed])].filter((a) => !pruned.removed.includes(a)),
      components: [...gone],
      foreignSteps: doc.timeline.filter((f) => steps.has(f.id) && !gone.has(f.component)).map((f) => f.id),
      foreignBodies: impact.removedBodies.filter((b) => !inside.has(b)),
      returnedBodies: returnedBodies.map((b) => b.id),
    },
  };
}

export type DeleteComponentResult = { ok: true; impact: DeleteComponentImpact } | Refused;

/** Deletes a component with everything in it as one undo step (planDeleteComponent). When the active one goes, the one it lay in is active. */
export function deleteComponent(store: DocumentStore, id: string): DeleteComponentResult {
  const doc = store.getSnapshot();
  const plan = planDeleteComponent(doc, id);
  if (!plan.ok) return plan;
  const wasActive = plan.impact.components.includes(store.activeComponent);
  const parent = parentOf(doc, componentOf(doc, id)!) ?? ROOT_COMPONENT;
  store.commit(plan.doc);
  if (wasActive) store.activateComponent(parent);
  return { ok: true, impact: plan.impact };
}
