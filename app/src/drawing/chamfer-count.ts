// Which chamfers of one step are alike, so that one text can stand for all of them: "4× 2 × 45°". Each of them is measured on the body itself. Where one chamfer of the
// step cannot be measured for sure, none is counted. Pure functions.
import type { BodyView } from "../model/editors.ts";
import { measureChamfer, type Chamfer } from "./chamfer.ts";
import type { ViewLine } from "./curves.ts";
import { toView, type ViewBasis } from "./viewspace.ts";

type Vec = { readonly x: number; readonly y: number; readonly z: number };
type Size = Pick<Chamfer, "length" | "angle">;
type Face = BodyView["faces"][number];
export type CountedBody = Pick<BodyView, "faces" | "edges"> & { readonly mesh: Pick<BodyView["mesh"], "edgePoints"> };

/** Below this two places are the same, in mm; the points of the edges are single precision. */
const NEAR = 1e-3;
/** The part of a direction below which two of them run the same way. */
const STRAIGHT = 1e-4;
/** Angles in degrees that differ by no more are one. A length has to be the same to `NEAR`: what the sheet would print as another number is another size. */
const SAME = 0.005;

const minus = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec, b: Vec): Vec => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const lengthOf = (a: Vec): number => Math.hypot(a.x, a.y, a.z);
const unit = (a: Vec): Vec => ({ x: a.x / lengthOf(a), y: a.y / lengthOf(a), z: a.z / lengthOf(a) });

interface Edge {
  readonly name: string;
  readonly curve: string | undefined;
  readonly points: readonly Vec[];
}

const edgesOf = ({ edges, mesh: { edgePoints: p } }: CountedBody): Edge[] =>
  edges.map(({ name, curve, pointStart, pointCount }) => ({ name, curve, points: Array.from({ length: pointCount }, (_, i) => ({ x: p[3 * (pointStart + i)]!, y: p[3 * (pointStart + i) + 1]!, z: p[3 * (pointStart + i) + 2]! })) }));

/** The faces an edge made by a step lies between, by their names. */
const besideOf = (edge: string): string[] => /^[^:|]+:edge:(.+?)(?:#\d+)?$/.exec(edge)?.[1]?.split("|") ?? [];

/** A flat chamfer, seen along its longest border: from there it is the slanted line that a view shows. */
function flatSize(face: Face, faces: readonly Face[], edges: readonly Edge[]): Size | null {
  const straight = edges.filter((e) => e.curve === "line" && e.points.length > 1), ends = (e: Edge): [Vec, Vec] => [e.points[0]!, e.points.at(-1)!];
  const ways = straight.filter((e) => besideOf(e.name).includes(face.name)).map((e) => minus(ends(e)[1], ends(e)[0])).sort((a, b) => lengthOf(b) - lengthOf(a));
  const [longest] = ways;
  if (!longest || lengthOf(longest) < NEAR) return null;
  const towards = unit(longest), right = unit(face.plane!.normal), basis: ViewBasis = { right, up: cross(towards, right), towards };
  const at = (p: Vec) => ((on) => ({ x: on.u, y: on.v }))(toView(basis, p));
  const lines = straight.map((e): ViewLine => ({ curve: { kind: "line", start: at(ends(e)[0]), end: at(ends(e)[1]) }, class: "sharp", visible: true, entry: 0, name: e.name }));
  const size = measureChamfer(lines, 0, face.name, faces, basis);
  return typeof size === "string" ? null : size;
}

/** The middle, the radius and the axis of a whole circle; null for an arc. */
function circleOf({ curve, points }: Edge): { readonly centre: Vec; readonly radius: number; readonly axis: Vec } | null {
  const n = points.length - 1;
  if (curve !== "circle" || n < 3 || lengthOf(minus(points[0]!, points[n]!)) > NEAR) return null;
  const [a, b, c] = [points[0]!, points[Math.floor(n / 3)]!, points[Math.floor((2 * n) / 3)]!], ab = minus(b, a), ac = minus(c, a), normal = cross(ab, ac), square = dot(normal, normal);
  if (square < 1e-18) return null;
  const p = cross(normal, ab), q = cross(ac, normal), [i, k] = [dot(ac, ac) / (2 * square), dot(ab, ab) / (2 * square)];
  const out = { x: p.x * i + q.x * k, y: p.y * i + q.y * k, z: p.z * i + q.z * k };
  return { centre: { x: a.x + out.x, y: a.y + out.y, z: a.z + out.z }, radius: lengthOf(out), axis: unit(normal) };
}

/** A chamfer all the way around a hole or a bolt: between a round wall and a flat face square to it. The length goes along the axis, as in a view. */
function roundSize(face: Face, faces: readonly Face[], edges: readonly Edge[]): Size | null {
  const rims = edges.flatMap((e) => {
    const beside = besideOf(e.name);
    return beside.includes(face.name) ? [{ circle: circleOf(e), beside: faces.find((f) => f !== face && beside.includes(f.name)) }] : [];
  });
  const wall = rims.find((r) => r.beside?.surface === "cylinder"), end = rims.find((r) => r.beside?.surface === "plane"), plane = end?.beside?.plane;
  if (rims.length !== 2 || !wall?.circle || !end?.circle || !plane) return null;
  const { axis } = wall.circle, between = minus(end.circle.centre, wall.circle.centre), length = Math.abs(dot(between, axis));
  if (lengthOf(cross(plane.normal, axis)) > STRAIGHT || lengthOf(cross(between, axis)) > NEAR || length < NEAR) return null;
  return { length, angle: (180 / Math.PI) * Math.atan(Math.abs(end.circle.radius - wall.circle.radius) / length) };
}

function count(body: CountedBody, name: string): readonly string[] {
  const own = body.faces.find((f) => f.name === name) ?? body.faces.find((f) => f.refName === name);
  const step = own && /^[^:|]+:chamfer:/.exec(own.name)?.[0];
  if (!own || !step) return [];
  const all = body.faces.filter((f) => f.name.startsWith(step));
  // A piece of a chamfer that was cut up is no chamfer of its own, and neither is one of two that lie in one plane.
  if (all.length < 2 || all.some((f) => /#\d+$/.test(f.name))) return [];
  const flat = all.flatMap((f) => (f.plane ? [f.plane] : []));
  if (flat.some((p, i) => flat.some((q, k) => k > i && dot(p.normal, q.normal) > 1 - STRAIGHT && Math.abs(dot(minus(q.point, p.point), p.normal)) < NEAR))) return [];
  const edges = edgesOf(body), sizes = all.map((f) => (f.surface === "plane" && f.plane ? flatSize(f, body.faces, edges) : f.surface === "cone" ? roundSize(f, body.faces, edges) : null));
  const size = sizes[all.indexOf(own)];
  if (!size || sizes.includes(null)) return [];
  return all.filter((f, i) => f !== own && Math.abs(sizes[i]!.length - size.length) <= NEAR && Math.abs(sizes[i]!.angle - size.angle) <= SAME).map((f) => f.refName ?? f.name);
}

const known = new WeakMap<CountedBody, Map<string, readonly string[]>>();

/** The other chamfers of the same step that have the same length and angle as this one, by the names of their faces. Empty where that is not certain for every chamfer of the step. */
export function alikeChamfers(body: CountedBody, face: string): readonly string[] {
  const of = known.get(body) ?? new Map<string, readonly string[]>();
  known.set(body, of);
  const found = of.get(face) ?? count(body, face);
  of.set(face, found);
  return found;
}
