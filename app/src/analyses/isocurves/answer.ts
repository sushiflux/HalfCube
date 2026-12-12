// What the engine answers to analysis.isocurves, as typed arrays on the payload, and the line segments the 3D view draws from it. Plain functions, no React.
import type { IsocurveFace, IsocurvesResult } from "../../engine/generated/protocol.ts";
import type { AnalysisService } from "../../model/analysis-service.ts";
import { uints, xyzWithOrigin } from "../../model/payload.ts";
import { xyzLike, type XyzArray } from "../../viewport/render-origin.ts";

export interface IsocurveRequest {
  body: string;
  /** Persistent face names; null = every face of the body. */
  faces: readonly string[] | null;
  /** Lines per direction and face. */
  count: number;
}

/** The answer with its buffers: polylines (a line is the points from starts[i] up to but not including starts[i + 1]) and what face each belongs to. */
export interface IsocurveAnalysis {
  body: string;
  meshKey: string;
  revision: number;
  count: number;
  faces: IsocurveFace[];
  missingFaces: string[];
  /** Model coordinates, float64 far from the origin (IsocurveLines.origin). */
  points: XyzArray;
  starts: Uint32Array;
}

/** Asks for the isocurves of the faces of one body. Rejects with the engine's error (unknown_body, unsuitable_body for a mesh body). */
export async function askIsocurves(service: AnalysisService, request: IsocurveRequest): Promise<IsocurveAnalysis> {
  const { message, payload } = await service.request({ type: "analysis.isocurves", body: request.body, ...(request.faces ? { faces: [...request.faces] } : {}), count: request.count });
  return isocurveAnalysis(message, payload);
}

/** The typed arrays of an isocurvesResult. Throws when a buffer reference does not fit the payload or the lines do not fit their points. */
export function isocurveAnalysis(m: IsocurvesResult, payload: ArrayBuffer | null): IsocurveAnalysis {
  const what = (name: string) => `${name} of the isocurves of body ${m.body}`;
  const points = xyzWithOrigin(payload, m.lines.points, m.lines.origin, what("points"));
  const starts = uints(payload, m.lines.starts, what("starts"));
  if (starts.length !== m.lines.lineCount + 1) throw new Error(`The ${what("starts")} do not match the line count.`);
  if (points.length !== m.lines.pointCount * 3) throw new Error(`The ${what("points")} do not match the point count.`);
  for (let i = 0; i < m.lines.lineCount; i++) if (starts[i]! > starts[i + 1]! || starts[i + 1]! > m.lines.pointCount) throw new Error(`The ${what("starts")} are not in order.`);
  for (const f of m.faces) if (f.lineStart + f.lineCount > m.lines.lineCount || f.uLineCount > f.lineCount) throw new Error(`A face of the ${what("lines")} points outside the lines.`);
  return { body: m.body, meshKey: m.meshKey, revision: m.revision, count: m.count, faces: m.faces, missingFaces: m.missingFaces, points, starts };
}

/** The two families as line segments, x0 y0 z0 x1 y1 z1 each: the lines along u (u changes, v stays) and the lines along v. */
export interface IsocurveSegments {
  u: XyzArray;
  v: XyzArray;
}

/** The number of segments of the lines from `first` up to but not including `end`. */
function segmentCount(a: IsocurveAnalysis, first: number, end: number): number {
  let n = 0;
  for (let line = first; line < end; line++) n += Math.max(0, a.starts[line + 1]! - a.starts[line]! - 1);
  return n;
}

/** Writes the segments of the lines from `first` up to but not including `end` into `out` from `at` (in floats); returns where the next one goes. */
function writeSegments(a: IsocurveAnalysis, first: number, end: number, out: XyzArray, at: number): number {
  let o = at;
  for (let line = first; line < end; line++) {
    for (let p = a.starts[line]!; p + 1 < a.starts[line + 1]!; p++) {
      for (let k = 0; k < 6; k++) out[o + k] = a.points[p * 3 + k]!;
      o += 6;
    }
  }
  return o;
}

/** Splits the lines of every face by direction: the first uLineCount lines of a face run along u, the others along v. */
export function isocurveSegments(a: IsocurveAnalysis): IsocurveSegments {
  let uCount = 0;
  let vCount = 0;
  for (const face of a.faces) {
    const split = face.lineStart + face.uLineCount;
    uCount += segmentCount(a, face.lineStart, split);
    vCount += segmentCount(a, split, face.lineStart + face.lineCount);
  }
  // Of the kind of the points: lines of a far body stay 64-bit (viewport/render-origin.ts).
  const u = xyzLike(a.points, uCount * 6);
  const v = xyzLike(a.points, vCount * 6);
  let atU = 0;
  let atV = 0;
  for (const face of a.faces) {
    const split = face.lineStart + face.uLineCount;
    atU = writeSegments(a, face.lineStart, split, u, atU);
    atV = writeSegments(a, split, face.lineStart + face.lineCount, v, atV);
  }
  return { u, v };
}
