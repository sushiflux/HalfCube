// Opening a document whose stored values differ from their formulas: the formula counts, the window is told how many values were
// calculated again, the document is clean (nothing the user did), and a file without formulas is opened untouched.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument, Parameter } from "../../../app/src/document/types.ts";
import { catalogues } from "../../../app/src/i18n/core.ts";
import { recalculatedText } from "../../../app/src/model/expression-texts.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { opened, rig } from "./flow-helpers.ts";

const base = (): HalfCubeDocument => createEmptyDocument({ rootName: "Root", documentId: "00000000-0000-4000-8000-0000000000bb" });
const param = (id: string, name: string, value: number, expression: string): Parameter => ({ id, name, value: { value, unit: "mm" }, expression });

describe("opening a document with formulas", () => {
  it("calculates the formulas again, tells the window and leaves the document clean", async () => {
    const r = rig();
    const told: number[] = [];
    r.flow.attachHost({ prepareReplace: async () => undefined, recalculated: (count) => told.push(count) });
    const doc = { ...base(), parameters: [param("q1", "A", 40, "40 mm"), param("q2", "B", 99, "A * 2"), param("q3", "C", 80, "B")] };
    r.bridge.openResults.push(opened());
    r.engine.unpacks.push({ doc });
    expect(await r.flow.open()).toBe("done");
    expect(r.store.getSnapshot().parameters.map((p) => p.value.value)).toEqual([40, 80, 80]);
    expect(told).toEqual([1]);
    expect(r.store.isDirty).toBe(false);
  });

  it("says nothing about a document whose values agree, or one without formulas, and does not change it", async () => {
    const r = rig();
    const told: number[] = [];
    r.flow.attachHost({ prepareReplace: async () => undefined, recalculated: (count) => told.push(count) });
    const doc = { ...base(), parameters: [param("q1", "A", 40, "40 mm"), param("q2", "B", 80, "A * 2")] };
    r.bridge.openResults.push(opened());
    r.engine.unpacks.push({ doc });
    await r.flow.open();
    expect(r.store.getSnapshot().parameters).toEqual(doc.parameters);
    expect(told).toEqual([]);
    const plain = { ...base(), parameters: [param("q1", "A", 99, "40 mm")] };
    r.bridge.openResults.push(opened("tok-3"));
    r.engine.unpacks.push({ doc: plain });
    await r.flow.open();
    // The value of a plain number counts, not the text it came from.
    expect(r.store.getSnapshot().parameters[0]!.value.value).toBe(99);
    expect(told).toEqual([]);
  });
});

describe("the line in the status bar", () => {
  it("is calm and complete in both languages", () => {
    expect(recalculatedText(makeState("de").t, 1)).toBe("Beim Öffnen nachgerechnet: Ein Wert folgt jetzt seiner Formel.");
    expect(recalculatedText(makeState("de").t, 3)).toBe("Beim Öffnen nachgerechnet: 3 Werte folgen jetzt ihrer Formel.");
    expect(recalculatedText(makeState("en").t, 1)).toBe("Recalculated on opening: one value now follows its formula.");
    expect(recalculatedText(makeState("en").t, 3)).toBe("Recalculated on opening: 3 values now follow their formulas.");
    expect(Object.keys(catalogues.de.expression.binding).sort()).toEqual(Object.keys(catalogues.en.expression.binding).sort());
  });
});
