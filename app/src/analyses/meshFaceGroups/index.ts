// The analysis kind "meshFaceGroups": the faces of mesh bodies that a crease separates, each with its own colour and number. Only a display: the triangles never
// become faces that can be edited.
import { number, optional } from "../../commands/params.ts";
import { meshBodyIds } from "../../document/analysis-resolve.ts";
import { bodyPick } from "../common/picks.ts";
import { activeComponent } from "../common/start.ts";
import { defineAnalysis } from "../descriptor.ts";
import { buildMeshGroups, meshGroupWants } from "./content.ts";

const anyBody = bodyPick<"meshFaceGroups">();

export default defineAnalysis<"meshFaceGroups">({
  kind: "meshFaceGroups",
  glyph: "fnMeshGroups",
  settings: {
    creaseDeg: optional(number({ min: 0, max: 180, description: "Mesh face groups: the largest angle in degrees between two neighbouring triangles of one group." })),
  },
  // Mesh bodies that are selected in the view; otherwise the component, when it has one.
  startTarget: (ctx) => {
    const meshes = meshBodyIds(ctx.doc);
    const selected = [...new Set(ctx.selection.flatMap((r) => ((r.kind === "body" || r.kind === "face") && meshes.has(r.bodyId) ? [r.bodyId] : [])))];
    if (selected.length > 0) return { kind: "bodies", bodies: selected };
    return meshes.size > 0 ? activeComponent(ctx) : null;
  },
  noTarget: "main.analysis.meshFaceGroups.noMesh",
  picks: {
    bodies: { ...anyBody, choose: (ctx, entry, ref) => (ref.kind === "body" && !meshBodyIds(ctx.doc).has(ref.bodyId) ? { refused: "main.analysis.meshFaceGroups.noMeshBody" } : anyBody.choose(ctx, entry, ref)) },
  },
  needsFaces: true,
  plan: meshGroupWants,
  build: buildMeshGroups,
});
