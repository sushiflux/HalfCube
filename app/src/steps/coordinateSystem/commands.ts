// The commands `coordinateSystem.create` and `coordinateSystem.edit`, for the command interface, scripts and tests. They use the editor of the
// dialog, which previews the step through the engine and commits only when that did not fail (one undo step), so a command commits what the dialog
// would commit, or nothing.
//
// The references are named as the document stores them (GeomRef). Whether one comes before the step is the document check's answer (refused,
// reason reference_not_before), whether it is there and gives a coordinate system the engine's (refused, with its problem).
import { expectOk, sketchIsOpen } from "../../commands/common.ts";
import { boolean, object, oneOf, optional, string, type ObjectOf, type Shape } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import type { CoordinateSystemFeature } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { nextNumber, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { geomRef } from "../construction-common/params.ts";
import { COORDINATE_SYSTEM_WAYS, definitionOf, draftOf, fieldsOf, START_DRAFT, type CoordinateSystemDefinition, type CoordinateSystemDraft, type CoordinateSystemWay, type RefField } from "./draft.ts";
import { CoordinateSystemEditor } from "./editor.ts";
import { COORDINATE_SYSTEM_READY } from "./ready.ts";

const inputs = {
  origin: optional(geomRef("point", { description: "The origin: a point." })),
  xAxis: optional(geomRef("axis", { description: "axes: the direction of X, kept exactly." })),
  second: optional(oneOf(["y", "z"] as const, { description: "axes: which axis secondAxis gives. Default y." })),
  secondAxis: optional(geomRef("axis", { description: "axes: the direction of the second axis, made perpendicular to X; at least 1 degree away from it." })),
  flipX: optional(boolean({ description: "axes: X points against xAxis. Default false." })),
  flipSecond: optional(boolean({ description: "axes: the second axis points against secondAxis. Default false." })),
  xPoint: optional(geomRef("point", { description: "threePoints: X runs from the origin to this point." })),
  planePoint: optional(geomRef("point", { description: "threePoints: a point of the plane xy, on the side of +Y." })),
} satisfies Shape;

type Inputs = Partial<ObjectOf<typeof inputs>>;

const REF_FIELDS: readonly RefField[] = ["origin", "xAxis", "secondAxis", "xPoint", "planePoint"];
const AXES_ONLY = ["second", "flipX", "flipSecond"] as const;

/** The definition of the given values on top of the stored ones. A field the way does not have and a reference that is missing are refused. */
function definitionFrom(way: CoordinateSystemWay, p: Inputs, stored: CoordinateSystemDraft): CoordinateSystemDefinition {
  const allowed: ReadonlySet<string> = new Set<string>([...fieldsOf(way), ...(way === "axes" ? AXES_ONLY : [])]);
  const strange = [...REF_FIELDS, ...AXES_ONLY].filter((f) => p[f] !== undefined && !allowed.has(f));
  if (strange.length > 0) failParams(strange.map((f) => ({ path: f, message: `A coordinate system made by ${way} has no "${f}".`, code: "notAllowed" })));
  const refs = { ...stored.refs };
  for (const f of REF_FIELDS) {
    const given = p[f];
    if (given) refs[f] = given;
  }
  const definition = definitionOf({ way, refs, second: p.second ?? stored.second, flipX: p.flipX ?? stored.flipX, flipSecond: p.flipSecond ?? stored.flipSecond });
  return definition ?? failParams(fieldsOf(way).filter((f) => !refs[f]).map((f) => ({ path: f, message: `A coordinate system made by ${way} needs "${f}".`, code: "required" })));
}

/** Commits the step through the preview; one the document check refuses at its place, or the engine fails, is not committed. */
async function commitStep(ctx: CommandContext, feature: CoordinateSystemFeature, editing: boolean): Promise<{ feature: string }> {
  const editor = new CoordinateSystemEditor(ctx.model, feature.id, editing, feature);
  const invalid = editor.getView().invalid;
  if (invalid !== null) {
    editor.cancel();
    fail("refused", invalid, { reason: "reference_not_before", id: feature.id });
  }
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: feature.id };
}

function canCreate(ctx: AvailabilityContext): true | Unavailable {
  if (!COORDINATE_SYSTEM_READY) return { reason: "not_ready", message: "Coordinate systems cannot be created in this version yet." };
  return ctx.workspace.sketch ? sketchIsOpen : true;
}

function canEdit(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "coordinateSystem") ? true : { reason: "no_step", message: "The document has no coordinate system." };
}

export function defineCoordinateSystemCommands(registry: CommandRegistry): void {
  registry.define({
    id: "coordinateSystem.create",
    title: "commands.coordinateSystem.create",
    params: object({ kind: oneOf(COORDINATE_SYSTEM_WAYS, { description: "axes: an origin and two axes; threePoints: an origin, a point on X and a point of the plane xy." }), ...inputs, name: optional(string({ minLength: 1 })) }),
    available: canCreate,
    run: async (ctx, p) => {
      const definition = definitionFrom(p.kind, p, START_DRAFT);
      const name = p.name ?? i18n.getState().t("steps.coordinateSystem.defaultName", { n: nextNumber(ctx.store.getSnapshot(), "coordinateSystem") });
      return commitStep(ctx, { id: ctx.store.newId("f"), type: "coordinateSystem", name, component: ROOT_COMPONENT, visible: true, definition }, false);
    },
  });

  registry.define({
    id: "coordinateSystem.edit",
    title: "commands.coordinateSystem.edit",
    params: object({
      feature: string({ minLength: 1, description: "Id of the coordinate system." }),
      kind: optional(oneOf(COORDINATE_SYSTEM_WAYS, { description: "The other way to make it; its references must then be given, only the origin is kept." })),
      ...inputs,
    }),
    available: canEdit,
    run: async (ctx, p) => {
      const found = ctx.store.getSnapshot().timeline.find((f) => f.id === p.feature);
      if (found?.type !== "coordinateSystem") fail("not_found", `The document has no coordinate system "${p.feature}".`, { id: p.feature });
      const { feature: _feature, ...given } = p;
      if (Object.values(given).every((v) => v === undefined)) failParams([{ path: "", message: "Name at least one value to change." }]);
      return commitStep(ctx, { ...found, definition: definitionFrom(p.kind ?? found.definition.kind, p, draftOf(found.definition)) }, true);
    },
  });
}
