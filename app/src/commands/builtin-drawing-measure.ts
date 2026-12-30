// The commands for an angle and for the thickness behind a clicked face. Both measure exactly what was clicked; what cannot be measured truly is refused with the reason.
import type { Drawing, DrawingAnchor, DrawingDimension, DrawingSheet } from "../document/types.ts";
import type { DrawingShape } from "../engine/generated/protocol.ts";
import type { Arm } from "../drawing/bend.ts";
import { isCutOpen } from "../drawing/seen-anchors.ts";
import type { DrawingService } from "../drawing/service.ts";
import { leftOutRefs } from "../drawing/shown.ts";
import { roundNoise } from "../drawing/text.ts";
import { measureAngle } from "../drawing/viewspace.ts";
import { editDrawing, findView, sheetOfView, withSheet } from "../model/drawing-edit.ts";
import {
  anchorParam,
  answer,
  armField,
  armParam,
  bodyRef,
  check,
  drawingOf,
  id,
  isBent,
  measuredIn,
  needsDimensionView,
  paperMm,
  partsOfView,
  placeInPart,
  readingsOf,
  refOf,
  serviceOf,
  toAnchor,
  unavailable,
  unchanged,
  valueOf,
  viewId,
  withPaths,
} from "./builtin-drawing-common.ts";
import { needsNoOpenSketch } from "./common.ts";
import { number, object, optional, string } from "./params.ts";
import { fail, type CommandRegistry } from "./registry.ts";

const REFUSED = {
  notStraight: "An angle lies between two straight edges or flat faces that the view shows as lines.",
  notInSheet: "One of the two leans out of the sheet, so its angle would not be true in this view.",
  parallel: "The two run the same way; there is no angle between them.",
  notFlat: "The view does not show this face flat.",
  noOpposite: "No flat face runs parallel behind this one.",
  unclear: "It cannot be told for sure which face lies behind the clicked place.",
} as const;

const refuse = (reason: keyof typeof REFUSED): never => fail("refused", REFUSED[reason], { reason: "drawing", drawing: reason });
const gone = (): never => fail("refused", "A reference of the dimension is gone.", { reason: "drawing", drawing: "lost" });

/** The value of an angle in degrees; refuses one that has none. */
export async function angleOf(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, d: Pick<DrawingDimension, "view" | "a" | "b" | "place" | "arm">): Promise<number> {
  if (!d.b) return refuse("notStraight");
  let results: Awaited<ReturnType<DrawingService["measureAnchors"]>>["results"];
  try {
    ({ results } = await service.measureAnchors(await service.targetOf(drawing, sheet), [d.a, d.b], leftOutRefs(sheet)));
  } catch (error) {
    return unavailable(error);
  }
  const shapes = results.map((r): DrawingShape => {
    if (r.state === "ok") return r.shape;
    return r.state === "lost" ? gone() : fail("refused", "A body of the dimension was not built, so it cannot be measured.", { reason: "drawing", drawing: "notBuilt" });
  });
  const { looks } = (await partsOfView(service, drawing, sheet, d.view, d.arm ?? "first"))[0]!;
  const found = looks === "pictorial" ? answer({ reason: "no_dimensions_here", view: d.view }) : measureAngle(looks, shapes[0]!, shapes[1]!, d.place.kind === "arc" ? d.place.sector : 0);
  if (typeof found === "string") return refuse(found);
  const was = roundNoise(found.value);
  if (!isBent(check(findView(sheet, d.view))) && !isCutOpen(sheet, d.view)) return was;
  const [reading] = await readingsOf(service, drawing, sheet, [{ ...d, id: "", kind: "angle", was }]);
  return valueOf(reading!);
}

