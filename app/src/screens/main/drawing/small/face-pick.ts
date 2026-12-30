// Which flat face of the model lies under a place of a view: for writing its thickness with one click. A face counts only when it lies in front at that place and
// the view shows it flat.
import { isPlainView } from "../../../../document/drawings.ts";
import type { DrawingBodyRef, DrawingView, Vec3 } from "../../../../document/types.ts";
import { entryOf } from "../../../../drawing/requests.ts";
import type { ShownEntry } from "../../../../drawing/shown.ts";
import { basisOf, toView, type ViewBasis, type ViewPoint } from "../../../../drawing/viewspace.ts";
import type { BodyView } from "../../../../model/editors.ts";

export interface FaceUnder {
  readonly at: DrawingBodyRef;
  readonly face: string;
}

/** A face turned to the viewer within this is shown flat (cosine of about 0.8 degrees). */
const FLAT = 0.9999;

type Turn = NonNullable<ShownEntry["place"]>["turn"];

const rotate = (q: Turn, p: Vec3): Vec3 => {
  const tx = 2 * (q.y * p.z - q.z * p.y), ty = 2 * (q.z * p.x - q.x * p.z), tz = 2 * (q.x * p.y - q.y * p.x);
  return { x: p.x + q.w * tx + (q.y * tz - q.z * ty), y: p.y + q.w * ty + (q.z * tx - q.x * tz), z: p.z + q.w * tz + (q.x * ty - q.y * tx) };
};

/** The places of the bodies this view leaves out: they are not seen there and cover nothing. */
const leftOutOf = (view: DrawingView, shown: readonly ShownEntry[]): ReadonlySet<number | undefined> => new Set(view.omitted.map((o) => entryOf(o.at, shown)));

const refOf = (entry: ShownEntry): DrawingBodyRef => ({ body: entry.body, ...(entry.path.length > 0 ? { path: [...entry.path] } : {}) });

function placed(entry: ShownEntry, p: Vec3): Vec3 {
  if (!entry.place) return p;
  const turned = rotate(entry.place.turn, p);
  return { x: turned.x + entry.place.move.x, y: turned.y + entry.place.move.y, z: turned.z + entry.place.move.z };
}

/** True when the view shows this face of this body flat and with its front to the viewer. */
function facesViewer(basis: ViewBasis, entry: ShownEntry, normal: Vec3): boolean {
  const way = entry.place ? rotate(entry.place.turn, normal) : normal;
  return way.x * basis.towards.x + way.y * basis.towards.y + way.z * basis.towards.z > FLAT;
}

/** The face that is seen at `at` (mm of the model, in the coordinates of the view), or null when nothing flat is seen there. */
export function faceUnder(view: DrawingView, shown: readonly ShownEntry[], bodies: readonly BodyView[], at: ViewPoint): FaceUnder | null {
  if (!isPlainView(view) || view.kind === "pictorial") return null;
  const basis = basisOf(view.kind), omitted = leftOutOf(view, shown);
  let best: { depth: number; entry: ShownEntry; body: BodyView; face: number } | null = null;
  for (const [index, entry] of shown.entries()) {
    const body = bodies.find((b) => b.id === entry.body);
    if (!body || omitted.has(index)) continue;
    const { positions, indices, triangleFace } = body.mesh;
    for (let t = 0; t < triangleFace.length; t++) {
      const corner = (i: number) => {
        const v = indices[3 * t + i]! * 3;
        return toView(basis, placed(entry, { x: positions[v]!, y: positions[v + 1]!, z: positions[v + 2]! }));
      };
      const a = corner(0), b = corner(1), c = corner(2);
      const det = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v);
      // Seen edge-on a triangle covers nothing.
      if (Math.abs(det) < 1e-9) continue;
      const s = ((at.u - a.u) * (c.v - a.v) - (c.u - a.u) * (at.v - a.v)) / det;
      const r = ((b.u - a.u) * (at.v - a.v) - (at.u - a.u) * (b.v - a.v)) / det;
      if (s < 0 || r < 0 || s + r > 1) continue;
      const depth = a.w + s * (b.w - a.w) + r * (c.w - a.w);
      if (!best || depth > best.depth) best = { depth, entry, body, face: triangleFace[t]! };
    }
  }
  if (!best) return null;
  const face = best.body.faces[best.face];
  if (!face?.plane || !facesViewer(basis, best.entry, face.plane.normal)) return null;
  return { at: refOf(best.entry), face: face.refName ?? face.name };
}

/** Places inside a face, the middles of its largest triangles first. The point of its plane may lie beside the face. */
function spotsOn(basis: ViewBasis, entry: ShownEntry, body: BodyView, face: number): ViewPoint[] {
  const { positions, indices, triangleFace } = body.mesh;
  const found: { size: number; spot: ViewPoint }[] = [];
  for (let t = 0; t < triangleFace.length; t++) {
    if (triangleFace[t] !== face) continue;
    const corner = (i: number) => {
      const v = indices[3 * t + i]! * 3;
      return toView(basis, placed(entry, { x: positions[v]!, y: positions[v + 1]!, z: positions[v + 2]! }));
    };
    const a = corner(0), b = corner(1), c = corner(2);
    found.push({ size: Math.abs((b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v)), spot: { u: (a.u + b.u + c.u) / 3, v: (a.v + b.v + c.v) / 3 } });
  }
  return found.sort((a, b) => b.size - a.size).slice(0, 6).map((f) => f.spot);
}

/** Every flat face a view shows with a place of it that is seen: what the keyboard can reach. */
export function facesSeen(view: DrawingView, shown: readonly ShownEntry[], bodies: readonly BodyView[], most = 100): (FaceUnder & { spot: ViewPoint })[] {
  if (!isPlainView(view) || view.kind === "pictorial") return [];
  const basis = basisOf(view.kind), omitted = leftOutOf(view, shown);
  const found: (FaceUnder & { spot: ViewPoint })[] = [];
  for (const [place, entry] of shown.entries()) {
    if (omitted.has(place)) continue;
    const body = bodies.find((b) => b.id === entry.body);
    for (const [index, face] of (body?.faces ?? []).entries()) {
      if (found.length >= most) return found;
      if (!face.plane || !facesViewer(basis, entry, face.plane.normal)) continue;
      // Covered everywhere it was tried by something in front: it is not offered.
      for (const spot of spotsOn(basis, entry, body!, index)) {
        const under = faceUnder(view, shown, bodies, spot);
        if (under && under.face === (face.refName ?? face.name) && under.at.body === entry.body) {
          found.push({ ...under, spot });
          break;
        }
      }
    }
  }
  return found;
}
