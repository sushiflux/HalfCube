// What an overlap entry makes of the bodies it covers: one request to the engine for all of them together, and from its answer the list of pairs (names, volume,
// the box around the overlap), the overlaps themselves for the 3D view, the places where bodies only touch, and the bodies and pairs that could not be checked.
//
// The answer counts only for the bodies as they are now: the request names the mesh key of every body, the answer says which versions it was computed on, and an
// answer for other versions is never drawn. A body that is not an exact solid (a mesh from a file) is not sent; it is listed with its reason, and the rest is checked.
import { resolveBodiesTarget } from "../../document/analysis-resolve.ts";
import { EngineCommandError } from "../../engine/errors.ts";
import type { BodyStamp, BoundingBox, FailedPair, InterferenceResult, TouchingPair } from "../../engine/generated/protocol.ts";
import type { BodyView } from "../../model/index.ts";
import { floats, uints, xyzWithOrigin } from "../../model/payload.ts";
import type { XyzArray } from "../../viewport/render-origin.ts";
import type { AnalysisMarker, AnalysisVolume } from "../../viewport/types.ts";
import type { AnalysisWant, BuildContext, EntryContent, EntryStatus, PlanContext } from "../content.ts";
import { bodyName, committedBody, unbuiltNote } from "../common/surfaces.ts";
import { STOPPED } from "../requests.ts";
import type { AnalysisOf } from "../types.ts";
import { pairName, type Extent, type OverlapFormat } from "./format.ts";

type Entry = AnalysisOf<"interference">;

export const INTERFERENCE_CHANNEL = "interference";

/** The overlap of one pair as the engine sends it: its volume, the box around it and its triangles. */
export interface PairMesh {
  readonly a: string;
  readonly b: string;
  readonly volume: number;
  readonly bbox: BoundingBox;
  /** Model coordinates, float64 far from the origin (InspectMesh.origin, viewport/render-origin.ts). */
  readonly positions: XyzArray;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
}

/** What the request gives back: the answer, or the news that there are too many pairs to compare. */
export type InterferenceReply =
  | {
      readonly kind: "result";
      readonly bodies: readonly BodyStamp[];
      readonly candidates: number;
      readonly pairs: readonly PairMesh[];
      readonly touching: readonly TouchingPair[];
      readonly failed: readonly FailedPair[];
      readonly timeMs: number;
    }
  | { readonly kind: "limit"; readonly found: number; readonly allowed: number };

export interface InterferenceWant extends AnalysisWant<InterferenceReply> {
  /** The bodies of the request, in its order, with the version of each. */
  readonly bodies: readonly { readonly id: string; readonly meshKey: string }[];
}

/** The ids of a pair as one text: the key of its row in the list, of its overlap in the view and the pair that is chosen. */
export const pairId = (a: string, b: string): string => `${a}|${b}`;

/**
 * The pair that is chosen in the list. It is no setting of the document (a look at one pair is no change of the model): the list hands it to the view as a
 * preview of the entry (AnalysisRowsProps.onPreview), which the window drops with the next change of the entry. Absent: none is chosen.
 */
export interface PairChoice {
  chosen?: string | null;
}

export const chosenOf = (entry: object): string | null => {
  const chosen = (entry as PairChoice).chosen;
  return typeof chosen === "string" ? chosen : null;
};

/** The typed arrays of an answer. Throws when a buffer reference does not fit the payload. */
export function interferenceReply(m: InterferenceResult, payload: ArrayBuffer | null): InterferenceReply {
  const pairs = m.pairs.map((p): PairMesh => {
    const what = (name: string) => `${name} of the overlap of ${p.a} and ${p.b}`;
    return { a: p.a, b: p.b, volume: p.volume, bbox: p.bbox, positions: xyzWithOrigin(payload, p.mesh.positions, p.mesh.origin, what("positions")), normals: floats(payload, p.mesh.normals, what("normals")), indices: uints(payload, p.mesh.indices, what("indices")) };
  });
  return { kind: "result", bodies: m.bodies, candidates: m.candidates, pairs, touching: m.touching, failed: m.failed, timeMs: m.timeMs };
}

/** Why a body of the target is not checked. */
export type SkipReason = "mesh";

export interface SkippedBody {
  readonly id: string;
  readonly name: string;
  readonly reason: SkipReason;
}

/** The bodies an entry covers: the solids that are checked and the others that cannot be (a mesh from a file has no exact surface to cut). */
function coveredBodies(ctx: PlanContext, entry: Entry): { solids: BodyView[]; skipped: SkippedBody[] } {
  const solids: BodyView[] = [];
  const skipped: SkippedBody[] = [];
  for (const id of resolveBodiesTarget(ctx.doc, entry.target, { visibleOnly: true }).bodies) {
    const body = committedBody(ctx.view, id);
    // A body the model does not have is not built (a suppressed or failed step) or still on its way; the status says which.
    if (!body) continue;
    if (body.kind === "mesh") skipped.push({ id, name: bodyName(ctx, id), reason: "mesh" });
    else solids.push(body);
  }
  return { solids, skipped };
}

