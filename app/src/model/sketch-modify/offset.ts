// The offset: copies of a curve, or of the whole chain of curves that hangs on it, at a distance, on the side the pointer chose (screens/sketch/
// modify/offset.ts; the geometry is model/offset-math.ts).
//   - Lines, arcs and circles: the copies are new curves that share their joints (one point where two copies meet) and, for an arc or a circle, the
//     centre of the source. ONE dimension "offset" holds all of them: refs are the pairs [source, copy, ...] with the clicked curve first (the
//     number is shown at that pair), the value is the typed distance. It always drives, and it is an ordinary two-sided equation of the solver:
//     dragging a copy may move the source as well (no one-way binding that is solved in the order of its direction).
//   - A chain that holds an ellipse, an elliptical arc, a spline or a conic cannot be kept at a distance. It is offset without a link: the lines,
//     arcs and circles exactly, those curves as the approximation the engine works out (the tool fetches it before the click and hands it over in
//     `approx`, one B-spline per curve), and every copy is fixed. Where the chain runs on smoothly, the copies share their joint; at a sharp corner
//     next to an approximated curve they do not meet (an approximation cannot be lengthened or cut back to the other copy without changing it), and
//     the result says so (note offsetOpen, with the two source curves of each open corner), so the open contour is never a surprise.
// Copies are the module's own curves; the sources stay as they are. A refusal says why and changes nothing (offsetTooLarge, offsetApproxFailed,
// modifyText, modifyPatternCopy).
import { boolean, object, optional, quantity, string, vec2 } from "../../commands/params.ts";
import type { ProjectedGeometry, Quantity, Vec2 } from "../../document/types.ts";
import type { OffsetSpline } from "../../engine/generated/protocol.ts";
import { findChain, offsetGauge, planOffset, sideTowards, type CopyPlan, type OffsetGeometry, type Pt } from "../offset-math.ts";
import { defineModifyCommand, type ModifyDraft, type ModifyModule, type ModifyResult } from "../sketch-modify.ts";
import { Invalid } from "../sketch-shape.ts";

export interface OffsetInput {
  /** The clicked curve: a line, circle, arc, ellipse, elliptical arc, spline or conic of the sketch, or a projected line, circle or arc. */
  curve: string;
  /** The whole chain of curves that hang on it (default), or only this curve. */
  chain?: boolean;
  /** The distance, greater than 0 (a formula is kept on the dimension). */
  distance: Quantity;
  /** A point on the side of the curve the copy goes to (sketch coordinates): the side of the point is the side of the copy. Default: left of the curve's direction. */
  toward?: Vec2;
  /** The fixed edges of the face the sketch lies on (SketchView.projected). Left out, the draft's own are used (ModifyDraft.projected), so a command can offset a projected edge. */
  projected?: ProjectedGeometry;
  /** The approximation of the offset of each curve that is not a line, arc or circle, by curve id (sketch.curveOps, offsetApprox), for the signed distance the plan names. */
  approx?: Readonly<Record<string, OffsetSpline>>;
}

declare module "../sketch-modify.ts" {
  interface ModifyInputs {
    offset: OffsetInput;
  }
}

/** How close (mm) an end of an approximating spline must lie to an end of another copy to share its point: the approximation's own tolerance, twice. */
const APPROX_JOIN_MM = 2e-3;

