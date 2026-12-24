// The analysis kind "draft": the faces coloured by their angle to a pull direction at every point. The colours follow the angle alone; faces are not sorted into
// kinds and no parting line is derived. An arrow along the pull direction stands beside the bodies.
import { boolean, number, optional } from "../../commands/params.ts";
import type { Vec3 } from "../../document/types.ts";
import { accuracyParam, directionParam, showEdgesParam } from "../common/params.ts";
import { directionOfRef } from "../common/geometry.ts";
import { boxKey, directionArrowStart } from "../common/guides.ts";
import { directionPick, facePick } from "../common/picks.ts";
import { activeComponent } from "../common/start.ts";
import { buildSurfaces, surfaceAsks, surfaceWants, type Painted, type SurfacePart } from "../common/surfaces.ts";
import type { BuildContext, EntryContent, PlanContext } from "../content.ts";
import { defineAnalysis } from "../descriptor.ts";
import type { AnalysisOf } from "../types.ts";
import { draftAngles, draftScaleFor, pullOf } from "./scale.ts";

type Entry = AnalysisOf<"draft">;

/** The way the part is pulled, as a unit vector; null while the model does not have what the direction names. */
export function pullDirection(ctx: PlanContext, entry: Pick<Entry, "direction" | "flip">): Vec3 | null {
  const d = directionOfRef(ctx, entry.direction);
  return d && pullOf(d, entry.flip);
}

/** The colours of every body of the entry: the angle of each point on the bands of the wanted draft. */
function paint(entry: Entry, pull: Vec3, parts: readonly SurfacePart<undefined>[]): Painted {
  const { scale, range } = draftScaleFor(entry.minAngle);
  return { looks: parts.map(({ answer }) => ({ kind: "scalar" as const, values: draftAngles(answer.normals, pull), range, scale })), range };
}

function build(ctx: BuildContext, entry: Entry): EntryContent {
  const pull = pullDirection(ctx, entry);
  // The model does not have what the direction names: nothing to colour, and the properties say that the direction is missing.
  if (!pull) return { status: { state: "empty", missing: 0 } };
  const built = buildSurfaces(ctx, entry, { paint: (parts) => paint(entry, pull, parts), deps: [pull.x, pull.y, pull.z] });
  const bodies = surfaceAsks(ctx, entry).map((a) => a.body);
  if (bodies.length === 0) return built;
  // The arrow along the pull direction at the side of the bodies the part leaves them on. The same object while nothing it depends on changes.
  const guides = ctx.memo("arrow", [entry.id, pull.x, pull.y, pull.z, boxKey(bodies)], () => [
    { key: `${entry.id}:pull`, look: "arrow" as const, point: directionArrowStart(bodies, pull), direction: pull, bodyId: bodies[0]!.id },
  ]);
  return { ...built, guides };
}

export default defineAnalysis<"draft">({
  kind: "draft",
  glyph: "fnDraftAnalysis",
  settings: {
    direction: directionParam("Draft angle: the pull direction."),
    flip: optional(boolean({ description: "true: the other way round." })),
    minAngle: optional(number({ min: 0, max: 89, description: "Draft angle: the smallest draft wanted, in degrees." })),
    accuracy: accuracyParam,
    showEdges: showEdgesParam,
  },
  startTarget: activeComponent,
  picks: { faces: facePick(), direction: directionPick("direction") },
  needsFaces: true,
  plan: (ctx, entry) => (pullDirection(ctx, entry) ? surfaceWants(ctx, entry) : []),
  build,
});
