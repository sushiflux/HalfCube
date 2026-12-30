// A drawing of thousands of parts: its list is worked out once for all sheets, and a sentence about many parts stays a sentence.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { emptySheet } from "../../../app/src/document/drawings.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Drawing, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { DrawingService, type DrawingServiceOptions } from "../../../app/src/drawing/service.ts";
import { someNames } from "../../../app/src/drawing/words.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { measure } from "./sheet-helpers.ts";

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const PARTS = 2000, SHEETS = 100;
const body = (i: number) => `b${10 + i}`;

function largeDrawing(): HalfCubeDocument {
  const bodies = Array.from({ length: PARTS }, (_, i) => ({ id: body(i), name: `Brett mit einem langen Namen ${i}`, createdBy: "f1", visible: true }));
  const drawing: Drawing = {
    id: "z1", name: "Halle", target: { kind: "component", component: "root" }, way: "base", leftOut: [],
    parts: bodies.map((b, i) => ({ id: `z${10_000 + i}`, number: i + 1, bodies: [b.id], count: 1, size: { kind: "board", length: 100 + i, width: 50, thickness: 10 } })),
    sheets: [{ ...emptySheet("z2"), paper: "A4", landscape: false, list: true }, ...bodies.slice(0, SHEETS).map((b, i) => ({ ...emptySheet(`z${100 + i}`), target: { kind: "body" as const, body: b.id } }))],
  };
  return { ...createEmptyDocument({ rootName: "Halle", documentId: "doc-large" }), format: 11, nextId: 20_000, components: [{ id: "root", name: "Halle", bodies }], drawings: [drawing] };
}

describe("a drawing of two thousand parts", () => {
  it("has a hundred sheets ready in less than a second, each with the right number of pages", async () => {
    const document = new DocumentStore(largeDrawing(), { validate: false }), doc = document.getSnapshot();
    const view = {
      purpose: "commit", pending: false, revision: 1, error: null, steps: [], endedBodies: [],
      bodies: Array.from({ length: PARTS }, (_, i) => ({ id: body(i), meshKey: `m${i}`, kind: "mesh", edges: [] })),
    };
    const answer = {
      revision: 1,
      bodies: Array.from({ length: PARTS }, (_, i) => ({ body: body(i), meshKey: `m${i}`, same: i, size: { kind: "board", length: 100 + i, width: 50, thickness: 10 } })),
    };
    const options = {
      document,
      model: { getView: () => view, subscribe: () => () => undefined, shownDocument: () => doc },
      link: { isReady: () => true, onReady: () => () => undefined, cancel: () => undefined, request: () => ({ id: 1, reply: Promise.resolve({ message: answer, payload: null }) }) },
      measure: async () => measure,
    } as unknown as DrawingServiceOptions;
    const service = new DrawingService(options);
    // The catalogues of all languages and the font are loaded once, whatever is drawn.
    await service.sheetAhead(doc.drawings![0]!, doc.drawings![0]!.sheets[1]!);
    const start = performance.now();
    const sheets = await service.allSheets("z1");
    const took = performance.now() - start;
    service.dispose();
    expect(sheets.map((s) => s.problem)).toEqual(sheets.map(() => undefined));
    const own = sheets[0]!.pages.length, all = own + SHEETS;
    expect(own).toBeGreaterThan(20);
    const says = (scene: (typeof sheets)[number]["pages"][number], text: string) => scene.marks.some((m) => m.kind === "text" && m.text === text);
    expect(says(sheets[0]!.pages[0]!, `1 / ${all}`)).toBe(true);
    expect(says(sheets[1]!.pages[0]!, `${own + 1} / ${all}`)).toBe(true);
    expect(says(sheets[SHEETS]!.pages[0]!, `${all} / ${all}`)).toBe(true);
    expect(took).toBeLessThan(1000);
  });
});

describe("names in a sentence", () => {
  it("each stands once, and of many the first three with the number of the others", () => {
    expect(someNames(german, ["Seite", "Boden", "Seite"])).toBe("Seite, Boden");
    expect(someNames(german, ["A", "B", "C", "D"])).toBe("A, B, C, D");
    expect(someNames(german, Array.from({ length: 30 }, (_, i) => `Teil ${i % 15}`))).toBe("Teil 0, Teil 1, Teil 2 und 12 weitere");
  });
});