/** A point of the copy near the middle of it, for placing the number: the middle of a line, the middle of an arc, a point of a circle. */
function middleOf(c: CopyPlan): Pt {
  if (c.kind === "line") return [(c.a.at[0] + c.b.at[0]) / 2, (c.a.at[1] + c.b.at[1]) / 2];
  if (c.kind === "circle") return [c.centreAt[0] + c.radius, c.centreAt[1]];
  const a0 = Math.atan2(c.start.at[1] - c.centreAt[1], c.start.at[0] - c.centreAt[0]);
  const a1 = Math.atan2(c.end.at[1] - c.centreAt[1], c.end.at[0] - c.centreAt[0]);
  const sweep = (((a1 - a0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const m = a0 + sweep / 2;
  return [c.centreAt[0] + c.radius * Math.cos(m), c.centreAt[1] + c.radius * Math.sin(m)];
}

function apply(draft: ModifyDraft, input: OffsetInput): void | ModifyResult {
  const q = input.distance;
  if (q.unit !== "mm" || !Number.isFinite(q.value) || !(q.value > 0)) {
    throw new Invalid("An offset needs a distance greater than 0 mm.", "dimensionNotPositive");
  }
  // The tool hands the fixed edges over; a command or a script does not, so the draft's own are read (the same edges of the same face).
  const geo: OffsetGeometry = { ...draft.sketch, projected: input.projected ?? draft.projected ?? undefined };
  const chain = findChain(geo, input.curve, input.chain ?? true);
  const side = input.toward ? sideTowards(geo, chain, [input.toward.x, input.toward.y]) : 1;
  const plan = planOffset(geo, chain, q.value, side);
  for (const need of plan.approx) {
    if (!input.approx?.[need.curve]) {
      throw new Invalid(`The offset of "${need.curve}" needs its approximation from the engine (sketch.curveOps, offsetApprox) and none was given.`, "offsetApproxFailed");
    }
  }

  // One point for every joint the copies share; the points of the copies of other curves an approximating spline may join are kept to look at.
  const points = new Map<string, string>();
  const made: { id: string; at: Pt }[] = [];
  const pointOf = (r: { key: string; at: Pt }): string => {
    let id = points.get(r.key);
    if (id === undefined) {
      id = draft.newPoint(r.at[0], r.at[1]);
      points.set(r.key, id);
      made.push({ id, at: r.at });
    }
    return id;
  };
  const centreOf = (c: { centre: { id: string } | { at: Pt } }): string => ("id" in c.centre ? c.centre.id : draft.newPoint(c.centre.at[0], c.centre.at[1]));

  const pairs: string[] = [];
  const copyIds: string[] = [];
  // The point ids at the two ends of every copy, by the index of its link, in the order the chain is walked (entry, exit).
  const linkEnds = new Map<number, { entry: string; exit: string }>();
  const linkOf = (id: string): number => chain.links.findIndex((l) => l.id === id);
  const walked = (i: number, first: string, last: string): void => {
    linkEnds.set(i, chain.links[i]!.reversed ? { entry: last, exit: first } : { entry: first, exit: last });
  };
  for (const c of plan.copies) {
    const opts = { construction: c.construction };
    let id: string;
    if (c.kind === "line") {
      const [a, b] = [pointOf(c.a), pointOf(c.b)];
      id = draft.line(a, b, opts);
      walked(linkOf(c.source), a, b);
    } else if (c.kind === "arc") {
      const [s, e] = [pointOf(c.start), pointOf(c.end)];
      id = draft.arc(centreOf(c), s, e, opts);
      walked(linkOf(c.source), s, e);
    } else id = draft.circle(centreOf(c), c.radius, opts);
    pairs.push(c.source, id);
    copyIds.push(id);
  }

  if (plan.linked) {
    // The number sits halfway between the clicked curve and its copy; the document keeps it relative to them.
    const first = plan.copies[0]!;
    const start = chain.links[chain.start]!;
    const copyAt = middleOf(first);
    const gauge = offsetGauge(geo, start, copyAt, side * q.value);
    const label = gauge ? { x: (gauge.from[0] + gauge.to[0]) / 2, y: (gauge.from[1] + gauge.to[1]) / 2 } : { x: copyAt[0], y: copyAt[1] };
    draft.dimension("offset", pairs, q, label);
    return;
  }

  // Not linked: every copy stays where it is.
  const ends = [...made];
  for (const need of plan.approx) {
    const fit = input.approx![need.curve]!;
    if (fit.periodic) {
      // A closed copy has no ends to join: its poles lie beside the curve.
      copyIds.push(draft.spline({ degree: fit.degree, poles: fit.poles.map((p) => draft.newPoint(p.x, p.y)), knots: [...fit.knots], mults: [...fit.mults], periodic: true }, { construction: need.construction }));
      continue;
    }
    const nearEnd = (p: Vec2): string | undefined => ends.find((e) => Math.hypot(e.at[0] - p.x, e.at[1] - p.y) <= APPROX_JOIN_MM)?.id;
    const last = fit.poles.length - 1;
    const ids = fit.poles.map((p, i) => (i === 0 || i === last ? (nearEnd(p) ?? draft.newPoint(p.x, p.y)) : draft.newPoint(p.x, p.y)));
    // A closed curve starts and ends in one place: its two end poles stay two points (a pole listed twice is no pole).
    if (ids.length > 1 && ids[0] === ids[last]) ids[last] = draft.newPoint(fit.poles[last]!.x, fit.poles[last]!.y);
    const id = draft.spline({ degree: fit.degree, poles: ids, knots: [...fit.knots], mults: [...fit.mults] }, { construction: need.construction });
    copyIds.push(id);
    walked(linkOf(need.curve), ids[0]!, ids[last]!);
    // Its own ends may be joined by the next approximation.
    ends.push({ id: ids[0]!, at: [fit.poles[0]!.x, fit.poles[0]!.y] }, { id: ids[last]!, at: [fit.poles[last]!.x, fit.poles[last]!.y] });
  }
  for (const id of copyIds) draft.constraint("fix", [id]);

  // The corners of the chain where the copies of two neighbours do not share their point: the contour of the copies is open there.
  const n = chain.links.length;
  const open: string[] = [];
  for (let k = 0; n > 1 && k < (chain.closed ? n : n - 1); k += 1) {
    const a = linkEnds.get(k);
    const b = linkEnds.get((k + 1) % n);
    if (a && b && a.exit !== b.entry) open.push(chain.links[k]!.id, chain.links[(k + 1) % n]!.id);
  }
  return open.length > 0 ? { notes: [{ kind: "offsetOpen", curves: open }] } : undefined;
}

const offset: ModifyModule<"offset"> = {
  id: "offset",
  step: "offset",
  apply,
  command: defineModifyCommand({
    params: object({
      curve: string({ minLength: 1, description: "Id of the curve to offset (a line, circle, arc, ellipse, elliptical arc, spline or conic; on a face sketch also a projected line, circle or arc, by its id \"@edge:...\")." }),
      distance: quantity("length", { sign: "positive", description: "The distance of the copy, greater than 0 (a formula is kept on the offset dimension)." }),
      toward: optional(vec2({ description: "A point on the side of the curve the copy goes to. Default: the left of the direction of the curve (the inside of a circle or arc)." })),
      chain: optional(boolean({ description: "Offset the whole chain of curves that hang on the curve (default true), or only this curve." })),
    }),
    // A chain with an ellipse, spline or conic needs the approximation of the engine, which only the tool asks for: a command refuses such a chain.
    input: (p) => ({ curve: p.curve, distance: p.distance, ...(p.toward ? { toward: p.toward } : {}), ...(p.chain !== undefined ? { chain: p.chain } : {}) }),
  }),
};

export default offset;
