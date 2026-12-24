// The commands of the selection sets and of isolating. selectionSet.create, .rename, .replace and .delete change the
// document: one call is one undo step (a call that changes nothing makes none). selectionSet.select and view.isolate / view.endIsolation change only what
// the 3D view shows (the selection, what is isolated): no undo step, nothing saved, the eyes of the bodies and sketches stay as they are. The window runs
// them for the folder "Auswahlsätze" and the isolate buttons of the browser tree; the later AI interface calls the same ones.
//
// Isolating is never decided by a distance or a threshold: the target (a body, a sketch, a component or a set) names what stays.
import { MAX_SELECTION_SET_MEMBERS, MAX_SELECTION_SET_NAME_LENGTH, createSelectionSet, deleteSelectionSet, nextSelectionSetName, renameSelectionSet, replaceSelectionSet, selectionSetsOf, type SelectionSetFailure } from "../document/selection-sets.ts";
import type { SelectionSetMember } from "../document/types.ts";
import { fail, failParams, type AvailabilityContext, type CommandRegistry, type Unavailable } from "./registry.ts";
import { array, object, oneOf, optional, string } from "./params.ts";

const needsViewState = (ctx: AvailabilityContext): true | Unavailable =>
  ctx.workspace.viewState ? true : { reason: "needs_view", message: "There is no 3D view to isolate in or to select in (the window has no viewport yet)." };

const setId = string({ minLength: 1, description: "Id of the selection set (\"w3\")." });
const setName = (description: string) => string({ minLength: 1, maxLength: MAX_SELECTION_SET_NAME_LENGTH, description });

const member = object(
  {
    kind: oneOf(["body", "component", "face", "edge", "vertex", "sketch"] as const, { description: "What kind of thing it is." }),
    body: optional(string({ minLength: 1, description: "Id of the body (kinds body, face, edge, vertex)." })),
    component: optional(string({ minLength: 1, description: "Id of the component (kind component)." })),
    sketch: optional(string({ minLength: 1, description: "Id of the sketch step (kind sketch)." })),
    name: optional(string({ minLength: 1, description: "Persistent name of the face, edge or corner (kinds face, edge, vertex), as the engine gives it in the body's lists." })),
  },
  { description: "One thing: a whole body, a component, a sketch, or a face, edge or corner of a body by its persistent name." },
);
const members = (description: string) => array(member, { minItems: 1, maxItems: MAX_SELECTION_SET_MEMBERS, description });

type MemberParam = { kind: SelectionSetMember["kind"]; body?: string | undefined; component?: string | undefined; sketch?: string | undefined; name?: string | undefined };

/** The stored member a parameter names; a missing field of its kind is an invalid parameter that says which. */
function toMember(p: MemberParam, index: number): SelectionSetMember {
  const need = (value: string | undefined, field: string): string => {
    if (value === undefined) return failParams([{ path: `members[${index}].${field}`, message: `members[${index}] of kind "${p.kind}" needs "${field}".`, code: "required" }]);
    return value;
  };
  switch (p.kind) {
    case "body":
      return { kind: "body", body: need(p.body, "body") };
    case "component":
      return { kind: "component", component: need(p.component, "component") };
    case "sketch":
      return { kind: "sketch", sketch: need(p.sketch, "sketch") };
    case "face":
      return { kind: "face", body: need(p.body, "body"), face: need(p.name, "name") };
    case "edge":
      return { kind: "edge", body: need(p.body, "body"), edge: need(p.name, "name") };
    case "vertex":
      return { kind: "vertex", body: need(p.body, "body"), vertex: need(p.name, "name") };
  }
}

/** Answers a refused edit of the sets with the error the caller can act on. */
function refuse(failure: SelectionSetFailure): never {
  switch (failure.reason) {
    case "invalid_name":
      return failParams(failure.problems.map((message) => ({ path: "name", message, code: failure.reason })));
    case "empty_set":
      return fail("refused", "A selection set needs at least one thing to select; nothing was given.", { reason: "empty_set" });
    case "too_many":
      return fail("refused", `The document holds ${failure.limit} selection sets already, which is the most it can hold; delete one first.`, { reason: "too_many", limit: failure.limit });
    case "too_many_members":
      return fail("refused", `A selection set holds at most ${failure.limit} things.`, { reason: "too_many_members", limit: failure.limit });
    case "not_found":
      return fail("not_found", `No selection set has the id "${failure.id}".`, { id: failure.id });
  }
}

