// The rules of the step kind "emboss": closed sketch regions raised from or sunk into faces of one body. The body of
// the faces is changed (joined to or cut from), so the faces count as changed, not only read.
import type { EmbossFeature } from "../types.ts";
import { geomRef, profileRefs } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

export const embossRules = defineKind<EmbossFeature>({
  type: "emboss",
  refs: (feature): StepRef[] => [
    ...profileRefs("profiles", feature.profiles),
    { ref: "count", path: "faces", count: feature.faces.length, atLeast: 1, what: "faces" },
    ...feature.faces.map((face, i): StepRef => ({ ref: "body", path: `faces[${i}]`, body: face.body, part: { field: "face", name: face.face }, change: true })),
    ...(feature.direction ? [geomRef("direction", feature.direction, "axis")] : []),
  ],
  fieldSigns: { depth: "positive" },
  // The twins of the engine's check (engine/src/features/emboss.cpp): the regions are projected from one sketch plane, the faces are thickened
  // together and the result is joined to or cut from their one body.
  problems: (feature, check) => {
    const out: string[] = [];
    const sketch = feature.profiles[0]?.sketch;
    feature.profiles.forEach((p, i) => {
      if (i > 0 && p.sketch !== sketch) out.push(`${check.path}.profiles[${i}].sketch (${feature.id}) is "${p.sketch}", but the first profile is of sketch "${sketch}"; an emboss takes regions of one sketch.`);
    });
    const body = feature.faces[0]?.body;
    const named = new Set<string>();
    feature.faces.forEach((f, i) => {
      if (i > 0 && f.body !== body) out.push(`${check.path}.faces[${i}].body (${feature.id}) is "${f.body}", but the first face is of body "${body}"; an emboss works on faces of one body.`);
      if (named.has(f.face)) out.push(`${check.path}.faces[${i}].face (${feature.id}) names the face "${f.face}" a second time.`);
      named.add(f.face);
    });
    return out;
  },
});
