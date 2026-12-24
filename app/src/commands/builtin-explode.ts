// The commands of the exploded view: set how far parts and bodies stand from where the view puts them by itself, and take all of these offsets away. The slider
// is no command: it is the state of the window and changes nothing in the document. Each call is one undo step.
import { explodeHandOffsets } from "../document/explode-offsets.ts";
import { resetExplodeOffsets, setExplodeOffsets, type ExplodeRefusal } from "../model/explode-edit.ts";
import { needsNoOpenSketch } from "./common.ts";
import { array, nullable, number, object, optional, string } from "./params.ts";
import { fail, type CommandRegistry } from "./registry.ts";

function answer(refusal: ExplodeRefusal): never {
  switch (refusal.reason) {
    case "not_found":
      return fail("not_found", `The document has no ${refusal.kind} "${refusal.id}".`, { kind: refusal.kind, id: refusal.id });
    case "fixed":
      return fail("refused", `The occurrence "${refusal.id}" is held in its place, so the exploded view does not move it.`, { reason: refusal.reason, id: refusal.id });
    case "too_far":
      return fail("refused", refusal.problems.join("\n"), { reason: refusal.reason });
  }
}

const offset = nullable(
  object({ x: number(), y: number(), z: number() }, { description: "The offset at 100 %, in mm and in the coordinates of the component it lies in; it is added to where the view puts it by itself." }),
);

export function defineExplodeCommands(registry: CommandRegistry): void {
  registry.define({
    id: "explode.setOffsets",
    title: "commands.explode.setOffsets",
    params: object({
      occurrences: optional(array(object({ occurrence: string({ minLength: 1, description: "Id of the occurrence." }), offset }), { description: "Parts; null takes the offset away. Held ones are refused." })),
      bodies: optional(array(object({ body: string({ minLength: 1, description: "Id of the body." }), offset }), { description: "Single bodies; null takes the offset away." })),
    }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = setExplodeOffsets(ctx.store, {
        occurrences: new Map((p.occurrences ?? []).map((o) => [o.occurrence, o.offset])),
        bodies: new Map((p.bodies ?? []).map((b) => [b.body, b.offset])),
      });
      return result.ok ? { changed: result.changed, offsets: explodeHandOffsets(ctx.store.getSnapshot()) } : answer(result.refusal);
    },
  });

  registry.define({
    id: "explode.reset",
    title: "commands.explode.reset",
    params: object({}),
    available: needsNoOpenSketch,
    run: (ctx) => resetExplodeOffsets(ctx.store),
  });
}
