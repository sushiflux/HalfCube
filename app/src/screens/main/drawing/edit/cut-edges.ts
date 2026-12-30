// The lines of cut faces in a section as something a dimension can hang on. Such a line bears the name of the face that was cut there, not of an edge, so a dimension
// takes the face, and only where the face is seen exactly at the drawn line: a flat one edge-on, a round one as its circle or cut along its axis. Any other cut line
// (a hole cut beside its middle, a face that leans out of the picture) would give another number than the picture shows and is not offered. Pure functions.
import type { DrawingAnchor, DrawingDimension } from "../../../../document/types.ts";
import type { PaperView } from "../../../../drawing/dimension.ts";
import type { FlatPoint, ShownBody } from "../../../../drawing/types.ts";
import { basisOf, geomOf, toView, type MeasuredView } from "../../../../drawing/viewspace.ts";
import type { DrawingShape } from "../../../../engine/generated/protocol.ts";
import { edgeShape, refOf, type PaperEdge, type Picked } from "./sheet-geometry.ts";

/** How far a drawn line may lie beside the place its face says, in mm of paper. */
const SAME_LINE = 0.02;
/** How far the ends of two lines that meet in a corner may lie apart, in mm of paper. */
const SAME_CORNER = 0.05;

/** What the model says about the cut faces of a sheet, by faceKey. */
export type CutShapes = ReadonlyMap<string, DrawingShape>;

const faceKey = (edge: Pick<PaperEdge, "entry" | "name">): string => `${edge.entry} ${edge.name}`;

const faceAnchor = (edge: PaperEdge, shown: readonly ShownBody[]): Extract<DrawingAnchor, { kind: "face" }> | null => {
  const body = shown[edge.entry];
  return body ? { kind: "face", at: refOf(body), face: edge.name } : null;
};

/** The cut faces to ask the model about, each once. */
export function cutFaces(edges: readonly PaperEdge[], shown: readonly ShownBody[]): { key: string; anchor: DrawingAnchor }[] {
  const found = new Map<string, DrawingAnchor>();
  for (const edge of edges) {
    const anchor = edge.cut ? faceAnchor(edge, shown) : null;
    if (anchor) found.set(faceKey(edge), anchor);
  }
  return [...found].map(([key, anchor]) => ({ key, anchor }));
}

/** What a cut line is of its face; null where the face does not lie exactly there. */
function exactly(edge: PaperEdge, shape: DrawingShape, looks: MeasuredView, paper: PaperView): NonNullable<PaperEdge["exact"]> | null {
  const basis = typeof looks === "string" ? basisOf(looks) : looks;
  const geom = geomOf(basis, shape, { kind: "face", at: { body: "" }, face: edge.name });
  const near = (a: number, b: number) => Math.abs(a - b) <= SAME_LINE;
  /** Whether every piece runs along the line with this value of u or of v. */
  const along = (dir: "u" | "v", at: number) => {
    const on = dir === "u" ? paper.at(at, 0).x : paper.at(0, at).y;
    return edge.curves.every((c) => c.kind === "line" && (dir === "u" ? near(c.start.x, on) && near(c.end.x, on) : near(c.start.y, on) && near(c.end.y, on)));
  };
  if (geom?.kind === "level") return geom.dir !== "w" && along(geom.dir, geom.at) ? { kind: "flat" } : null;
  if (geom?.kind === "circle" && geom.flat) {
    const on = paper.at(geom.u, geom.v), r = Math.abs(paper.at(geom.u + geom.r, geom.v).x - on.x);
    return edge.curves.every((c) => (c.kind === "circle" || c.kind === "arc") && near(c.center.x, on.x) && near(c.center.y, on.y) && near(c.radius, r)) ? { kind: "round" } : null;
  }
  if (geom?.kind === "cylinder") {
    // Cut along its axis: its two lines stand its radius off the axis, as its outline does.
    const dir = Math.abs(geom.along.u) < 1e-6 ? "u" : Math.abs(geom.along.v) < 1e-6 ? "v" : null;
    if (!dir) return null;
    if (along(dir, geom[dir] - geom.r)) return { kind: "wall", side: "low" };
    return along(dir, geom[dir] + geom.r) ? { kind: "wall", side: "high" } : null;
  }
  // A flat face that stands slanted in the picture has no distance along the sheet, but an angle.
  if (!geom && shape.kind === "plane") {
    const n = toView(basis, shape.normal), at = toView(basis, shape.at), length = Math.hypot(n.u, n.v);
    if (length < 1e-9 || Math.abs(n.w) > 1e-6) return null;
    const through = paper.at(at.u, at.v), way = { x: n.u / length, y: -n.v / length };
    const on = (p: FlatPoint) => Math.abs((p.x - through.x) * way.x + (p.y - through.y) * way.y) <= SAME_LINE;
    return edge.curves.every((c) => c.kind === "line" && on(c.start) && on(c.end)) ? { kind: "slanted" } : null;
  }
  return null;
}

