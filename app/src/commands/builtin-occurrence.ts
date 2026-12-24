// The commands of parts that are put in several times: put the same part in again, copy one independently, hold it, hide it, name it, move it, delete one place, put
// it back, and make parts that are built together movable as one. The menus, Ctrl+V and the handles of the view run the same commands, and so will the AI
// interface. Each call is one undo step. A place is named by the id of its occurrence; where it lies is told in the coordinates of the component it lies in.
import { normalisePlacement, type Placement } from "../assembly/placement.ts";
import { partBox } from "../assembly/part-box.ts";
import { besideHome, placePart } from "../clipboard/part-place.ts";
import { activePlaceOf } from "../document/active-place.ts";
import { componentOf, ROOT_COMPONENT } from "../document/components.ts";
import type { BoundingBox } from "../engine/generated/protocol.ts";
import { i18n } from "../i18n/runtime.ts";
import { copyIndependent, holdPlace, makeIndependent, movePlace, movePlaces, placeAgain, placeTogether, putBack, removePlace, renamePlace, showPlaces, type PlaceAgain, type PlaceRefusal } from "../model/occurrence-edit.ts";
import { needsNoOpenSketch } from "./common.ts";
import { NAME_TEXT } from "./builtin-timeline.ts";
import { array, boolean, number, object, optional, string } from "./params.ts";
import { fail, type CommandContext, type CommandRegistry } from "./registry.ts";

/** Answers a refused edit; the details hold the refusal itself, so a caller with a window can say it in its own words. */
function answer(refusal: PlaceRefusal): never {
  const details = { reason: refusal.reason, refusal };
  switch (refusal.reason) {
    case "not_found":
      return fail("not_found", `The document has no ${refusal.kind} "${refusal.id}".`, { ...details, kind: refusal.kind, id: refusal.id });
    case "name":
      return fail("refused", `The name "${refusal.name}" cannot be used: ${NAME_TEXT[refusal.error]}`, details);
    case "not_closed":
      return fail("refused", `The steps ${refusal.closedness.holding.map((h) => `"${h.step}"`).join(", ")} tie the component to others, so it cannot have places of its own.`, details);
    case "invalid":
      return fail("refused", `The result is no valid document: ${refusal.problems.join(" ")}`, details);
    case "root":
    case "placed":
    case "not_back":
    case "last":
    case "circle":
    case "too_deep":
    case "too_many":
    case "place":
    case "only_place":
      return fail("refused", REFUSED[refusal.reason], details);
  }
}

const REFUSED: Record<Exclude<PlaceRefusal["reason"], "not_found" | "name" | "not_closed" | "invalid">, string> = {
  root: "The top component lies in no other one and is there once.",
  placed: "The component has places of its own already.",
  not_back: "Only a component that is there once, neither moved nor turned, goes back into the space around it.",
  last: "This is the last place of the component; delete the component instead (component.delete).",
  circle: "The component would lie in itself.",
  too_deep: "The components would be nested too deep.",
  too_many: "The document would have too many places.",
  place: "The numbers are no placement, or reach beyond the model.",
  only_place: "The component is there only once, so it is independent already.",
};


/** The box of a component in its own coordinates, from the bodies the model shows now. */
export function partBoxIn(ctx: Pick<CommandContext, "model" | "store">, component: string): BoundingBox | null {
  const boxes = new Map(ctx.model.getModelView().bodies.map((b) => [b.id, b.bbox]));
  return partBox(ctx.store.getSnapshot(), component, (body) => boxes.get(body));
}

/** Puts a part in once more, or answers why not. */
export function insertPart(ctx: Pick<CommandContext, "store">, asked: PlaceAgain): { occurrence: string; component: string; count: number } {
  const result = placeAgain(ctx.store, asked);
  return result.ok ? { occurrence: result.occurrence, component: result.component, count: result.count } : answer(result.refusal);
}

