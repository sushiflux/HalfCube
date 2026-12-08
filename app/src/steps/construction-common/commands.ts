// The commands of the construction planes, axes and points: `constructionPlane.create/.edit`, `constructionAxis.create/.edit` and
// `constructionPoint.create/.edit`, for the command interface, scripts and tests. They use the same DatumEditor as the dialog, which previews
// the step through the engine and commits only when that preview did not fail, so a command commits what the dialog would commit, or nothing
// (one undo step).
//
// The references are named by the caller as the document stores them (GeomRef, a body face, edge or corner by its persistent name); a command
// never works one out from the geometry. Whether a reference comes before the step is the document check's answer (refused, reason
// reference_not_before); whether the face is round or the edge straight, or the planes or points give a datum at all, the engine's (refused,
// with its problem: reference_unsuitable, datum_degenerate, reference_lost ...).
import { expectOk, sketchIsOpen } from "../../commands/common.ts";
import { object, oneOf, optional, quantity, string, type ObjectOf, type Shape } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import type { ConstructionAxisFeature, ConstructionPlaneFeature, ConstructionPointFeature, GeomRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { nextNumber, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { DatumEditor, datumDeps, type DatumFeature } from "./datum-editor.ts";
import {
  axisDefinition,
  BASE_PLANE_METHODS,
  formOfAxis,
  formOfPlane,
  planeDefinition,
  pointDefinition,
  slotsOf,
  valueOf,
  type AxisMethod,
  type DatumNumber,
  type DatumRefs,
  type PlaneMethod,
  type PointMethod,
  type SlotKey,
} from "./methods.ts";
import { geomRef } from "./params.ts";

const faceParam = object(
  { body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f4:side:c1." }) },
  { description: "faceAxis: a round body face (cylinder, cone, torus)." },
);
const edgeParam = object(
  { body: string({ minLength: 1, description: "Id of the body." }), edge: string({ minLength: 1, description: "Persistent edge name, e.g. f2:lateral:p2." }) },
  { description: "edge: a straight body edge." },
);
const vertexParam = object(
  { body: string({ minLength: 1, description: "Id of the body." }), vertex: string({ minLength: 1, description: "Persistent corner name, e.g. f2:end:p3." }) },
  { description: "A corner of a body." },
);

const pointDescription = "a point: a corner of a body ({ kind: bodyVertex }), a construction point ({ kind: construction }) or the origin ({ kind: originPoint }).";

const planeFields = {
  plane: optional(geomRef("plane", { description: "offset and angle: the plane it builds on (an origin plane, a construction plane, a flat body face)." })),
  axis: optional(geomRef("axis", { description: "angle: the axis it turns around; it must lie in plane (an origin axis, a construction axis, a straight body edge, a sketch line)." })),
  plane1: optional(geomRef("plane", { description: "midplane: the first plane." })),
  plane2: optional(geomRef("plane", { description: "midplane: the second plane." })),
  point1: optional(geomRef("point", { description: `threePoints: the first point, ${pointDescription}` })),
  point2: optional(geomRef("point", { description: `threePoints: the second point, ${pointDescription}` })),
  point3: optional(geomRef("point", { description: `threePoints: the third point, ${pointDescription} The plane faces the way the points turn counter-clockwise.` })),
  distance: optional(quantity("length", { description: "offset: along the plane's normal, negative goes against it. Default 10 mm." })),
  angle: optional(quantity("angle", { description: "angle: around the axis, right-hand rule. Default 90°." })),
} satisfies Shape;

type PlaneParams = Partial<ObjectOf<typeof planeFields>>;

const PLANE_REF_KEYS = ["plane", "axis", "plane1", "plane2", "point1", "point2", "point3"] as const satisfies readonly SlotKey[];

const defaultName = (type: DatumFeature["type"], n: number): string => i18n.getState().t(`steps.${type}.defaultName`, { n });

function noSketch(ctx: AvailabilityContext): true | Unavailable {
  return ctx.workspace.sketch ? sketchIsOpen : true;
}

/** Free of an open sketch, and a body somewhere whose face, edge or corner could be chosen. */
function needsBody(what: string) {
  return (ctx: AvailabilityContext): true | Unavailable => {
    const free = noSketch(ctx);
    if (free !== true) return free;
    return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: `The document has no body whose ${what} could be chosen.` };
  };
}

function needsStep(type: DatumFeature["type"]) {
  return (ctx: AvailabilityContext): true | Unavailable => {
    if (ctx.workspace.sketch) return sketchIsOpen;
    return ctx.store.getSnapshot().timeline.some((f) => f.type === type) ? true : { reason: "no_step", message: `The document has no ${type} step.` };
  };
}

/** Commits the step through the preview; a step the document check refuses at its place, or one the engine fails, is not committed. */
async function commitDatum(ctx: CommandContext, feature: DatumFeature, editing: boolean): Promise<{ feature: string }> {
  const editor = new DatumEditor<DatumFeature>(datumDeps(ctx.model), feature.id, editing, feature);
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

/** The references and value of a plane: those given, on top of the stored ones (only when the method stays). Fields the method does not have are refused. */
function planeInput(method: PlaneMethod, p: PlaneParams, stored: { refs: DatumRefs; value: DatumNumber | null } | null) {
  const allowed = new Set<string>(slotsOf(method).map((s) => s.key));
  const value = valueOf(method);
  const issues = [
    ...PLANE_REF_KEYS.filter((k) => p[k] !== undefined && !allowed.has(k)).map((k) => ({ path: k, message: `A ${method} plane has no "${k}".`, code: "notAllowed" })),
    ...(["distance", "angle"] as const).filter((k) => p[k] !== undefined && value?.field !== k).map((k) => ({ path: k, message: `A ${method} plane has no "${k}".`, code: "notAllowed" })),
  ];
  if (issues.length > 0) failParams(issues);
  const refs: DatumRefs = { ...(stored?.refs ?? {}) };
  for (const k of PLANE_REF_KEYS) {
    const given: GeomRef | undefined = p[k];
    if (given) refs[k] = given;
  }
  const missing = slotsOf(method).filter((s) => !refs[s.key]);
  if (missing.length > 0) failParams(missing.map((s) => ({ path: s.key, message: `A ${method} plane needs "${s.key}".`, code: "required" })));
  if (value?.kind === "angle" && p.angle && p.angle.unit !== "deg") failParams([{ path: "angle", message: "The angle must be given in degrees.", code: "unit" }]);
  const quantity = value ? (value.field === "distance" ? p.distance : p.angle) ?? stored?.value ?? value.start : null;
  return planeDefinition(method, refs, quantity)!;
}

type AxisParams = { face?: { body: string; face: string } | undefined; edge?: { body: string; edge: string } | undefined; point1?: GeomRef | undefined; point2?: GeomRef | undefined };

const ONE_INPUT = "Name one input: face (a round face), edge (a straight edge) or point1 and point2 (two points).";

function axisInput(p: AxisParams): { method: AxisMethod; refs: DatumRefs } | null {
  const named = [p.face, p.edge, p.point1 ?? p.point2].filter((v) => v !== undefined).length;
  if (named > 1) failParams([{ path: "", message: ONE_INPUT, code: "oneInput" }]);
  if (p.face) return { method: "faceAxis", refs: { face: { kind: "bodyFace", face: { body: p.face.body, face: p.face.face } } } };
  if (p.edge) return { method: "edge", refs: { edge: { kind: "bodyEdge", edge: { body: p.edge.body, edge: p.edge.edge } } } };
  if (p.point1 || p.point2) {
    const missing = (["point1", "point2"] as const).filter((k) => !p[k]);
    if (missing.length > 0) failParams(missing.map((k) => ({ path: k, message: `An axis through two points needs "${k}".`, code: "required" })));
    return { method: "twoPoints", refs: { point1: p.point1!, point2: p.point2! } };
  }
  return null;
}

export function defineConstructionPlaneCommands(registry: CommandRegistry): void {
  registry.define({
    id: "constructionPlane.create",
    title: "commands.constructionPlane.create",
    // The command interface names the basic ways only; the extended ways are made in the dialog (their references are chains and lists the parameters do not have yet).
    params: object({ kind: oneOf(BASE_PLANE_METHODS, { description: "offset, angle, midplane or threePoints." }), ...planeFields, name: optional(string({ minLength: 1 })) }),
    available: noSketch,
    run: async (ctx, p) => {
      const definition = planeInput(p.kind, p, null);
      const doc = ctx.store.getSnapshot();
      const feature: ConstructionPlaneFeature = {
        id: ctx.store.newId("f"),
        type: "constructionPlane",
        name: p.name ?? defaultName("constructionPlane", nextNumber(doc, "constructionPlane")),
        component: ROOT_COMPONENT,
        visible: true,
        definition,
      };
      return commitDatum(ctx, feature, false);
    },
  });

  registry.define({
    id: "constructionPlane.edit",
    title: "commands.constructionPlane.edit",
    params: object({
      feature: string({ minLength: 1, description: "Id of the construction plane step." }),
      kind: optional(oneOf(BASE_PLANE_METHODS, { description: "Another way to make the plane; its references must then be given." })),
      ...planeFields,
    }),
    available: needsStep("constructionPlane"),
    run: async (ctx, p) => {
      const found = ctx.store.getSnapshot().timeline.find((f) => f.id === p.feature);
      if (found?.type !== "constructionPlane") fail("not_found", `The document has no construction plane "${p.feature}".`, { id: p.feature });
      const stored = formOfPlane(found.definition);
      if (!stored) fail("refused", `The construction plane "${found.id}" is made through points this version cannot open (a plane through points needs exactly three).`, { reason: "not_editable", id: found.id });
      // An extended plane is changed in its dialog; the parameters here describe the four basic ways.
      if (!(BASE_PLANE_METHODS as readonly string[]).includes(stored.method)) {
        fail("refused", `The construction plane "${found.id}" is made the way "${stored.method}", which this command does not describe; change it in its dialog.`, { reason: "not_editable", id: found.id });
      }
      const method = (p.kind ?? stored.method) as PlaneMethod;
      const given = PLANE_REF_KEYS.some((k) => p[k] !== undefined) || p.distance !== undefined || p.angle !== undefined || p.kind !== undefined;
      if (!given) failParams([{ path: "", message: "Name at least one of kind, plane, axis, plane1, plane2, point1, point2, point3, distance and angle." }]);
      const definition = planeInput(method, p, method === stored.method ? stored : null);
      return commitDatum(ctx, { ...found, definition }, true);
    },
  });
}

export function defineConstructionAxisCommands(registry: CommandRegistry): void {
  const inputs = {
    face: optional(faceParam),
    edge: optional(edgeParam),
    point1: optional(geomRef("point", { description: `two points: the first point, ${pointDescription} The axis points from it to point2.` })),
    point2: optional(geomRef("point", { description: `two points: the second point, ${pointDescription}` })),
  };
  registry.define({
    id: "constructionAxis.create",
    title: "commands.constructionAxis.create",
    params: object({ ...inputs, name: optional(string({ minLength: 1 })) }),
    available: needsBody("face, edge or corner"),
    run: async (ctx, p) => {
      const input = axisInput(p) ?? failParams([{ path: "", message: ONE_INPUT, code: "oneInput" }]);
      const doc = ctx.store.getSnapshot();
      const feature: ConstructionAxisFeature = {
        id: ctx.store.newId("f"),
        type: "constructionAxis",
        name: p.name ?? defaultName("constructionAxis", nextNumber(doc, "constructionAxis")),
        component: ROOT_COMPONENT,
        visible: true,
        definition: axisDefinition(input.method, input.refs)!,
      };
      return commitDatum(ctx, feature, false);
    },
  });

  registry.define({
    id: "constructionAxis.edit",
    title: "commands.constructionAxis.edit",
    params: object({ feature: string({ minLength: 1, description: "Id of the construction axis step." }), ...inputs }),
    available: needsStep("constructionAxis"),
    run: async (ctx, p) => {
      const found = ctx.store.getSnapshot().timeline.find((f) => f.id === p.feature);
      if (found?.type !== "constructionAxis") fail("not_found", `The document has no construction axis "${p.feature}".`, { id: p.feature });
      if (!formOfAxis(found.definition)) fail("refused", `The construction axis "${found.id}" is made a way this version cannot open.`, { reason: "not_editable", id: found.id });
      const input = axisInput(p) ?? failParams([{ path: "", message: `Name the new input: ${ONE_INPUT.slice("Name one input: ".length)}`, code: "oneInput" }]);
      return commitDatum(ctx, { ...found, definition: axisDefinition(input.method, input.refs)! }, true);
    },
  });
}

export function defineConstructionPointCommands(registry: CommandRegistry): void {
  const inputs = { vertex: vertexParam };
  const build = (method: PointMethod, vertex: { body: string; vertex: string }) => pointDefinition(method, { vertex: { kind: "bodyVertex", vertex: { body: vertex.body, vertex: vertex.vertex } } })!;
  registry.define({
    id: "constructionPoint.create",
    title: "commands.constructionPoint.create",
    params: object({ ...inputs, name: optional(string({ minLength: 1 })) }),
    available: needsBody("corner"),
    run: async (ctx, p) => {
      const doc = ctx.store.getSnapshot();
      const feature: ConstructionPointFeature = {
        id: ctx.store.newId("f"),
        type: "constructionPoint",
        name: p.name ?? defaultName("constructionPoint", nextNumber(doc, "constructionPoint")),
        component: ROOT_COMPONENT,
        visible: true,
        definition: build("vertex", p.vertex),
      };
      return commitDatum(ctx, feature, false);
    },
  });

  registry.define({
    id: "constructionPoint.edit",
    title: "commands.constructionPoint.edit",
    params: object({ feature: string({ minLength: 1, description: "Id of the construction point step." }), ...inputs }),
    available: needsStep("constructionPoint"),
    run: async (ctx, p) => {
      const found = ctx.store.getSnapshot().timeline.find((f) => f.id === p.feature);
      if (found?.type !== "constructionPoint") fail("not_found", `The document has no construction point "${p.feature}".`, { id: p.feature });
      return commitDatum(ctx, { ...found, definition: build("vertex", p.vertex) }, true);
    },
  });
}
