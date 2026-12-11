// The rules of the face groups of mesh bodies: neighbouring triangles without a crease between them share a colour.
import { meshTargets } from "../common/target-families.ts";
import { defineAnalysisRules, type SettingsOf } from "../types.ts";
import { READY } from "./ready.ts";

export type MeshFaceGroupsSettings = SettingsOf<"meshFaceGroups">;

/** Two triangles that meet at more than 30 degrees belong to different groups. */
export const MESH_FACE_GROUPS_DEFAULTS: Readonly<MeshFaceGroupsSettings> = { creaseDeg: 30 };

export const meshFaceGroupsRules = defineAnalysisRules<"meshFaceGroups">({
  kind: "meshFaceGroups",
  ready: READY,
  group: "bodies",
  rank: 40,
  shows: "colours",
  targets: meshTargets,
  defaults: () => ({ ...MESH_FACE_GROUPS_DEFAULTS }),
});
