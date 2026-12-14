// Picking a chain of curves in the 3D view, in order: the path of a sweep, later the rails of a loft and the path of a pipe. A chain is a list
// of references to sketch curves, body edges and, where the step offers them, 3D curves (the protocol's GeomRef, `sketchCurve`, `bodyEdge` and
// `curve3d`, a 3D curve taken whole); the order of the clicks is the order of
// the chain, and the engine (resolveChain) decides whether the curves join into one wire. Only what the app can tell is decided here:
//
//   - what a thing of the view is as a link of a chain (a curve of a sketch, an edge of a body; a text is none),
//   - a closed curve (a circle, an ellipse, an edge that ends where it starts) is a chain of its own: it cannot join others, and nothing joins it,
//   - a click on a link that is chosen takes it out again, anything else is added at the end.
//
// Everything finer (gaps, branches, a spline that closes on itself, a body edge that does not touch the next link) is the engine's answer at
// the rebuild (reference_unsuitable naming the links). A pick is turned into the reference the step stores AT ONCE, while the view still shows
// the model it was made in: the number of an edge in the view names another edge after the next rebuild, its persistent name does not.
//
// Pure functions, run in Node; the command owns the view (which entities are offered, what a click does with the answer).
import { curveElements } from "../../document/sketch-elements.ts";
import type { Feature, GeomRef } from "../../document/types.ts";
import type { BodyView } from "../../model/editors.ts";
import { projectedCurveOfNumber, projectedNumberOfId } from "../../model/projected-curves.ts";
import type { ProjectedGeometry, StepStatus } from "../../engine/generated/protocol.ts";
import type { GeomWords } from "../../ui/feature-dialog/geom-pick.ts";
import { geomRefText } from "../../ui/feature-dialog/geom-pick.ts";
import type { EntityRef } from "../../viewport/types.ts";

/** A link of a chain: a curve of a sketch, an edge of a body or a whole 3D curve. */
export type ChainRef = Extract<GeomRef, { kind: "sketchCurve" | "bodyEdge" | "curve3d" }>;

/** The kinds of thing the view has to offer while a chain is chosen (the pick kinds of the viewport). */
export const CHAIN_PICK_KINDS = ["sketch", "edge"] as const satisfies readonly EntityRef["kind"][];

/** What the picks read: the bodies of the shown model and the steps of the document. */
export interface ChainWorld {
  bodies: readonly BodyView[];
  timeline: readonly Feature[];
  /**
   * The projected geometry of a finished sketch as the engine reported it, for a step that may name a projected curve (a rib, a web: the engine reads
   * its curves from the solved sketch). Absent: a curve a sketch projects is no link (the sketch's own curves only), so every other chain keeps to them.
   */
  projected?: (sketchId: string) => ProjectedGeometry | undefined;
  /**
   * The 3D curves the step takes as links, by the id of their step: whether the curve is closed, as the engine built it; undefined for a step that
   * is no 3D curve or did not build. Absent: a 3D curve is no link (the sweep, the pipe and the loft offer them; other chains keep to curves and edges).
   */
  curves?: (stepId: string) => { closed: boolean } | undefined;
}

/** The 3D curves of the shown model for ChainWorld.curves: the ones the engine built (ok or with a warning), with whether each is closed. */
export function curve3dLookup(steps: readonly StepStatus[]): (stepId: string) => { closed: boolean } | undefined {
  const built = new Map<string, { closed: boolean }>();
  for (const s of steps) if (s.curve && (s.state === "ok" || s.state === "warning")) built.set(s.featureId, { closed: s.curve.closed });
  return (stepId) => built.get(stepId);
}

/** Why a click does not change the chain: no link (a face, a text, a thing the model does not have), or a closed curve that cannot be combined. */
export type ChainRefusal =
  /** The thing is no curve of a sketch and no edge of a body, or the model does not know it (any more). */
  | "notUsable"
  /** A closed curve is chosen already: nothing can be added to it. */
  | "afterClosed"
  /** The curve is closed and the chain has links already: a closed curve is a chain on its own. */
  | "closedWithOthers";

