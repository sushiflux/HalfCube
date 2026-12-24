// The analysis kind "accessibility": the faces coloured by whether a straight line from the point along a direction leaves the model (reachable) or meets
// material of the same or of another visible body first (covered). It says nothing of a tool: only the picture of what is visible from there.
import { boolean, optional } from "../../commands/params.ts";
import type { AnalysisGuide } from "../../viewport/types.ts";
import { boxKey, directionArrowStart } from "../common/guides.ts";
import { accuracyParam, directionParam, showEdgesParam } from "../common/params.ts";
import { directionPick, facePick } from "../common/picks.ts";
import { activeComponent } from "../common/start.ts";
import { buildSurfaces, SURFACE_CHANNEL, surfaceAsks, type Painted, type SurfaceAsk, type SurfacePart } from "../common/surfaces.ts";
import type { AnalysisWant, BuildContext, Cached, EntryContent } from "../content.ts";
import { defineAnalysis } from "../descriptor.ts";
import type { AnalysisOf } from "../types.ts";
import { accessWant, obstaclesOf, viewDirection, type AccessAnswer } from "./request.ts";
import { ACCESSIBILITY_RANGE, ACCESSIBILITY_SCALE, accessibilityValues, freeShareOf } from "./scale.ts";

type Entry = AnalysisOf<"accessibility">;

/** The colours of every body of the entry, and the share of the area that can be reached over all of them. */
function paint(parts: readonly SurfacePart<AccessAnswer>[]): Painted {
  const looks = parts.map(({ extra }) => ({ kind: "scalar" as const, values: accessibilityValues(extra.free), range: ACCESSIBILITY_RANGE, scale: ACCESSIBILITY_SCALE }));
  return { looks, range: ACCESSIBILITY_RANGE, facts: { freeShare: freeShareOf(parts.map(({ extra }) => extra)) } };
}

/**
 * The context the surfaces are built in: the accessibility answer stands in for the analysis mesh of its body, because it brings the triangles it is drawn on. So the
 * analysis mesh the other kinds colour is neither asked for nor touched.
 */
function onOwnMesh(ctx: BuildContext, wants: ReadonlyMap<string, AnalysisWant<AccessAnswer>>): BuildContext {
  return {
    ...ctx,
    answer<T>(want: AnalysisWant<T>): Cached<T> | undefined {
      const own = want.channel === SURFACE_CHANNEL ? wants.get(want.key) : undefined;
      // Of a mesh only the fields the answer has too are read (AccessAnswer).
      return own ? (ctx.answer(own) as Cached<T> | undefined) : ctx.answer(want);
    },
  };
}

function build(ctx: BuildContext, entry: Entry): EntryContent {
  const direction = viewDirection(ctx, entry);
  // The model does not have what the direction names: nothing to colour, and the properties say that the direction is missing.
  if (!direction) return { status: { state: "empty", missing: 0 } };
  const asks = surfaceAsks(ctx, entry);
  const wantOf = (ask: SurfaceAsk) => accessWant(ask, entry, direction, obstaclesOf(ctx, ask.body.id));
  const built = buildSurfaces<AccessAnswer>(onOwnMesh(ctx, new Map(asks.map((ask) => [ask.want.key, wantOf(ask)]))), entry, {
    paint,
    extra: wantOf,
    deps: [direction.x, direction.y, direction.z, ...asks.flatMap((a) => obstaclesOf(ctx, a.body.id).map((b) => `${b.id}@${b.meshKey}`))],
  });
  if (asks.length === 0) return built;
  // The arrow along the direction, at the side of the bodies it is looked at from. The same object while nothing it depends on changes.
  const bodies = asks.map((a) => a.body);
  const guides = ctx.memo("arrow", [entry.id, direction.x, direction.y, direction.z, boxKey(bodies)], (): AnalysisGuide[] => {
    const start = directionArrowStart(bodies, direction);
    return [{ key: `${entry.id}:direction`, look: "arrow", point: [start.x, start.y, start.z], direction: [direction.x, direction.y, direction.z], bodyId: bodies[0]!.id }];
  });
  return { ...built, guides };
}

export default defineAnalysis<"accessibility">({
  kind: "accessibility",
  glyph: "fnAccess",
  settings: {
    direction: directionParam("Accessibility: where the target is looked at from."),
    flip: optional(boolean({ description: "true: the other way round." })),
    accuracy: accuracyParam,
    showEdges: showEdgesParam,
  },
  startTarget: activeComponent,
  picks: { faces: facePick(), direction: directionPick("direction") },
  needsFaces: true,
  plan(ctx, entry) {
    const direction = viewDirection(ctx, entry);
    if (!direction) return [];
    return surfaceAsks(ctx, entry).map((ask) => accessWant(ask, entry, direction, obstaclesOf(ctx, ask.body.id)));
  },
  build,
});
