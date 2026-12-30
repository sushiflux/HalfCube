// The commands for what a dimension says beyond its number, a tolerance or a fit, and for dimensions that are set several at once or on a chamfer. The user gives every
// tolerance; it changes the text of its own dimension and moves nothing. A copy goes to the one dimension that is named.
import type { Drawing, DrawingDimension, DrawingSheet, DrawingTolerance } from "../document/types.ts";
import { chamferFaceAt } from "../drawing/chamfer.ts";
import { Taken, leaderPlace } from "../drawing/clear.ts";
import type { FlatPoint } from "../drawing/curves.ts";
import { touchPoint, type Segment } from "../drawing/dimension.ts";
import { frameOf as viewFrameOf } from "../drawing/frames.ts";
import { TEXT_HEIGHT, frameOf } from "../drawing/paper.ts";
import { entryOf } from "../drawing/requests.ts";
import { frameFor, readOnSheet } from "../drawing/scene.ts";
import { isCutOpen } from "../drawing/seen-anchors.ts";
import type { DrawingService } from "../drawing/service.ts";
import { roundNoise } from "../drawing/text.ts";
import { isChainRefusal, makeChain } from "../drawing/by-hand/chain.ts";
import { parseClass } from "../drawing/iso286.ts";
import { editDrawing, findDimension, findView, isRefusal, ownDimension, replaceDimension, sheetOfDimension, sheetOfView, withSheet, type DrawingRefusal } from "../model/drawing-edit.ts";
import {
  DIRECTIONS,
  anchorParam,
  answer,
  armField,
  armParam,
  bodyRef,
  check,
  dimensionId,
  done,
  drawingOf,
  id,
  isBent,
  measuredIn,
  measuredRefs,
  missingField,
  needsDimensionView,
  partsOfView,
  picturedView,
  placeParam,
  point,
  refOf,
  refuse,
  serviceOf,
  toAnchor,
  toPlace,
  unavailable,
  unchanged,
  valueOf,
  viewId,
  withAlike,
  withField,
  withPaths,
  type Parsed,
} from "./builtin-drawing-common.ts";
import { needsNoOpenSketch } from "./common.ts";
import { array, boolean, nullable, number, object, oneOf, optional, string } from "./params.ts";
import { fail, type CommandContext, type CommandRegistry } from "./registry.ts";

/** More references than this in one row of dimensions are a mistake: nobody can read them on one sheet. */
const MOST_CHAIN_REFS = 100;

const deviation = number({ min: -1000, max: 1000, description: "mm, for an angle degrees." });
const toleranceParam = object(
  {
    kind: oneOf(["even", "deviations", "limits", "fit"] as const, { description: "even: \u00b1 value. deviations and limits: upper and lower, behind the number or as the largest and smallest size. fit: a class of ISO 286." }),
    value: optional(number({ min: 1e-6, max: 1000, description: "even: to both sides, in mm, for an angle in degrees." })),
    upper: optional(deviation),
    lower: optional(deviation),
    code: optional(string({ minLength: 2, maxLength: 4, description: "fit: capitals for a hole (H7), small letters for a shaft (g6)." })),
    show: optional(oneOf(["code", "deviations", "both"] as const, { description: "fit: what stands behind the number. Default: code." })),
    partner: optional(string({ minLength: 2, maxLength: 4, description: "fit: the class of the other part, only to say how the two fit." })),
  },
  { description: "How far the size may be off." },
);

function toTolerance(p: Parsed<typeof toleranceParam>): DrawingTolerance {
  if (p.kind === "even") return p.value === undefined ? missingField("tolerance", "value") : { kind: "even", value: p.value };
  if (p.kind !== "fit") {
    if (p.upper === undefined) return missingField("tolerance", "upper");
    if (p.lower === undefined) return missingField("tolerance", "lower");
    // Written so that a minus zero never comes into the file.
    return p.upper < p.lower ? refuse("toleranceOrder") : { kind: p.kind, upper: p.upper + 0, lower: p.lower + 0 };
  }
  const code = p.code?.trim(), partner = p.partner?.trim();
  if (!code) return missingField("tolerance", "code");
  const own = parseClass(code), other = partner ? parseClass(partner) : null;
  if (!own || (partner && !other)) return refuse("fitForm");
  if (other && other.hole === own.hole) return refuse("fitPartner");
  return { kind: "fit", code, show: p.show ?? "code", ...(partner ? { partner } : {}) };
}

const takesFit = (kind: DrawingDimension["kind"]): boolean => kind === "distance" || kind === "thickness" || kind === "diameter";

/** The dimension with this tolerance. What it cannot have beside one goes: a frame and brackets say that the size has none. */
function withTolerance(d: DrawingDimension, tolerance: DrawingTolerance | undefined): DrawingDimension {
  if (!tolerance) return withField(d, "tolerance", undefined);
  if (tolerance.kind === "fit" && !takesFit(d.kind)) return refuse("fitKind");
  return { ...withField(withField(d, "exact", undefined), "bracket", undefined), tolerance };
}

