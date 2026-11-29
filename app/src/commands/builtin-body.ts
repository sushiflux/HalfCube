// The command behind the body menu entry "Durchsichtigkeit": how see-through bodies are drawn. The window runs it when the menu closes with
// a new value; the later AI interface calls the same one. One call is one undo step for any number of bodies (a call that changes nothing
// makes none). A component is a shortcut for all of its bodies.
import { TRANSPARENCY_MAX, TRANSPARENCY_STEP, setBodyTransparency } from "../document/body-transparency.ts";
import { fail, type CommandRegistry } from "./registry.ts";
import { array, number, object, optional, string } from "./params.ts";

export function defineBodyCommands(registry: CommandRegistry): void {
  registry.define({
    id: "body.setTransparency",
    title: "commands.body.setTransparency",
    params: object({
      value: number({ integer: true, min: 0, max: TRANSPARENCY_MAX, description: `Percent, a multiple of ${TRANSPARENCY_STEP} from 0 (opaque) to ${TRANSPARENCY_MAX}.` }),
      bodies: optional(array(string(), { description: "Ids of the bodies to change." })),
      components: optional(array(string(), { description: "Ids of components: every body of each is changed, so every occurrence of it." })),
    }),
    run: (ctx, p) => {
      if ((p.bodies?.length ?? 0) === 0 && (p.components?.length ?? 0) === 0) fail("invalid_params", "Name at least one body or one component.");
      const result = setBodyTransparency(ctx.store, { bodies: p.bodies, components: p.components }, p.value);
      if (result.ok) return { value: result.value, bodies: result.bodies, changed: result.changed };
      if (result.reason === "invalid_value") fail("invalid_params", `${result.value} is not a multiple of ${TRANSPARENCY_STEP} from 0 to ${TRANSPARENCY_MAX}.`);
      return fail("not_found", `The ${result.kind} "${result.id}" is not in the document.`, { id: result.id });
    },
  });
}
