// What a section entry gives the 3D view and the properties: the plane it cuts at (the stored plane, moved along its normal, with the side that is hidden), the
// bodies it cuts, the frame the plane is shown with, and the exact area of the cut, which the engine is asked for. Pure functions, tested in Node.
import { subtreeIds } from "../../document/components.ts";
import { resolveBodiesTarget } from "../../document/index.ts";
import { MAX_MODEL_EXTENT_MM } from "../../document/model-limits.ts";
import { liveLengthText } from "../../document/display.ts";
import type { DocumentSettings, Vec3 } from "../../document/types.ts";
import { lengthUnitInfo, lengthUnitOf } from "../../document/units.ts";
import type { SectionPropertiesResult } from "../../engine/generated/protocol.ts";
import type { BodyView } from "../../model/index.ts";
import { planeAxes } from "../../viewport/section-clip.ts";
import type { AnalysisSection, SectionHandle } from "../../viewport/types.ts";
import type { AnalysisWant, BuildContext, EntryContent, PlanContext } from "../content.ts";
import { planeOfRef, type PlaneAt } from "../common/geometry.ts";
import { activeComponent } from "../common/start.ts";
import { bodyName, committedBody, unbuiltNote } from "../common/surfaces.ts";
import type { AnalysisOf } from "../types.ts";

type Entry = AnalysisOf<"section">;

/** The channel of the exact areas. */
export const SECTION_CHANNEL = "section";

const along = (p: Vec3, n: Vec3, mm: number): Vec3 => ({ x: p.x + n.x * mm, y: p.y + n.y * mm, z: p.z + n.z * mm });
const triple = (v: Vec3): [number, number, number] => [v.x, v.y, v.z];

/** Where the view is cut: a point of the plane and the unit normal towards the side that is hidden. Null while the model does not have the stored plane. */
export function cutOf(ctx: PlanContext, entry: Pick<Entry, "plane" | "offset" | "flip">): PlaneAt | null {
  const base = planeOfRef(ctx, entry.plane);
  if (!base) return null;
  const n = base.normal;
  return { point: along(base.point, n, entry.offset), normal: entry.flip ? { x: -n.x, y: -n.y, z: -n.z } : n };
}

/** The bodies that are cut: every body of the target that is shown and built, mesh bodies included, in document order. */
export function cutBodies({ doc, view }: PlanContext, entry: Pick<Entry, "target">): BodyView[] {
  return resolveBodiesTarget(doc, entry.target, { visibleOnly: true }).bodies.flatMap((id) => committedBody(view, id) ?? []);
}

const coordinate = (n: number): string => (Object.is(n, -0) ? 0 : n).toFixed(9);

/** The request for the exact area of the cut. A plane on the same place is the same request, however the entry got there. */
export function areaWant(bodies: readonly BodyView[], cut: PlaneAt): AnalysisWant<SectionPropertiesResult> {
  const key = [...triple(cut.point), ...triple(cut.normal)].map(coordinate).join(",") + `|${bodies.map((b) => `${b.id}@${b.meshKey}`).join(",")}`;
  return {
    channel: SECTION_CHANNEL,
    key,
    ask: async (service) => (await service.request({ type: "inspect.sectionProperties", bodies: bodies.map((b) => b.id), plane: { point: cut.point, normal: cut.normal } })).message,
  };
}

/** The exact cut of one body: its area (mm²) and the number of separate pieces; `failed`: the engine could not compute it. */
export interface SectionArea {
  readonly body: string;
  readonly name: string;
  readonly area: number;
  readonly pieces: number;
  readonly failed: boolean;
}

/** What the properties show: the areas of the bodies the plane goes through, or that they are being computed or could not be. */
export interface SectionFacts {
  readonly state: "computing" | "failed" | "ready";
  readonly areas: readonly SectionArea[];
  /** The sum over the bodies, mm². */
  readonly total: number;
}

function factsOf(ctx: BuildContext, bodies: readonly BodyView[], cut: PlaneAt): SectionFacts {
  const answer = ctx.answer(areaWant(bodies, cut));
  if (!answer || answer.state === "loading") return { state: "computing", areas: [], total: 0 };
  if (answer.state === "failed") return { state: "failed", areas: [], total: 0 };
  const areas = answer.value.bodies.flatMap((b): SectionArea[] => {
    const failed = b.problem !== undefined;
    return b.pieces > 0 || failed ? [{ body: b.body, name: bodyName(ctx, b.body), area: b.area, pieces: b.pieces, failed }] : [];
  });
  return { state: "ready", areas, total: areas.reduce((sum, a) => sum + a.area, 0) };
}