/** The request for the solids of an entry, or null while there are fewer than two. */
function interferenceWant(entry: Entry, solids: readonly BodyView[]): InterferenceWant | null {
  if (solids.length < 2) return null;
  const bodies = solids.map((b) => ({ id: b.id, meshKey: b.meshKey }));
  const ids = bodies.map((b) => b.id);
  const touching = entry.showTouching;
  return {
    channel: INTERFERENCE_CHANNEL,
    key: `${bodies.map((b) => `${b.id}@${b.meshKey}`).join(",")}|${touching ? "touch" : "overlap"}`,
    bodies,
    async ask(service, signal) {
      try {
        // The engine stops it when no entry needs it any more. The notice "the engine is computing" can cancel it.
        const { message, payload } = await service.request({ type: "inspect.interference", bodies: ids, ...(touching ? { touching: true } : {}) }, { busy: { kind: "other" }, signal });
        return interferenceReply(message, payload);
      } catch (error) {
        if (error instanceof EngineCommandError && error.code === "limit_exceeded" && error.limit?.what === "interferencePairs") return { kind: "limit", found: error.limit.actual, allowed: error.limit.allowed };
        throw error;
      }
    },
  };
}

export const interferenceWants = (ctx: PlanContext, entry: Entry): InterferenceWant[] => {
  const want = interferenceWant(entry, coveredBodies(ctx, entry).solids);
  return want ? [want] : [];
};

/** One overlap in the list. */
export interface PairFact {
  /** pairId(a, b). */
  readonly id: string;
  readonly a: string;
  readonly b: string;
  readonly aName: string;
  readonly bName: string;
  /** mm³. */
  readonly volume: number;
  /** The box around the overlap, along the axes of the model. */
  readonly extent: Extent;
  /** A point on the overlap's surface near the middle of its box: where the label in the view is attached. */
  readonly anchor: readonly [number, number, number];
}

export interface TouchFact {
  readonly id: string;
  readonly aName: string;
  readonly bName: string;
}

export interface FailedFact {
  readonly id: string;
  readonly aName: string;
  readonly bName: string;
}

/** What the properties of the kind show beside the settings (EntryStatus.facts). */
export interface InterferenceFacts {
  /** The solids that are checked against each other. */
  readonly checked: number;
  /** Pairs whose boxes meet, the only ones that are cut (absent while there is no answer). */
  readonly candidates: number | null;
  readonly pairs: readonly PairFact[];
  /** The pairs that touch without a shared volume; empty unless the entry asks for them. */
  readonly touching: readonly TouchFact[];
  /** Pairs the kernel could not compare; they are not in `pairs` and not claimed to be free of overlap. */
  readonly failed: readonly FailedFact[];
  /** Bodies of the target that are not checked, each with its reason. */
  readonly skipped: readonly SkippedBody[];
  /** The pair that is chosen in the list; null when none is or the chosen one is not there any more. */
  readonly chosen: string | null;
  /** The answer is there (also when it holds no overlap); false while it is asked, refused or out of date. */
  readonly answered: boolean;
  /** The pair limit: how many pairs were found and how many are allowed; null when it was not hit. */
  readonly limit: { readonly found: number; readonly allowed: number } | null;
  /** The user stopped the check before it finished; the list offers to compute it again. */
  readonly stopped: boolean;
}

/** A point of the overlap's surface that lies nearest to the middle of its box. */
function anchorOf(positions: XyzArray, bbox: BoundingBox): [number, number, number] {
  const cx = (bbox.min.x + bbox.max.x) / 2, cy = (bbox.min.y + bbox.max.y) / 2, cz = (bbox.min.z + bbox.max.z) / 2;
  let best = Infinity;
  let at: [number, number, number] = [cx, cy, cz];
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!;
    const d = (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2;
    if (d < best) {
      best = d;
      at = [x, y, z];
    }
  }
  return at;
}

/** What is made of an answer once, for as long as the answer, the names and the language stay the same. */
interface Made {
  readonly pairs: readonly PairFact[];
  /** By pair: the overlap as it is drawn at rest and as it is drawn when it is chosen (the same buffers). */
  readonly volumes: ReadonlyMap<string, { readonly plain: AnalysisVolume; readonly chosen: AnalysisVolume }>;
  readonly markers: readonly AnalysisMarker[];
  readonly touching: readonly TouchFact[];
  readonly failed: readonly FailedFact[];
}

