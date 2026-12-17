// What the menu entry "Durchsichtigkeit" works on and says: the bodies a right-click stands for, the shown value, the note, the slider's arithmetic.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Body, HalfCubeDocument } from "../../../app/src/document/types.ts";
import {
  bodiesOfRef,
  bodiesOfSelection,
  chooseTargets,
  namedValues,
  noteFor,
  percentText,
  placeMenu,
  sliderFraction,
  sliderKey,
  startValueFromMixed,
  summaryOfBodies,
  valueAtFraction,
} from "../../../app/src/screens/main/transparency-model.ts";

const body = (id: string, extra: Partial<Body> = {}): Body => ({ id, name: `K${id}`, createdBy: "f1", visible: true, ...extra });
const doc: HalfCubeDocument = {
  ...createEmptyDocument({ rootName: "Teil", documentId: "doc-tm" }),
  components: [
    { id: "root", name: "Teil", bodies: [body("b1", { transparency: 50 }), body("b2")] },
    { id: "c2", name: "Halter", bodies: [body("b3", { transparency: 25 })] },
  ],
};

describe("the bodies a thing in the view stands for", () => {
  it("a body, a face or an edge stands for its body; a component for all its bodies; nothing else for any", () => {
    expect(bodiesOfRef(doc, { kind: "body", bodyId: "b2" })).toEqual(["b2"]);
    expect(bodiesOfRef(doc, { kind: "face", bodyId: "b3", faceId: 4 })).toEqual(["b3"]);
    expect(bodiesOfRef(doc, { kind: "edge", bodyId: "b1", edgeId: 0 })).toEqual(["b1"]);
    expect(bodiesOfRef(doc, { kind: "component", componentId: "root" })).toEqual(["b1", "b2", "b3"]);
    expect(bodiesOfRef(doc, { kind: "component", componentId: "c2" })).toEqual(["b3"]);
    expect(bodiesOfRef(doc, { kind: "body", bodyId: "gone" })).toEqual([]);
    expect(bodiesOfRef(doc, { kind: "plane", plane: "xy" })).toEqual([]);
    expect(bodiesOfRef(doc, { kind: "sketch", sketchId: "f1", entityId: 1 })).toEqual([]);
  });

  it("a selection stands for each of its bodies once, in document order", () => {
    expect(bodiesOfSelection(doc, [{ kind: "face", bodyId: "b3", faceId: 1 }, { kind: "body", bodyId: "b1" }, { kind: "face", bodyId: "b1", faceId: 2 }])).toEqual(["b1", "b3"]);
    expect(bodiesOfSelection(doc, [])).toEqual([]);
  });
});

describe("which bodies the menu is for", () => {
  it("the whole selection when the click is part of a selection of several, otherwise the click alone", () => {
    expect(chooseTargets(["b2"], ["b1", "b2", "b3"])).toEqual(["b1", "b2", "b3"]);
    expect(chooseTargets(["b2"], ["b1", "b3"])).toEqual(["b2"]);
    expect(chooseTargets(["b2"], ["b2"])).toEqual(["b2"]);
    expect(chooseTargets(["b2"], [])).toEqual(["b2"]);
  });
});

describe("what the bodies show", () => {
  it("one value, or mixed", () => {
    expect(summaryOfBodies(doc, ["b1"])).toEqual({ kind: "single", value: 50 });
    expect(summaryOfBodies(doc, ["b2"])).toEqual({ kind: "single", value: 0 });
    expect(summaryOfBodies(doc, ["b1", "b2", "b3"])).toEqual({ kind: "mixed", values: [0, 25, 50] });
    expect(summaryOfBodies(doc, [])).toEqual({ kind: "none" });
  });

  it("lists the single values with the names, in document order", () => {
    expect(namedValues(doc, ["b3", "b1", "b2"])).toEqual([{ name: "Kb1", value: 50 }, { name: "Kb2", value: 0 }, { name: "Kb3", value: 25 }]);
  });

  it("chooses the note: a changed value first, then mixed, then the component, then the rest", () => {
    expect(noteFor({ pending: true, mixed: true, component: true })).toBe("pending");
    expect(noteFor({ pending: false, mixed: true, component: true })).toBe("mixed");
    expect(noteFor({ pending: false, mixed: false, component: true })).toBe("component");
    expect(noteFor({ pending: false, mixed: false, component: false })).toBe("rest");
  });

  it("writes a percentage", () => {
    expect(percentText(50)).toBe("50 %");
  });
});