/** The edges a dimension can take: every one that is no cut line, and the cut lines that show their face exactly. `looks`, `paper`: of the part of the view the line lies in. */
export function measurableEdges(edges: readonly PaperEdge[], shapes: CutShapes, looks: (view: string, edge: PaperEdge) => MeasuredView, paper: (view: string, edge: PaperEdge) => PaperView | null): PaperEdge[] {
  return edges.flatMap((edge) => {
    if (!edge.cut) return [edge];
    const shape = shapes.get(faceKey(edge)), on = paper(edge.view, edge);
    const exact = shape && on ? exactly(edge, shape, looks(edge.view, edge), on) : null;
    return exact ? [{ ...edge, exact }] : [];
  });
}

export function anchorOfCut(edge: PaperEdge, shown: readonly ShownBody[]): DrawingAnchor | null {
  const anchor = edge.exact ? faceAnchor(edge, shown) : null;
  return anchor && edge.exact?.side ? { ...anchor, side: edge.exact.side } : anchor;
}

/** The two ends of a straight line on the paper, over all its pieces: from left to right, an upright one from top to bottom. */
function endsOf(edge: PaperEdge): [FlatPoint, FlatPoint] | null {
  const points = edge.curves.flatMap((c) => (c.kind === "line" ? [c.start, c.end] : [])).sort((a, b) => (Math.abs(a.x - b.x) > SAME_CORNER ? a.x - b.x : a.y - b.y));
  return points.length > 1 ? [points[0]!, points.at(-1)!] : null;
}

/**
 * What one picked cut line measures: a round one its size, a straight one its length, which is the distance of the two faces it ends at. So a click on the end of a cut
 * board gives its thickness. "second": it does not end at two faces that can be measured, so another line has to be picked.
 */
export function measuredByCut(edge: PaperEdge, edges: readonly PaperEdge[], shown: readonly ShownBody[]): Picked {
  const face = faceAnchor(edge, shown);
  if (!face || !edge.exact) return { refused: "noSize" };
  if (edge.exact.kind === "wall") return { kind: "diameter", a: face };
  if (edge.exact.kind === "round") return { kind: edgeShape(edge, undefined) === "circle" ? "diameter" : "radius", a: face };
  const ends = endsOf(edge);
  if (edge.exact.kind === "slanted" || !ends) return { needs: "second" };
  const level = Math.abs(ends[0].x - ends[1].x) > Math.abs(ends[0].y - ends[1].y);
  const at = (end: FlatPoint): DrawingAnchor | null => {
    const across = edges.find((other) => {
      if (other.key === edge.key || other.view !== edge.view || other.entry !== edge.entry || (other.exact?.kind !== "flat" && other.exact?.kind !== "wall")) return false;
      return other.curves.some((c) => c.kind === "line" && Math.abs(level ? c.start.x - c.end.x : c.start.y - c.end.y) < SAME_CORNER && [c.start, c.end].some((p) => Math.hypot(p.x - end.x, p.y - end.y) < SAME_CORNER));
    });
    return across ? anchorOfCut(across, shown) : null;
  };
  const a = at(ends[0]), b = at(ends[1]);
  const kind: DrawingDimension["kind"] = "distance";
  return a && b ? { kind, a, b } : { needs: "second" };
}