/** A new angle in the part of the view it belongs to, with its value. */
export async function newAngle(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, d: Omit<DrawingDimension, "id" | "was" | "arm">, given?: Arm): Promise<Omit<DrawingDimension, "id">> {
  const drafts = (await partsOfView(service, drawing, sheet, d.view, given)).map(({ arm }): DrawingDimension => ({ ...d, ...armField(arm), id: "", was: 0 }));
  // With one part alone its own words say why there is no angle.
  const { id: _id, ...made } = drafts.length > 1 ? (await measuredIn(service, drawing, sheet, drafts, (draft) => [draft])).draft : drafts[0]!;
  return { ...made, was: await angleOf(service, drawing, sheet, made) };
}

export function defineDrawingMeasureCommands(registry: CommandRegistry): void {
  registry.define({
    id: "drawing.dimension.angle",
    title: "commands.drawing.dimension.angle",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      a: anchorParam,
      b: anchorParam,
      radius: number({ min: 1, max: 2000, description: "Where the arc stands: mm of paper from where the two lines meet." }),
      sector: optional(number({ integer: true, min: 0, max: 3, description: "Which of the four fields between the lines. Default: the first." })),
      arm: armParam,
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      needsDimensionView(sheet, p.view);
      const before = ctx.store.getSnapshot();
      const made = {
        view: p.view,
        kind: "angle" as const,
        a: withPaths(toAnchor(p.a, "a"), before, drawing, sheet),
        b: withPaths(toAnchor(p.b, "b"), before, drawing, sheet),
        place: { kind: "arc" as const, radius: p.radius, sector: p.sector ?? 0 },
      };
      const angle = await newAngle(serviceOf(ctx), drawing, sheet, made, p.arm);
      unchanged(ctx.store, before);
      const dimension: DrawingDimension = { id: ctx.store.newId("z"), ...angle };
      const result = editDrawing(ctx.store, p.id, (d) => withSheet(d, { ...sheet, dimensions: [...sheet.dimensions, dimension] }));
      return result.ok ? { drawing: result.drawing, dimension } : answer(result.refusal);
    },
  });

  const mm = number({ description: "mm of the model, in the coordinates of the view." });
  registry.define({
    id: "drawing.dimension.thickness",
    title: "commands.drawing.dimension.thickness",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      at: bodyRef,
      face: string({ minLength: 1, description: "The clicked face (BodyFace.name), which the view shows flat." }),
      spot: object({ u: mm, v: mm }, { description: "Where it was clicked: the face that lies right behind this place counts." }),
      to: optional(object({ x: paperMm, y: paperMm }, { description: "Where the text stands, from the end of its line in mm of paper." })),
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      needsDimensionView(sheet, p.view);
      const before = ctx.store.getSnapshot();
      const a = withPaths({ kind: "face", at: refOf(p.at), face: p.face }, before, drawing, sheet) as Extract<DrawingAnchor, { kind: "face" }>;
      const service = serviceOf(ctx), part = await placeInPart(service, drawing, sheet, p.view, p.spot);
      let found: Awaited<ReturnType<DrawingService["measureThickness"]>>;
      try {
        found = await service.measureThickness(await service.targetOf(drawing, sheet), leftOutRefs(sheet), part.looks, a, part.at);
      } catch (error) {
        return unavailable(error);
      }
      if (typeof found === "string") return found === "lost" ? gone() : refuse(found);
      const made: Omit<DrawingDimension, "id"> = {
        view: p.view,
        kind: "thickness",
        a,
        b: { ...a, face: found.face },
        ...armField(part.arm),
        place: { kind: "leader", to: p.to ?? { x: 7, y: -7 } },
        was: roundNoise(found.value),
      };
      // The engine measures the whole body; what of it is cut away or behind a cut face cannot be pointed at.
      if (isBent(check(findView(sheet, p.view))) || isCutOpen(sheet, p.view)) valueOf((await readingsOf(service, drawing, sheet, [{ ...made, id: "" }]))[0]!);
      unchanged(ctx.store, before);
      const dimension: DrawingDimension = { id: ctx.store.newId("z"), ...made };
      const result = editDrawing(ctx.store, p.id, (d) => withSheet(d, { ...sheet, dimensions: [...sheet.dimensions, dimension] }));
      return result.ok ? { drawing: result.drawing, dimension } : answer(result.refusal);
    },
  });
}