describe("the slider", () => {
  it("maps values to places and places to values in steps of 5, inside 0 to 90", () => {
    expect(sliderFraction(0)).toBe(0);
    expect(sliderFraction(90)).toBe(1);
    expect(sliderFraction(45)).toBe(0.5);
    expect(valueAtFraction(0)).toBe(0);
    expect(valueAtFraction(1)).toBe(90);
    expect(valueAtFraction(0.5)).toBe(45);
    expect(valueAtFraction(-3)).toBe(0);
    expect(valueAtFraction(7)).toBe(90);
    expect(valueAtFraction(Number.NaN)).toBe(0);
    for (let f = 0; f <= 1; f += 0.013) expect(valueAtFraction(f) % 5).toBe(0);
  });

  it("steps by arrows, jumps by Page and Home and End, and ignores other keys", () => {
    expect(sliderKey("ArrowRight", 50)).toBe(55);
    expect(sliderKey("ArrowUp", 50)).toBe(55);
    expect(sliderKey("ArrowLeft", 50)).toBe(45);
    expect(sliderKey("ArrowDown", 50)).toBe(45);
    expect(sliderKey("PageUp", 50)).toBe(60);
    expect(sliderKey("PageDown", 50)).toBe(40);
    expect(sliderKey("Home", 50)).toBe(0);
    expect(sliderKey("End", 50)).toBe(90);
    expect(sliderKey("ArrowRight", 90)).toBe(90);
    expect(sliderKey("ArrowLeft", 0)).toBe(0);
    expect(sliderKey("a", 50)).toBeNull();
    expect(sliderKey("Enter", 50)).toBeNull();
  });

  it("leaves the mixed state beside the values it showed", () => {
    expect(startValueFromMixed("ArrowRight", [0, 25, 50])).toBe(55);
    expect(startValueFromMixed("ArrowLeft", [10, 25, 50])).toBe(5);
    expect(startValueFromMixed("Home", [10, 25])).toBe(0);
    expect(startValueFromMixed("End", [10, 25])).toBe(90);
    expect(startValueFromMixed("x", [10, 25])).toBeNull();
  });
});

describe("where the menu stands", () => {
  const root = { width: 252, height: 40 };
  const sub = { width: 292, height: 200 };
  const win = { width: 1440, height: 900 };

  it("puts the entry at the pointer and the block to its right, its header level with the entry", () => {
    const p = placeMenu({ x: 300, y: 300 }, root, sub, win);
    expect(p.root).toEqual({ left: 300, top: 300 });
    expect(p.sub.left).toBe(300 + 252 - 2);
    expect(p.sub.top).toBe(299);
  });

  it("puts the block to the left of the entry when the window ends on the right", () => {
    const p = placeMenu({ x: 1300, y: 300 }, root, sub, win);
    expect(p.root.left).toBe(win.width - root.width - 8);
    expect(p.sub.left).toBe(p.root.left - sub.width + 2);
    expect(p.sub.left).toBeGreaterThanOrEqual(8);
  });

  it("keeps both inside the window at the lower and the upper edge", () => {
    const low = placeMenu({ x: 300, y: 880 }, root, sub, win);
    expect(low.root.top + root.height).toBeLessThanOrEqual(win.height - 8);
    expect(low.sub.top + sub.height).toBeLessThanOrEqual(win.height - 8);
    const high = placeMenu({ x: -50, y: -50 }, root, sub, win);
    expect(high.root).toEqual({ left: 8, top: 8 });
    expect(high.sub.top).toBeGreaterThanOrEqual(8);
  });
});
