// The command behind the eyes of the browser node "Ursprung": hide or show the node, one origin plane or one origin axis. The window runs
// it for a click on an eye; the later AI interface calls the same one. One call is one undo step (a call that changes nothing makes none).
import { ORIGIN_PART_IDS, originPartOf, setOriginPartHidden } from "../document/origin-hidden.ts";
import { fail, type CommandRegistry } from "./registry.ts";
import { boolean, object, oneOf } from "./params.ts";

export function defineOriginCommands(registry: CommandRegistry): void {
  registry.define({
    id: "origin.setHidden",
    title: "commands.origin.setHidden",
    params: object({
      part: oneOf(ORIGIN_PART_IDS, { description: 'What the eye belongs to: "origin" (the whole node), "plane:xy", "plane:xz", "plane:yz", "axis:x", "axis:y" or "axis:z".' }),
      hidden: boolean({ description: "true hides the part, false shows it." }),
    }),
    run: (ctx, p) => {
      const part = originPartOf(p.part);
      if (!part) return fail("invalid_params", `"${p.part}" is not a part of the origin.`);
      const result = setOriginPartHidden(ctx.store, part, p.hidden);
      if (!result.ok) return fail("refused", `The origin is hidden, so its ${part.kind === "plane" ? "planes" : "axes"} cannot be switched; show the origin first.`, { reason: result.reason, part: p.part });
      return { part: p.part, hidden: result.hidden, changed: result.changed };
    },
  });
}