/** Changes the one dimension that is named, and its text alone. */
function changeTolerance(ctx: CommandContext, drawingId: string, dimension: string, change: (d: DrawingDimension) => DrawingTolerance | undefined | DrawingRefusal) {
  const sheet = check(sheetOfDimension(drawingOf(ctx, drawingId), dimension));
  needsDimensionView(sheet, check(findDimension(sheet, dimension)).view);
  return done(
    editDrawing(ctx.store, drawingId, (d) => {
      const on = sheetOfDimension(d, dimension);
      if (isRefusal(on)) return on;
      const found = findDimension(on, dimension);
      if (isRefusal(found)) return found;
      const tolerance = change(found);
      if (tolerance && isRefusal(tolerance)) return tolerance;
      const next = withTolerance(found, tolerance);
      return JSON.stringify(next) === JSON.stringify(found) ? d : withSheet(d, replaceDimension(on, ownDimension(next)));
    }),
  );
}

/** Where the text of a new chamfer stands clear of what is on the sheet already. */
async function freeChamferPlace(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, made: DrawingDimension): Promise<{ x: number; y: number }> {
  const draft = { ...made, id: "draft" };
  // Held against the sheet as it is: letters and arrows that look for a place themselves would step aside for the draft.
  let now: Awaited<ReturnType<DrawingService["sheetAhead"]>>, ahead: typeof now;
  try {
    now = await service.sheetAhead(drawing, sheet);
    ahead = await service.sheetAhead(drawing, { ...sheet, dimensions: [...sheet.dimensions, draft] });
  } catch (error) {
    return unavailable(error);
  }
  const { input, pages } = ahead, scene = pages[0]!, frame = viewFrameOf(input, scene, made.view), text = scene.dimensions.get("draft")?.text;
  const { ends, geometry } = frame ? readOnSheet(input, draft, frameFor(frame, draft, input.answers)) : {};
  if (!frame || !ends || text === undefined) return { x: 10, y: -10 };
  const paper = frameFor(frame, draft, input.answers).papers.model, { marks } = now.pages[0]!, taken = new Taken(input.measure, marks);
  const arrows = marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "facing" ? m.curves.flatMap((c): Segment[] => (c.kind === "line" ? [[c.start, c.end]] : [])) : []));
  const [a, b] = ends.map((e) => paper.at(e.u, e.v)) as [FlatPoint, FlatPoint];
  const to = leaderPlace(taken, [a, b], { x: paper.x + paper.width / 2, y: paper.y + paper.height / 2 }, input.measure(text, TEXT_HEIGHT, false), frameOf(sheet.paper, sheet.landscape, sheet.size), arrows, (way) => {
    if (geometry?.kind !== "spot") return true;
    const touched = touchPoint(paper, geometry, way), own = paper.at(geometry.u, geometry.v);
    return touched.x === own.x && touched.y === own.y;
  });
  return { x: roundNoise(to.x), y: roundNoise(to.y) };
}

