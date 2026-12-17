// The commands of the align step: `align.create` and `align.edit`, for the command interface, scripts and tests. They use the same editor as the dialog,
// which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command commits what the
// dialog would commit, or nothing (one undo step).
//
// The bodies and the two references are named by the caller as the document stores them: a command never works one out from the geometry. "from" is a
// plane, an axis or a point and "to" has to be of the same kind; whether the thing exists and serves is the engine's answer when the step is previewed.
import { array, boolean, object, optional, string, type JsonSchema, type Param, type Parsed } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import type { GeomRef } from "../../document/types.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { readGeomRef } from "../construction-common/params.ts";
import { needsNoOpenSketchFor } from "../primitive-common/availability.ts";
import { commitMotion, motionHostFor, needsBody } from "../move/commands.ts";
import { alignDraftOf, defaultAlignDraft, type AlignDraft } from "./draft.ts";
import { alignStep, alignWantOf } from "./feature.ts";
import { editAlign, startAlign } from "./start.ts";

/** A command parameter that takes a reference serving as a plane, an axis or a point (an align's `from` and `to`). */
function alignRef(description: string): Param<GeomRef> {
  const schema: JsonSchema = {
    type: "object",
    required: ["kind"],
    properties: { kind: { type: "string" } },
    description,
  };
  return {
    schema,
    optional: false,
    parse(input, _env, path): Parsed<GeomRef> {
      const first = readGeomRef(input, "plane", path);
      if (first.ok) return first;
      for (const want of ["axis", "point"] as const) {
        const read = readGeomRef(input, want, path);
        if (read.ok) return read;
      }
      return first;
    },
  };
}

const shape = {
  objects: array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the bodies to move (or to copy), each once; bodies of earlier steps." }),
  copy: optional(boolean({ description: "true: the bodies stay and a copy of each is moved (the copies are new bodies listed by this step). false (default): the bodies themselves move." })),
  from: alignRef("What is aligned: a plane (an origin plane, a construction plane, a flat face), an axis (an origin axis, a construction axis, a straight edge, a sketch line) or a point (a corner, a construction point, a sketch point, the origin)."),
  to: alignRef("Where it goes: of the same kind as from (a plane for a plane, an axis for an axis, a point for a point)."),
  flip: optional(boolean({ description: "Planes: make the normals point the same way instead of opposite (default: opposed, the faces meet). Axes: reverse the direction. Not for points." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the align step." }), ...shape, objects: optional(shape.objects), from: optional(shape.from), to: optional(shape.to) };

function needsAlign(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "align") ? true : { reason: "no_align", message: "The document has no align step." };
}

interface Given {
  objects?: string[];
  copy?: boolean;
  from?: GeomRef;
  to?: GeomRef;
  flip?: boolean;
}

function given(p: Partial<Record<keyof Given | "feature", unknown>>): Given {
  return Object.fromEntries(Object.entries(p).filter(([k, v]) => v !== undefined && k !== "feature")) as Given;
}

/** The draft from the parameters on top of the values before; both references and their kinds are checked the way the dialog keeps them. */
function draftFrom(ctx: CommandContext, g: Given, before: AlignDraft): AlignDraft {
  const doc = ctx.store.getSnapshot();
  const from = g.from ?? before.from;
  const to = g.to ?? before.to;
  if (from === null) return failParams([{ path: "from", message: "An align needs what is aligned: a plane, an axis or a point.", code: "required" }]);
  if (to === null) return failParams([{ path: "to", message: "An align needs where it goes: of the same kind as from.", code: "required" }]);
  const want = alignWantOf(doc, from);
  if (alignWantOf(doc, to) !== want) failParams([{ path: "to", message: `"from" is ${want === "axis" ? "an axis" : `a ${want}`}; "to" has to be of the same kind.`, code: "kindMismatch" }]);
  if (g.flip === true && want === "point") failParams([{ path: "flip", message: "A point has no direction to flip.", code: "notAllowed" }]);
  return { objects: g.objects ?? before.objects, copy: g.copy ?? before.copy, from, to, flip: want === "point" ? false : (g.flip ?? before.flip) };
}

export function defineAlignCommands(registry: CommandRegistry): void {
  registry.define({
    id: "align.create",
    title: "commands.align.create",
    params: object({ ...shape, newComponent: newComponentParam }),
    available: needsBody,
    run: async (ctx, p) => {
      const draft = draftFrom(ctx, given(p), defaultAlignDraft());
      const into = newComponentFor(ctx, p.newComponent, draft.copy);
      return into(startAlign(motionHostFor(ctx, "align"), draft), commitMotion);
    },
  });

  registry.define({
    id: "align.edit",
    title: "commands.align.edit",
    params: object(editShape),
    available: needsAlign,
    run: async (ctx, p) => {
      const feature = alignStep(ctx.store.getSnapshot(), p.feature) ?? fail("not_found", `The document has no align step "${p.feature}".`, { id: p.feature });
      const draft = draftFrom(ctx, given(p), alignDraftOf(feature));
      const editor = editAlign(motionHostFor(ctx, "align"), feature.id);
      editor.set(draft);
      return commitMotion(editor);
    },
  });
}
