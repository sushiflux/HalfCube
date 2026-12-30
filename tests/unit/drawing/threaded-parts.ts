// Blocks and bolts with holes, threads and chamfers as documents the real engine builds, and what the sheet asks that engine about their threads. Test help only.
import type { DrawingView, Feature, HalfCubeDocument, Vec3 } from "../../../app/src/document/types.ts";
import { readSection, readViews, type FlatCurve, type ViewLines } from "../../../app/src/drawing/curves.ts";
import { anchorRequestOf, VIEW_DIRECTIONS } from "../../../app/src/drawing/requests.ts";
import { engineBodies, type ShownEntry } from "../../../app/src/drawing/shown.ts";
import { threadLines, threadPlaces, threadSources, threadsOnSheet, type SheetThread, type ThreadLines } from "../../../app/src/drawing/threads.ts";
import type { ShownBody } from "../../../app/src/drawing/types.ts";
import type { ViewBasis } from "../../../app/src/drawing/viewspace.ts";
import type { BodyFace, DrawingAnchorRequest, DrawingFactsResult, DrawingShape, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { nativeReleaseExe } from "../engine/helpers/builds.ts";
import { startEngine } from "../engine/helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";
import { blockDocument, type Size } from "./real-parts.ts";

export const mm = (value: number) => ({ value, unit: "mm" as const });
export const deg = (value: number) => ({ value, unit: "deg" as const });
const common = { component: "root", name: "Schritt" };

/** A block with the body b900, seen from above in x and y from 0, and the steps `more` after it, with the bodies those make. */
export function part(size: Size, more: readonly unknown[], bodies: readonly (readonly [id: string, createdBy: string])[] = []): HalfCubeDocument {
  const doc = blockDocument(size, []);
  return {
    ...doc,
    components: doc.components.map((c) => ({ ...c, bodies: [...c.bodies, ...bodies.map(([id, createdBy]) => ({ id, name: id, createdBy, visible: true }))] })),
    timeline: [...doc.timeline, ...(more as Feature[])],
  };
}

/** A sketch on the upper face of the block with the points p<n>0, p<n>1 ... */
export const points = (n: number, places: readonly (readonly [number, number])[]) => ({
  ...common, id: `f${n}`, type: "sketch", visible: false, plane: { kind: "bodyFace", face: { body: "b900", face: "f2:end" }, up: { x: 0, y: 1, z: 0 } },
  sketch: { points: places.map(([x, y], i) => ({ id: `p${n}${i}`, x, y })), lines: [], circles: [], constraints: [] },
});

/** Holes at the points of a sketch; 8.5 mm right through, unless `more` says otherwise. */
export const hole = (id: string, sketch: number, more: object, count = 1) => ({
  ...common, id, type: "hole", body: "b900", holeType: "simple", diameter: mm(8.5),
  placement: { kind: "points", points: Array.from({ length: count }, (_, i) => ({ kind: "sketchPoint", sketch: `f${sketch}`, point: `p${sketch}${i}` })) },
  ...more,
});

/** What makes a hole one for M8. */
export const m8 = (length?: number, pitch = 1.25) => ({ diameter: mm(6.75), thread: { standard: "ISO metric", size: "M8", pitch: mm(pitch), diameter: mm(8), fit: "6H", ...(length ? { length: mm(length) } : {}) } });

/** A round bolt standing on the plane z = 0, with the body and the steps f<n>, f<n + 1>. */
export const bolt = (n: number, body: string, at: readonly [number, number], r: number, length: number) => [
  { ...common, id: `f${n}`, type: "sketch", visible: false, plane: { kind: "originPlane", plane: "xy" }, sketch: { points: [{ id: `p${n}`, x: at[0], y: at[1] }], lines: [], circles: [{ id: `c${n}`, center: `p${n}`, radius: r, construction: false }], constraints: [] } },
  { ...common, id: `f${n + 1}`, type: "extrude", profile: { sketch: `f${n}`, region: `c${n}` }, extent: "oneSide", distance: mm(length), operation: "newBody", body },
];

export const thread = (id: string, body: string, face: string, more: object) => ({ ...common, id, type: "thread", face: { body, face }, standard: "isoMetric", size: "M8", pitch: mm(1.25), diameter: mm(8), fit: "6g", full: true, modelled: false, internal: false, ...more });

export const viewOf = (kind: DrawingView["kind"], more: Partial<DrawingView> = {}): DrawingView => ({ id: "z1", kind, shown: [], omitted: [], sight: [], ...more });

export interface Asked {
  readonly basis: ViewBasis;
  readonly lines: ViewLines;
  readonly threads: ThreadLines;
}

export async function threadShop() {
  const engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  const link = realLink(engine);
  let revision = 0;
  const build = async (doc: HalfCubeDocument) => {
    const { message } = await link.request({ type: "model.sync", revision: ++revision, purpose: "commit", document: doc }).reply;
    const { steps, bodies: built } = message as { steps: StepStatus[]; bodies: { bodyId: string; faces: BodyFace[] }[] };
    const failed = steps.filter((s) => s.state !== "ok");
    if (failed.length) throw new Error(`steps failed: ${JSON.stringify(failed)}`);
    const bodies = built.map((b) => ({ id: b.bodyId, faces: b.faces }));
    const everything: ShownEntry[] = bodies.map((b) => ({ body: b.id, path: [], name: b.id }));

    const shapesOf = async (entries: readonly ShownEntry[], faces: readonly { entry: number; face: string }[]): Promise<(DrawingShape | undefined)[]> => {
      if (!faces.length) return [];
      const anchors = faces.map(({ entry, face }): DrawingAnchorRequest => ({ kind: "face", entry, face }));
      const { anchors: found } = (await link.request({ type: "drawing.anchors", ...engineBodies(entries), anchors }).reply).message;
      return found.map((a) => (a.state === "ok" ? a.shape : undefined));
    };
    const threads = async (shown: readonly ShownEntry[] = everything): Promise<SheetThread[]> => {
      const sources = threadSources(doc.timeline, steps, bodies), places = threadPlaces(sources, shown, bodies);
      const asked = places.map((p) => ({ entry: p.entry, face: p.faces[0]! })), now = await shapesOf(shown, asked);
      const made = sources.flatMap((s) => (s.built ? [{ entry: everything.findIndex((e) => e.body === s.built!.body), face: s.built.face }] : [])), then = await shapesOf(everything, made);
      return threadsOnSheet(places, {
        built: (body, face) => then[made.findIndex((m) => everything[m.entry]!.body === body && m.face === face)],
        shown: (entry, face) => now[asked.findIndex((a) => a.entry === entry && a.face === face)],
      });
    };
    const draw = (found: readonly SheetThread[], lines: ViewLines, basis: ViewBasis, view: DrawingView, shown: readonly ShownBody[], cutsAt?: readonly number[]): Asked => ({
      basis,
      lines,
      threads: threadLines({ threads: found, lines, basis, view, bodies: shown, ...(cutsAt ? { cutsAt } : {}) }),
    });
    const basisFor = (towards: Vec3, up: Vec3): ViewBasis => {
      const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
      const unit = (a: Vec3): Vec3 => ({ x: a.x / Math.hypot(a.x, a.y, a.z), y: a.y / Math.hypot(a.x, a.y, a.z), z: a.z / Math.hypot(a.x, a.y, a.z) });
      const t = unit(towards), right = unit(cross(up, t));
      return { right, up: cross(t, right), towards: t };
    };
    return {
      bodies,
      threads,
      facts: async (body = "b900"): Promise<DrawingFactsResult> => (await link.request({ type: "drawing.facts", body }).reply).message,
      anchor: async (body: string, face: string) => (await shapesOf(everything, [{ entry: everything.findIndex((e) => e.body === body), face }]))[0],
      /** A view from a fixed side, or straight along `towards`. */
      view: async (looks: "top" | "front" | "left" | "bottom" | "pictorial" | { towards: Vec3; up: Vec3 }, more: Partial<DrawingView> = {}, shown = everything): Promise<Asked> => {
        const { towards, up } = typeof looks === "string" ? VIEW_DIRECTIONS[looks] : looks;
        const reply = await link.request({ type: "drawing.views", ...engineBodies(shown), views: [{ towards, up, hidden: true, smooth: true }] }).reply;
        return draw(await threads(shown), readViews(reply.message, reply.payload)[0]!, basisFor(towards, up), viewOf(typeof looks === "string" ? looks : "auxiliary", more), shown);
      },
      /** A cut across `towards` at that distance towards the eye. */
      section: async (towards: Vec3, up: Vec3, at: number, { whole, view }: { whole?: number[]; view?: Partial<DrawingView> } = {}): Promise<Asked> => {
        const basis = basisFor(towards, up);
        const reply = await link.request({ type: "drawing.section", ...engineBodies(everything), view: { towards, up, hidden: true, smooth: true }, along: basis.right, legs: [{ at }], ...(whole ? { whole } : {}) }).reply;
        return draw(await threads(), readSection(reply.message, reply.payload), basis, viewOf("section", view), everything, [at]);
      },
      request: (anchor: Parameters<typeof anchorRequestOf>[0]) => anchorRequestOf(anchor, everything),
    };
  };
  return { build, close: () => engine.client.stop() };
}

const r2 = (n: number): number => Math.round(n * 1000) / 1000 + 0;

/** Lines as short texts, each from its lower or left end: "thin 16 30 > 16 14", "arc 20 20 r4 90 > 360", hidden ones with a "- " before them. */
export function said({ threads }: Asked): string[] {
  const text = (c: FlatCurve): string => {
    if (c.kind === "line") {
      const [a, b] = [c.start, c.end].sort((p, q) => r2(p.x) - r2(q.x) || r2(p.y) - r2(q.y)) as [typeof c.start, typeof c.start];
      return `${r2(a.x)} ${r2(a.y)} > ${r2(b.x)} ${r2(b.y)}`;
    }
    if (c.kind !== "arc") return c.kind;
    const angle = (p: typeof c.start): number => Math.round((Math.atan2(p.y - c.center.y, p.x - c.center.x) * 180) / Math.PI + 360) % 360;
    return `arc ${r2(c.center.x)} ${r2(c.center.y)} r${r2(c.radius)} ${angle(c.start)} > ${angle(c.end)}`;
  };
  return threads.lines.map((l) => `${l.visible ? "" : "- "}${l.wide ? "wide " : ""}${text(l.curve)}`).sort();
}