const id = (description: string) => string({ minLength: 1, description });
const occurrenceId = id("Id of the occurrence.");
const move = object({ x: number(), y: number(), z: number() }, { description: "Where the origin of the component comes to, in the coordinates of the component it lies in (mm)." });
const turn = object({ x: number(), y: number(), z: number(), w: number() }, { description: "The turn as a quaternion; its length does not matter but must not be 0. Absent: not turned." });

type Given = { move: { x: number; y: number; z: number }; turn?: { x: number; y: number; z: number; w: number } | undefined };
const placementOf = ({ move: m, turn: q = { x: 0, y: 0, z: 0, w: 1 } }: Given): Placement => {
  const length = Math.hypot(q.x, q.y, q.z, q.w);
  if (!(length > 1e-9)) return answer({ reason: "place" });
  return normalisePlacement({ move: [m.x, m.y, m.z], turn: [q.x / length, q.y / length, q.z / length, q.w / length] });
};

/** Where a new part goes: where the caller says, in the component it names or the active one; without a place beside the one at `from`, in what that lies in. */
function homeAndPlace(ctx: CommandContext, p: { component: string; in?: string | undefined; from?: string | undefined; move?: Given["move"] | undefined; turn?: Given["turn"] }): { in: string; placement: Placement } {
  if (p.move !== undefined) return { in: p.in ?? ctx.store.activeComponent, placement: placementOf({ move: p.move, turn: p.turn }) };
  const doc = ctx.store.getSnapshot();
  const { component, from = ctx.store.activePlace } = p;
  if (!componentOf(doc, component)) return answer({ reason: "not_found", kind: "component", id: component });
  if (component === ROOT_COMPONENT) return answer({ reason: "root" });
  if (p.in !== undefined && !componentOf(doc, p.in)) return answer({ reason: "not_found", kind: "component", id: p.in });
  const home = p.in === undefined ? besideHome(doc, component, from) : { in: p.in, path: activePlaceOf(doc, p.in, from) };
  return { in: home.in, placement: placePart(doc, { component, from, box: partBoxIn(ctx, component), home, to: { kind: "beside" } }).placement };
}

/** The name of an independent copy in the language of the window. */
const copyName = (name: string): string => i18n.getState().t("steps.occurrence.copyName", { name });
/** The name of the component that takes parts which are built together. */
export const togetherName = (parts: readonly string[]): string => {
  const { t } = i18n.getState();
  const both = parts.length === 2 ? t("steps.occurrence.togetherName", { first: parts[0]!, second: parts[1]! }) : "";
  return both !== "" && both.length <= 64 ? both : t("steps.occurrence.togetherNameMany");
};

