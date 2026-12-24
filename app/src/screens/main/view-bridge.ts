// Turns what the model layer delivers (ModelView, finished sketches) into what the 3D view draws (BodyData, SketchData). Pure
// functions, no React, no DOM. The sketch that is open is drawn by the sketch layer, not here.
import { idNumber } from "../../document/id-number.ts";
import type { HalfCubeDocument, SketchFeature } from "../../document/types.ts";
import type { PlaneFrame as EngineFrame, ProjectedGeometry, StepStatus } from "../../engine/generated/protocol.ts";
import { projectedCurves } from "../../model/projected-curves.ts";
import { vertexPositions } from "../../model/body-vertices.ts";
import type { ModelView, BodyView } from "../../model/index.ts";
import { isOriginPlane } from "../../document/sketch-plane.ts";
import { sketchPlaneState } from "../../model/sketch-frames.ts";
import { originPlaneFrame } from "../../viewport/geometry.ts";
import { ellipseParameter, tessellateConic, tessellateEllipse, tessellateEllipseArc, tessellateSpline, tessellateText } from "../../viewport/sketch/curves.ts";
import type { BodyData, PlaneFrame, SketchData, SketchEntity, SketchPoint } from "../../viewport/index.ts";

/** The number of an id ("l6" is 6) is unique among the curves of a sketch and is what the view calls an entity; -1 for an id without one. */
export function entityNumber(id: string): number {
  return idNumber(id) ?? -1;
}

export function bodyData(body: BodyView): BodyData {
  const edges = body.edges;
  const hasEdges = edges.length > 0;
  const vertices = vertexPositions(body.vertices);
  return {
    id: body.id,
    positions: body.mesh.positions,
    normals: body.mesh.normals,
    indices: body.mesh.indices,
    faceIds: body.mesh.triangleFace,
    ...(body.kind === "mesh" ? { mesh: true as const } : {}),
    ...(vertices ? { vertices } : {}),
    ...(hasEdges
      ? {
          edges: {
            positions: body.mesh.edgePoints,
            // Polylines are stored one after the other: edge i uses the points pointStart .. pointStart + pointCount - 1.
            offsets: Uint32Array.from([...edges.map((e) => e.pointStart), edges.reduce((end, e) => Math.max(end, e.pointStart + e.pointCount), 0)]),
            ids: Uint32Array.from(edges.map((_, i) => i)),
          },
        }
      : {}),
  };
}

/**
 * Bodies of the committed model; previews of a running command go through the viewport's preview channel (step U3). `componentOf` names the
 * component a body belongs to, so the filter "Komponente" can select by it. `opacityOf` gives the opacity the document says (a see-through body
 * starts with it, so a view that is made later never shows it opaque for a moment). `hidden` holds the bodies whose eye is off: they are left out.
 */
export function committedBodies(view: ModelView, componentOf?: ReadonlyMap<string, string>, opacityOf?: (bodyId: string) => number | undefined, hidden?: ReadonlySet<string>): BodyData[] {
  return view.bodies
    .filter((b) => !b.preview && !hidden?.has(b.id))
    .map((b) => {
      const data = bodyData(b);
      const component = componentOf?.get(b.id);
      const opacity = opacityOf?.(b.id);
      return { ...data, ...(component === undefined ? {} : { component }), ...(opacity === undefined || opacity >= 1 ? {} : { opacity }) };
    });
}

/** A sketch frame as the engine sends it ({x, y, z} vectors) in the form the view draws planes with. */
export function viewFrameOf(frame: EngineFrame): PlaneFrame {
  const v = (p: { x: number; y: number; z: number }): [number, number, number] => [p.x, p.y, p.z];
  return { origin: v(frame.origin), xAxis: v(frame.u), yAxis: v(frame.v) };
}

/**
 * The finished sketches the view draws: the visible ones except the open sketch, each on its frame. A sketch on a body face is
 * drawn on the frame of the shown model's last rebuild and left out while it has none (its face is lost, or not rebuilt yet).
 * withProjected: the curves the sketch's projections bring in are drawn and can be picked too (while a rib or a web is chosen: such a wall may
 * run along one); otherwise only the sketch's own curves are there.
 */
export function finishedSketchData(features: readonly SketchFeature[], steps: readonly StepStatus[], withProjected = false): SketchData[] {
  const out: SketchData[] = [];
  for (const f of features) {
    const state = sketchPlaneState(f, steps);
    if (state.state === "resolved") out.push(featureSketchData(f, state.frame, withProjected ? steps.find((s) => s.featureId === f.id)?.projected : undefined));
  }
  return out;
}

/**
 * A finished sketch of the document, drawn neutral (body edge colour; construction lines as construction): no solver state
 * is known for it, so it must not claim to be under- or fully constrained. The plane is the origin plane's own frame, or for a
 * sketch on a body face the frame the engine resolved (required there).
 */
