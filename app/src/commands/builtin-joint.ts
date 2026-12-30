// The commands of connections between parts: make one, rename it, delete it; move one, send it to its rest position, set its limits, switch it off, hide its
// sign, let it follow another one. The tool "Verbinden", the browser and the AI interface run the same commands; each
// call is one undo step. A connection is named by its id ("j12"); a side names its part by the way to it from the space of the connection (the occurrence ids
// from the outside in) and the geometry it stands on with the persistent names the steps use (document/joints.ts). Making one moves the part of the moving side
// to where the connection puts it in the same undo step, or leaves both where they are ("asBuilt"). Nothing here ever makes a connection by itself.
import { jointsOf, jointsOfComponent } from "../document/joints.ts";
import { shortened } from "../document/text.ts";
import type { GeomRef, HalfCubeDocument, Joint, JointSide } from "../document/types.ts";
import { addJoint, linkJoint, modelJointSolver, moveJoint, removeJoints, renameJoint, restJoints, setJointLimits, setJointsSuppressed, setJointsVisible, type JointDone, type JointRefusal } from "../model/joint-edit.ts";
import { MAX_NAME_LENGTH, nameProblem, normalizeName } from "../model/timeline-edit.ts";
import { readGeomRef } from "../steps/construction-common/params.ts";
import { NAME_TEXT } from "./builtin-timeline.ts";
import { needsNoOpenSketch } from "./common.ts";
import { array, boolean, nullable, number, object, oneOf, optional, string, type JsonSchema, type Param, type Parsed } from "./params.ts";
import { fail, type CommandRegistry } from "./registry.ts";

export const JOINT_KINDS = ["rigid", "revolute", "slider", "cylindrical", "pinSlot", "planar", "ball"] as const satisfies readonly Joint["kind"][];

/** Answers a refused change of a connection; the details hold the refusal itself, so a caller with a window can say it in its own words. */
export function jointAnswer(refusal: JointRefusal): never {
  const details = { reason: refusal.reason, refusal };
  switch (refusal.reason) {
    case "not_found":
      return fail("not_found", `The document has no ${refusal.kind === "joint" ? "connection" : "component"} "${refusal.id}".`, { ...details, kind: refusal.kind, id: refusal.id });
    case "name":
      return fail("refused", `The name "${refusal.name}" cannot be used: ${NAME_TEXT[refusal.error]}`, details);
    case "lost":
      return fail("refused", `The geometry of side ${refusal.side} is not there in the last rebuild (${refusal.why}), so the connection would start without a frame.`, details);
    case "invalid":
      return fail("refused", `The result is no valid document: ${refusal.problems.join(" ")}`, details);
    case "changed":
      return fail("refused", "The document changed while the connection was worked out; nothing was changed. Run the command again.", details);
  }
}

/** A reference the side of a connection stands on: anything that gives a point (a face, an edge, a corner, a sketch point or line, construction geometry, the origin). */
function sideRef(): Param<GeomRef> {
  const schema: JsonSchema = { type: "object", required: ["kind"], properties: { kind: { type: "string" } }, description: "The geometry the side stands on, as a step stores a reference (bodyFace, bodyEdge, bodyVertex, sketchPoint, sketchCurve, construction, coordinateSystem, originPlane, originAxis, originPoint)." };
  return {
    schema,
    optional: false,
    parse(input, _env, path): Parsed<GeomRef> {
      const first = readGeomRef(input, "point", path);
      if (first.ok) return first;
      for (const want of ["axis", "plane"] as const) {
        const read = readGeomRef(input, want, path);
        if (read.ok) return read;
      }
      return first;
    },
  };
}

const side = (description: string) =>
  object(
    {
      path: array(string({ minLength: 1 }), { description: "The occurrences on the way from the space of the connection to the part, from the outside in; empty: the geometry of the space itself, which never moves." }),
      ref: sideRef(),
    },
    { description },
  );

const jointId = string({ minLength: 1, description: "Id of the connection (j12)." });

