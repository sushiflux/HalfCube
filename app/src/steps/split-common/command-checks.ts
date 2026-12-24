// What the commands of the three split steps check before a step is previewed: the body and the faces exist before the step, a tool is named once,
// a body is not split with itself. Everything else (whether a tool cuts, whether a reference is found at this place of the timeline) is the engine's
// answer at the preview. Shared by splitBody/, splitFace/ and splitSilhouette/commands.ts.
import { expectOk } from "../../commands/common.ts";
import { fail, failParams, type CommandContext } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { BodyFaceRef, Feature, SplitTool } from "../../document/types.ts";
import type { SplitEditor } from "./editor.ts";
import { sameTool } from "./tools.ts";

/** A body an earlier step makes. */
export function checkedBody(ctx: CommandContext, featureId: string | null, body: string, path: string): string {
  if (!bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent).includes(body)) fail("not_found", `The document has no body "${body}" made by a step before this one (${path}).`, { id: body });
  return body;
}

/** Faces of one body that an earlier step makes, each named once. */
export function checkedFaces(ctx: CommandContext, featureId: string | null, faces: readonly BodyFaceRef[], what: string): BodyFaceRef[] {
  const first = faces[0];
  if (!first) failParams([{ path: "faces", message: "Name at least one face.", code: "required" }]);
  checkedBody(ctx, featureId, first.body, "faces.0.body");
  const seen = new Set<string>();
  faces.forEach((f, i) => {
    if (f.body !== first.body) failParams([{ path: `faces.${i}.body`, message: `${what} takes faces of one body; "${f.body}" is not "${first.body}".`, code: "oneBody" }]);
    if (seen.has(f.face)) failParams([{ path: `faces.${i}.face`, message: `The face "${f.face}" is named twice.`, code: "duplicate" }]);
    seen.add(f.face);
  });
  return faces.map((f) => ({ body: f.body, face: f.face }));
}

/** Tools named once each; a body tool is a body an earlier step makes and not `split` itself. */
export function checkedTools(ctx: CommandContext, featureId: string | null, tools: readonly SplitTool[], split: string | null): SplitTool[] {
  if (tools.length === 0) failParams([{ path: "tools", message: "Name at least one tool.", code: "required" }]);
  tools.forEach((tool, i) => {
    if (tools.slice(0, i).some((t) => sameTool(t, tool))) failParams([{ path: `tools.${i}`, message: "This tool is named twice.", code: "duplicate" }]);
    if (tool.kind === "body") {
      if (tool.body === split) failParams([{ path: `tools.${i}.body`, message: `The body "${split}" is the one that is split; a body cannot split itself.`, code: "selfBody" }]);
      checkedBody(ctx, featureId, tool.body, `tools.${i}.body`);
    }
  });
  return [...tools];
}

/** Commits what the editor previewed, or cancels it and fails with the reason (the step is not in the document then). */
export async function commitSplit<D, F extends Feature>(editor: SplitEditor<D, F>): Promise<{ feature: string; bodies: string[] }> {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, bodies: editor.getView().bodies.map((b) => b.id) };
}
