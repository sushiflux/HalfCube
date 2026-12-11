// What the isocurves ask the engine for (one request per covered body) and the lines they draw: per body and direction one list of segments, with the
// colour of its direction (the theme's line kinds isocurveU and isocurveV).
import { resolveSurfaceTarget } from "../../document/index.ts";
import type { BodyView } from "../../model/index.ts";
import type { AnalysisLines } from "../../viewport/types.ts";
import { committedBody, unbuiltNote } from "../common/surfaces.ts";
import type { AnalysisWant, BuildContext, EntryContent, EntryStatus, PlanContext } from "../content.ts";
import type { AnalysisOf } from "../types.ts";
import { askIsocurves, isocurveSegments, type IsocurveAnalysis, type IsocurveRequest } from "./answer.ts";

type Entry = AnalysisOf<"isocurves">;

/** The channel of the isocurves. */
export const ISOCURVES_CHANNEL = "isocurves";

export interface IsocurveWant extends AnalysisWant<IsocurveAnalysis> {
  readonly request: IsocurveRequest;
}

/** One body an entry covers, as the model has it now, and what is asked of it. */
interface IsocurveAsk {
  readonly body: BodyView;
  readonly want: IsocurveWant;
}

/** The key of an answer: everything it depends on, the version of the body (its mesh key, which follows the display accuracy) included. */
export const isocurveKey = (body: string, meshKey: string, count: number, faces: readonly string[] | null): string => `${body}|${meshKey}|${count}|${faces ? faces.join(",") : "*"}`;

/** The requests of an entry: per body that is shown the faces (null = all). A body made of the triangles of a mesh file has no surfaces, so it is left out. */
export function isocurveAsks({ doc, view }: PlanContext, entry: Entry): IsocurveAsk[] {
  const resolved = resolveSurfaceTarget(doc, entry.target, { visibleOnly: true });
  const out: IsocurveAsk[] = [];
  for (const id of resolved.bodies) {
    const body = committedBody(view, id);
    if (!body || body.kind === "mesh") continue;
    const faces = resolved.faces ? (resolved.faces.get(id) ?? null) : null;
    const request: IsocurveRequest = { body: id, faces, count: entry.count };
    out.push({ body, want: { channel: ISOCURVES_CHANNEL, key: isocurveKey(id, body.meshKey, entry.count, faces), request, ask: (service) => askIsocurves(service, request) } });
  }
  return out;
}

export const isocurveWants = (ctx: PlanContext, entry: Entry): IsocurveWant[] => isocurveAsks(ctx, entry).map((a) => a.want);

/** What is made of the answers for one entry, with the bodies (and versions) it was made for. */
interface MadeLines {
  lines: AnalysisLines[];
  /** How many lines the kernel could not compute, wholly or in part. */
  failed: number;
  meshes: string;
}

/** The lines of an entry from the answers that are there, and what the window says about it. */
export function buildIsocurves(ctx: BuildContext, entry: Entry): EntryContent {
  const asks = isocurveAsks(ctx, entry);
  let state: EntryStatus["state"] = asks.length === 0 ? "empty" : "ready";
  let failure: { code: string; message: string } | null = null;
  let missing = 0;
  const answered: { ask: IsocurveAsk; answer: IsocurveAnalysis }[] = [];
  for (const ask of asks) {
    const got = ctx.answer(ask.want);
    if (got?.state === "failed") {
      state = "failed";
      failure ??= { code: got.code, message: got.message };
      continue;
    }
    // An answer counts only for the body as it is now; one for another version is out of date and the next plan asks again.
    if (got?.state !== "ready" || got.value.meshKey !== ask.body.meshKey) {
      if (state === "ready") state = "loading";
      continue;
    }
    answered.push({ ask, answer: got.value });
    missing += got.value.missingFaces.length;
  }
  // While a new answer is on its way (another count, another target) the entry keeps showing what it showed, as long as the bodies are the same ones.
  const meshes = asks.map((a) => `${a.body.id}@${a.body.meshKey}`).join(",");
  const previous = ctx.previous<MadeLines>("lines");
  const made: MadeLines =
    state === "loading" && previous !== undefined && previous.meshes === meshes
      ? previous
      : ctx.memo("lines", [entry.id, ...answered.map((a) => a.answer)], () => ({ lines: linesOf(entry, answered), failed: answered.reduce((sum, { answer }) => answer.faces.reduce((n, f) => n + (f.failedLines ?? 0), sum), 0), meshes }));
  const covered = resolveSurfaceTarget(ctx.doc, entry.target, { visibleOnly: true }).bodies;
  const { t } = ctx.locale;
  const note = made.failed === 0 ? {} : { note: made.failed === 1 ? t("main.analysis.isocurve.failedOne") : t("main.analysis.isocurve.failedMany", { count: made.failed }) };
  return {
    lines: made.lines,
    status: { state, ...(failure ?? {}), missing, ...note, ...unbuiltNote(ctx.doc, ctx.view, covered) },
  };
}

/** The two lists of segments of every body that has lines in the direction. */
function linesOf(entry: Entry, answered: readonly { ask: IsocurveAsk; answer: IsocurveAnalysis }[]): AnalysisLines[] {
  const out: AnalysisLines[] = [];
  for (const { ask, answer } of answered) {
    const { u, v } = isocurveSegments(answer);
    if (u.length > 0) out.push({ key: `${entry.id}:${ask.body.id}:u`, bodyId: ask.body.id, look: "isocurveU", segments: u });
    if (v.length > 0) out.push({ key: `${entry.id}:${ask.body.id}:v`, bodyId: ask.body.id, look: "isocurveV", segments: v });
  }
  return out;
}
