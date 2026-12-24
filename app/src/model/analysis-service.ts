// Asks the engine for what the analysis displays need: the mesh with normals and principal curvatures of the target faces of a body
// (analysis.surfaceCurvature) and the samples of a curvature comb on body edges (analysis.edgeComb). The answers are views on the
// payload, never copied. Both commands read the bodies of the engine's last model.sync, so every answer names the mesh key of the body
// it was computed on; the caller drops an answer whose key is not the one of the body the window shows (see analysis-state.ts).
import type { CommandInput, Reply, RequestOptions } from "../engine/client.ts";
import type { BodyEdgeRef, CombCurve, CurvatureFace, EdgeCombResult, SurfaceCurvatureResult } from "../engine/generated/protocol.ts";
import { MODEL_STALL_TIMEOUT_MS, type EngineLink } from "./engine-link.ts";
import { floats, uints, xyzWithOrigin } from "./payload.ts";
import type { XyzArray } from "../viewport/render-origin.ts";

/**
 * How long the engine may go without progress on one request. The same as for a rebuild: an expired limit stops the engine, and with it goes
 * everything it has computed of the document, so it must only ever hit an engine that hangs.
 */
export const ANALYSIS_TIMEOUT_MS = MODEL_STALL_TIMEOUT_MS;

export interface SurfaceRequest {
  body: string;
  /** Persistent face names; null = every face of the body. */
  faces: readonly string[] | null;
  accuracy: "fine" | "veryFine";
}

/** The answer of analysis.surfaceCurvature with its buffers as typed arrays on the payload. */
export interface SurfaceAnalysis {
  body: string;
  meshKey: string;
  revision: number;
  accuracy: "fine" | "veryFine";
  faces: CurvatureFace[];
  missingFaces: string[];
  /** Model coordinates: float64 far from the origin (CurvatureMesh.origin, viewport/render-origin.ts). */
  positions: XyzArray;
  normals: Float32Array;
  indices: Uint32Array;
  triangleFace: Uint32Array;
  k1: Float32Array;
  k2: Float32Array;
}

export interface CombRequest {
  edges: readonly BodyEdgeRef[];
  teeth: number;
}

/** The answer of analysis.edgeComb: the curves and one sample per point (point, direction to the centre of curvature, curvature). */
export interface CombAnalysis {
  revision: number;
  spacing: number;
  totalLength: number;
  curves: CombCurve[];
  missing: BodyEdgeRef[];
  /** Model coordinates: float64 far from the origin (CombSamples.origin). */
  points: XyzArray;
  directions: Float32Array;
  curvature: Float32Array;
}

export interface AnalysisRequestOptions extends Omit<RequestOptions, "timeoutMs"> {
  signal?: AbortSignal | undefined;
}

export class AnalysisService {
  private readonly link: EngineLink;

  constructor(link: EngineLink) {
    this.link = link;
  }

  /** True while an engine answers (a request before that is refused at once). */
  get ready(): boolean {
    return this.link.isReady();
  }

  /** Called when an engine becomes ready (the first start and after every restart); returns the function that removes it. */
  onReady(listener: () => void): () => void {
    return this.link.onReady(listener);
  }

  /**
   * Sends any command that reads the bodies of the last model.sync, with the time limit of the analysis requests. The answer is the engine's message with
   * its payload; the caller turns the buffers into typed arrays (payload.ts). Rejects with the engine's error. `options` adds to the time limit what a long
   * check needs: a supersede key (a newer request replaces and cancels the older one), a busy context (the "still computing" notice with its cancel) and a
   * signal that cancels the request in the engine when nobody needs its answer any more.
   */
  request<C extends CommandInput>(command: C, { signal, ...options }: AnalysisRequestOptions = {}): Promise<Reply<C["type"]>> {
    const { id, reply } = this.link.request(command, { ...options, timeoutMs: ANALYSIS_TIMEOUT_MS });
    if (!signal) return reply;
    const cancel = () => this.link.cancel(id);
    if (signal.aborted) cancel();
    else signal.addEventListener("abort", cancel, { once: true });
    return reply.finally(() => signal.removeEventListener("abort", cancel));
  }

  /** The same requests as a link of their own, for what takes an engine link (the joints, model/joint-edit.ts): with the time limit of the analysis requests. */
  get requests(): Pick<EngineLink, "request"> {
    return { request: (command, options) => this.link.request(command, { ...options, timeoutMs: ANALYSIS_TIMEOUT_MS }) };
  }

  /** Mesh and curvatures of the faces of one body. Rejects with the engine's error (unknown_body when the body is not in its last model). */
  async surface(request: SurfaceRequest): Promise<SurfaceAnalysis> {
    const { message, payload } = await this.request({ type: "analysis.surfaceCurvature", body: request.body, ...(request.faces ? { faces: [...request.faces] } : {}), accuracy: request.accuracy });
    return surfaceAnalysis(message, payload);
  }

  /** Comb samples of edges. Edges the engine does not have are listed in `missing`. */
  async comb(request: CombRequest): Promise<CombAnalysis> {
    const { message, payload } = await this.request({ type: "analysis.edgeComb", edges: [...request.edges], teeth: request.teeth });
    return combAnalysis(message, payload);
  }
}

/** The typed arrays of a surfaceCurvatureResult. Throws when a buffer reference does not fit the payload. */
export function surfaceAnalysis(m: SurfaceCurvatureResult, payload: ArrayBuffer | null): SurfaceAnalysis {
  const what = (name: string) => `${name} of the analysis of body ${m.body}`;
  const mesh = m.mesh;
  return {
    body: m.body,
    meshKey: m.meshKey,
    revision: m.revision,
    accuracy: m.accuracy,
    faces: m.faces,
    missingFaces: m.missingFaces,
    positions: xyzWithOrigin(payload, mesh.positions, mesh.origin, what("positions")),
    normals: floats(payload, mesh.normals, what("normals")),
    indices: uints(payload, mesh.indices, what("indices")),
    triangleFace: uints(payload, mesh.triangleFace, what("triangleFace")),
    k1: floats(payload, mesh.k1, what("k1")),
    k2: floats(payload, mesh.k2, what("k2")),
  };
}

/** The typed arrays of an edgeCombResult. */
export function combAnalysis(m: EdgeCombResult, payload: ArrayBuffer | null): CombAnalysis {
  return {
    revision: m.revision,
    spacing: m.spacing,
    totalLength: m.totalLength,
    curves: m.curves,
    missing: m.missing,
    points: xyzWithOrigin(payload, m.samples.points, m.samples.origin, "points of the edge comb"),
    directions: floats(payload, m.samples.directions, "directions of the edge comb"),
    curvature: floats(payload, m.samples.curvature, "curvature of the edge comb"),
  };
}
