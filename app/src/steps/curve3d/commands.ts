// The commands `curve3d.create` and `curve3d.edit`, for the command interface, scripts and tests. They use the editor of the dialog, which previews
// the step through the engine and commits only when that did not fail (one undo step), so a command commits what the dialog would commit, or nothing.
//
// The sources are named as the document stores them (GeomRef, and for an intersection also a whole body). Whether one comes before the step is the
// document check's answer (refused, reason reference_not_before), whether it is there and gives a curve the engine's (refused, with its problem).
import { expectOk, sketchIsOpen } from "../../commands/common.ts";
import { array, boolean, object, oneOf, optional, string, type JsonSchema, type ObjectOf, type Param, type ParseEnv, type Parsed, type Shape } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import type { Curve3dFeature, Curve3dSurfaceRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { isPlaneSurface } from "../../document/kinds/curve3d.ts";
import { nextNumber, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { geomRef, readGeomRef } from "../construction-common/params.ts";
import { CURVE3D_KINDS, definitionOf, draftOf, fewestPoints, START_DRAFT, type Curve3dDefinition, type Curve3dDraft, type Curve3dKind } from "./draft.ts";
import { Curve3dEditor } from "./editor.ts";
import { CURVE3D_READY } from "./ready.ts";
import { defaultCurveName } from "./names.ts";

/** A surface of an intersection: a plane or a face as a reference (GeomRef), or a whole body ({ "kind": "body", "body": <id> }). */
function surface(description: string): Param<Curve3dSurfaceRef> {
  const plane = geomRef("plane");
  const schema: JsonSchema = { description, anyOf: [plane.schema, { type: "object", required: ["kind", "body"], properties: { kind: { const: "body" }, body: { type: "string", minLength: 1 } } }] };
  return {
    schema,
    optional: false,
    parse: (input: unknown, _env: ParseEnv, path: string): Parsed<Curve3dSurfaceRef> => {
      if (typeof input === "object" && input !== null && (input as { kind?: unknown }).kind === "body") {
        const body = (input as { body?: unknown }).body;
        const keys = Object.keys(input);
        if (typeof body !== "string" || body.length === 0 || keys.length !== 2) return { ok: false, issues: [{ path, message: `"${path}" needs { "kind": "body", "body": <body id> } for a whole body.` }] };
        return { ok: true, value: { kind: "body", body } };
      }
      const read = readGeomRef(input, "plane", path);
      if (!read.ok) return read;
      const kind = read.value.kind;
      if (kind !== "originPlane" && kind !== "construction" && kind !== "coordinateSystem" && kind !== "bodyFace") {
        return { ok: false, issues: [{ path, message: `"${path}" is a reference of the kind ${kind}; a surface is a plane, a face of a body or a whole body.` }] };
      }
      return { ok: true, value: read.value as Curve3dSurfaceRef };
    },
  };
}

const inputs = {
  first: optional(surface("intersection: the first surface (a plane, a face of a body or a whole body).")),
  second: optional(surface("intersection: the second surface; not a plane when the first is a plane.")),
  curves: optional(array(geomRef("curve", { description: "A curve of an earlier sketch (sketchCurve)." }), { minItems: 1, description: "projection: the sketch curves to lay onto the faces." })),
  faces: optional(array(geomRef("plane", { description: "A face of a body (bodyFace)." }), { minItems: 1, description: "projection: the faces the curves are laid onto." })),
  direction: optional(oneOf(["sketch", "normal"] as const, { description: "projection: sketch (along the normal of each curve's sketch, the default) or normal (perpendicular to the faces)." })),
  edges: optional(array(geomRef("curve", { description: "An edge of a body, a sketch curve or an earlier 3D curve." }), { minItems: 1, description: "edges: the links of the chain in order." })),
  points: optional(array(geomRef("point", { description: "A point: a corner, a sketch point, a construction point, the origin ..." }), { minItems: 2, description: "points: the points the curve runs through in order." })),
  closed: optional(boolean({ description: "points: the curve runs back to the first point (at least 3 points). Default false." })),
} satisfies Shape;

type Inputs = Partial<ObjectOf<typeof inputs>>;

const FIELDS_OF: Readonly<Record<Curve3dKind, readonly (keyof Inputs)[]>> = {
  intersection: ["first", "second"],
  projection: ["curves", "faces", "direction"],
  edges: ["edges"],
  points: ["points", "closed"],
};
const ALL_FIELDS: readonly (keyof Inputs)[] = ["first", "second", "curves", "faces", "direction", "edges", "points", "closed"];

/** The definition of the given values on top of the stored ones. A field the kind does not have and a source that is missing are refused. */
function definitionFrom(kind: Curve3dKind, p: Inputs, stored: Curve3dDraft): Curve3dDefinition {
  const allowed = new Set<string>(FIELDS_OF[kind]);
  const strange = ALL_FIELDS.filter((f) => p[f] !== undefined && !allowed.has(f));
  if (strange.length > 0) failParams(strange.map((f) => ({ path: f, message: `A 3D curve of the kind ${kind} has no "${f}".`, code: "notAllowed" })));
  const draft: Curve3dDraft = {
    ...stored,
    kind,
    ...(p.first ? { first: p.first } : {}),
    ...(p.second ? { second: p.second } : {}),
    ...(p.curves ? { curves: p.curves } : {}),
    ...(p.faces ? { faces: p.faces } : {}),
    ...(p.direction ? { direction: p.direction } : {}),
    ...(p.edges ? { edges: p.edges } : {}),
    ...(p.points ? { points: p.points } : {}),
    ...(p.closed !== undefined ? { closed: p.closed } : {}),
  };
  // What can never give a 3D curve is refused as such here, so the document check's refusal below can only be about the order of the steps.
  if (kind === "intersection" && draft.first && draft.second && isPlaneSurface(draft.first) && isPlaneSurface(draft.second)) {
    failParams([{ path: "second", message: "Two planes meet in a straight line, not in a 3D curve: one side has to be a face of a body or a whole body.", code: "notAllowed" }]);
  }
  if (kind === "projection") {
    const wrong = [
      ...draft.curves.flatMap((c, i) => (c.kind === "sketchCurve" ? [] : [{ path: `curves[${i}]`, message: `A projection lays curves of sketches onto faces; "curves[${i}]" is a reference of the kind ${c.kind}.`, code: "notAllowed" }])),
      ...draft.faces.flatMap((f, i) => (f.kind === "bodyFace" ? [] : [{ path: `faces[${i}]`, message: `A projection lays curves onto faces of bodies; "faces[${i}]" is a reference of the kind ${f.kind}.`, code: "notAllowed" }])),
    ];
    if (wrong.length > 0) failParams(wrong);
  }
  const definition = definitionOf(draft);
  if (definition) return definition;
  const missing = FIELDS_OF[kind].filter((f) => f !== "direction" && f !== "closed").filter((f) => {
    if (f === "first" || f === "second") return !draft[f];
    if (f === "points") return draft.points.length < fewestPoints(draft.closed);
    return draft[f].length === 0;
  });
  return failParams(missing.map((f) => ({ path: f, message: f === "points" ? `A 3D curve through points needs at least ${fewestPoints(draft.closed)} points.` : `A 3D curve of the kind ${kind} needs "${f}".`, code: "required" })));
}

/** Commits the step through the preview; one the document check refuses at its place, or the engine fails, is not committed. */
async function commitStep(ctx: CommandContext, feature: Curve3dFeature, editing: boolean): Promise<{ feature: string }> {
  const editor = new Curve3dEditor(ctx.model, feature.id, editing, feature);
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
  if (!CURVE3D_READY) return { reason: "not_ready", message: "3D curves cannot be created in this version yet." };
  return ctx.workspace.sketch ? sketchIsOpen : true;
}

function canEdit(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "curve3d") ? true : { reason: "no_step", message: "The document has no 3D curve." };
}

export function defineCurve3dCommands(registry: CommandRegistry): void {
  registry.define({
    id: "curve3d.create",
    title: "commands.curve3d.create",
    params: object({
      kind: oneOf(CURVE3D_KINDS, { description: "intersection: where two surfaces meet; projection: sketch curves laid onto faces; edges: a chain of edges and curves; points: a smooth curve through points." }),
      ...inputs,
      name: optional(string({ minLength: 1 })),
    }),
    available: canCreate,
    run: async (ctx, p) => {
      const definition = definitionFrom(p.kind, p, START_DRAFT);
      const name = p.name ?? defaultCurveName(i18n.getState().t, p.kind, nextNumber(ctx.store.getSnapshot(), "curve3d"));
      return commitStep(ctx, { id: ctx.store.newId("f"), type: "curve3d", name, component: ROOT_COMPONENT, visible: true, definition }, false);
    },
  });

  registry.define({
    id: "curve3d.edit",
    title: "commands.curve3d.edit",
    params: object({
      feature: string({ minLength: 1, description: "Id of the 3D curve." }),
      kind: optional(oneOf(CURVE3D_KINDS, { description: "Another kind of curve; its sources must then be given." })),
      ...inputs,
    }),
    available: canEdit,
    run: async (ctx, p) => {
      const found = ctx.store.getSnapshot().timeline.find((f) => f.id === p.feature);
      if (found?.type !== "curve3d") fail("not_found", `The document has no 3D curve "${p.feature}".`, { id: p.feature });
      const { feature: _feature, ...given } = p;
      if (Object.values(given).every((v) => v === undefined)) failParams([{ path: "", message: "Name at least one value to change." }]);
      return commitStep(ctx, { ...found, definition: definitionFrom(p.kind ?? found.definition.kind, p, draftOf(found.definition)) }, true);
    },
  });
}
