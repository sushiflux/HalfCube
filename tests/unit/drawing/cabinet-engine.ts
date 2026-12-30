// What the stand-in engine says about the corner of a cabinet beyond the stored answers for all of it: the views, sizes and places of one body alone, its sections (the
// stored ones of the real engine), which bodies are equal, and where they are seen. Test help only.
import type { DrawingEqualBody, DrawingPartSize, DrawingSectionCommand, DrawingSpot, DrawingViewRequest, OccurrencePlace, Vec3 } from "../../../app/src/engine/generated/protocol.ts";
import { basisOf } from "../../../app/src/drawing/viewspace.ts";
import type { ViewLine } from "../../../app/src/drawing/curves.ts";
import { drawingAnswers, STORED_VIEWS } from "../../fixtures/drawing/drawing-answers.ts";
import { sectionAnswers } from "../../fixtures/drawing/section-answers.ts";
import { CLASSES, CODES, numbersOf } from "./section-answers.ts";

const stored = drawingAnswers("cabinet-corner");
const sections = sectionAnswers("cabinet-corner");
/** Two answers that are not cut along the axis of a dowel are not needed: every other line gets one of these, which have the shape of the real ones. */
const [whole, cutThrough] = [sections[0]!, sections[1]!];

/** The boxes of the bodies as they are built. */
const BOXES: Readonly<Record<string, { min: Vec3; max: Vec3; size: DrawingPartSize }>> = {
  b1: { min: { x: -19, y: 0, z: 0 }, max: { x: 0, y: 200, z: 160 }, size: { kind: "board", length: 200, width: 160, thickness: 19 } },
  b2: { min: { x: 0, y: 0, z: 0 }, max: { x: 200, y: 200, z: 19 }, size: { kind: "board", length: 200, width: 200, thickness: 19 } },
  b3: { min: { x: -12, y: -4, z: 5.5 }, max: { x: 18, y: 4, z: 13.5 }, size: { kind: "round", diameter: 8, length: 30 } },
};

interface About {
  readonly id: number;
  readonly revision: number;
  readonly meshKey: (body: string) => string;
  readonly sizes: ReadonlyMap<string, DrawingPartSize | undefined | "unbuilt">;
}
type Answer = { message: unknown; payload: ArrayBuffer | null };

const kindOf = (towards: Vec3) => STORED_VIEWS.find((k) => JSON.stringify(basisOf(k).towards) === JSON.stringify(towards)) ?? "front";
const kindAsked = (v: Pick<DrawingViewRequest, "towards">) => {
  const n = Math.hypot(v.towards.x, v.towards.y, v.towards.z);
  const unit = { x: v.towards.x / n, y: v.towards.y / n, z: v.towards.z / n };
  return (
    STORED_VIEWS.find((k) => {
      const t = basisOf(k).towards, m = Math.hypot(t.x, t.y, t.z);
      return Math.hypot(t.x / m - unit.x, t.y / m - unit.y, t.z / m - unit.z) < 1e-6;
    }) ?? kindOf(v.towards)
  );
};

const samePlace = (a: OccurrencePlace | undefined, b: OccurrencePlace | undefined) => JSON.stringify(a?.move ?? { x: 0, y: 0, z: 0 }) === JSON.stringify(b?.move ?? { x: 0, y: 0, z: 0 });

/** Which of the stored bodies an entry of a request is: the same body, at the same place where there is one. */
function storedEntry(body: string, at: OccurrencePlace | undefined): number {
  const { bodies, at: places } = stored.requests.views;
  const exact = bodies.findIndex((b, i) => b === body && samePlace(places?.[i], at));
  return exact >= 0 ? exact : bodies.indexOf(body);
}

/** Views written in the form of the protocol from the stored lines of some of the bodies. */
function viewsOf(bodies: readonly string[], at: readonly OccurrencePlace[] | undefined, asked: readonly DrawingViewRequest[], about: About): Answer {
  const names: string[] = [], tables: number[][] = [], numbers: number[][] = [];
  const entries = new Map(bodies.map((b, i) => [storedEntry(b, at?.[i]), i]));
  const boxes = asked.map((request) => {
    const table: number[] = [], own: number[] = [];
    let box = { minU: Infinity, minV: Infinity, maxU: -Infinity, maxV: -Infinity };
    const lines = stored.view(kindAsked(request)).lines.filter((l) => entries.has(l.entry));
    for (const l of lines) {
      if (!names.includes(l.name)) names.push(l.name);
      const from = own.length, of = numbersOf(l.curve);
      own.push(...of);
      table.push(CODES[l.curve.kind], CLASSES[l.class], l.visible ? 1 : 0, entries.get(l.entry)!, names.indexOf(l.name), from, of.length);
      for (const p of endsOf(l)) box = { minU: Math.min(box.minU, p.x), minV: Math.min(box.minV, p.y), maxU: Math.max(box.maxU, p.x), maxV: Math.max(box.maxV, p.y) };
    }
    tables.push(table);
    numbers.push(own);
    return { box, count: lines.length };
  });
  const pad = (n: number) => Math.ceil(n / 8) * 8;
  let end = 0;
  const views = boxes.map(({ box, count }, i) => {
    const table = { offset: end, byteLength: tables[i]!.length * 4 };
    end = pad(end + table.byteLength);
    const values = { offset: end, byteLength: numbers[i]!.length * 8 };
    end = pad(end + values.byteLength);
    return { trust: "exact", doubts: [], leftOut: [], box, count, table, numbers: values, timeMs: 1 };
  });
  const payload = new ArrayBuffer(end);
  views.forEach((v, i) => {
    new Uint32Array(payload, v.table.offset, tables[i]!.length).set(tables[i]!);
    new Float64Array(payload, v.numbers.offset, numbers[i]!.length).set(numbers[i]!);
  });
  return { message: { type: "drawingViewsResult", replyTo: about.id, revision: about.revision, bodies: bodies.map((body) => ({ body, meshKey: about.meshKey(body) })), names, views, timeMs: 1 }, payload };
}

