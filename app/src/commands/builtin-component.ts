// The commands of the components: make one, name it, put it into another one, hide it, give it a colour, move bodies into it, make one of a group of
// timeline steps, take one apart, delete one with everything in it, and make one the active component. The menus of the browser tree and the timeline run
// the same commands, and so will the AI interface. Each call is one undo step; activating one is none, because the active component is the state of the
// window and not of the document (DocumentStore.activeComponent).
//
// Only a delete changes what is built, so only it waits until no sketch is open.
import { COMPONENT_COLOR_COUNT } from "../document/components.ts";
import { refusalMessage } from "../document/expression-bindings.ts";
import { i18n } from "../i18n/runtime.ts";
import {
  componentFromGroup,
  createComponent,
  deleteComponent,
  dissolveComponent,
  moveBodies,
  renameComponent,
  setComponentColor,
  setComponentParent,
  setComponentsVisible,
  type ComponentRefusal,
} from "../model/component-edit.ts";
import { needsNoOpenSketch } from "./common.ts";
import { array, boolean, nullable, number, object, optional, string } from "./params.ts";
import { fail, type CommandRegistry } from "./registry.ts";
import { NAME_TEXT } from "./builtin-timeline.ts";

/** Answers a refused edit; every refusal has its reason in the details, so a caller with a window can say it in its own words. */
function answer(refusal: ComponentRefusal): never {
  switch (refusal.reason) {
    case "not_found":
      return fail("not_found", `The document has no ${refusal.kind === "group" ? "group of steps" : refusal.kind} "${refusal.id}".`, { kind: refusal.kind, id: refusal.id });
    case "root":
      return fail("refused", "The top component lies in no other one, has no colour of its own and can be neither deleted nor dissolved.", { reason: refusal.reason });
    case "name":
      return fail("refused", `The name "${refusal.name}" cannot be used: ${NAME_TEXT[refusal.error]}`, { reason: `name_${refusal.error}`, name: refusal.name });
    case "cycle":
      return fail("refused", `The component "${refusal.id}" cannot lie in "${refusal.parent}": that is the component itself or one below it.`, { reason: refusal.reason, id: refusal.id, parent: refusal.parent });
    case "too_deep":
      return fail("refused", `The components would be nested ${refusal.depth} levels deep, which is too deep.`, { reason: refusal.reason, depth: refusal.depth });
    case "placed":
      return fail("refused", `The component "${refusal.id}" has ${refusal.occurrences} ${refusal.occurrences === 1 ? "occurrence" : "occurrences"}, which say what it lies in.`, { reason: refusal.reason, id: refusal.id, occurrences: refusal.occurrences });
    case "other_space":
      return fail("refused", `The steps ${refusal.steps.map((s) => `"${s}"`).join(", ")} would work across the border of a component that has occurrences; a step stays in one space.`, { reason: refusal.reason, steps: refusal.steps });
    case "color":
      return fail("invalid_params", `${refusal.color} is no number of a colour; they go from 0 to ${COMPONENT_COLOR_COUNT - 1}.`);
    case "formula_in_use":
      return fail("refused", `The component cannot be deleted: ${refusalMessage(refusal.refusal)}`, { reason: refusal.reason, refusal: refusal.refusal });
  }
}

const id = (description: string) => string({ minLength: 1, description });

