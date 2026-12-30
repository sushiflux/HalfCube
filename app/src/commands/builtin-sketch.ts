// Sketch commands: open and finish a sketch, choose the plane of a sketch again, and the edits of the open sketch. They call the
// model layer's SketchEditor, so each edit is solved by the engine before anything is committed, exactly as when the user draws.
//
// A sketch lies on an origin plane (plane) or on a planar body face (face: body id and persistent face name). The edits refer to the
// projected edges of a face sketch by their ids (@edge:, @vertex:, @center:), like the user picks them in the view.
import { dimensionSlotId, documentScope } from "../document/expression-bindings.ts";
import { elementIds } from "../document/sketch-elements.ts";
import { isDimension, isPositiveDimension, type ConstraintKind, type DimensionKind, type OriginPlane, type SketchData, type Vec2 } from "../document/types.ts";
import { MAX_POLYGON_SIDES } from "../model/arc-math.ts";
import { autoConstrainSketch } from "../model/auto-constrain-run.ts";
import { bodyOf, sketchFeature, withSketchVisible } from "../model/doc-edit.ts";
import type { SketchPlaneChoice, SketchView } from "../model/editors.ts";
import { SketchPlaneError } from "../model/sketch-frames.ts";
import { LINE_TYPES } from "../model/sketch-linetype.ts";
import type { ShapeModule } from "../model/sketch-shape.ts";
import { modifyIds, modifyModule } from "../model/sketch-modify-registry.ts";
import { isMalformedInput, type ModifyModule } from "../model/sketch-modify.ts";
import { cutPoint } from "../model/curve-cuts.ts";
import { shapeIds, shapeModule } from "../model/sketch-shape-registry.ts";
import { defineSketchProjectCommands } from "./builtin-sketch-project.ts";
import { addedIds, engineFailure, expectOk, needsNoOpenSketch, needsOpenSketch, noOpenSketch, openSketchData } from "./common.ts";
import { array, boolean, nullable, object, oneOf, optional, point, quantity, quantityInput, resolveQuantity, string, vec2, type ParseEnv, type QuantityInput } from "./params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "./registry.ts";

const PLANES = ["xy", "xz", "yz"] as const satisfies readonly OriginPlane[];
const CONSTRAINT_KINDS = [
  "coincident", "pointOnCurve", "horizontal", "vertical", "parallel", "perpendicular", "equal", "fix",
  "tangent", "midpoint", "concentric", "collinear", "symmetric", "curvature", "polygon",
] as const satisfies readonly ConstraintKind[];
const DIMENSION_KINDS = ["distance", "distanceX", "distanceY", "angle", "diameter", "radius", "arcLength", "majorRadius", "minorRadius", "offset"] as const satisfies readonly DimensionKind[];
// Fails to compile when the protocol gains a kind the lists above do not name.
true satisfies [ConstraintKind] extends [(typeof CONSTRAINT_KINDS)[number]] ? true : never;
true satisfies [DimensionKind] extends [(typeof DIMENSION_KINDS)[number]] ? true : never;