function makeFromAnswer(ctx: PlanContext, entry: Entry, answer: Extract<InterferenceReply, { kind: "result" }>, format: OverlapFormat): Made {
  const ordered = [...answer.pairs].sort((p, q) => q.volume - p.volume || pairId(p.a, p.b).localeCompare(pairId(q.a, q.b)));
  const pairs: PairFact[] = [];
  const volumes = new Map<string, { plain: AnalysisVolume; chosen: AnalysisVolume }>();
  for (const p of ordered) {
    const id = pairId(p.a, p.b);
    pairs.push({
      id,
      a: p.a,
      b: p.b,
      aName: bodyName(ctx, p.a),
      bName: bodyName(ctx, p.b),
      volume: p.volume,
      extent: { x: p.bbox.max.x - p.bbox.min.x, y: p.bbox.max.y - p.bbox.min.y, z: p.bbox.max.z - p.bbox.min.z },
      anchor: anchorOf(p.positions, p.bbox),
    });
    const key = `${entry.id}:${id}`;
    const body = { key, bodies: [p.a, p.b] as const, positions: p.positions, normals: p.normals, indices: p.indices };
    volumes.set(id, { plain: { ...body, emphasized: false }, chosen: { ...body, emphasized: true } });
  }
  const touching = answer.touching.map((t): TouchFact => ({ id: pairId(t.a, t.b), aName: bodyName(ctx, t.a), bName: bodyName(ctx, t.b) }));
  const markers = answer.touching.map(
    (t): AnalysisMarker => ({ key: `${entry.id}:touch:${pairId(t.a, t.b)}`, look: "touching", point: [t.point.x, t.point.y, t.point.z], bodies: [t.a, t.b], text: [pairName(format, bodyName(ctx, t.a), bodyName(ctx, t.b))] }),
  );
  const failed = answer.failed.map((f): FailedFact => ({ id: pairId(f.a, f.b), aName: bodyName(ctx, f.a), bName: bodyName(ctx, f.b) }));
  return { pairs, volumes, markers, touching, failed };
}

/** Whether the answer was computed on the bodies as they are now, one for one and in the order of the request. */
const isCurrent = (answer: { readonly bodies: readonly BodyStamp[] }, want: InterferenceWant): boolean =>
  answer.bodies.length === want.bodies.length && answer.bodies.every((s, i) => s.body === want.bodies[i]!.id && s.meshKey === want.bodies[i]!.meshKey);

const NOTHING = { pairs: [], touching: [], failed: [] } as const;

/** What the entry gives the window: the overlaps and the touching places for the view, and the list for the properties. */
export function buildInterference(ctx: BuildContext, entry: Entry): EntryContent {
  const { solids, skipped } = coveredBodies(ctx, entry);
  const covered = resolveBodiesTarget(ctx.doc, entry.target, { visibleOnly: true }).bodies;
  const format: OverlapFormat = { t: ctx.locale.t, decimalComma: ctx.locale.decimalComma, settings: ctx.doc.settings };
  const want = interferenceWant(entry, solids);
  const answer = want ? ctx.answer(want) : undefined;
  const chosenWanted = chosenOf(entry);

  const facts = (made: Partial<Made>, more: Partial<InterferenceFacts> = {}): InterferenceFacts => {
    const pairs = made.pairs ?? NOTHING.pairs;
    return {
      checked: solids.length,
      candidates: null,
      pairs,
      touching: made.touching ?? NOTHING.touching,
      failed: made.failed ?? NOTHING.failed,
      skipped,
      chosen: chosenWanted !== null && pairs.some((p) => p.id === chosenWanted) ? chosenWanted : null,
      answered: false,
      limit: null,
      stopped: false,
      ...more,
    };
  };
  const status = (state: EntryStatus["state"], f: InterferenceFacts, more: Partial<EntryStatus> = {}): EntryStatus => ({ state, missing: 0, facts: f, ...more, ...unbuiltNote(ctx.doc, ctx.view, covered) });

  // Fewer than two solids: there is nothing to compare. While the model is being built the bodies may just not be there yet.
  if (!want) return { status: status(ctx.view.pending ? "loading" : "empty", facts({})) };
  if (!answer || answer.state === "loading") return { status: status("loading", facts({})) };
  if (answer.state === "failed") {
    // A check that was stopped says so in the words of the window; any other failure shows the engine's own text.
    const stoppedEarly = answer.code === STOPPED;
    return { status: status("failed", facts({}, { stopped: stoppedEarly }), { code: answer.code, message: stoppedEarly ? ctx.locale.t("main.analysis.interference.stopped") : answer.message }) };
  }
  const reply = answer.value;
  if (reply.kind === "limit") {
    const message = ctx.locale.t("main.analysis.interference.limit", { found: reply.found, allowed: reply.allowed });
    return { status: status("failed", facts({}, { limit: { found: reply.found, allowed: reply.allowed } }), { code: "limit_exceeded", message }) };
  }
  // An answer for other versions of the bodies would show places that are not there any more: it is not used, the next request is for the new versions.
  if (!isCurrent(reply, want)) return { status: status("loading", facts({})) };

  // The same list and the same meshes while nothing they come from changed: the buffers of the answer stay the very same objects.
  const made = ctx.memo("made", [reply, ctx.locale.t, ctx.locale.decimalComma, ctx.doc.settings, ctx.doc.components, entry.id], () => makeFromAnswer(ctx, entry, reply, format));
  const all = facts(made, { candidates: reply.candidates, answered: true });
  const volumes = made.pairs.map((p) => {
    const v = made.volumes.get(p.id)!;
    return p.id === all.chosen ? v.chosen : v.plain;
  });
  return { volumes, markers: made.markers, status: status("ready", all) };
}
