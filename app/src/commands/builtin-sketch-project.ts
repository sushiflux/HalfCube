// The commands of the projections of a sketch: sketch.project ("Projizieren"), sketch.intersect ("Schnittmenge"),
// sketch.projection.unlink ("Verknüpfung lösen") and sketch.projection.remove ("Projektion entfernen"), the same edits the sketch
// tools make, for scripts and the AI interface. Each is ONE undo step; the rules are in model/sketch-projections.ts.
import type { ProjectionSource } from "../document/types.ts";
import { sketchFeature } from "../model/doc-edit.ts";
import type { ProjectionTool } from "../model/sketch-projections.ts";
import { expectOk, needsOpenSketch, noOpenSketch } from "./common.ts";
import { array, object, optional, string } from "./params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "./registry.ts";

const sourceParam = () =>
  object(
    {
      body: string({ minLength: 1, description: "Id of a body made by a step before the sketch." }),
      edge: optional(string({ minLength: 1, description: "Persistent name of an edge of the body. Give edge or face, or neither for the whole body." })),
      face: optional(string({ minLength: 1, description: "Persistent name of a face of the body. Give edge or face, or neither for the whole body." })),
    },
    { description: "An edge, a face or a whole body." },
  );

type SourceParams = { body: string; edge?: string | undefined; face?: string | undefined };

function sourcesOf(list: readonly SourceParams[]): ProjectionSource[] {
  const bad = list.flatMap((s, k) => (s.edge !== undefined && s.face !== undefined ? [{ path: `sources[${k}]`, message: "Give edge or face, not both." }] : []));
  if (bad.length > 0) failParams(bad);
  return list.map((s): ProjectionSource =>
    s.edge !== undefined ? { kind: "bodyEdge", edge: { body: s.body, edge: s.edge } } : s.face !== undefined ? { kind: "bodyFace", face: { body: s.body, face: s.face } } : { kind: "body", body: s.body },
  );
}

function openEditor(ctx: CommandContext) {
  return ctx.workspace.sketch ?? fail("unavailable", noOpenSketch.message, { reason: noOpenSketch.reason });
}

/** What the open sketch's projections are after the command. */
function projectionsNow(ctx: CommandContext, sketchId: string) {
  return sketchFeature(ctx.store.getSnapshot(), sketchId)?.projections ?? [];
}

function defineProjectCommand(registry: CommandRegistry, tool: ProjectionTool): void {
  registry.define({
    id: tool === "project" ? "sketch.project" : "sketch.intersect",
    title: tool === "project" ? "commands.sketch.project" : "commands.sketch.intersect",
    params: object({
      sources: array(sourceParam(), {
        minItems: 1,
        maxItems: 100,
        description:
          tool === "project"
            ? "What to project into the open sketch along its normal: an edge exactly, a face as its edges, a whole body as its outline. It stays linked: worked out again at every rebuild, fixed in the sketch."
            : "What to cut with the plane of the open sketch: a face or a body gives the curves where it cuts the plane, an edge the points where it crosses it. It stays linked: worked out again at every rebuild, fixed in the sketch.",
      }),
    }),
    available: needsOpenSketch,
    run: async (ctx, p) => {
      const editor = openEditor(ctx);
      if (!editor.project) return fail("unavailable", "This sketch cannot take projections.");
      const outcome = await editor.project(tool, sourcesOf(p.sources));
      expectOk(outcome);
      return { sketch: editor.sketchId, projections: projectionsNow(ctx, editor.sketchId) };
    },
  });
}

export function defineSketchProjectCommands(registry: CommandRegistry): void {
  defineProjectCommand(registry, "project");
  defineProjectCommand(registry, "intersect");
  registry.define({
    id: "sketch.projection.unlink",
    title: "commands.sketch.projection.unlink",
    params: object({
      id: string({
        minLength: 1,
        description:
          "Id of a projected point or curve of the open sketch (@edge:, @vertex:, @center:). Everything its projection source brought in becomes own geometry of the sketch, held by fix constraints, and the source is no longer projected.",
      }),
    }),
    available: needsOpenSketch,
    run: async (ctx, p) => {
      const editor = openEditor(ctx);
      if (!editor.unlinkProjected) return fail("unavailable", "This sketch cannot unlink projections.");
      const before = sketchFeature(ctx.store.getSnapshot(), editor.sketchId)?.sketch;
      expectOk(await editor.unlinkProjected(p.id));
      const after = sketchFeature(ctx.store.getSnapshot(), editor.sketchId)?.sketch;
      const old = new Set([...(before?.points ?? []), ...(before?.lines ?? []), ...(before?.circles ?? []), ...(before?.arcs ?? []), ...(before?.ellipses ?? []), ...(before?.ellipseArcs ?? []), ...(before?.splines ?? [])].map((e) => e.id));
      const added = [...(after?.lines ?? []), ...(after?.circles ?? []), ...(after?.arcs ?? []), ...(after?.ellipses ?? []), ...(after?.ellipseArcs ?? []), ...(after?.splines ?? [])]
        .map((e) => e.id)
        .filter((id) => !old.has(id));
      return { sketch: editor.sketchId, curves: added, projections: projectionsNow(ctx, editor.sketchId) };
    },
  });
  registry.define({
    id: "sketch.projection.remove",
    title: "commands.sketch.projection.remove",
    params: object({
      id: string({
        minLength: 1,
        description:
          "Id of a projected point or curve of the open sketch (@edge:, @vertex:, @center:). Its projection source is no longer projected: everything it brought in leaves the sketch, with the constraints and dimensions that named it.",
      }),
    }),
    available: needsOpenSketch,
    run: async (ctx, p) => {
      const editor = openEditor(ctx);
      if (!editor.removeProjected) return fail("unavailable", "This sketch cannot remove projections.");
      const before = sketchFeature(ctx.store.getSnapshot(), editor.sketchId)?.sketch.constraints ?? [];
      expectOk(await editor.removeProjected(p.id));
      const after = new Set((sketchFeature(ctx.store.getSnapshot(), editor.sketchId)?.sketch.constraints ?? []).map((c) => c.id));
      return { sketch: editor.sketchId, removedConstraints: before.map((c) => c.id).filter((id) => !after.has(id)), projections: projectionsNow(ctx, editor.sketchId) };
    },
  });
}