export function planSection(ctx: PlanContext, entry: Entry): AnalysisWant[] {
  const cut = cutOf(ctx, entry);
  const bodies = cut ? cutBodies(ctx, entry) : [];
  return cut && bodies.length > 0 ? [areaWant(bodies, cut)] : [];
}

/** The cut of the view. The picture needs nothing of the engine, so it is there at once; only the exact areas come later. */
export function buildSection(ctx: BuildContext, entry: Entry): EntryContent {
  const note = unbuiltNote(ctx.doc, ctx.view, resolveBodiesTarget(ctx.doc, entry.target, { visibleOnly: true }).bodies);
  const cut = cutOf(ctx, entry);
  const bodies = cutBodies(ctx, entry);
  // The picture also cuts the bodies of the target a dialog shows a preview of, and the ones it is about to add to the target.
  const ids = resolveBodiesTarget(ctx.doc, entry.target, { visibleOnly: true }).bodies.filter((id) => ctx.view.bodies.some((b) => b.id === id));
  if (!cut || ids.length === 0) return { status: { state: "empty", missing: 0, ...note } };
  const takesNew = entry.target.kind === "allBodies" || (entry.target.kind === "component" && subtreeIds(ctx.doc, entry.target.component).includes(activeComponent(ctx).component));
  const target = new Set(resolveBodiesTarget(ctx.doc, entry.target).bodies);
  const leaves = takesNew ? ctx.doc.components.flatMap((c) => c.bodies.filter((b) => !target.has(b.id)).map((b) => b.id)) : null;
  const sections = ctx.memo("cut", [entry.id, ...triple(cut.point), ...triple(cut.normal), entry.showCap, leaves?.join("|") ?? null, ids.join("|")], (): AnalysisSection[] => [
    { key: entry.id, bodies: ids, ...(leaves ? { leaves } : {}), point: triple(cut.point), normal: triple(cut.normal), showCap: entry.showCap },
  ]);
  return { sections, status: { state: "ready", missing: 0, facts: factsOf(ctx, bodies, cut), ...note } };
}

/** The frame reaches this share of the size of the bodies beyond them, at least the fixed length (mm). */
const FRAME_MARGIN_SHARE = 0.08;
const FRAME_MARGIN_MM = 2;

/**
 * The frame the plane is shown with and the arrow that moves it: as large as the bodies are across the plane, with the middle of the bodies in its middle.
 * The two arrows run along the normal of the stored plane, one to each side; `hidden` says which of them points to the hidden side. Null while there is no plane or nothing to cut.
 */
export function handleOf(ctx: PlanContext, entry: Entry, offset: number = entry.offset): SectionHandle | null {
  const base = planeOfRef(ctx, entry.plane);
  const bodies = base ? cutBodies(ctx, entry) : [];
  if (!base || bodies.length === 0) return null;
  const normal = triple(base.normal);
  const origin = triple(base.point);
  const { u, v } = planeAxes(normal);
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const { bbox } of bodies) {
    for (let corner = 0; corner < 8; corner++) {
      const p = [corner & 1 ? bbox.max.x : bbox.min.x, corner & 2 ? bbox.max.y : bbox.min.y, corner & 4 ? bbox.max.z : bbox.min.z];
      for (const [i, axis] of [u, v].entries()) {
        const at = axis.reduce((sum, c, k) => sum + c * (p[k]! - origin[k]!), 0);
        lo[i] = Math.min(lo[i]!, at);
        hi[i] = Math.max(hi[i]!, at);
      }
    }
  }
  const middle = [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2] as const;
  const margin = Math.max(FRAME_MARGIN_MM, FRAME_MARGIN_SHARE * Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!));
  return {
    point: [0, 1, 2].map((k) => origin[k]! + u[k]! * middle[0] + v[k]! * middle[1]) as unknown as SectionHandle["point"],
    normal,
    offset,
    // The plane cuts away what lies on the side of the cut's normal (cutOf): the normal of the stored plane, or the other way round when flipped.
    hidden: entry.flip ? -1 : 1,
    half: [(hi[0]! - lo[0]!) / 2 + margin, (hi[1]! - lo[1]!) / 2 + margin],
  };
}

/** A dragged offset as it is stored: a round number in the unit of the document (about a hundredth of a millimetre), inside the limits of a model. */
export function draggedOffset(mm: number, settings: DocumentSettings): number {
  const held = Math.min(MAX_MODEL_EXTENT_MM, Math.max(-MAX_MODEL_EXTENT_MM, mm));
  const rounded = Number(liveLengthText(held, settings, false)) * lengthUnitInfo(lengthUnitOf(settings)).mmPerUnit;
  // Twelve digits: 0.1 in is 2.54 mm and not 2.5400000000000005 mm.
  return Number(rounded.toPrecision(12)) + 0;
}