export function defineOccurrenceCommands(registry: CommandRegistry): void {
  registry.define({
    id: "occurrence.insert",
    title: "commands.occurrence.insert",
    params: object({
      component: id("Id of the component to put in once more. It stays one component: a change to it changes it at every place."),
      in: optional(id("Id of the component it lies in. Absent: the active component, or without move the one the original lies in.")),
      from: optional(string({ description: "Without move: the place it goes beside, as the ids of the occurrences on the way to it (i7/i3)." })),
      move: optional(move),
      turn: optional(turn),
    }),
    available: needsNoOpenSketch,
    run: (ctx, p) => insertPart(ctx, { component: p.component, ...homeAndPlace(ctx, p) }),
  });

  registry.define({
    id: "occurrence.copy",
    title: "commands.occurrence.copy",
    params: object({
      component: id("Id of the component to copy with everything in it. The copy has its own steps and bodies."),
      in: optional(id("Id of the component the copy lies in. Absent: the active component, or without move the one the original lies in.")),
      from: optional(string({ description: "Without move: the place it goes beside, as the ids of the occurrences on the way to it (i7/i3)." })),
      move: optional(move),
      turn: optional(turn),
      name: optional(string({ description: "The name of the copy; a number goes behind it when it is taken." })),
    }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const original = componentOf(ctx.store.getSnapshot(), p.component)?.name ?? "";
      const result = copyIndependent(ctx.store, { component: p.component, ...homeAndPlace(ctx, p), name: p.name?.trim() ? p.name : copyName(original) });
      return result.ok ? { component: result.component, occurrence: result.occurrence, name: result.name } : answer(result.refusal);
    },
  });

  registry.define({
    id: "occurrence.makeIndependent",
    title: "commands.occurrence.makeIndependent",
    params: object({ occurrence: id("Id of the occurrence that becomes a component of its own, at the same place.") }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = makeIndependent(ctx.store, p.occurrence, copyName);
      return result.ok ? { component: result.component, occurrence: result.occurrence, name: result.name } : answer(result.refusal);
    },
  });

  registry.define({
    id: "occurrence.move",
    title: "commands.occurrence.move",
    params: object({ occurrence: occurrenceId, move, turn: optional(turn) }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = movePlace(ctx.store, p.occurrence, placementOf(p));
      return result.ok ? { changed: result.changed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "occurrence.place",
    title: "commands.occurrence.place",
    params: object({
      parts: array(
        object({
          occurrence: optional(occurrenceId),
          component: optional(id("Instead of an occurrence: a component that has no place of its own yet; it gets one, unless its steps tie it to others.")),
          move,
          turn: optional(turn),
        }),
        { minItems: 1, description: "The parts and where each goes: all of them or none, in one undo step. Held ones stay where they are." },
      ),
    }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = movePlaces(ctx.store, p.parts.map((part) => ({ occurrence: part.occurrence, component: part.component, placement: placementOf(part) })));
      return result.ok ? { changed: result.changed, occurrences: result.occurrences } : answer(result.refusal);
    },
  });

  registry.define({
    id: "occurrence.setFixed",
    title: "commands.occurrence.setFixed",
    params: object({ occurrence: occurrenceId, fixed: boolean({ description: "true holds it, so it cannot be moved; false lets it go again." }) }),
    run: (ctx, p) => {
      const result = holdPlace(ctx.store, p.occurrence, p.fixed);
      return result.ok ? { changed: result.changed, fixed: p.fixed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "occurrence.setVisible",
    title: "commands.occurrence.setVisible",
    params: object({
      occurrences: array(id("Id of an occurrence."), { minItems: 1, description: "Ids of the occurrences." }),
      visible: boolean({ description: "false hides these places, true shows them again. Other places of the same component stay as they are." }),
    }),
    // Always there: it puts nothing in, and a document that has places shows their eyes.
    run: (ctx, p) => {
      const result = showPlaces(ctx.store, p.occurrences, p.visible);
      return result.ok ? { changed: result.changed, visible: p.visible } : answer(result.refusal);
    },
  });

  registry.define({
    id: "occurrence.rename",
    title: "commands.occurrence.rename",
    params: object({ occurrence: occurrenceId, name: string({ description: "The name of this place, at most 64 characters, different from the others beside it. Empty: the name of the component with a number again." }) }),
    run: (ctx, p) => {
      const result = renamePlace(ctx.store, p.occurrence, p.name);
      return result.ok ? { name: result.name, changed: result.changed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "occurrence.delete",
    title: "commands.occurrence.delete",
    params: object({ occurrence: id("Id of the occurrence to delete. The component and its other places stay; the last one is refused.") }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = removePlace(ctx.store, p.occurrence);
      return result.ok ? { occurrence: p.occurrence } : answer(result.refusal);
    },
  });

  registry.define({
    id: "occurrence.putBack",
    title: "commands.occurrence.putBack",
    params: object({ component: id("Id of a component that is there once, neither moved nor turned: from then on the steps around it can work with it again.") }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = putBack(ctx.store, p.component);
      return result.ok ? { component: p.component } : answer(result.refusal);
    },
  });

  registry.define({
    id: "occurrence.together",
    title: "commands.occurrence.together",
    params: object({ component: id("Id of a component whose steps tie it to others: it and those go into one new component with a place of its own, which can be moved.") }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = placeTogether(ctx.store, p.component, togetherName);
      return result.ok ? { component: result.component, occurrence: result.occurrence, name: result.name, created: result.created } : answer(result.refusal);
    },
  });
}