export type ChainElement = { geom: ChainRef; closed: boolean } | { refusal: "notUsable" };

export type ChainClick = { chain: ChainRef[]; change: "added" | "removed" } | { refusal: ChainRefusal };

/** The view numbers the curves of a sketch by the digits of their ids ("l6" is 6), unique within the sketch. */
const numberOf = (id: string): number => {
  const n = Number(id.slice(1));
  return Number.isInteger(n) ? n : -1;
};

/** The polyline of an edge in the view starts where it ends (within a small part of its length): a circle, or any other closed edge. */
export function polylineIsClosed(points: ArrayLike<number>, start: number, count: number): boolean {
  if (count < 3) return false;
  const a = [points[start * 3]!, points[start * 3 + 1]!, points[start * 3 + 2]!];
  const b = [points[(start + count - 1) * 3]!, points[(start + count - 1) * 3 + 1]!, points[(start + count - 1) * 3 + 2]!];
  let reach = 0;
  for (let i = 1; i < count; i += 1) {
    reach = Math.max(reach, Math.hypot(points[(start + i) * 3]! - a[0]!, points[(start + i) * 3 + 1]! - a[1]!, points[(start + i) * 3 + 2]! - a[2]!));
  }
  return reach > 0 && Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!) <= Math.max(1e-4, reach * 1e-4);
}

function sketchStepOf(timeline: readonly Feature[], id: string) {
  const step = timeline.find((f) => f.id === id);
  return step?.type === "sketch" ? step : undefined;
}

/** The link a thing of the view is, with whether it is a closed curve; "notUsable" for anything else. */
export function chainElementOf(ref: EntityRef, world: ChainWorld): ChainElement {
  if (ref.kind === "sketch") {
    const step = sketchStepOf(world.timeline, ref.sketchId);
    if (!step) return { refusal: "notUsable" };
    const shown = world.projected ? projectedCurveOfNumber(world.projected(step.id), ref.entityId) : undefined;
    if (shown) return { geom: { kind: "sketchCurve", sketch: step.id, curve: shown.id }, closed: shown.closed };
    const curve = curveElements(step.sketch).find((c) => numberOf(c.id) === ref.entityId);
    if (!curve || curve.kind === "text") return { refusal: "notUsable" };
    return { geom: { kind: "sketchCurve", sketch: step.id, curve: curve.id }, closed: curve.kind === "circle" || curve.kind === "ellipse" };
  }
  if (ref.kind === "edge") {
    const body = world.bodies.find((b) => b.id === ref.bodyId && !b.preview);
    const edge = body?.edges[ref.edgeId];
    if (!body || !edge) return { refusal: "notUsable" };
    return {
      geom: { kind: "bodyEdge", edge: { body: body.id, edge: edge.refName ?? edge.name } },
      closed: polylineIsClosed(body.mesh.edgePoints, edge.pointStart, edge.pointCount),
    };
  }
  if (ref.kind === "construction") {
    const curve = world.curves?.(ref.stepId);
    if (curve && world.timeline.some((f) => f.id === ref.stepId && f.type === "curve3d")) return { geom: { kind: "curve3d", step: ref.stepId }, closed: curve.closed };
  }
  return { refusal: "notUsable" };
}

/** Both stand for the same curve or edge. */
export function sameChainRef(a: GeomRef, b: GeomRef): boolean {
  if (a.kind === "sketchCurve" && b.kind === "sketchCurve") return a.sketch === b.sketch && a.curve === b.curve;
  if (a.kind === "bodyEdge" && b.kind === "bodyEdge") return a.edge.body === b.edge.body && a.edge.edge === b.edge.edge;
  if (a.kind === "curve3d" && b.kind === "curve3d") return a.step === b.step;
  return false;
}

/** The reference is a link of a chain (a document may hold others in a field that takes any curve; the chain keeps only these). */
export const isChainRef = (g: GeomRef): g is ChainRef => g.kind === "sketchCurve" || g.kind === "bodyEdge" || g.kind === "curve3d";

