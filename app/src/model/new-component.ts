// "As a new component" in the function dialogs: the body a new step makes gets a component of its own, below the active one, in the same undo step as the
// step itself. The dialog (or a command) states the wish for the step it is making; the editor of the step commits through commitStep, which honours it.
//
// The wish is state of the open dialog, not of the document, and holds only for a step that is new and makes a body: a step that joins or cuts changes a
// body that lies in a component already, and an existing step that is edited is never moved to another component by its dialog. The active component stays
// the active one.
import { bodiesOfStep, componentDepth, MAX_COMPONENT_DEPTH } from "../document/components.ts";
import type { DocumentStore } from "../document/store.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import { componentNameError, freeComponentName, withNewComponent } from "./component-edit.ts";
import type { NameError } from "./timeline-edit.ts";

export interface NewComponentWish {
  /** The step it is for; the ids of steps that were never committed are not used again. */
  readonly featureId: string;
  readonly wanted: boolean;
  /** The name as typed; null: the next free default name. */
  readonly name: string | null;
  /** The word of the UI language the default name is made of. */
  readonly base: string;
}

interface Slot {
  wish: NewComponentWish | null;
  readonly listeners: Set<() => void>;
}

// One per open document: only one dialog runs at a time, so one wish is enough.
const slots = new WeakMap<DocumentStore, Slot>();

function slotOf(store: DocumentStore): Slot {
  let slot = slots.get(store);
  if (!slot) slots.set(store, (slot = { wish: null, listeners: new Set() }));
  return slot;
}

/** What was last wished for in this document, or null. The same object until it changes. */
export const newComponentWish = (store: DocumentStore): NewComponentWish | null => slotOf(store).wish;

/** States the wish for a step, in place of any before it; null takes it back. */
export function setNewComponentWish(store: DocumentStore, wish: NewComponentWish | null): void {
  const slot = slotOf(store);
  slot.wish = wish;
  for (const l of [...slot.listeners]) l();
}

export function subscribeNewComponentWish(store: DocumentStore, listener: () => void): () => void {
  const { listeners } = slotOf(store);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The active component lies as deep as components can: none fits below it. */
export const isDeepestComponent = (store: DocumentStore): boolean => componentDepth(store.getSnapshot(), store.activeComponent) >= MAX_COMPONENT_DEPTH;

/** The name the component of a wish gets: the typed one, or the next free default name below the active component. */
export const newComponentName = (store: DocumentStore, wish: Pick<NewComponentWish, "name" | "base">): string =>
  wish.name ?? freeComponentName(store.getSnapshot(), store.activeComponent, wish.base);

/** What is wrong with a typed name for a component below the active one, or null. */
export const newComponentNameError = (store: DocumentStore, name: string): NameError | null => componentNameError(store.getSnapshot(), store.activeComponent, name);

/**
 * Commits the document with the step `featureId` as one undo step. When a component of its own is wished for it, and the step is new and makes a body, the
 * component is part of that undo step: it lies below the active one, and the step, its bodies and the sketches nothing else needs belong to it.
 * A wish that cannot be met any more (the document changed under the dialog) never costs the step: it is committed without a component.
 */
export function commitStep(store: DocumentStore, doc: HalfCubeDocument, featureId: string): void {
  const wish = newComponentWish(store);
  const before = store.getSnapshot();
  const meant = wish?.featureId === featureId && wish.wanted && !before.timeline.some((f) => f.id === featureId);
  const bodies = meant ? bodiesOfStep(doc.components, featureId).map((b) => b.id) : [];
  if (wish && bodies.length > 0) {
    const parent = store.activeComponent;
    const typed = wish.name !== null && componentNameError(before, parent, wish.name) === null ? wish.name : null;
    const made = withNewComponent(store, doc, { name: typed ?? undefined, base: wish.base, parent, bodies });
    if (made.ok) doc = made.doc;
  }
  if (wish?.featureId === featureId) setNewComponentWish(store, null);
  store.commit(doc);
}

/** The component the first body of a step lies in, or null when the step has none. */
export function componentOfNewBodies(store: DocumentStore, featureId: string): string | null {
  const { components } = store.getSnapshot();
  return components.find((c) => c.bodies.some((b) => b.createdBy === featureId))?.id ?? null;
}
