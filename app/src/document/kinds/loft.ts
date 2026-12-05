// The rules of the step kind "loft": a body through sections in order, with guide rails or a centre line. A section is
// exactly one of a profile (a closed sketch region) and a point (only first or last); the rails belong to the guide "rails" and the centre
// line to the guide "centreLine", and to nothing else.
import type { LoftFeature } from "../types.ts";
import { geomRef, geomRefs, profileRef } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

export const loftRules = defineKind<LoftFeature>({
  type: "loft",
  refs: (feature): StepRef[] => [
    { ref: "count", path: "sections", count: feature.sections.length, atLeast: 2, what: "sections" },
    ...feature.sections.flatMap((section, i): StepRef[] => [
      ...(section.profile ? [profileRef(`sections[${i}].profile`, section.profile)] : []),
      ...(section.point ? [geomRef(`sections[${i}].point`, section.point, "point")] : []),
      ...(section.start ? [geomRef(`sections[${i}].start`, section.start, "point")] : []),
    ]),
    ...(feature.rails ?? []).flatMap((rail, i) => geomRefs(`rails[${i}].curves`, rail.curves, "curve")),
    ...(feature.centreLine ? geomRefs("centreLine", feature.centreLine, "curve") : []),
  ],
  operation: (feature) => feature,
  problems: (feature, check) => {
    const out: string[] = [];
    const last = feature.sections.length - 1;
    feature.sections.forEach((section, i) => {
      if ((section.profile !== undefined) === (section.point !== undefined)) {
        out.push(`${check.path}.sections[${i}] (${feature.id}) has ${section.profile ? "both profile and point" : "neither profile nor point"}; a section is exactly one of them.`);
      }
      // The twins of the engine's checks (features/loft.cpp check()): it refuses the whole document for these, so the app never sends one.
      if (section.point && i !== 0 && i !== last) out.push(`${check.path}.sections[${i}].point (${feature.id}) is a point section in the middle; only the first and the last section may be a point.`);
      if (section.point && section.start) out.push(`${check.path}.sections[${i}].start (${feature.id}) is a start point of a point section; only a profile has an outline to start on.`);
    });
    if (feature.sections.length > 0 && !feature.sections.some((s) => s.profile)) out.push(`${check.path}.sections (${feature.id}) has only points; a loft needs at least one profile.`);
    if (feature.closed && (feature.sections.length < 3 || feature.sections.some((s) => s.point))) {
      out.push(`${check.path}.closed (${feature.id}) is set, but a closed loft needs at least 3 sections and no point section.`);
    }
    if (feature.rails?.length === 0) out.push(`${check.path}.rails (${feature.id}) is empty; the guide "rails" needs at least one rail.`);
    if ((feature.guide === "rails") !== (feature.rails !== undefined)) out.push(`${check.path}.rails (${feature.id}) belongs to the guide "rails" and only to it.`);
    if ((feature.guide === "centreLine") !== (feature.centreLine !== undefined)) out.push(`${check.path}.centreLine (${feature.id}) belongs to the guide "centreLine" and only to it.`);
    return out;
  },
});
