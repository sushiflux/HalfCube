// What a curvature comb asks the engine for (the samples of body edges; sketch curves are sampled here) and the lines it draws.
import { resolveCombTarget, sketchStepOf } from "../../document/index.ts";
import { isOriginPlane } from "../../document/sketch-plane.ts";
import type { CombAnalysis } from "../../model/analysis-service.ts";
import { sampleSketchComb } from "../../model/curvature-comb.ts";
import { sketchPlaneState } from "../../model/sketch-frames.ts";
import { viewFrameOf } from "../../screens/main/view-bridge.ts";
import { combSegments, planarRuns, type CombRun } from "../../viewport/comb-geometry.ts";
import { originPlaneFrame } from "../../viewport/geometry.ts";
import type { AnalysisComb } from "../../viewport/types.ts";
import { committedBody, unbuiltNote } from "../common/surfaces.ts";
import type { AnalysisWant, BuildContext, EntryContent, PlanContext } from "../content.ts";
import type { AnalysisOf } from "../types.ts";

type Entry = AnalysisOf<"curvatureComb">;

/** The channel of the comb samples. */
export const COMB_CHANNEL = "comb";

export interface CombWant extends AnalysisWant<CombAnalysis> {
  readonly edges: { body: string; edge: string }[];
  readonly teeth: number;
}

/** The request for the edges of the entry the model has; null when it sits on a sketch or the model has none of its edges. */
export function combWant({ doc, view }: PlanContext, entry: Entry): CombWant | null {
  const resolved = resolveCombTarget(doc, entry.target);
  if (resolved.kind !== "edges") return null;
  const edges = resolved.edges.filter((e) => committedBody(view, e.body));
  if (edges.length === 0) return null;
  const { teeth } = entry;
  const versions = [...new Set(edges.map((e) => e.body))].map((id) => `${id}@${committedBody(view, id)!.meshKey}`);
  const key = `${edges.map((e) => `${e.body}:${e.edge}`).join(",")}|${teeth}|${versions.join(",")}`;
  return { channel: COMB_CHANNEL, key, edges, teeth, ask: (service) => service.comb({ edges, teeth }) };
}

/** The lines of an entry and what the window says about it. */
export function buildComb(ctx: BuildContext, entry: Entry): EntryContent {
  const { doc, view } = ctx;
  const resolved = resolveCombTarget(doc, entry.target);
  if (resolved.kind === "sketch") return buildOnSketch(ctx, entry, resolved);
  // Edges of a body that is not built have no curve to put the comb on; the entry says so.
  const note = unbuiltNote(doc, view, resolved.edges.map((e) => e.body));
  const want = combWant(ctx, entry);
  if (!want) return { status: { state: "empty", missing: 0, ...note } };
  const got = ctx.answer(want);
  if (!got || got.state === "loading") return { status: { state: "loading", missing: 0, ...note } };
  if (got.state === "failed") return { status: { state: "failed", code: got.code, message: got.message, missing: 0, ...note } };
  const answer = got.value;
  // Curves computed on another version of their body are out of date; the next plan asks again.
  if (!answer.curves.every((c) => committedBody(view, c.body)?.meshKey === c.meshKey)) return { status: { state: "loading", missing: answer.missing.length, ...note } };
  // One comb per body, so a section that cuts only some of them cuts the right ones.
  const combs = ctx.memo("comb", [entry, answer], () =>
    [...new Set(answer.curves.map((c) => c.body))].map((bodyId): AnalysisComb => {
      const runs = answer.curves.filter((c) => c.body === bodyId).map((c): CombRun => ({ points: answer.points, directions: answer.directions, curvature: answer.curvature, start: c.sampleStart, count: c.sampleCount }));
      return { ...linesOf(entry, runs), key: `${entry.id}:${bodyId}`, bodyId };
    }),
  );
  return { combs, status: { state: "ready", missing: answer.missing.length, ...note } };
}

function linesOf(entry: Entry, runs: CombRun[]): AnalysisComb {
  const { teeth, envelope } = combSegments(runs, entry.lengthScale, entry.side, entry.envelope);
  return { key: entry.id, teeth, envelope };
}

function buildOnSketch(ctx: BuildContext, entry: Entry, resolved: Extract<ReturnType<typeof resolveCombTarget>, { kind: "sketch" }>): EntryContent {
  const step = sketchStepOf(ctx.doc, resolved.sketch);
  if (!step) return { status: { state: "empty", missing: 0 } };
  // A comb on a sketch belongs to it: it is shown while the sketch is (the eye of the sketch hides it too).
  if (!step.visible) return { status: { state: "ready", missing: 0 } };
  // A sketch on a body face lies where the shown model put its face; without a frame (face lost, not rebuilt yet) it has no comb.
  const planeState = sketchPlaneState(step, ctx.view.steps);
  if (planeState.state !== "resolved") return { status: { state: "empty", missing: 0 } };
  const frame = isOriginPlane(step.plane) ? originPlaneFrame(step.plane.plane) : viewFrameOf(planeState.frame);
  // The lines depend on the entry, the sketch step and where its plane lies only: an edit of anything else leaves them as they are.
  const made = ctx.memo("comb-sketch", [entry, step, JSON.stringify(frame)], () => {
    const sampling = sampleSketchComb(step.sketch, resolved.curves, entry.teeth);
    const runs = planarRuns(sampling.curves, frame);
    return { comb: { ...linesOf(entry, runs), sketchId: step.id }, empty: runs.length === 0, missing: sampling.missing.length };
  });
  return { combs: [made.comb], status: { state: made.empty ? "empty" : "ready", missing: made.missing + resolved.gaps.length } };
}
