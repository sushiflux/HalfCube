// Sketch commands: open and finish a sketch, and the edits of the open sketch. They call the model layer's SketchEditor,
// so each edit is solved by the engine before anything is committed, exactly as when the user draws.
import { isDimension, type ConstraintKind, type DimensionKind, type OriginPlane, type SketchData, type Vec2 } from "../document/types.ts";
import { sketchFeature } from "../model/doc-edit.ts";
import type { SketchView } from "../model/editors.ts";
import { addedIds, engineFailure, expectOk, needsNoOpenSketch, needsOpenSketch, noOpenSketch, openSketchData } from "./common.ts";
import { array, boolean, nullable, object, oneOf, optional, point, quantity, quantityInput, resolveQuantity, string, vec2, type ParseEnv, type QuantityInput } from "./params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "./registry.ts";

const PLANES = ["xy", "xz", "yz"] as const satisfies readonly OriginPlane[];
const CONSTRAINT_KINDS = ["coincident", "pointOnCurve", "horizontal", "vertical", "parallel", "perpendicular", "equal", "fix"] as const satisfies readonly ConstraintKind[];
const DIMENSION_KINDS = ["distance", "distanceX", "distanceY", "angle", "diameter", "radius"] as const satisfies readonly DimensionKind[];
// Fails to compile when the protocol gains a kind the lists above do not name.
true satisfies [ConstraintKind] extends [(typeof CONSTRAINT_KINDS)[number]] ? true : never;
true satisfies [DimensionKind] extends [(typeof DIMENSION_KINDS)[number]] ? true : never;

function editorOf(ctx: CommandContext) {
  return ctx.workspace.sketch ?? fail("unavailable", noOpenSketch.message, { reason: noOpenSketch.reason });
}

/** Runs one edit of the open sketch and answers with the ids it added. */
async function edit(ctx: CommandContext, action: () => Promise<Parameters<typeof expectOk>[0]>) {
  const before = openSketchData(ctx);
  expectOk(await action());
  return { added: addedIds(before, openSketchData(ctx)) };
}

/** Stored value of a dimension of this kind: angles in degrees, everything else a length; diameters and radii positive. */
function dimensionValue(kind: DimensionKind, input: QuantityInput, env: ParseEnv) {
  const sign = kind === "diameter" || kind === "radius" || kind === "distance" ? "positive" : "any";
  const r = resolveQuantity(input, kind === "angle" ? "angle" : "length", env, "value", sign);
  return r.ok ? r.value : failParams(r.issues);
}

const LABEL_OFFSET_MM = 5;

/**
 * Where the number of a new dimension sits when the caller names no place: next to the middle of what it measures (lines by
 * their midpoint, circles by their right-hand rim point, points by themselves), a little above. The document keeps it
 * relative to the geometry, and the user can move it like any label.
 */
function defaultLabel(view: SketchView, refs: readonly string[]): Vec2 {
  const point = (id: string): Vec2 | undefined => (id === "@origin" ? { x: 0, y: 0 } : view.points.find((p) => p.id === id));
  const anchors: Vec2[] = [];
  for (const ref of refs) {
    const line = view.lines.find((l) => l.id === ref);
    const circle = view.circles.find((c) => c.id === ref);
    if (line) {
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

function dimensionOf(sketch: SketchData | undefined, id: string) {
  const c = sketch?.constraints.find((k) => k.id === id);
  if (!c) return fail("not_found", `The open sketch has no dimension "${id}".`, { id });
  if (!isDimension(c)) return fail("invalid", `"${id}" is a constraint, not a dimension.`, { id });
  return c;
}

export function defineSketchCommands(registry: CommandRegistry): void {
  registry.define({
    id: "sketch.create",
    title: "commands.sketch.create",
    params: object({ plane: oneOf(PLANES, { description: "Origin plane: xy (top), xz (front), yz (right)." }) }),
    available: needsNoOpenSketch,
    run: async (ctx, p) => {
      const before = new Set(ctx.store.getSnapshot().timeline.map((f) => f.id));
      try {
        const editor = await ctx.model.startSketch(p.plane);
        ctx.workspace.attachSketch(editor);
        return { sketch: editor.sketchId };
      } catch (e) {
        // The sketch step is committed before the engine is asked for its first solve; it stays (like in the UI) and can
        // be opened again with sketch.edit.
        const created = ctx.store.getSnapshot().timeline.find((f) => !before.has(f.id) && f.type === "sketch");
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
        return engineFailure(e, `The sketch "${p.sketch}" could not be opened`);
      }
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
    id: "sketch.constraint.add",
    title: "commands.sketch.constraint.add",
    params: object({ kind: oneOf(CONSTRAINT_KINDS), refs: array(string({ minLength: 1 }), { minItems: 1, maxItems: 2 }) }),
    available: needsOpenSketch,
    run: (ctx, p) => edit(ctx, () => editorOf(ctx).addConstraint(p.kind, p.refs)),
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
      const value = p.value === null ? null : dimensionValue(p.kind, p.value, { settings: ctx.store.getSnapshot().settings });
      const label = p.label ?? defaultLabel(editor.getView(), p.refs);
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
      const value = dimensionValue(d.kind, p.value, { settings: ctx.store.getSnapshot().settings });
      expectOk(await editor.setDimension(d.id, value));
      return { dimension: d.id, value };
    },
  });

  registry.define({
    id: "sketch.remove",
    title: "commands.sketch.remove",
    params: object({ ids: array(string({ minLength: 1 }), { minItems: 1, description: "Points, lines, circles, constraints or dimensions of the open sketch." }) }),
    available: needsOpenSketch,
    run: async (ctx, p) => {
      const editor = editorOf(ctx);
      // The editor ignores ids it does not know; a command names them, so a typo does not pass as success.
      const s = openSketchData(ctx);
      const known = new Set([...(s?.points ?? []), ...(s?.lines ?? []), ...(s?.circles ?? []), ...(s?.constraints ?? [])].map((e) => e.id));
      const unknown = p.ids.filter((id) => !known.has(id));
      if (unknown.length) fail("not_found", `The open sketch has no element ${unknown.map((id) => `"${id}"`).join(", ")}.`, { id: unknown[0], ids: unknown });
      expectOk(await editor.remove(p.ids));
      return { removed: p.ids };
    },
  });
}
