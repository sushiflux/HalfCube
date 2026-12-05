// The rules of the step kind "thicken": faces of a body thickened into a solid. The faces are only read; the result is
// made, joined or cut by the body operation. The twin of engine/src/features/thicken.cpp (check).
import type { ThickenFeature } from "../types.ts";
import { faceRefs } from "./refs.ts";
import { defineKind } from "./types.ts";

/**
 * The thinnest wall (mm) the engine builds: the twin of kMinThicknessMm in engine/src/features/thicken.cpp. A smaller value is a bad document for
 * the engine, so the document check, the form and the commands refuse it before it is sent.
 */
export const MIN_THICKEN_MM = 1e-3;

export const thickenRules = defineKind<ThickenFeature>({
  type: "thicken",
  refs: (feature) => faceRefs("faces", feature.faces),
  operation: (feature) => feature,
  fieldSigns: { thickness: "positive" },
  problems: (feature, check) => {
    const out: string[] = [];
    const first = feature.faces[0];
    feature.faces.forEach((f, i) => {
      if (first && f.body !== first.body) out.push(`${check.path}.faces[${i}].body (${feature.id}) is "${f.body}", but the first face is of body "${first.body}"; a thicken takes faces of one body.`);
    });
    // The thinnest wall the engine builds (a thickness of 0 or below is below it, like the engine's own check).
    if (!(feature.thickness.value >= MIN_THICKEN_MM)) {
      out.push(`${check.path}.thickness.value (${feature.id}) is ${feature.thickness.value} mm; a thicken needs a thickness of at least ${MIN_THICKEN_MM} mm.`);
    }
    return out;
  },
});