export function defineDrawingDimensionCommands(registry: CommandRegistry): void {
  registry.define({
    id: "drawing.dimension.setTolerance",
    title: "commands.drawing.dimension.setTolerance",
    available: needsNoOpenSketch,
    params: object({ id, dimension: dimensionId, tolerance: nullable(toleranceParam, { description: "null: none of its own. It takes the place of a frame and of brackets." }) }),
    run: (ctx, p) => {
      const tolerance = p.tolerance ? toTolerance(p.tolerance) : undefined;
      return changeTolerance(ctx, p.id, p.dimension, () => tolerance);
    },
  });

  registry.define({
    id: "drawing.dimension.copyTolerance",
    title: "commands.drawing.dimension.copyTolerance",
    available: needsNoOpenSketch,
    params: object({ id, from: string({ minLength: 1, description: "The dimension whose tolerance is copied." }), to: string({ minLength: 1, description: "The one dimension that gets it." }) }),
    run: (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const from = check(findDimension(check(sheetOfDimension(drawing, p.from)), p.from));
      const { tolerance } = from;
      if (!tolerance) return refuse("noTolerance");
      return changeTolerance(ctx, p.id, p.to, (to) => ((from.kind === "angle") !== (to.kind === "angle") && tolerance.kind !== "fit" ? refuse("toleranceUnits") : tolerance));
    },
  });

  for (const kind of ["chain", "baseline"] as const) {
    const name = kind === "chain" ? ("drawing.dimension.addChain" as const) : ("drawing.dimension.addBaseline" as const);
    registry.define({
      id: name,
      title: `commands.${name}`,
      available: needsNoOpenSketch,
      params: object({
        id,
        view: viewId,
        refs: array(anchorParam, { minItems: 2, maxItems: MOST_CHAIN_REFS, description: kind === "chain" ? "The places; a dimension goes from each to the next one along the view." : "The places; every dimension starts at the first one." }),
        axis: oneOf(DIRECTIONS, { description: "The direction of the view that is measured." }),
        place: placeParam,
        arm: armParam,
      }),
      run: async (ctx, p) => {
        const drawing = drawingOf(ctx, p.id);
        const sheet = check(sheetOfView(drawing, p.view));
        needsDimensionView(sheet, p.view);
        const place = toPlace(p.place, "place");
        if (place.kind !== "row" && place.kind !== "line") return refuse("chainPlace");
        const before = ctx.store.getSnapshot(), service = serviceOf(ctx);
        const anchors = p.refs.map((ref, i) => withPaths(toAnchor(ref, `refs.${i}`), before, drawing, sheet));
        const refs = await measuredRefs(service, drawing, sheet, anchors);
        const tried = (await partsOfView(service, drawing, sheet, p.view, p.arm)).map(({ arm, looks }) => ({ arm, chain: makeChain({ kind, view: p.view, basis: looks, axis: p.axis, place, refs }) }));
        const chains = tried.flatMap(({ arm, chain }) => (isChainRefusal(chain) ? [] : [{ ...chain, dimensions: chain.dimensions.map((d): DrawingDimension => ({ id: "", ...d, ...armField(arm) })) }]));
        let made = chains[0] ?? tried[0]!.chain;
        if (chains.length && (isBent(check(findView(sheet, p.view))) || isCutOpen(sheet, p.view))) {
          const { draft, readings } = await measuredIn(service, drawing, sheet, chains, (c) => c.dimensions);
          readings.forEach(valueOf);
          made = draft;
        }
        if (isChainRefusal(made)) {
          if (made.reason === "view") return answer({ reason: "no_dimensions_here", view: p.view });
          if (made.reason === "notMeasurable") return fail("refused", "One of the references has no position in this direction.", { reason: "drawing", drawing: "noSize", at: made.at });
          return refuse(made.reason === "tooFew" ? "chainTooFew" : "chainPlace");
        }
        unchanged(ctx.store, before);
        const dimensions = made.dimensions.map((d): DrawingDimension => ({ ...d, id: ctx.store.newId("z") }));
        return { ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, { ...sheet, dimensions: [...sheet.dimensions, ...dimensions] }))), dimensions, skipped: [...made.skipped] };
      },
    });
  }

  registry.define({
    id: "drawing.dimension.addChamfer",
    title: "commands.drawing.dimension.addChamfer",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      at: bodyRef,
      face: optional(string({ minLength: 1, description: "The face of the chamfer (BodyFace.name)." })),
      edge: optional(string({ minLength: 1, description: "Instead of face: the clicked line of the view (BodyEdge.name) that shows it from the side." })),
      to: optional(point),
      arm: armParam,
      alike: optional(boolean({ description: "false: the text is about this chamfer only. Default: the others of the same step with the same length and angle are counted (4x)." })),
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      needsDimensionView(sheet, p.view);
      const service = serviceOf(ctx), before = ctx.store.getSnapshot(), view = check(findView(sheet, p.view));
      let { face } = p;
      if (face === undefined) {
        if (p.edge === undefined) return missingField("params", "face");
        const { frame, input } = await picturedView(service, drawing, sheet, view);
        const entry = entryOf(refOf(p.at), input.answers.bodies), line = frame.whole?.lines.find((l) => l.entry === entry && l.name === p.edge);
        const faces = entry === undefined ? undefined : service.facesOf(input.answers.bodies[entry]!);
        face = line && faces && chamferFaceAt(line, faces, frame.basis);
        if (face === undefined) return refuse("chamferNotInView");
      }
      const single: DrawingDimension = { id: "", view: p.view, kind: "chamfer", a: withPaths({ kind: "face", at: refOf(p.at), face }, before, drawing, sheet), place: { kind: "leader", to: p.to ?? { x: 10, y: -10 } }, was: 0, wasAngle: 0 };
      const all = p.alike === false ? single : withAlike(service, single);
      const drafts = (await partsOfView(service, drawing, sheet, p.view, p.arm)).map(({ arm }): DrawingDimension => ({ ...all, ...armField(arm) }));
      const { draft: made, readings: [reading] } = await measuredIn(service, drawing, sheet, drafts, (d) => [d]);
      const was = valueOf(reading!);
      const to = p.to ?? (await freeChamferPlace(service, drawing, sheet, made));
      unchanged(ctx.store, before);
      const dimension: DrawingDimension = { ...made, place: { kind: "leader", to }, id: ctx.store.newId("z"), was, wasAngle: roundNoise(reading!.angle ?? 0) };
      return { ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, { ...sheet, dimensions: [...sheet.dimensions, dimension] }))), dimension };
    },
  });
}