export function defineComponentCommands(registry: CommandRegistry): void {
  registry.define({
    id: "component.create",
    title: "commands.component.create",
    params: object({
      name: optional(string({ description: "The name; spaces at the ends are dropped. Different from the components beside it, at most 64 characters. Absent: the next free default name." })),
      parent: optional(id("Id of the component it lies in. Absent: the active component.")),
      bodies: optional(array(id("Id of a body."), { description: "Bodies that move into the new component, as with component.moveBodies." })),
    }),
    run: (ctx, p) => {
      const result = createComponent(ctx.store, { ...p, base: i18n.getState().t("steps.component.defaultName") });
      if (!result.ok) return answer(result.refusal);
      const { component, moved } = result;
      return { component: component.id, name: component.name, color: component.color ?? null, parent: component.parent ?? "root", moved };
    },
  });

  registry.define({
    id: "component.rename",
    title: "commands.component.rename",
    params: object({ component: id("Id of the component."), name: string({ description: "The new name; different from the components beside it, at most 64 characters." }) }),
    run: (ctx, p) => {
      const result = renameComponent(ctx.store, p.component, p.name);
      return result.ok ? { name: result.name, changed: result.changed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "component.setParent",
    title: "commands.component.setParent",
    params: object({ component: id("Id of the component to move, with everything below it."), parent: id("Id of the component it lies in afterwards.") }),
    run: (ctx, p) => {
      const result = setComponentParent(ctx.store, p.component, p.parent);
      return result.ok ? { changed: result.changed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "component.setVisible",
    title: "commands.component.setVisible",
    params: object({
      components: array(id("Id of a component."), { minItems: 1, description: "Ids of the components." }),
      visible: boolean({ description: "false hides everything in the components and below them, true shows it again. The eyes of the bodies and steps in them stay as they are." }),
    }),
    run: (ctx, p) => {
      const result = setComponentsVisible(ctx.store, p.components, p.visible);
      return result.ok ? { changed: result.changed, visible: p.visible } : answer(result.refusal);
    },
  });

  registry.define({
    id: "component.setColor",
    title: "commands.component.setColor",
    params: object({
      component: id("Id of the component."),
      color: nullable(number({ integer: true, min: 0, max: COMPONENT_COLOR_COUNT - 1 }), { description: "Number of the colour in the row of the theme; null: the automatic one." }),
    }),
    run: (ctx, p) => {
      const result = setComponentColor(ctx.store, p.component, p.color);
      return result.ok ? { changed: result.changed, color: p.color } : answer(result.refusal);
    },
  });

  registry.define({
    id: "component.moveBodies",
    title: "commands.component.moveBodies",
    params: object({
      bodies: array(id("Id of a body."), { minItems: 1, description: "Ids of the bodies. The steps that are there for these bodies only go along; those other bodies need too stay." }),
      component: id("Id of the component they belong to afterwards."),
    }),
    run: (ctx, p) => {
      const result = moveBodies(ctx.store, p.bodies, p.component);
      return result.ok ? { changed: result.changed, ...result.impact } : answer(result.refusal);
    },
  });

  registry.define({
    id: "component.fromGroup",
    title: "commands.component.fromGroup",
    params: object({ group: id("Id of the group of timeline steps. The group goes, its steps and the bodies they make belong to the new component."), parent: optional(id("Id of the component the new one lies in. Absent: the active component.")) }),
    run: (ctx, p) => {
      const result = componentFromGroup(ctx.store, p.group, p.parent);
      return result.ok ? { component: result.component.id, name: result.component.name, steps: result.steps, bodies: result.bodies } : answer(result.refusal);
    },
  });

  registry.define({
    id: "component.dissolve",
    title: "commands.component.dissolve",
    params: object({ component: id("Id of the component to take apart: what is in it goes to the component it lies in.") }),
    run: (ctx, p) => {
      const result = dissolveComponent(ctx.store, p.component);
      return result.ok ? result.impact : answer(result.refusal);
    },
  });

  registry.define({
    id: "component.delete",
    title: "commands.component.delete",
    params: object({ component: id("Id of the component to delete with everything in it and below it, and with every step of other components that depends on it.") }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = deleteComponent(ctx.store, p.component);
      return result.ok ? result.impact : answer(result.refusal);
    },
  });

  registry.define({
    id: "component.activate",
    title: "commands.component.activate",
    params: object({
      component: id("Id of the component new steps and the bodies they make belong to from now on."),
      place: optional(string({ description: "Where the window shows the work when the component is there several times: the ids of the occurrences on the way (i7/i3). Absent: the nearest place." })),
    }),
    undo: "none",
    run: (ctx, p) => {
      const { activeComponent: before, activePlace } = ctx.store;
      if (!ctx.store.activateComponent(p.component, p.place)) return answer({ reason: "not_found", kind: "component", id: p.component });
      return { component: p.component, changed: p.component !== before || ctx.store.activePlace !== activePlace };
    },
  });
}