export function defineJointCommands(registry: CommandRegistry): void {
  registry.define({
    id: "joint.create",
    title: "commands.joint.create",
    params: object({
      kind: oneOf(JOINT_KINDS, { description: "rigid: no motion; revolute: a turn about the axis; slider: a move along it; cylindrical: both; pinSlot: a move along X and a turn; planar: a move in the plane and a turn; ball: any turn about the point." }),
      a: side("The side the other one sits on: where the moving part goes."),
      b: side("The side that sits on a: the point on the part that moves."),
      moves: optional(oneOf(["a", "b"] as const, { description: "The side whose part moves now; the other one stays. Absent: b." })),
      in: optional(string({ minLength: 1, description: "Id of the component whose folder holds the connection; its space is the connection's. Absent: the active component." })),
      name: optional(string({ description: "The name in the folder of connections, at most 64 characters, different from the others there." })),
      flip: optional(boolean({ description: "The other position: the axes of the two sides face each other." })),
      asBuilt: optional(boolean({ description: "Keep the parts where they are; the connection holds them as they lie now." })),
      offset: optional(number({ description: "Distance along the axis between the two points (mm)." })),
      angle: optional(number({ description: "Turn about the axis between the two points (degrees)." })),
    }),
    available: needsNoOpenSketch,
    run: async (ctx, p) => {
      const solver = modelJointSolver(ctx.model);
      if (!solver) return fail("unavailable", "This model has no engine side, so a connection cannot be worked out.", { reason: "no_engine" });
      const component = p.in ?? ctx.store.activeComponent;
      const toSide = (s: { path: string[]; ref: GeomRef }): JointSide => ({ path: s.path, ref: s.ref });
      const name = p.name?.trim() ? p.name : uniqueName(ctx.store.getSnapshot(), component, ctx.store.getSnapshot().components.find((c) => c.id === component)?.name ?? component);
      const done = await addJoint(
        ctx.store,
        {
          in: component,
          name,
          kind: p.kind,
          a: toSide(p.a),
          b: toSide(p.b),
          moves: p.moves ?? "b",
          ...(p.flip ? { flip: true } : {}),
          ...(p.asBuilt ? { asBuilt: true } : {}),
          ...(p.offset !== undefined ? { offset: p.offset } : {}),
          ...(p.angle !== undefined ? { angle: p.angle } : {}),
        },
        solver,
      );
      if (!done.ok) return jointAnswer(done.refusal);
      const made = jointsOf(ctx.store.getSnapshot()).find((j) => j.id === done.joint);
      return { joint: done.joint, name: made?.name ?? name, state: done.state?.state ?? "applied", moved: done.changed };
    },
  });

  registry.define({
    id: "joint.rename",
    title: "commands.joint.rename",
    params: object({ joint: jointId, name: string({ description: "The new name, at most 64 characters, different from the other connections in the same folder." }) }),
    run: (ctx, p) => {
      const result = renameJoint(ctx.store, p.joint, p.name);
      return result.ok ? { name: result.name, changed: result.changed } : jointAnswer(result.refusal);
    },
  });

  registry.define({
    id: "joint.delete",
    title: "commands.joint.delete",
    params: object({ joints: array(jointId, { minItems: 1, description: "Ids of the connections to delete. Their parts stay where they are." }) }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = removeJoints(ctx.store, p.joints);
      return result.ok ? { changed: result.changed } : jointAnswer(result.refusal);
    },
  });
}

const noEngine = () => fail("unavailable", "This model has no engine side, so a connection cannot be worked out.", { reason: "no_engine" });

/** The answer of a change that moves parts: what the connection holds now and whether anything changed. */
const movedAnswer = (done: JointDone) => (done.ok ? { changed: done.changed, state: done.state?.state ?? "applied" } : jointAnswer(done.refusal));

const limit = object(
  {
    min: optional(number({ description: "The lowest value (mm for a distance, degrees for an angle). Absent: no limit below." })),
    max: optional(number({ description: "The highest value. Absent: no limit above." })),
    rest: optional(number({ description: "The value of the rest position. Absent: 0." })),
  },
  { description: "The limits of one value." },
);

