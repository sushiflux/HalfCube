// The stored projections of a sketch (SketchFeature.projections) as the sketch tools change them (the rules live in
// model/sketch-projections.ts, the editor applies them), and what a projected id says about where it came from. Pure functions: the
// document keeps only the choice (which edges, faces or bodies, how), the engine works out the curves at every rebuild and returns them
// as the sketch's projected geometry. Projected geometry is always a fixed reference: the solver takes it as constants, never as
// unknowns, so nothing here can make it follow the sketch.
import { PROJECTED_CENTER, PROJECTED_EDGE, PROJECTED_VERTEX } from "../../../document/types.ts";

export { addSources, modeFor, removeBody, removeSource, sourceKey, type ProjectionMode, type ProjectionTool } from "../../../model/sketch-projections.ts";

/** What a projected id says (protocol: SketchProjection): the body and the edge, outline or section it lies on, null for the edges of the face the sketch lies on and other ids. */
export interface ProjectedOrigin {
  /** curve: @edge:, centre: @center:, end: @vertex: of a curve end or of a crossing point, vertex: @vertex: named after a body vertex. */
  role: "curve" | "centre" | "end" | "vertex";
  body: string;
  /** edge: a projected body edge; outline: a piece of the outline of a face or body; section: a piece of the section with the plane; vertex: a body vertex. */
  from: "edge" | "outline" | "section" | "vertex";
  /** The persistent name of the edge, face or vertex the piece lies on (empty when the engine could not tell), without the piece number. */
  name: string;
  /** The piece number (#k) when one name gave several pieces. */
  piece?: number;
}

/**
 * Where a projected point or curve of a sketch's projections came from, read from its id. The ids of the face a sketch lies on
 * (@edge:<edge name>, without a body) give null: a projection's ids always carry the body ("<body>/...").
 */
export function projectedOrigin(id: string): ProjectedOrigin | null {
  let role: ProjectedOrigin["role"];
  let rest: string;
  if (id.startsWith(PROJECTED_EDGE)) { role = "curve"; rest = id.slice(PROJECTED_EDGE.length); }
  else if (id.startsWith(PROJECTED_CENTER)) { role = "centre"; rest = id.slice(PROJECTED_CENTER.length); }
  else if (id.startsWith(PROJECTED_VERTEX)) { role = "end"; rest = id.slice(PROJECTED_VERTEX.length); }
  else return null;
  // A body id holds no ':' (persistent names of face edges do, and may hold '/' later on: "f2:end:c1/1~2").
  const slash = rest.indexOf("/");
  if (slash <= 0) return null;
  const body = rest.slice(0, slash);
  if (body.includes(":")) return null;
  let tail = rest.slice(slash + 1);
  if (role === "end") {
    if (tail.endsWith(":start")) tail = tail.slice(0, -":start".length);
    else if (tail.endsWith(":end")) tail = tail.slice(0, -":end".length);
  }
  let from: ProjectedOrigin["from"] = "edge";
  if (tail.startsWith("@sil:")) { from = "outline"; tail = tail.slice("@sil:".length); }
  else if (tail.startsWith("@sec:")) { from = "section"; tail = tail.slice("@sec:".length); }
  // A piece number follows the last '#' when the rest after it is a number (persistent names may hold '#' themselves).
  let piece: number | undefined;
  const hash = tail.lastIndexOf("#");
  if (from !== "edge" && hash >= 0 && /^[1-9][0-9]*$/.test(tail.slice(hash + 1))) {
    piece = Number(tail.slice(hash + 1));
    tail = tail.slice(0, hash);
  }
  // An end point that is a body vertex is named after the vertex itself (no :start / :end, not on an outline or section).
  if (role === "end" && from === "edge" && !id.endsWith(":start") && !id.endsWith(":end")) return { role: "vertex", body, from: "vertex", name: tail };
  return piece === undefined ? { role, body, from, name: tail } : { role, body, from, name: tail, piece };
}