/** A stored link is a closed curve, as far as the shown model tells; a link the model does not show is taken as open. */
export function chainRefClosed(geom: ChainRef, world: ChainWorld): boolean {
  if (geom.kind === "curve3d") return world.curves?.(geom.step)?.closed ?? false;
  const ref = entityOfChainRef(geom, world.bodies, world.projected);
  if (!ref) return false;
  const element = chainElementOf(ref, world);
  return "geom" in element && element.closed;
}

/**
 * What a click on a thing of the view does to the chain: a link that is chosen leaves it (always, also a closed one), any other link is added
 * at the end. A closed curve is a chain of its own, so it is only added to an empty chain and nothing is added after it.
 */
export function chainClick(ref: EntityRef, world: ChainWorld, chain: readonly ChainRef[]): ChainClick {
  const element = chainElementOf(ref, world);
  if ("refusal" in element) return element;
  const at = chain.findIndex((c) => sameChainRef(c, element.geom));
  if (at >= 0) return { chain: chain.filter((_, i) => i !== at), change: "removed" };
  if (chain.some((c) => chainRefClosed(c, world))) return { refusal: "afterClosed" };
  if (element.closed && chain.length > 0) return { refusal: "closedWithOthers" };
  return { chain: [...chain, element.geom], change: "added" };
}

/** The chain without the link at this place; out of range changes nothing. */
export function chainRemoveAt(chain: readonly ChainRef[], index: number): ChainRef[] {
  return chain.filter((_, i) => i !== index);
}

/** The chain with the link at `from` moved to the place `to` (both in range, else nothing changes). */
export function chainMove(chain: readonly ChainRef[], from: number, to: number): ChainRef[] {
  if (from === to || from < 0 || to < 0 || from >= chain.length || to >= chain.length) return [...chain];
  const next = [...chain];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

/** The chain as the links a stored field holds: only curves and edges, in order (a seed from a selection or a step with other references). */
export const chainOf = (refs: readonly GeomRef[]): ChainRef[] => refs.filter(isChainRef);

/** The view's entity of a stored link (to mark it as chosen); null when the shown model does not have it. */
export function entityOfChainRef(geom: ChainRef, bodies: readonly BodyView[], projected?: ChainWorld["projected"]): EntityRef | null {
  // A 3D curve is drawn and picked as a construction item of its step.
  if (geom.kind === "curve3d") return { kind: "construction", stepId: geom.step };
  if (geom.kind === "sketchCurve") {
    // A projected curve (the '@' of the engine's fixed geometry) has the number the view gave it in this answer of the engine.
    if (geom.curve.startsWith("@")) {
      const shown = projected ? projectedNumberOfId(projected(geom.sketch), geom.curve) : undefined;
      return shown === undefined ? null : { kind: "sketch", sketchId: geom.sketch, entityId: shown };
    }
    const n = numberOf(geom.curve);
    return n >= 0 ? { kind: "sketch", sketchId: geom.sketch, entityId: n } : null;
  }
  const body = bodies.find((b) => b.id === geom.edge.body && !b.preview);
  const edgeId = body?.edges.findIndex((e) => (e.refName ?? e.name) === geom.edge.edge || e.name === geom.edge.edge) ?? -1;
  return edgeId >= 0 ? { kind: "edge", bodyId: geom.edge.body, edgeId } : null;
}

/** The entities of the view that mark the chain (the ones the shown model has), in the order of the chain. */
export function entitiesOfChain(chain: readonly ChainRef[], bodies: readonly BodyView[]): EntityRef[] {
  return chain.flatMap((c) => {
    const entity = entityOfChainRef(c, bodies);
    return entity ? [entity] : [];
  });
}

/** The texts of the links in the order of the chain, each with its place: "1 · Skizze2 · l1", "2 · Kante · Körper1". */
export function chainTexts(chain: readonly ChainRef[], words: GeomWords): string[] {
  return chain.map((c, i) => `${i + 1} · ${geomRefText(c, words)}`);
}
