// Assemblies of plain blocks as documents the real engine builds, and the model with its drawing service on that engine. Test help only.
import { expect, vi } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Drawing, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { SheetAhead } from "../../../app/src/drawing/service.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { okResult } from "../commands/helpers.ts";
import { nativeReleaseExe } from "../engine/helpers/builds.ts";
import { startEngine } from "../engine/helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";
import { measure } from "./sheet-helpers.ts";

/** Width, depth and height, and the corner with the lowest x and y; it stands on z = 0. */
export type Block = readonly [name: string, w: number, d: number, h: number, x: number, y: number];

/** The body of the i-th block, and the step that builds it. */
export const bodyOf = (i: number): string => `b${1000 + 10 * i}`;
export const stepOf = (i: number): string => `f${1001 + 10 * i}`;

export function blocks(list: readonly Block[]): HalfCubeDocument {
  const timeline = list.flatMap(([, w, d, h, x, y], i): unknown[] => {
    const n = 1000 + 10 * i;
    const corners = [[x, y], [x + w, y], [x + w, y + d], [x, y + d]] as const;
    return [
      {
        id: `f${n}`, type: "sketch", name: `S${n}`, component: "root", visible: false, plane: { kind: "originPlane", plane: "xy" },
        sketch: { points: corners.map(([px, py], k) => ({ id: `p${n + k}`, x: px, y: py })), lines: [0, 1, 2, 3].map((k) => ({ id: `l${n + k}`, p1: `p${n + k}`, p2: `p${n + ((k + 1) % 4)}`, construction: false })), circles: [], constraints: [] },
      },
      { id: stepOf(i), type: "extrude", name: `E${n}`, component: "root", profile: { sketch: `f${n}`, region: [0, 1, 2, 3].map((k) => `l${n + k}`).join(",") }, extent: "oneSide", distance: { value: h, unit: "mm" }, operation: "newBody", body: bodyOf(i) },
    ];
  });
  const bodies = list.map(([name], i) => ({ id: bodyOf(i), name, createdBy: stepOf(i), visible: true }));
  return { format: 4, documentId: "doc-blocks", settings: { lengthUnit: "mm" }, nextId: 100_000, nextParameter: 1, parameters: [], components: [{ id: "root", name: "Baugruppe", bodies }], timeline } as unknown as HalfCubeDocument;
}

export async function drawingOnEngine(doc: HalfCubeDocument) {
  const engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  const model = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-blocks-model" }), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` }, drawings: { measure: async () => measure } });
  const settled = () => vi.waitFor(() => expect(model.getModelView()).toMatchObject({ pending: false, purpose: "commit" }), { timeout: 30_000 });
  // Other test documents carry an empty list of materials, which no stored document has.
  const { materials, ...plain } = doc;
  model.document.load(materials?.length ? doc : plain);
  await settled();
  const drawings = model.drawings;
  const drawing = (): Drawing => model.document.getSnapshot().drawings![0]!;
  return {
    model,
    drawings,
    settled,
    drawing,
    run: async <T = unknown>(command: string, params: object) => okResult<T>(await model.commands.run(command, params)),
    /** Shows a sheet and waits until it is calculated or cannot be. */
    show: async (sheet: string) => {
      drawings.open(drawing().id, sheet);
      drawings.showSheet(sheet);
      return vi.waitFor(() => {
        const state = drawings.getState();
        expect(state.sheet).toBe(sheet);
        expect(["ready", "failed"]).toContain(state.phase);
        return state;
      }, { timeout: 30_000 });
    },
    sheets: (): Promise<SheetAhead[]> => drawings.allSheets(drawing().id),
    close: async () => {
      model.dispose();
      await engine.client.stop();
    },
  };
}

export type OnEngine = Awaited<ReturnType<typeof drawingOnEngine>>;