export function defineJointMotionCommands(registry: CommandRegistry): void {
  registry.define({
    id: "joint.move",
    title: "commands.joint.move",
    params: object({
      joint: jointId,
      values: array(number(), { description: "Where the connection is to stand, one value per degree of freedom in the order of Joint.values (mm for a distance, degrees for an angle). A value beyond a limit stops at it; the connections that follow this one move with it." }),
    }),
    available: needsNoOpenSketch,
    run: async (ctx, p) => {
      const solver = modelJointSolver(ctx.model);
      if (!solver) return noEngine();
      const done = await moveJoint(ctx.store, p.joint, p.values, solver);
      const after = jointsOf(ctx.store.getSnapshot()).find((j) => j.id === p.joint);
      return done.ok ? { ...movedAnswer(done), values: after?.values ?? [] } : jointAnswer(done.refusal);
    },
  });

  registry.define({
    id: "joint.toRest",
    title: "commands.joint.toRest",
    params: object({ joints: array(jointId, { minItems: 1, description: "Ids of the connections to put back into their rest position (the stored one, else 0)." }) }),
    available: needsNoOpenSketch,
    run: async (ctx, p) => {
      const solver = modelJointSolver(ctx.model);
      if (!solver) return noEngine();
      return movedAnswer(await restJoints(ctx.store, p.joints, solver));
    },
  });

  registry.define({
    id: "joint.setLimits",
    title: "commands.joint.setLimits",
    params: object({
      joint: jointId,
      limits: array(nullable(limit), { description: "One entry per value of the connection, in the order of its values; null for a value without limits. A ball has none. A value outside its new limits moves to the nearest one." }),
    }),
    available: needsNoOpenSketch,
    run: async (ctx, p) => {
      const solver = modelJointSolver(ctx.model);
      if (!solver) return noEngine();
      return movedAnswer(await setJointLimits(ctx.store, p.joint, p.limits, solver));
    },
  });

  registry.define({
    id: "joint.setSuppressed",
    title: "commands.joint.setSuppressed",
    params: object({
      joints: array(jointId, { minItems: 1, description: "Ids of the connections." }),
      suppressed: boolean({ description: "true: the connections hold nothing and their parts stay where they are; false: they hold again and their parts go where their values put them." }),
    }),
    available: needsNoOpenSketch,
    run: async (ctx, p) => {
      const solver = modelJointSolver(ctx.model);
      if (!solver) return noEngine();
      return movedAnswer(await setJointsSuppressed(ctx.store, p.joints, p.suppressed, solver));
    },
  });

  registry.define({
    id: "joint.setVisible",
    title: "commands.joint.setVisible",
    params: object({
      joints: array(jointId, { minItems: 1, description: "Ids of the connections." }),
      visible: boolean({ description: "false hides the sign of the connections in the view; they hold all the same." }),
    }),
    run: (ctx, p) => {
      const result = setJointsVisible(ctx.store, p.joints, p.visible);
      return result.ok ? { changed: result.changed, visible: p.visible } : jointAnswer(result.refusal);
    },
  });

  registry.define({
    id: "joint.link",
    title: "commands.joint.link",
    params: object({
      joint: jointId,
      follows: nullable(string({ minLength: 1, description: "Id of the connection it is to follow; both have exactly one value (Drehen or Schieben), and that one follows no other." }), { description: "null: it moves on its own again." }),
      ratio: optional(number({ description: "Its value per unit of the value of the one it follows (degrees or mm), not 0; -1 the opposite way. Default 1." })),
    }),
    available: needsNoOpenSketch,
    run: async (ctx, p) => {
      const solver = modelJointSolver(ctx.model);
      if (!solver) return noEngine();
      if (p.follows !== null && (p.ratio ?? 1) === 0) return fail("invalid_params", "The ratio of a link is not 0.", { reason: "ratio" });
      return movedAnswer(await linkJoint(ctx.store, p.joint, p.follows === null ? null : { joint: p.follows, ratio: p.ratio ?? 1 }, solver));
    },
  });
}

/** The name with a number behind it when the folder of `component` has it already ("Tür – Korpus 2"). */
export function uniqueName(doc: Pick<HalfCubeDocument, "joints">, component: string, name: string): string {
  const taken = jointsOfComponent(doc, component);
  const base = shortened(normalizeName(name), MAX_NAME_LENGTH - 4).trimEnd();
  if (nameProblem(taken, base, undefined) === null) return base;
  for (let n = 2; ; n++) if (nameProblem(taken, `${base} ${n}`, undefined) === null) return `${base} ${n}`;
}
