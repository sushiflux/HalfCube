// The command behind the eyes of the browser folder "Konstruktion" and of each construction row: show or hide construction planes, axes and points
// in the 3D view. The window runs it for a click on an eye; the later AI interface calls the same one. One call is one undo step (a call that changes
// nothing makes none). Making and editing the steps are the commands of their own step kinds.
import { constructionStepIds, withConstructionVisible } from "../document/construction-visible.ts";
import { fail, type CommandRegistry } from "./registry.ts";
import { array, boolean, object, optional, string } from "./params.ts";

export function defineConstructionCommands(registry: CommandRegistry): void {
  registry.define({
    id: "construction.setVisible",
    title: "commands.construction.setVisible",
    params: object({
      steps: optional(array(string({ minLength: 1 }), { minItems: 1, description: "Ids of construction steps (planes, axes, points). Omitted: all of them (the eye of the folder)." })),
      visible: boolean({ description: "true shows them in the 3D view (their eye on), false hides them." }),
    }),
    run: (ctx, p) => {
      const doc = ctx.store.getSnapshot();
      const known = new Set(constructionStepIds(doc));
      for (const id of p.steps ?? []) if (!known.has(id)) fail("not_found", `The document has no construction step "${id}".`, { id });
      const next = withConstructionVisible(doc, p.steps ?? null, p.visible);
      if (next !== doc) ctx.store.commit(next);
      return { steps: p.steps ?? [...known], visible: p.visible, changed: next !== doc };
    },
  });
}
