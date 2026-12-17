// The commands of the bodies' display. body.setTransparency is behind the body menu entry "Durchsichtigkeit": how see-through bodies are
// drawn; the window runs it when the menu closes with a new value. body.setVisible is behind the eye of a body row of the browser tree.
// The later AI interface calls the same ones. One call is one undo step for any number of bodies (a call that changes nothing makes none).
// A component is a shortcut for all bodies in it and in the components below it.
import { TRANSPARENCY_MAX, TRANSPARENCY_STEP, setBodyTransparency } from "../document/body-transparency.ts";
import { setBodyVisible } from "../document/body-visible.ts";
import { fail, type CommandRegistry } from "./registry.ts";
import { array, boolean, number, object, optional, string } from "./params.ts";

export function defineBodyCommands(registry: CommandRegistry): void {
  registry.define({
    id: "body.setTransparency",
    title: "commands.body.setTransparency",
    params: object({
      value: number({ integer: true, min: 0, max: TRANSPARENCY_MAX, description: `Percent, a multiple of ${TRANSPARENCY_STEP} from 0 (opaque) to ${TRANSPARENCY_MAX}.` }),
      bodies: optional(array(string(), { description: "Ids of the bodies to change." })),
      components: optional(array(string(), { description: "Ids of components: every body in each and below it is changed." })),
    }),
    run: (ctx, p) => {
      if ((p.bodies?.length ?? 0) === 0 && (p.components?.length ?? 0) === 0) fail("invalid_params", "Name at least one body or one component.");
      const result = setBodyTransparency(ctx.store, { bodies: p.bodies, components: p.components }, p.value);
      if (result.ok) return { value: result.value, bodies: result.bodies, changed: result.changed };
      if (result.reason === "invalid_value") fail("invalid_params", `${result.value} is not a multiple of ${TRANSPARENCY_STEP} from 0 to ${TRANSPARENCY_MAX}.`);
      return fail("not_found", `The ${result.kind} "${result.id}" is not in the document.`, { id: result.id });
    },
  });
  registry.define({
    id: "body.setVisible",
    title: "commands.body.setVisible",
    params: object({
      visible: boolean({ description: "true shows the bodies in the 3D view (their eye on), false hides them: a hidden body is not drawn and cannot be picked, but it stays in the model and in every step that uses it." }),
      bodies: optional(array(string(), { description: "Ids of the bodies to show or hide." })),
      components: optional(array(string(), { description: "Ids of components: every body in each and below it is shown or hidden." })),
    }),
    run: (ctx, p) => {
      if ((p.bodies?.length ?? 0) === 0 && (p.components?.length ?? 0) === 0) fail("invalid_params", "Name at least one body or one component.");
      const result = setBodyVisible(ctx.store, { bodies: p.bodies, components: p.components }, p.visible);
      if (result.ok) return { visible: result.visible, bodies: result.bodies, changed: result.changed };
      return fail("not_found", `The ${result.kind} "${result.id}" is not in the document.`, { id: result.id });
    },
  });
}