/** Points a curve certainly reaches, good enough for the outline of a view. */
function endsOf({ curve: c }: ViewLine): { x: number; y: number }[] {
  if (c.kind === "line" || c.kind === "arc" || c.kind === "ellipseArc") return [c.start, c.end];
  if (c.kind === "circle") return [{ x: c.center.x - c.radius, y: c.center.y - c.radius }, { x: c.center.x + c.radius, y: c.center.y + c.radius }];
  if (c.kind === "ellipse") return [c.center];
  return c.kind === "spline" ? [...c.poles] : [c.at];
}

/** The answer, or null where the stored answers for the whole corner say it. */
export function cabinetReply(type: string, command: Record<string, unknown>, about: About): Answer | null {
  const bodies = (command["bodies"] ?? []) as string[], at = command["at"] as OccurrencePlace[] | undefined;
  const same = { replyTo: about.id, revision: about.revision, timeMs: 1 };
  if (type === "drawing.facts") {
    const box = BOXES[command["body"] as string]!;
    return { message: { type: "drawingFactsResult", ...same, body: command["body"], meshKey: about.meshKey(command["body"] as string), min: box.min, max: box.max, faceCount: 6, levels: [], openings: [], rounds: [], corners: [], unexplained: [], complete: true }, payload: null };
  }
  if (type === "drawing.views") return viewsOf(bodies, at, command["views"] as DrawingViewRequest[], about);
  if (type === "drawing.anchors") {
    const anchors = command["anchors"] as { kind: string; axis?: "x" | "y" | "z"; entry?: number }[];
    if (bodies.length === stored.requests.views.bodies.length) return null;
    return {
      message: {
        type: "drawingAnchorsResult",
        ...same,
        anchors: anchors.map((a) => {
          if (a.kind !== "extent" || !a.axis) return { state: "lost" };
          const ends = (a.entry === undefined ? bodies.map((b, i) => [b, i] as const) : [[bodies[a.entry]!, a.entry] as const]).map(([b, i]) => ({ low: BOXES[b]!.min[a.axis!] + (at?.[i]?.move[a.axis!] ?? 0), high: BOXES[b]!.max[a.axis!] + (at?.[i]?.move[a.axis!] ?? 0) }));
          return { state: "ok", shape: { kind: "range", low: Math.min(...ends.map((e) => e.low)), high: Math.max(...ends.map((e) => e.high)) } };
        }),
      },
      payload: null,
    };
  }
  if (type === "drawing.section") {
    const asked = command as unknown as DrawingSectionCommand;
    const { type: _type, id: _id, ...given } = asked;
    const exact = sections.find((s) => {
      const { type: _t, ...request } = s.request;
      return JSON.stringify(order(request)) === JSON.stringify(order(given));
    });
    const answer = exact ?? (asked.whole?.length ? whole : cutThrough);
    return { message: { ...answer.answer.message, ...same, bodies: bodies.map((body) => ({ body, meshKey: about.meshKey(body) })) }, payload: answer.payload.slice(0) };
  }
  if (type === "drawing.parts") {
    const built = bodies.filter((b) => about.sizes.get(b) !== "unbuilt");
    const sizeOf = (b: string) => (about.sizes.has(b) ? (about.sizes.get(b) as DrawingPartSize | undefined) : BOXES[b]?.size);
    return {
      message: {
        type: "drawingPartsResult",
        ...same,
        bodies: built.map((body): DrawingEqualBody => {
          const size = sizeOf(body);
          return { body, meshKey: about.meshKey(body), same: bodies.findIndex((b) => JSON.stringify(sizeOf(b)) === JSON.stringify(size)), ...(size ? { size } : {}) };
        }),
      },
      payload: null,
    };
  }
  if (type === "drawing.spots") {
    const lines = stored.view(kindAsked(command as unknown as DrawingViewRequest)).lines;
    return {
      message: {
        type: "drawingSpotsResult",
        ...same,
        spots: (command["of"] as number[]).map((entry): DrawingSpot => {
          const own = lines.filter((l) => l.visible && l.entry === storedEntry(bodies[entry]!, at?.[entry])).flatMap(endsOf);
          if (own.length === 0) return { state: "hidden" };
          return { state: "seen", u: own.reduce((n, p) => n + p.x, 0) / own.length, v: own.reduce((n, p) => n + p.y, 0) / own.length };
        }),
      },
      payload: null,
    };
  }
  return null;
}

function order(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(order);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((k) => [k, order((value as Record<string, unknown>)[k])]));
}