const faceParam = (description: string) =>
  object(
    { body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:end." }) },
    { description },
  );

type PlaneParams = { plane?: OriginPlane | undefined; face?: { body: string; face: string } | undefined; sketchPlane?: string | undefined; constructionPlane?: string | undefined; coordinateSystemPlane?: { step: string; part: OriginPlane } | undefined };

const constructionPlaneParam = () =>
  optional(
    string({
      minLength: 1,
      description:
        "Id of a constructionPlane step before the sketch: the sketch lies on its plane, with the axes of the rule for a new sketch on a face. The step must have worked in the shown model.",
    }),
  );

const coordinateSystemPlaneParam = () =>
  optional(
    object(
      { step: string({ minLength: 1, description: "Id of a coordinateSystem step before the sketch." }), part: oneOf(PLANES, { description: "Which of its planes." }) },
      { description: "A plane of a coordinate system: the sketch origin is its origin, the axes are its axes. The step must have worked in the shown model." },
    ),
  );

/**
 * The plane a command names: exactly one of plane (an origin plane), face (a planar body face), constructionPlane, coordinateSystemPlane and, where the command offers it,
 * sketchPlane (the plane of an existing sketch, the same reference and axes).
 */
function planeChoice(p: PlaneParams, ctx: CommandContext, offersSketchPlane = false): SketchPlaneChoice {
  const named = [p.plane, p.face, p.sketchPlane, p.constructionPlane, p.coordinateSystemPlane].filter((x) => x !== undefined).length;
  if (named !== 1) {
    const message = offersSketchPlane
      ? "Name exactly one plane: plane (an origin plane), face (a planar body face), constructionPlane (a construction plane), coordinateSystemPlane (a plane of a coordinate system) or sketchPlane (the plane of a sketch)."
      : "Name exactly one plane: plane (an origin plane), face (a planar body face), constructionPlane (a construction plane) or coordinateSystemPlane (a plane of a coordinate system).";
    failParams([{ path: "", message, code: "onePlane" }]);
  }
  if (p.plane !== undefined) return { kind: "originPlane", plane: p.plane };
  if (p.constructionPlane !== undefined) {
    const step = ctx.store.getSnapshot().timeline.find((f) => f.id === p.constructionPlane);
    if (step?.type !== "constructionPlane") fail("not_found", `The document has no construction plane "${p.constructionPlane}".`, { id: p.constructionPlane });
    return { kind: "construction", step: step.id };
  }
  if (p.coordinateSystemPlane !== undefined) {
    const { step, part } = p.coordinateSystemPlane;
    if (ctx.store.getSnapshot().timeline.find((f) => f.id === step)?.type !== "coordinateSystem") fail("not_found", `The document has no coordinate system "${step}".`, { id: step });
    return { kind: "coordinateSystem", step, part };
  }
  if (p.sketchPlane !== undefined) {
    if (!sketchFeature(ctx.store.getSnapshot(), p.sketchPlane)) fail("not_found", `The document has no sketch "${p.sketchPlane}".`, { id: p.sketchPlane });
    return { kind: "sketchPlane", sketch: p.sketchPlane };
  }
  const face = p.face!;
  if (!bodyOf(ctx.store.getSnapshot(), face.body)) fail("not_found", `The document has no body "${face.body}".`, { id: face.body });
  return { kind: "bodyFace", face: { body: face.body, face: face.face } };
}

function editorOf(ctx: CommandContext) {
  return ctx.workspace.sketch ?? fail("unavailable", noOpenSketch.message, { reason: noOpenSketch.reason });
}

/**
 * Runs one edit of the open sketch and answers with the ids it added, and with the notes of a modification when it has any (the constraints and
 * dimensions its rules took away, an offset contour that is not closed; see ModifyNote), so a script learns what a tool shows in the status line.
 */
async function edit(ctx: CommandContext, action: () => Promise<Parameters<typeof expectOk>[0]>) {
  const before = openSketchData(ctx);
  const outcome = await action();
  expectOk(outcome);
  const notes = outcome.ok ? outcome.notes : undefined;
  return { added: addedIds(before, openSketchData(ctx)), ...(notes && notes.length > 0 ? { notes } : {}) };
}

/** What reading a value needs from the document now: its unit and its names (editing: the dimension being set, so a loop is named). */
function parseEnvOf(ctx: CommandContext, editing?: string): ParseEnv {
  const doc = ctx.workspace.sketchStore.getSnapshot();
  const sketchId = ctx.workspace.sketch?.sketchId;
  return {
    settings: doc.settings,
    scope: () => documentScope(doc, editing !== undefined && sketchId !== undefined ? dimensionSlotId(sketchId, editing) : undefined),
  };
}

/** Stored value of a dimension of this kind: angles in degrees, everything else a length; diameters, radii and lengths of curves positive. */
function dimensionValue(kind: DimensionKind, input: QuantityInput, env: ParseEnv) {
  const sign = isPositiveDimension(kind) ? "positive" : "any";
  const r = resolveQuantity(input, kind === "angle" ? "angle" : "length", env, "value", sign);
  return r.ok ? r.value : failParams(r.issues);
}

const LABEL_OFFSET_MM = 5;
/** How far beyond the end of its semi-axis the number of an ellipse radius sits, and beyond the arc the number of an arc length (mm). */
const MAJOR_LABEL_OFFSET_MM = 10;
const MINOR_LABEL_OFFSET_MM = 8;
const ARC_LENGTH_OFFSET_MM = 8;

/**
 * Where the number of a new dimension sits when the caller names no place: next to the middle of what it measures (lines by
 * their midpoint, circles by their right-hand rim point, points by themselves), a little above. The document keeps it
 * relative to the geometry, and the user can move it like any label. Three kinds have a place of their own, so their numbers never
 * cover the curve or each other: the length of an arc stands beyond the middle of the arc, each radius of an ellipse beyond the end of its
 * own semi-axis.
 */
function defaultLabel(view: SketchView, refs: readonly string[], kind?: DimensionKind): Vec2 {
  const point = (id: string): Vec2 | undefined => (id === "@origin" ? { x: 0, y: 0 } : view.points.find((p) => p.id === id));
  const own = kind !== undefined ? ownLabel(view, refs[0], kind, point) : null;
  if (own) return own;
  const anchors: Vec2[] = [];
  for (const ref of refs) {
    const line = view.lines.find((l) => l.id === ref);
    const circle = view.circles.find((c) => c.id === ref);
    const arc = view.arcs.find((a) => a.id === ref);
    // An elliptical arc stands for the ellipse it is cut from (its number goes to the major end like that of an ellipse).
    const ellipse = view.ellipses.find((e) => e.id === ref) ?? view.ellipseArcs.find((e) => e.id === ref);
    if (arc) {
      // Like a circle: at its right-hand rim point.
      const c = point(arc.center), s = point(arc.start);
      if (c && s) anchors.push({ x: c.x + Math.hypot(s.x - c.x, s.y - c.y), y: c.y });
    } else if (ellipse) {
      const c = point(ellipse.center), major = point(ellipse.majorEnd);
      if (c && major) anchors.push({ x: major.x, y: major.y });
    } else if (line) {
      const a = point(line.p1);
      const b = point(line.p2);
      if (a && b) anchors.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    } else if (circle) {
      const c = point(circle.center);
      if (c) anchors.push({ x: c.x + circle.radius, y: c.y });
    } else {
      const p = point(ref);
      if (p) anchors.push(p);
    }
  }
  if (anchors.length === 0) return { x: 0, y: LABEL_OFFSET_MM };
  const x = anchors.reduce((s, a) => s + a.x, 0) / anchors.length;
  const y = anchors.reduce((s, a) => s + a.y, 0) / anchors.length;
  return { x, y: y + LABEL_OFFSET_MM };
}

/** The own place of an arc length or an ellipse radius (see defaultLabel); null for every other kind or when the curve is not there. */
function ownLabel(view: SketchView, ref: string | undefined, kind: DimensionKind, point: (id: string) => Vec2 | undefined): Vec2 | null {
  if (kind === "arcLength") {
    const arc = view.arcs.find((a) => a.id === ref);
    const c = arc && point(arc.center), s = arc && point(arc.start), e = arc && point(arc.end);
    if (!c || !s || !e) return null;
    // An arc runs counter-clockwise from its start to its end; a full turn when both lie on the same ray.
    const from = Math.atan2(s.y - c.y, s.x - c.x);
    const sweep = ((((Math.atan2(e.y - c.y, e.x - c.x) - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) || 2 * Math.PI;
    const mid = from + sweep / 2;
    const reach = Math.hypot(s.x - c.x, s.y - c.y) + ARC_LENGTH_OFFSET_MM;
    return { x: c.x + Math.cos(mid) * reach, y: c.y + Math.sin(mid) * reach };
  }
  if (kind === "majorRadius" || kind === "minorRadius") {
    const ellipse = view.ellipses.find((e) => e.id === ref) ?? view.ellipseArcs.find((e) => e.id === ref);
    const c = ellipse && point(ellipse.center), major = ellipse && point(ellipse.majorEnd), minor = ellipse && point(ellipse.minorEnd);
    if (!c || !major || !minor) return null;
    const length = Math.hypot(major.x - c.x, major.y - c.y), across = Math.hypot(minor.x - c.x, minor.y - c.y);
    if (length < 1e-9 || across < 1e-9) return null;
    // Each number stands beyond the end of its own semi-axis, on the axis (the line of the dimension runs out to it): the two are at the two ends
    // of the ellipse, a quarter turn apart, so they never meet, however thin the ellipse is.
    const reach = kind === "majorRadius" ? length + MAJOR_LABEL_OFFSET_MM : across + MINOR_LABEL_OFFSET_MM;
    const end = kind === "majorRadius" ? major : minor;
    const size = kind === "majorRadius" ? length : across;
    return { x: c.x + ((end.x - c.x) / size) * reach, y: c.y + ((end.y - c.y) / size) * reach };
  }
  return null;
}

function dimensionOf(sketch: SketchData | undefined, id: string) {
  const c = sketch?.constraints.find((k) => k.id === id);
  if (!c) return fail("not_found", `The open sketch has no dimension "${id}".`, { id });
  if (!isDimension(c)) return fail("invalid", `"${id}" is a constraint, not a dimension.`, { id });
  return c;
}

/**
 * A face that cannot carry a sketch, as the command error "refused": details.reason is the problem code (face_not_found from the
 * application's own check of a picked face; reference_lost or reference_ambiguous from the engine for a stored face; face_not_planar)
 * or face_not_usable for a face the timeline rules out (made at or after the sketch step); id: the sketch.
 */
function refusedPlane(e: SketchPlaneError, sketchId: string | null): never {
  return fail("refused", e.message, { reason: e.problem?.code ?? "face_not_usable", ...(e.problem ? { problem: e.problem } : {}), ...(sketchId ? { id: sketchId } : {}) });
}

/**
 * The word of a shape id in a command id. A command id is dotted lower camel case, a shape id may have hyphens (like the name of its file):
 * "line-midpoint" becomes "lineMidpoint". An id without hyphens stays as it is.
 */
export function commandWord(shapeId: string): string {
  return shapeId.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

/**
 * Every shape that describes itself as a command (ShapeModule.command) is offered as sketch.<shape word>.add (commandWord), so a new shape needs
 * no command file. The line, rectangle and circle have commands of their own and no description. A shape id used twice throws, like any
 * command id. The title is the text key commands.sketch.<shape word>.add of the catalogue.
 */
export function defineShapeCommands(registry: CommandRegistry, shapes: readonly ShapeModule[]): void {
  for (const shape of shapes) {
    const command = shape.command;
    if (!command) continue;
    const word = commandWord(shape.id);
    registry.define({
      id: `sketch.${word}.add`,
      title: `commands.sketch.${word}.add`,
      params: command.params,
      available: needsOpenSketch,
      run: (ctx, p) => {
        const env = parseEnvOf(ctx);
        // The input is built from the checked parameters; a value that cannot be read answers invalid_params (failParams).
        return edit(ctx, () => editorOf(ctx).addShape(shape.id, command.input(p, env)));
      },
    });
  }
}

/** A cut (or an extension hit) of sketch.curveCuts with the existing point it ends on, when there is one. */
const withPoint = <T extends object>(cut: T, point: string | undefined): T & { point?: string } => (point === undefined ? cut : { ...cut, point });

/**
 * Every modification that describes itself as a command (ModifyModule.command) is offered as sketch.<module word>.modify (commandWord), like the
 * shapes as .add, so a new modification needs no command file. The title is the text key commands.sketch.<module word>.modify of the catalogue
 * (a piece of de/commands and en/commands, see i18n/core.ts).
 */
export function defineModifyCommands(registry: CommandRegistry, modules: readonly ModifyModule[]): void {
  for (const module of modules) {
    const command = module.command;
    if (!command) continue;
    const word = commandWord(module.id);
    registry.define({
      id: `sketch.${word}.modify`,
      title: `commands.sketch.${word}.modify`,
      params: command.params,
      available: needsOpenSketch,
      run: (ctx, p) => {
        const env = parseEnvOf(ctx);
        const editor = editorOf(ctx);
        let input: ReturnType<typeof command.input>;
        try {
          input = command.input(p, env);
        } catch (e) {
          // A value the schema cannot check (a cut without its parameter t) is a malformed parameter, not a failure of the program.
          if (isMalformedInput(e)) failParams([{ path: "", message: e.message }]);
          throw e;
        }
        return edit(ctx, () => editor.modify(module.id, input));
      },
    });
  }
}

export function defineSketchCommands(registry: CommandRegistry): void {
  // Projections of bodies into the sketch.
  defineSketchProjectCommands(registry);
  registry.define({
    id: "sketch.create",
    title: "commands.sketch.create",
    params: object({
      plane: optional(oneOf(PLANES, { description: "Origin plane: xy (top), xz (front), yz (right). Give one of plane, face and sketchPlane." })),
      face: optional(faceParam("A planar body face of the shown model; the sketch gets its edges as projected geometry. Give one of plane, face and sketchPlane.")),
      sketchPlane: optional(
        string({
          minLength: 1,
          description:
            "Id of a sketch step: the new sketch lies on the same plane with the same axes (an origin plane, or the same body face with the same up direction), so equal sketch coordinates are equal points in space. Its face must still be in the shown model. Give one of plane, face, constructionPlane and sketchPlane.",
        }),
      ),
      constructionPlane: constructionPlaneParam(),
      coordinateSystemPlane: coordinateSystemPlaneParam(),
    }),
    available: needsNoOpenSketch,
    run: async (ctx, p) => {
      const choice = planeChoice(p, ctx, true);
      const before = new Set(ctx.store.getSnapshot().timeline.map((f) => f.id));
      try {
        const editor = await ctx.model.startSketch(choice);
        ctx.workspace.attachSketch(editor);
        return { sketch: editor.sketchId };
      } catch (e) {
        // A face that cannot carry a sketch (not in the shown model, not planar, made too late): nothing was created.
        const created = ctx.store.getSnapshot().timeline.find((f) => !before.has(f.id) && f.type === "sketch");
        if (e instanceof SketchPlaneError && !created) return refusedPlane(e, null);
        // The sketch step is committed before the engine is asked for its first solve; it stays (like in the UI) and can
        // be opened again with sketch.edit (a face sketch the engine refused: its plane chosen again with sketch.setPlane).
        return engineFailure(e, `The sketch${created ? ` "${created.id}"` : ""} was created but could not be opened`);
      }
    },
  });

  registry.define({
    id: "sketch.edit",
    title: "commands.sketch.edit",
    params: object({ sketch: string({ minLength: 1, description: "Id of a sketch step." }) }),
    undo: "none",
    available: needsNoOpenSketch,
    run: async (ctx, p) => {
      if (!sketchFeature(ctx.store.getSnapshot(), p.sketch)) fail("not_found", `The document has no sketch "${p.sketch}".`, { id: p.sketch });
      try {
        const editor = await ctx.model.editSketch(p.sketch);
        ctx.workspace.attachSketch(editor);
        return { sketch: editor.sketchId };
      } catch (e) {
        // A face sketch whose face is lost: its plane has to be chosen again (sketch.setPlane) before it can be opened.
        if (e instanceof SketchPlaneError && e.problem) {
          return fail("refused", e.message, { reason: e.problem.code, problem: e.problem, id: p.sketch });
        }
        return engineFailure(e, `The sketch "${p.sketch}" could not be opened`);
      }
    },
  });

  registry.define({
    id: "sketch.setPlane",
    title: "commands.sketch.setPlane",
    params: object({
      sketch: string({ minLength: 1, description: "Id of a sketch step that is not open." }),
      plane: optional(oneOf(PLANES, { description: "Origin plane: xy (top), xz (front), yz (right). Give either plane or face." })),
      face: optional(
        faceParam(
          "A planar body face of the shown model, made by a step before the sketch. The sketch's own geometry stays where it is in sketch coordinates; constraints on projected edges the new face does not have are left out (projected_lost).",
        ),
      ),
      constructionPlane: constructionPlaneParam(),
      coordinateSystemPlane: coordinateSystemPlaneParam(),
    }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      if (!sketchFeature(ctx.store.getSnapshot(), p.sketch)) fail("not_found", `The document has no sketch "${p.sketch}".`, { id: p.sketch });
      const choice = planeChoice(p, ctx);
      try {
        expectOk(ctx.model.setSketchPlane(p.sketch, choice));
      } catch (e) {
        // A face that cannot carry the sketch: refused like in sketch.create, so the caller can keep the choice open.
        if (e instanceof SketchPlaneError) return refusedPlane(e, p.sketch);
        throw e;
      }
      return { sketch: p.sketch };
    },
  });

  registry.define({
    id: "sketch.setVisible",
    title: "commands.sketch.setVisible",
    params: object({
      sketch: string({ minLength: 1, description: "Id of a sketch step." }),
      visible: boolean({ description: "true shows the sketch in the 3D view (its eye on), false hides it. A hidden sketch still offers its areas to the Extrude command." }),
    }),
    run: (ctx, p) => {
      const doc = ctx.store.getSnapshot();
      if (!sketchFeature(doc, p.sketch)) fail("not_found", `The document has no sketch "${p.sketch}".`, { id: p.sketch });
      const next = withSketchVisible(doc, p.sketch, p.visible);
      // One undo step; a call that changes nothing makes none.
      if (next !== doc) ctx.store.commit(next);
      return { sketch: p.sketch, visible: p.visible, changed: next !== doc };
    },
  });

  registry.define({
    id: "sketch.finish",
    title: "commands.sketch.finish",
    params: object({}),
    undo: "none",
    // Finishing ends the open gesture of the sketch (a value box of a new dimension keeps its group open), as it always did.
    duringGesture: "run",
    available: needsOpenSketch,
    run: async (ctx) => {
      const editor = editorOf(ctx);
      await ctx.workspace.finishSketch();
      return { sketch: editor.sketchId };
    },
  });

  registry.define({
    id: "sketch.line.add",
    title: "commands.sketch.line.add",
    params: object({
      start: point(),
      end: point(),
      construction: optional(boolean()),
      length: optional(quantity("length", { sign: "positive", description: "Adds a driving length dimension." })),
      angle: optional(quantity("angle", { description: "Adds an angle dimension against the sketch's u axis." })),
    }),
    available: needsOpenSketch,
    run: (ctx, p) =>
      edit(ctx, () =>
        editorOf(ctx).addLine(p.start, p.end, {
          ...(p.construction !== undefined ? { construction: p.construction } : {}),
          ...(p.length ? { length: p.length } : {}),
          ...(p.angle ? { angle: p.angle } : {}),
        }),
      ),
  });

  registry.define({
    id: "sketch.rectangle.add",
    title: "commands.sketch.rectangle.add",
    params: object({ corner1: point(), corner2: point() }),
    available: needsOpenSketch,
    run: (ctx, p) => edit(ctx, () => editorOf(ctx).addRectangle(p.corner1, p.corner2)),
  });

  registry.define({
    id: "sketch.circle.add",
    title: "commands.sketch.circle.add",
    params: object({ center: point(), diameter: quantity("length", { sign: "positive" }), construction: optional(boolean()) }),
    available: needsOpenSketch,
    run: (ctx, p) => edit(ctx, () => editorOf(ctx).addCircle(p.center, p.diameter, p.construction !== undefined ? { construction: p.construction } : {})),
  });

  registry.define({
    id: "sketch.element.linetype",
    title: "commands.sketch.element.linetype",
    params: object({
      ids: array(string({ minLength: 1 }), { minItems: 1, description: "Lines, circles, arcs, ellipses, splines, conics or texts of the open sketch." }),
      type: oneOf(LINE_TYPES, { description: "normal: an ordinary element; construction: belongs to no profile; centerline: a construction line drawn dash-dot (lines only)." }),
    }),
    available: needsOpenSketch,
    run: (ctx, p) => edit(ctx, () => editorOf(ctx).setLineType(p.ids, p.type)),
  });

  defineShapeCommands(
    registry,
    shapeIds.flatMap((id) => shapeModule(id) ?? []),
  );
  defineModifyCommands(
    registry,
    modifyIds.flatMap((id) => modifyModule(id) ?? []),
  );

  // The cuts of the curves, for a script that trims, extends or breaks: sketch.trim.modify and its two relatives take the pieces of a curve as
  // parameters along it (t), which only the engine can say. Reads only: no undo step, nothing changes.
  registry.define({
    id: "sketch.curveCuts",
    title: "commands.sketch.curveCuts",
    params: object({
      curve: optional(string({ minLength: 1, description: "Id of one curve. Absent: every curve that takes part (own curves and projected edges; texts do not)." })),
    }),
    undo: "none",
    available: needsOpenSketch,
    run: async (ctx, p) => {
      const editor = editorOf(ctx);
      const outcome = await editor.curveOps({ op: "cuts" });
      if (!outcome.ok) {
        if (outcome.reason === "problem") return fail("refused", `The cuts could not be worked out: ${outcome.problem.message}`, { problem: outcome.problem });
        if (outcome.reason === "limit") return fail("refused", `The cuts could not be worked out: ${outcome.error.message}`, { limit: outcome.limit });
        return engineFailure(outcome.error, "The engine did not answer, nothing was changed");
      }
      // Each entry: curve, cuts (t, x, y, with, kind; sorted by t) and, for a line, an arc or an elliptical arc, extensions (end, t, x, y, with).
      // A t is what a piece end of sketch.trim.modify, sketch.extend.modify and sketch.break.modify takes as { at: "cut", t, point, boundary: with }.
      // point: the existing point of the other curve that lies at the cut (a T-junction at its end), as the tools take it (model/curve-cuts.ts,
      // cutPoint), so a script that passes it on cuts exactly as the tool does; absent where a new point is made.
      const view = editor.getView();
      const source = { ...view, projected: view.projected ?? null };
      const withPoints = outcome.value.map((entry) => ({
        ...entry,
        cuts: entry.cuts.map((c) => withPoint(c, cutPoint(source, entry.curve, c))),
        ...(entry.extensions ? { extensions: entry.extensions.map((x) => withPoint(x, cutPoint(source, entry.curve, x))) } : {}),
      }));
      const curves = p.curve === undefined ? withPoints : withPoints.filter((c) => c.curve === p.curve);
      if (p.curve !== undefined && curves.length === 0) {
        fail("not_found", `The open sketch has no curve "${p.curve}" that has cuts (an own or projected line, circle, arc, ellipse, elliptical arc, spline or conic).`, { id: p.curve });
      }
      return { sketch: editor.sketchId, curves };
    },
  });

  registry.define({
    id: "sketch.constraint.add",
    title: "commands.sketch.constraint.add",
    params: object({
      kind: oneOf(CONSTRAINT_KINDS, {
        description:
          "The command adds exactly what it is told and never switches or replaces: curvature on two curves that are tangent already is refused as repeated (curvature contains the tangent; take the tangent away with sketch.remove first, or use the curvature tool of the interface, which swaps them in one undo step); fix on something that is fixed already is refused as repeated (the fix tool of the interface releases it instead; here sketch.remove takes the fix constraint away).",
      }),
      refs: array(string({ minLength: 1 }), {
        minItems: 1,
        maxItems: MAX_POLYGON_SIDES + 1,
        description:
          "One to three references; three only for symmetric (two points or two curves, then the line or point they mirror about). curvature: two curves that meet at a shared end point. polygon: the circle the corners lie on, then its sides (3 to 100 lines) in chain order.",
      }),
    }),
    available: needsOpenSketch,
    run: (ctx, p) => {
      // Only a polygon names more than three references (its circle and every side); the list limit of the parameter is its upper bound.
      if (p.kind !== "polygon" && p.refs.length > 3) failParams([{ path: "refs", message: `A ${p.kind} constraint takes one to three references, got ${p.refs.length}.` }]);
      return edit(ctx, () => editorOf(ctx).addConstraint(p.kind, p.refs));
    },
  });

  // The constraints the geometry of the whole sketch says (coincident, point on curve, horizontal, vertical, tangent, perpendicular, parallel,
  // concentric), found by model/auto-constrain.ts and checked by the engine in one go: what would repeat or contradict what is there is left out.
  // One undo step. Never replaces geometry or constraints, never touches dimensions.
  registry.define({
    id: "sketch.autoConstrain",
    title: "commands.sketch.autoConstrain",
    params: object({}),
    available: needsOpenSketch,
    run: async (ctx) => {
      const editor = editorOf(ctx);
      const before = openSketchData(ctx);
      const outcome = await autoConstrainSketch(editor);
      if (!outcome.ok && outcome.reason === "unsupported") {
        return fail("unavailable", "This sketch editor cannot check proposed constraints (SketchEditor.propose is missing), so nothing was done.");
      }
      expectOk(outcome);
      if (!outcome.ok) return fail("internal", "The automatic constraints were refused without a reason.");
      // found: what the rules proposed; added: the ids of what was made; dropped: the proposals the engine left out (they would repeat or contradict what is there);
      // proposalsCut: the engine ran out of time before it had checked them all, so a second run may find more.
      return { found: outcome.found, added: addedIds(before, openSketchData(ctx)), dropped: outcome.dropped, proposalsCut: outcome.proposalsCut };
    },
  });

  registry.define({
    id: "sketch.dimension.add",
    title: "commands.sketch.dimension.add",
    params: object({
      kind: oneOf(DIMENSION_KINDS),
      refs: array(string({ minLength: 1 }), { minItems: 1, maxItems: 2 }),
      value: nullable(quantityInput(), { description: "null: the value the sketch has now." }),
      label: optional(vec2({ description: "Where the number sits (sketch coordinates, mm); absent: next to the measured geometry." })),
      driving: optional(boolean({ description: "false: a reference dimension that only measures." })),
    }),
    available: needsOpenSketch,
    run: (ctx, p) => {
      const editor = editorOf(ctx);
      const value = p.value === null ? null : dimensionValue(p.kind, p.value, parseEnvOf(ctx));
      const label = p.label ?? defaultLabel(editor.getView(), p.refs, p.kind);
      return edit(ctx, () => editor.addDimension(p.kind, p.refs, value, label, p.driving !== undefined ? { driving: p.driving } : {}));
    },
  });

  registry.define({
    id: "sketch.dimension.set",
    title: "commands.sketch.dimension.set",
    params: object({ dimension: string({ minLength: 1 }), value: quantityInput() }),
    available: needsOpenSketch,
    run: async (ctx, p) => {
      const editor = editorOf(ctx);
      const d = dimensionOf(openSketchData(ctx), p.dimension);
      const value = dimensionValue(d.kind, p.value, parseEnvOf(ctx, d.id));
      expectOk(await editor.setDimension(d.id, value));
      return { dimension: d.id, value };
    },
  });

  registry.define({
    id: "sketch.remove",
    title: "commands.sketch.remove",
    params: object({ ids: array(string({ minLength: 1 }), { minItems: 1, description: "Points, curves (lines, circles, arcs, ellipses, splines, conics, texts), patterns, constraints or dimensions of the open sketch." }) }),
    available: needsOpenSketch,
    run: async (ctx, p) => {
      const editor = editorOf(ctx);
      // The editor ignores ids it does not know; a command names them, so a typo does not pass as success.
      const s = openSketchData(ctx);
      const known = new Set(s ? elementIds(s) : []);
      const unknown = p.ids.filter((id) => !known.has(id));
      if (unknown.length) fail("not_found", `The open sketch has no element ${unknown.map((id) => `"${id}"`).join(", ")}.`, { id: unknown[0], ids: unknown });
      expectOk(await editor.remove(p.ids));
      return { removed: p.ids };
    },
  });
}
