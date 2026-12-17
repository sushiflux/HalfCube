// The commands of the move step: `move.create` and `move.edit`, for the command interface, scripts, tests and the copy and paste (Ctrl+C, Ctrl+V). They use
// the same editor as the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded,
// so a command commits what the dialog would commit, or nothing (one undo step).
//
// The bodies and the references are named by the caller as the document stores them (body ids, references of a kind an axis or a point can be): a
// command never works one out from the geometry. Whether they exist and serve is the engine's answer when the step is previewed. The four kinds of
// motion share one parameter object; each kind takes only its own values, and a value of another kind is refused rather than ignored.
import { expectOk } from "../../commands/common.ts";
import { array, boolean, number, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import type { GeomRef, MoveVector, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { geomRef } from "../construction-common/params.ts";
import { needsNoOpenSketchFor } from "../primitive-common/availability.ts";
import { defaultDraft, draftOf, type MoveDraft } from "./draft.ts";
import type { MotionEditor, MotionDraft } from "./editor.ts";
import { moveStep, type MotionStep } from "./feature.ts";
import { MOVE_AXES, type MoveKind } from "./spec.ts";
import { editMove, hostOf, startMove, type MotionHost } from "./start.ts";

const KINDS = ["translate", "rotate", "pointToPoint", "free"] as const satisfies readonly MoveKind[];

const shape = {
  objects: array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the bodies to move (or to copy), each once; bodies of earlier steps." }),
  copy: optional(boolean({ description: "true: the bodies stay and a copy of each is moved (the copies are new bodies listed by this step). false (default): the bodies themselves move." })),
  kind: optional(
    oneOf(KINDS, {
      description:
        "translate: move by x, y and z (mm along the world axes). rotate: turn by angle about axis. pointToPoint: move so that from comes to lie on to. free: a rigid motion as a 3 x 4 matrix (the handles in the view make these). Left out: told by the values that are given, else translate.",
    }),
  ),
  x: optional(quantity("length", { description: "translate: the move along X (right); default 10 mm for a new step." })),
  y: optional(quantity("length", { description: "translate: the move along Y (back); default 0." })),
  z: optional(quantity("length", { description: "translate: the move along Z (up); default 0." })),
  angle: optional(quantity("angle", { sign: "nonZero", description: "rotate: the angle about axis, counter-clockwise looking against the axis direction; default 90°." })),
  axis: optional(geomRef("axis", { description: "rotate: the axis to turn about (an origin axis, a construction axis, a straight edge, a sketch line or a round face)." })),
  from: optional(geomRef("point", { description: "pointToPoint: the point that moves (a corner, a construction point, a sketch point or the origin)." })),
  to: optional(geomRef("point", { description: "pointToPoint: the point it moves to." })),
  matrix: optional(array(number(), { minItems: 12, maxItems: 12, description: "free: a rigid motion as 12 numbers (3 rows of 4: the rotation, then the translation in mm)." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the move step." }), ...shape, objects: optional(shape.objects) };

/** The commands' host: the model's document and engine side with the default names in the language of the moment. */
export function motionHostFor(ctx: CommandContext, what: string): MotionHost {
  const t = () => i18n.getState().t;
  return hostOf(ctx.model, { step: (n) => t()(what === "align" ? "steps.align.stepName" : "steps.move.stepName", { n }), body: (n) => featureNames(t()).body(n) }, `an ${what} step`);
}

export function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body to move." };
}

function needsMove(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "move") ? true : { reason: "no_move", message: "The document has no move step." };
}

interface Given {
  objects?: string[];
  copy?: boolean;
  kind?: MoveKind;
  x?: Quantity;
  y?: Quantity;
  z?: Quantity;
  angle?: Quantity;
  axis?: GeomRef;
  from?: GeomRef;
  to?: GeomRef;
  matrix?: number[];
}

function given(p: Partial<Record<keyof Given | "feature", unknown>>): Given {
  return Object.fromEntries(Object.entries(p).filter(([k, v]) => v !== undefined && k !== "feature")) as Given;
}

/** The values each kind of motion takes. */
const VALUES_OF: Readonly<Record<MoveKind, readonly (keyof Given)[]>> = {
  translate: ["x", "y", "z"],
  rotate: ["axis", "angle"],
  pointToPoint: ["from", "to"],
  free: ["matrix"],
};

/** The kind the given values stand for; a clash between kinds is refused (never guessed). */
function inferKind(g: Given): MoveKind | null {
  const kinds = KINDS.filter((k) => VALUES_OF[k].some((v) => g[v] !== undefined));
  if (kinds.length > 1) failParams([{ path: "kind", message: `The values given belong to several kinds of motion (${kinds.join(", ")}); name the kind.`, code: "ambiguous" }]);
  return kinds[0] ?? null;
}

/** The draft from the parameters on top of the values before (the defaults of a new step, or the step being edited). */
export function moveDraftFrom(g: Given, before: MoveDraft): MoveDraft {
  const kind = g.kind ?? inferKind(g) ?? before.kind;
  for (const other of KINDS) {
    if (other === kind) continue;
    for (const v of VALUES_OF[other]) {
      if (g[v] !== undefined) failParams([{ path: v, message: `"${v}" belongs to the kind ${other}; this step is of the kind ${kind}.`, code: "notAllowed" }]);
    }
  }
  const draft: MoveDraft = {
    ...before,
    objects: g.objects ?? before.objects,
    copy: g.copy ?? before.copy,
    kind,
  };
  if (kind === "translate") {
    const vector: MoveVector = { x: g.x ?? before.vector.x, y: g.y ?? before.vector.y, z: g.z ?? before.vector.z };
    if (MOVE_AXES.every((a) => vector[a].value === 0)) failParams([{ path: "x", message: "A move by 0 in every direction moves nothing.", code: "zero" }]);
    draft.vector = vector;
  } else if (kind === "rotate") {
    draft.axis = g.axis ?? before.axis;
    draft.angle = g.angle ?? before.angle;
    if (draft.axis === null) failParams([{ path: "axis", message: "A rotation needs the axis to turn about.", code: "required" }]);
  } else if (kind === "pointToPoint") {
    draft.from = g.from ?? before.from;
    draft.to = g.to ?? before.to;
    if (draft.from === null) failParams([{ path: "from", message: "A move from point to point needs the point it moves from.", code: "required" }]);
    if (draft.to === null) failParams([{ path: "to", message: "A move from point to point needs the point it moves to.", code: "required" }]);
  } else {
    // Whether the matrix is a rigid motion is the document check's answer (matrix_not_rigid): the same rule as the engine's.
    draft.matrix = g.matrix ?? (before.kind === "free" ? before.matrix : failParams([{ path: "matrix", message: "A free motion needs its matrix.", code: "required" }]));
  }
  return draft;
}

/** Commits the editor's values; on a refusal the preview is cancelled and nothing is committed. */
export async function commitMotion<D extends MotionDraft, F extends MotionStep>(editor: MotionEditor<D, F>) {
  const bodies = editor.bodyIds;
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, bodies };
}

export function defineMoveCommands(registry: CommandRegistry): void {
  registry.define({
    id: "move.create",
    title: "commands.move.create",
    params: object({ ...shape, newComponent: newComponentParam }),
    available: needsBody,
    run: async (ctx, p) => {
      const g = given(p);
      const draft = moveDraftFrom(g, defaultDraft());
      const into = newComponentFor(ctx, p.newComponent, draft.copy);
      return into(startMove(motionHostFor(ctx, "move"), draft), commitMotion);
    },
  });

  registry.define({
    id: "move.edit",
    title: "commands.move.edit",
    params: object(editShape),
    available: needsMove,
    run: async (ctx, p) => {
      const feature = moveStep(ctx.store.getSnapshot(), p.feature) ?? fail("not_found", `The document has no move step "${p.feature}".`, { id: p.feature });
      const draft = moveDraftFrom(given(p), draftOf(feature));
      const editor = editMove(motionHostFor(ctx, "move"), feature.id);
      editor.set(draft);
      return commitMotion(editor);
    },
  });
}
