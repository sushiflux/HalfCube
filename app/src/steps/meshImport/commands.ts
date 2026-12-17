// The commands of the step "insert mesh": `meshImport.create` and `meshImport.edit`, for the command interface, scripts and tests. They use the same editor
// as the dialog and commit what the dialog would commit, or nothing (one undo step).
//
// A command never names a file on the disk: it names a mesh the program has read already by its checksum (a file of the document, or one given to the mesh
// store of the model). The unit has to be said: a mesh file carries none, and a command has no dialog to show a guess in.
import { expectOk, needsNoOpenSketch } from "../../commands/common.ts";
import { object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import type { HalfCubeDocument, MeshPlacement, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { MAX_DOCUMENT_MESH_BYTES } from "../../model/meshes.ts";
import { featureNames } from "../../model/texts.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import type { MeshImportEditor } from "./editor.ts";
import { meshImportStep, type MeshDraft } from "./feature.ts";
import { tooManyMeshBytes } from "./file.ts";
import { ORIGIN_PLACEMENT } from "./form.ts";
import type { MeshUnit } from "./spec.ts";
import { draftOf, editMeshImport, hostOf, startMeshImport, type MeshImportHost } from "./start.ts";

const checksum = string({ minLength: 64, maxLength: 64, description: "SHA-256 of a mesh file the program has read already, 64 lowercase hex characters." });
const format = oneOf(["stl", "obj"], { description: "How the file is read." });
const unit = oneOf(["mm", "cm", "m", "in", "ft"], { description: "What one unit of the numbers in the file means; mesh files carry no unit." });
const place = (axis: string) => optional(quantity("length", { description: `How far the mesh is moved along ${axis}. Default for a new step: 0.` }));
const placement = { x: place("X"), y: place("Y"), z: place("Z") };

interface Given {
  checksum?: string;
  format?: MeshDraft["format"];
  unit?: MeshUnit;
  x?: Quantity;
  y?: Quantity;
  z?: Quantity;
}

function hostFor(ctx: CommandContext): MeshImportHost {
  const { t } = i18n.getState();
  return hostOf(ctx.model, { step: (n) => t("steps.meshImport.defaultName", { n }), body: (n) => featureNames(t).body(n) }) ?? fail("unavailable", "This model has no engine side, so it cannot read a mesh.");
}

const placementOf = (p: Given, before: MeshPlacement): MeshPlacement => ({ x: p.x ?? before.x, y: p.y ?? before.y, z: p.z ?? before.z });

/** The file must be one the program has, and the document with it must still fit into a project file (the same limit the dialog keeps). */
function checkFile(host: MeshImportHost, doc: HalfCubeDocument, sum: string, replaced?: string): void {
  if (!host.meshes.bytesOf(sum)) fail("not_found", `The program has no mesh file with the checksum "${sum}".`, { id: sum });
  const bytes = tooManyMeshBytes(host.meshes, doc, sum, replaced);
  if (bytes !== null) fail("refused", `The mesh files of the document would have ${bytes} bytes together; at most ${MAX_DOCUMENT_MESH_BYTES} bytes can be saved.`, { reason: "too_many_bytes", bytes, allowed: MAX_DOCUMENT_MESH_BYTES });
}

async function commit(editor: MeshImportEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.start.id, body: editor.start.body.id };
}

const needsMeshStep = (ctx: AvailabilityContext): true | Unavailable => {
  if (ctx.workspace.sketch) return needsNoOpenSketch(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "meshImport") ? true : { reason: "no_mesh", message: "The document has no mesh step." };
};

export function defineMeshImportCommands(registry: CommandRegistry): void {
  registry.define({
    id: "meshImport.create",
    title: "commands.meshImport.create",
    params: object({ checksum, format, unit, ...placement, newComponent: newComponentParam }),
    available: needsNoOpenSketch,
    run: async (ctx, raw) => {
      const p = raw as Given & Required<Pick<Given, "checksum" | "format" | "unit">> & { newComponent?: string };
      const into = newComponentFor(ctx, p.newComponent, true);
      const host = hostFor(ctx);
      checkFile(host, ctx.store.getSnapshot(), p.checksum);
      return into(startMeshImport(host, { checksum: p.checksum, format: p.format, unit: p.unit, placement: placementOf(p, ORIGIN_PLACEMENT) }), commit);
    },
  });

  registry.define({
    id: "meshImport.edit",
    title: "commands.meshImport.edit",
    params: object({ feature: string({ minLength: 1, description: "Id of the mesh step." }), checksum: optional(checksum), format: optional(format), unit: optional(unit), ...placement }),
    available: needsMeshStep,
    run: async (ctx, raw) => {
      const p = raw as Given & { feature: string };
      const host = hostFor(ctx);
      const feature = meshImportStep(ctx.store.getSnapshot(), p.feature) ?? fail("not_found", `The document has no mesh step "${p.feature}".`, { id: p.feature });
      const before = draftOf(feature);
      if (p.checksum !== undefined) checkFile(host, ctx.store.getSnapshot(), p.checksum, p.feature);
      const editor = editMeshImport(host, p.feature);
      editor.set({ checksum: p.checksum ?? before.checksum, format: p.format ?? before.format, unit: p.unit ?? before.unit, placement: placementOf(p, before.placement) });
      return commit(editor);
    },
  });
}
