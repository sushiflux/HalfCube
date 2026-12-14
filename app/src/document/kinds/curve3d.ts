// The rules of the step kind "curve3d": a fixed curve in space, made from two surfaces that cut each other, from sketch curves projected onto
// faces, from a chain of edges or through points. No body and no constraints of its own; later steps take it whole as a path or a rail
// (Curve3dGeomRef). Whether the sources give a curve at all is the engine's answer at the rebuild (curve3d_empty, reference_unsuitable). The twin
// of engine/src/features/curve3d.cpp (check, needs).
import type { Curve3dFeature, Curve3dSurfaceRef } from "../types.ts";
import { bodyRef, geomRef, geomRefs } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

/** One side of an intersection: a whole body, or a plane or face (the GeomRef of the same kind). */
function surfaceRef(path: string, surface: Curve3dSurfaceRef): StepRef {
  return surface.kind === "body" ? bodyRef(path + ".body", surface.body) : geomRef(path, surface, "plane");
}

/** A side that is a plane: an origin plane, a construction plane or a plane of a coordinate system (neither a face nor a body). */
export const isPlaneSurface = (surface: Curve3dSurfaceRef): boolean => surface.kind !== "body" && surface.kind !== "bodyFace";

export const curve3dRules = defineKind<Curve3dFeature>({
  type: "curve3d",
  refs: (feature): StepRef[] => {
    const d = feature.definition;
    switch (d.kind) {
      case "intersection":
        return [surfaceRef("definition.first", d.first), surfaceRef("definition.second", d.second)];
      case "projection":
        return [...geomRefs("definition.curves", d.curves, "curve"), ...geomRefs("definition.faces", d.faces, "plane")];
      case "edges":
        return geomRefs("definition.edges", d.edges, "curve");
      case "points":
        return geomRefs("definition.points", d.points, "point", d.closed === true ? 3 : 2);
    }
  },
  problems: (feature, check) => {
    const d = feature.definition;
    const at = `${check.path}.definition`;
    const out: string[] = [];
    if (d.kind === "intersection" && isPlaneSurface(d.first) && isPlaneSurface(d.second)) {
      out.push(`${at} (${feature.id}) cuts a plane with a plane; an intersection curve needs a face or a body on at least one side.`);
    }
    if (d.kind === "projection") {
      d.curves.forEach((c, i) => {
        if (c.kind !== "sketchCurve") out.push(`${at}.curves[${i}] (${feature.id}) is no sketch curve; a projection lays curves of sketches onto faces.`);
      });
      d.faces.forEach((f, i) => {
        if (f.kind !== "bodyFace") out.push(`${at}.faces[${i}] (${feature.id}) is no face of a body; a projection lays curves onto faces.`);
      });
    }
    return out;
  },
});