export function defineSelectionSetCommands(registry: CommandRegistry): void {
  registry.define({
    id: "selectionSet.create",
    title: "commands.selectionSet.create",
    params: object({
      name: optional(setName("Name of the set. Default \"Selection set <n>\" with the first number that no set carries yet.")),
      members: members("What the set selects: bodies, components, sketches, and faces, edges or corners by their persistent names. Each thing once; a repeat is dropped."),
    }),
    run: (ctx, p) => {
      const name = p.name ?? nextSelectionSetName(selectionSetsOf(ctx.store.getSnapshot()), "Selection set");
      const result = createSelectionSet(ctx.store, name, p.members.map(toMember));
      if (!result.ok) return refuse(result);
      return { set: result.set };
    },
  });

  registry.define({
    id: "selectionSet.rename",
    title: "commands.selectionSet.rename",
    params: object({ id: setId, name: setName("The new name; spaces around it are dropped.") }),
    run: (ctx, p) => {
      const result = renameSelectionSet(ctx.store, p.id, p.name);
      if (!result.ok) return refuse(result);
      return { set: result.set, changed: result.changed };
    },
  });

  registry.define({
    id: "selectionSet.replace",
    title: "commands.selectionSet.replace",
    params: object({ id: setId, members: members("What the set selects from now on; its old things are dropped. The name stays.") }),
    run: (ctx, p) => {
      const result = replaceSelectionSet(ctx.store, p.id, p.members.map(toMember));
      if (!result.ok) return refuse(result);
      return { set: result.set, changed: result.changed };
    },
  });

  registry.define({
    id: "selectionSet.delete",
    title: "commands.selectionSet.delete",
    params: object({ id: setId }),
    run: (ctx, p) => {
      const result = deleteSelectionSet(ctx.store, p.id);
      if (!result.ok) return refuse(result);
      return { set: result.set };
    },
  });

  registry.define({
    id: "selectionSet.select",
    title: "commands.selectionSet.select",
    params: object({ id: setId }),
    undo: "none",
    duringGesture: "run",
    available: needsViewState,
    run: (ctx, p) => {
      const service = ctx.workspace.viewState;
      if (!service) return fail("unavailable", "There is no 3D view to select in.", { reason: "needs_view" });
      const result = service.selectSet(p.id);
      if (!result.ok) return fail("not_found", `No selection set has the id "${p.id}".`, { id: p.id });
      return { selected: result.selected, missing: result.missing };
    },
  });

  registry.define({
    id: "view.isolate",
    title: "commands.view.isolate",
    params: object({
      kind: oneOf(["body", "sketch", "component", "set"] as const, { description: "What to isolate: a body, a sketch step, a component or a selection set." }),
      id: string({ minLength: 1, description: "Id of that body, sketch step, component or selection set." }),
      at: optional(string({ minLength: 1, description: "A body or component that is there several times: only at this place, the ids of the occurrences on the way to it (i7/i3). Absent: at all of them." })),
    }),
    undo: "none",
    duringDialog: "run",
    duringGesture: "run",
    available: needsViewState,
    run: (ctx, p) => {
      const service = ctx.workspace.viewState;
      if (!service) return fail("unavailable", "There is no 3D view to isolate in.", { reason: "needs_view" });
      const result = service.isolate(p.at !== undefined && (p.kind === "body" || p.kind === "component") ? { kind: p.kind, id: p.id, at: p.at } : { kind: p.kind, id: p.id });
      if (!result.ok) return fail("not_found", `The ${p.kind} "${p.id}" is not in the document, or the set names nothing that exists.`, { id: p.id });
      return { label: result.label, changed: result.changed };
    },
  });

  registry.define({
    id: "view.endIsolation",
    title: "commands.view.endIsolation",
    params: object({}),
    undo: "none",
    duringDialog: "run",
    duringGesture: "run",
    available: needsViewState,
    run: (ctx) => {
      const service = ctx.workspace.viewState;
      if (!service) return fail("unavailable", "There is no 3D view to end the isolation in.", { reason: "needs_view" });
      return { ended: service.endIsolation() };
    },
  });
}