export function featureSketchData(feature: SketchFeature, frame?: EngineFrame, projected?: ProjectedGeometry): SketchData {
  const pos = new Map(feature.sketch.points.map((p) => [p.id, [p.x, p.y] as const]));
  const entities: SketchEntity[] = [];
  // Every point of the sketch can be picked by a dialog that asks for a point (line ends, centres of arcs and circles, the others).
  const points: SketchPoint[] = feature.sketch.points.map((p) => ({ id: p.id, at: [p.x, p.y] }));
  for (const l of feature.sketch.lines) {
    const a = pos.get(l.p1);
    const b = pos.get(l.p2);
    if (a && b) entities.push({ id: entityNumber(l.id), kind: l.construction ? "construction" : "bodyEdge", geometry: { type: "line", a, b } });
  }
  for (const c of feature.sketch.circles) {
    const m = pos.get(c.center);
    if (m) entities.push({ id: entityNumber(c.id), kind: c.construction ? "construction" : "bodyEdge", geometry: { type: "circle", center: m, radius: c.radius } });
  }
  // The other curves besides lines and circles. An arc is stored counter-clockwise from its start to its end; the others are drawn as
  // polylines (the reference scale of curves.ts: a finished sketch is background, not the thing being worked on). A text is one polyline
  // entity per outline (the letters and their counters), all under the id of the text, like the viewport takes several outlines of one
  // curve everywhere else.
  for (const a of feature.sketch.arcs ?? []) {
    const c = pos.get(a.center), s = pos.get(a.start), e = pos.get(a.end);
    if (!c || !s || !e) continue;
    const start = Math.atan2(s[1] - c[1], s[0] - c[0]);
    const sweep = (((Math.atan2(e[1] - c[1], e[0] - c[0]) - start) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    entities.push({ id: entityNumber(a.id), kind: a.construction ? "construction" : "bodyEdge", geometry: { type: "arc", center: c, radius: Math.hypot(s[0] - c[0], s[1] - c[1]), start, end: start + sweep } });
  }
  for (const el of feature.sketch.ellipses ?? []) {
    const c = pos.get(el.center), major = pos.get(el.majorEnd), minor = pos.get(el.minorEnd);
    if (!c || !major || !minor) continue;
    const points = tessellateEllipse(c, Math.hypot(major[0] - c[0], major[1] - c[1]), Math.hypot(minor[0] - c[0], minor[1] - c[1]), Math.atan2(major[1] - c[1], major[0] - c[0]));
    entities.push({ id: entityNumber(el.id), kind: el.construction ? "construction" : "bodyEdge", geometry: { type: "polyline", points } });
  }
  // An elliptical arc runs counter-clockwise from its start to its end on the ellipse of its centre and axis ends; the ends are points of the sketch.
  for (const el of feature.sketch.ellipseArcs ?? []) {
    const c = pos.get(el.center), major = pos.get(el.majorEnd), minor = pos.get(el.minorEnd), s = pos.get(el.start), e = pos.get(el.end);
    if (!c || !major || !minor || !s || !e) continue;
    const a = Math.hypot(major[0] - c[0], major[1] - c[1]), b = Math.hypot(minor[0] - c[0], minor[1] - c[1]), angle = Math.atan2(major[1] - c[1], major[0] - c[0]);
    const points = tessellateEllipseArc(c, a, b, angle, ellipseParameter(c, a, b, angle, s), ellipseParameter(c, a, b, angle, e));
    entities.push({ id: entityNumber(el.id), kind: el.construction ? "construction" : "bodyEdge", geometry: { type: "polyline", points } });
  }
  for (const sp of feature.sketch.splines ?? []) {
    const poles = sp.poles.map((id) => pos.get(id));
    if (poles.some((p) => !p)) continue;
    const points = tessellateSpline({ degree: sp.degree, poles: poles as (readonly [number, number])[], knots: sp.knots, mults: sp.mults, periodic: sp.periodic ?? false });
    if (points.length > 1) entities.push({ id: entityNumber(sp.id), kind: sp.construction ? "construction" : "bodyEdge", geometry: { type: "polyline", points } });
  }
  for (const co of feature.sketch.conics ?? []) {
    const s = pos.get(co.start), apex = pos.get(co.apex), e = pos.get(co.end);
    if (!s || !apex || !e) continue;
    entities.push({ id: entityNumber(co.id), kind: co.construction ? "construction" : "bodyEdge", geometry: { type: "polyline", points: tessellateConic(s, apex, e, co.rho.value) } });
  }
  for (const tx of feature.sketch.texts ?? []) {
    const a = pos.get(tx.anchor), d = pos.get(tx.direction);
    if (!a || !d) continue;
    const length = Math.hypot(d[0] - a[0], d[1] - a[1]);
    // The same frame the open sketch draws it in: along the baseline from the anchor to the direction point (a text of no length is laid along u).
    const along: readonly [number, number] = length < 1e-12 ? [1, 0] : [(d[0] - a[0]) / length, (d[1] - a[1]) / length];
    for (const points of tessellateText(a, along, tx.contours.map((c) => c.path))) {
      entities.push({ id: entityNumber(tx.id), kind: tx.construction ? "construction" : "bodyEdge", geometry: { type: "polyline", points } });
    }
  }
  // What the sketch's projections bring in: drawn in the line kind "projected", numbered for the view by model/projected-curves.ts.
  for (const c of projectedCurves(projected)) entities.push({ id: c.number, kind: "projected", geometry: c.geometry });
  let plane: PlaneFrame;
  if (frame) plane = viewFrameOf(frame);
  else if (isOriginPlane(feature.plane)) plane = originPlaneFrame(feature.plane.plane);
  else throw new Error(`The sketch "${feature.id}" lies on a body face or a construction plane; its frame from the model is needed to draw it.`);
  return { id: feature.id, plane, entities, ...(points.length > 0 ? { points } : {}) };
}

/** The name of a body as the browser tree shows it ("" for a body the document does not have). */
export function bodyNameOf(doc: Pick<HalfCubeDocument, "components">, id: string): string {
  for (const c of doc.components) for (const b of c.bodies) if (b.id === id) return b.name;
  return "";
}
