// Edges and faces of another part, or of the same part at another place, taken over into a sketch as a copy ("Kopie übernehmen"). A step never works with things
// of another space, so nothing of the source is stored: the curves are worked out once, as they lie now, and become own geometry of the sketch, held by fix
// constraints. Whoever wants a later state takes it over again.
//
// The exact curves are the engine's: the document is built once with three steps at its end that are never stored. The body is copied and moved so that the sketch
// plane becomes the XY plane, a sketch there projects the edge or the face, and the copy of the body is removed again, so the view has nothing new to show.
// Pure functions, tested in Node and (the answer) against the real engine.
import { composePlacements, IDENTITY_PLACEMENT, invertPlacement, type Placement } from "../assembly/placement.ts";
import { componentOfBody } from "../document/components.ts";
import type { Feature, HalfCubeDocument, SketchData, Vec3 } from "../document/types.ts";
import type { PlaneFrame, ProjectedGeometry } from "../engine/generated/protocol.ts";
import { quatFromBasis, quatRotate } from "../viewport/rotation.ts";
import { insertionIndex } from "./doc-edit.ts";

/** An edge or a face by its full name, and where the coordinates of its body lie in those of the part that is sketched on (absent: they are the same). */
export interface ForeignSource {
  body: string;
  kind: "edge" | "face";
  name: string;
  at?: Placement | undefined;
}

const tuple = (v: Vec3): readonly [number, number, number] => [v.x, v.y, v.z];

/** The document with the steps that give the curves of the source in the coordinates (u, v) of the sketch plane, and the id of the one whose answer has them. */
export function withForeignCurves(doc: HalfCubeDocument, source: ForeignSource, frame: PlaneFrame): { doc: HalfCubeDocument; step: string } | null {
  const holder = componentOfBody(doc, source.body);
  if (!holder) return null;
  const plane: Placement = { move: tuple(frame.origin), turn: quatFromBasis(tuple(frame.u), tuple(frame.v), tuple(frame.normal)) };
  const { move, turn } = composePlacements(invertPlacement(plane), source.at ?? IDENTITY_PLACEMENT);
  const columns = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const).map((axis) => quatRotate(turn, axis));
  const matrix = [0, 1, 2].flatMap((row) => [...columns.map((c) => c[row]!), move[row]!]);
  const n = doc.nextId;
  const [moved, sketch, removed] = [`f${n}`, `f${n + 1}`, `f${n + 2}`];
  const body = `b${n + 3}`;
  // A copy names every edge and face <name>@<step>.
  const name = `${source.name}@${moved}`;
  const own = { component: holder.id, visible: true };
  const steps = [
    { id: moved, type: "move", name: moved, component: holder.id, objects: [source.body], transform: { kind: "free", matrix }, copy: true },
    {
      ...own, id: sketch, type: "sketch", name: sketch, plane: { kind: "originPlane", plane: "xy" }, sketch: { points: [], lines: [], circles: [], constraints: [] },
      projections: [{ mode: "project", linked: true, sources: [source.kind === "edge" ? { kind: "bodyEdge", edge: { body, edge: name } } : { kind: "bodyFace", face: { body, face: name } }] }],
    },
    { id: removed, type: "remove", name: removed, component: holder.id, bodies: [body] },
  ] as unknown as Feature[];
  // At the rollback marker: what is copied is what the view shows now.
  const end = insertionIndex(doc);
  return {
    step: sketch,
    doc: {
      ...doc,
      nextId: n + 4,
      timeline: [...doc.timeline.slice(0, end), ...steps, ...doc.timeline.slice(end)],
      components: doc.components.map((c) => (c.id === holder.id ? { ...c, bodies: [...c.bodies, { id: body, name: body, createdBy: moved, visible: false }] } : c)),
    },
  };
}

type Curves = Pick<SketchData, "points" | "lines" | "circles" | "arcs"> | ProjectedGeometry;

/** A text for every line, circle and arc that is the same for two that lie on each other, whichever way round they run. */
function outlines(of: Curves): string[] {
  const points = new Map(of.points.map((p) => [p.id, `${(p.x + 0).toFixed(5)},${(p.y + 0).toFixed(5)}`.replaceAll("-0.00000", "0.00000")]));
  const at = (id: string): string => points.get(id) ?? "?";
  return [
    ...of.lines.map((l) => `line ${[at(l.p1), at(l.p2)].sort().join(" ")}`),
    ...of.circles.map((c) => `circle ${at(c.center)} ${c.radius.toFixed(5)}`),
    ...(of.arcs ?? []).map((a) => `arc ${at(a.center)} ${at(a.start)} ${at(a.end)}`),
  ];
}

/** Whether everything a copy would bring is in the sketch already: a second click on the same edge puts no second curve on the first one. */
export function alreadyThere(sketch: SketchData, curves: ProjectedGeometry): boolean {
  if ([curves.ellipses, curves.ellipseArcs, curves.splines].some((list) => (list?.length ?? 0) > 0)) return false;
  const wanted = outlines(curves);
  const have = new Set(outlines(sketch));
  return wanted.length > 0 && wanted.every((text) => have.has(text));
}
