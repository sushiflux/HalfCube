// Blocks with holes and pockets cut from any of their six sides, as documents the real engine builds, and the finished sheet of such a part from the answers of that
// engine: facts, views and anchors.
import { isPlainView, type PlainViewKind } from "../../../app/src/document/drawings.ts";
import type { DrawingDimension, DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { makeSheet, type NewSheetOptions } from "../../../app/src/drawing/auto.ts";
import { readViews } from "../../../app/src/drawing/curves.ts";
import { anchorRequestOf, viewRequestOf } from "../../../app/src/drawing/requests.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import type { AnchorAnswers, SheetInput, SheetScene, ShownBody } from "../../../app/src/drawing/types.ts";
import type { DrawingAnchorResult, DrawingFactsResult } from "../../../app/src/engine/generated/protocol.ts";
import { nativeReleaseExe } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { counter, drawingOf, format, measure, words } from "./sheet-helpers.ts";

export type Side = "top" | "bottom" | "front" | "back" | "left" | "right";
export type Size = readonly [number, number, number];

/**
 * `at`, `from` and `to` are places on the face in the two axes it does not look along, in the order x, y, z: of top and bottom x and y, of front and back x and z, of
 * left and right y and z. `depth` from the face; absent: right through.
 */
export type Cut =
  | { readonly kind: "hole"; readonly side: Side; readonly at: readonly [number, number]; readonly r: number; readonly depth?: number }
  | { readonly kind: "pocket"; readonly side: Side; readonly from: readonly [number, number]; readonly to: readonly [number, number]; readonly depth?: number };

export const AXIS_OF: Readonly<Record<Side, 0 | 1 | 2>> = { top: 2, bottom: 2, front: 1, back: 1, left: 0, right: 0 };

const mm = (value: number) => ({ value, unit: "mm" as const });
const UP = { x: 0, y: 0, z: 1 };

/** The plane of a sketch on each side, and the way a cut from it goes into the block. */
const PLANES: Readonly<Record<Side, { readonly plane: unknown; readonly into: 1 | -1 }>> = {
  bottom: { plane: { kind: "originPlane", plane: "xy" }, into: 1 },
  top: { plane: { kind: "bodyFace", face: { body: "b900", face: "f2:end" }, up: { x: 0, y: 1, z: 0 } }, into: -1 },
  front: { plane: { kind: "originPlane", plane: "xz" }, into: -1 },
  back: { plane: { kind: "bodyFace", face: { body: "b900", face: "f2:side:l22" }, up: UP }, into: -1 },
  left: { plane: { kind: "originPlane", plane: "yz" }, into: 1 },
  right: { plane: { kind: "bodyFace", face: { body: "b900", face: "f2:side:l21" }, up: UP }, into: -1 },
};

const sketch = (id: string, plane: unknown, content: { points: unknown[]; lines?: unknown[]; circles?: unknown[] }) => ({
  id, type: "sketch", name: id, component: "root", visible: false, plane, sketch: { lines: [], circles: [], constraints: [], ...content },
});

const rectangle = (first: number, [a0, b0]: readonly [number, number], [a1, b1]: readonly [number, number]) => ({
  points: [[a0, b0], [a1, b0], [a1, b1], [a0, b1]].map(([x, y], i) => ({ id: `p${first + i}`, x, y })),
  lines: [0, 1, 2, 3].map((i) => ({ id: `l${first + i}`, p1: `p${first + i}`, p2: `p${first + ((i + 1) % 4)}`, construction: false })),
});

export type OriginPlane = "xy" | "xz" | "yz";

/** A plate with the outline of `points`, sketched on an origin plane: side i runs from point i to the next, is the line l(20 + i) and gives the face f2:side:l(20 + i). */
export function plateDocument(plane: OriginPlane, points: readonly (readonly [number, number])[], height: number): HalfCubeDocument {
  const content = {
    points: points.map(([x, y], i) => ({ id: `p${20 + i}`, x, y })),
    lines: points.map((_, i) => ({ id: `l${20 + i}`, p1: `p${20 + i}`, p2: `p${20 + ((i + 1) % points.length)}`, construction: false })),
  };
  return documentOf([
    sketch("f1", { kind: "originPlane", plane }, content),
    { id: "f2", type: "extrude", name: "E1", component: "root", profile: { sketch: "f1", region: content.lines.map((l) => l.id).join(",") }, extent: "oneSide", distance: mm(height), operation: "newBody", body: "b900" },
  ]);
}

const documentOf = (timeline: unknown[]): HalfCubeDocument =>
  ({
    format: 4, documentId: "doc-openings", settings: { lengthUnit: "mm" }, nextId: 10_000, nextParameter: 1, parameters: [],
    components: [{ id: "root", name: "Teil", bodies: [{ id: "b900", name: "Platte", createdBy: "f2", visible: true }] }],
    timeline, materials: [],
  }) as unknown as HalfCubeDocument;

export function blockDocument(size: Size, cuts: readonly Cut[]): HalfCubeDocument {
  const [w, d, h] = size;
  const timeline: unknown[] = [
    sketch("f1", { kind: "originPlane", plane: "xy" }, rectangle(20, [0, 0], [w, d])),
    { id: "f2", type: "extrude", name: "E1", component: "root", profile: { sketch: "f1", region: "l20,l21,l22,l23" }, extent: "oneSide", distance: mm(h), operation: "newBody", body: "b900" },
  ];
  cuts.forEach((cut, i) => {
    const n = 100 + 10 * i;
    const { plane, into } = PLANES[cut.side];
    // The back face is seen from behind: its first coordinate runs towards low x.
    const place = ([a, b]: readonly [number, number]): [number, number] => [cut.side === "back" ? -a : a, b];
    let region: string;
    if (cut.kind === "hole") {
      const [x, y] = place(cut.at);
      timeline.push(sketch(`f${n}`, plane, { points: [{ id: `p${n}`, x, y }], circles: [{ id: `c${n}`, center: `p${n}`, radius: cut.r, construction: false }] }));
      region = `c${n}`;
    } else {
      const [from, to] = [place(cut.from), place(cut.to)];
      timeline.push(sketch(`f${n}`, plane, rectangle(n, [Math.min(from[0], to[0]), from[1]], [Math.max(from[0], to[0]), to[1]])));
      region = [0, 1, 2, 3].map((k) => `l${n + k}`).join(",");
    }
    const deep = cut.depth ?? size[AXIS_OF[cut.side]] + 5;
    timeline.push({ id: `f${n + 1}`, type: "extrude", name: `E${n}`, component: "root", profile: { sketch: `f${n}`, region }, extent: "oneSide", distance: mm(into * deep), operation: "cut", body: "b900" });
  });
  return documentOf(timeline);
}

const BODIES: readonly ShownBody[] = [{ body: "b900", path: [], name: "Platte" }];

export interface Finished {
  readonly facts: DrawingFactsResult;
  readonly sheet: DrawingSheet;
  readonly input: SheetInput;
  readonly scene: SheetScene;
  /** Each dimension as the sheet shows it: the kind of its view and its text. */
  readonly stated: () => { readonly view: PlainViewKind; readonly dimension: DrawingDimension; readonly text: string }[];
}

export interface Workshop {
  readonly engine: TestEngine;
  /** Builds a document with the body b900, and asks about it. */
  readonly build: (document: HalfCubeDocument) => Promise<EngineLink["request"]>;
  /** The sheet of a block, made and calculated as a new drawing is. */
  readonly sheet: (size: Size, cuts: readonly Cut[], way?: "base" | "chain" | "table", change?: (sheet: DrawingSheet) => DrawingSheet) => Promise<Finished>;
  readonly close: () => Promise<void>;
}

export async function workshop(): Promise<Workshop> {
  const engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  const link = realLink(engine);
  let revision = 0;
  const build = async (document: HalfCubeDocument) => {
    const synced = await link.request({ type: "model.sync", revision: ++revision, purpose: "commit", document }).reply;
    const failed = (synced.message as { steps?: { state: string; featureId: string }[] }).steps?.filter((s) => s.state !== "ok") ?? [];
    if (failed.length) throw new Error(`steps failed: ${JSON.stringify(failed)}`);
    return link.request.bind(link);
  };
  return {
    engine,
    build,
    close: () => engine.client.stop(),
    async sheet(size, cuts, way = "base", change = (s) => s) {
      await build(blockDocument(size, cuts));
      const facts = (await link.request({ type: "drawing.facts", body: "b900" }).reply).message;
      // The words and numbers of the sheet go along, so that the rows are planned with the texts it will show.
      const made: NewSheetOptions = { way, bodies: BODIES, low: facts.min, high: facts.max, facts, newId: counter(), number: words.number, words };
      const sheet = change(makeSheet(made));
      const answered = await link.request({ type: "drawing.views", bodies: ["b900"], views: sheet.views.filter(isPlainView).map((v) => viewRequestOf(v.kind)) }).reply;
      const lines = readViews(answered.message, answered.payload ?? new ArrayBuffer(0));
      const places = sheet.dimensions.flatMap((d) => [d.a, ...(d.b ? [d.b] : []), ...(d.more ?? [])]);
      const results: readonly DrawingAnchorResult[] = places.length
        ? (await link.request({ type: "drawing.anchors", bodies: ["b900"], anchors: places.map((a) => anchorRequestOf(a, BODIES)!) }).reply).message.anchors
        : [];
      let next = 0;
      const anchors = new Map<string, AnchorAnswers>(
        sheet.dimensions.map((d) => {
          const a = results[next++]!;
          const b = d.b ? results[next++] : undefined;
          const more = d.more?.map(() => results[next++]!);
          return [d.id, { a, ...(b ? { b } : {}), ...(more ? { more } : {}) }];
        }),
      );
      const input: SheetInput = {
        drawing: drawingOf(sheet, way),
        sheet,
        projection: "first",
        answers: { bodies: BODIES, views: new Map(sheet.views.map((v, i) => [v.id, lines[i]!])), anchors, facts },
        defaults: { title: "Platte", material: "" },
        words,
        format,
        measure,
      };
      const scene = buildScene(input);
      const kinds = new Map(sheet.views.filter(isPlainView).map((v) => [v.id, v.kind]));
      return { facts, sheet, input, scene, stated: () => sheet.dimensions.map((d) => ({ view: kinds.get(d.view)!, dimension: d, text: scene.dimensions.get(d.id)!.text })) };
    },
  };
}
