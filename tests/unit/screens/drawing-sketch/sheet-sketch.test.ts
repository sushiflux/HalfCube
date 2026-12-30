// The sketch on a sheet in the window: where a click puts it, what a finished one offers to the pointer, which tools it has, and that leaving waits for its end.
import { describe, expect, it, vi } from "vitest";
import type { DrawingSheet, DrawingSheetSketch, SketchData } from "../../../../app/src/document/types.ts";
import { buildScene } from "../../../../app/src/drawing/scene.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../../app/src/i18n/core.ts";
import { viewOnPaper } from "../../../../app/src/screens/main/drawing/edit/sheet-geometry.ts";
import { sheetNotices } from "../../../../app/src/screens/main/drawing/drawing-words.ts";
import { carrierAt, carriersOf, tagSpot } from "../../../../app/src/screens/main/drawing/sketch/carriers.ts";
import { afterSheetSketch, finishSheetSketch } from "../../../../app/src/screens/main/drawing/sketch/finish-first.ts";
import { finishedSketches } from "../../../../app/src/screens/main/drawing/sketch/finished.ts";
import { placeWords, sketchName } from "../../../../app/src/screens/main/drawing/sketch/sketch-names.ts";
import { offeredOnSheet } from "../../../../app/src/screens/sketch/sheet-tools.ts";
import { SketchSession } from "../../../../app/src/screens/sketch/session.ts";
import { FakeEditor, FakeLayer } from "../../sketch/fakes.ts";
import { inputFor, storedSheet } from "../../drawing/sheet-helpers.ts";

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const { sheet, input } = storedSheet("worktop");
const scene = buildScene(input);
const middle = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

describe("where a new sketch goes", () => {
  const carrier = carriersOf(sheet, scene).find((c) => c.view !== null)!;
  const view = { id: carrier.view!, box: carrier.box };

  it("on the view under the pointer, beside it on the paper", () => {
    expect(carrierAt(middle(view.box), sheet, scene)).toMatchObject({ carrier: { view: view.id } });
    expect(carrierAt({ x: 1, y: 1 }, sheet, scene)).toMatchObject({ carrier: { view: null } });
  });

  it("not on a view that cannot carry one: the paper is offered and the reason is given", () => {
    const tilted: DrawingSheet = { ...sheet, views: sheet.views.map((v) => (v.id === view.id ? { ...v, kind: "pictorial" as const } : v)) };
    expect(carrierAt(middle(view.box), tilted, scene)).toMatchObject({ carrier: { view: null }, refused: { view: view.id, reason: "pictorial" } });
    expect(carriersOf(tilted, scene).map((c) => c.view)).not.toContain(view.id);
  });

  it("the keyboard reaches the paper and every carrier once", () => {
    const all = carriersOf(sheet, scene).map((c) => c.view);
    expect(all[0]).toBeNull();
    expect(new Set(all).size).toBe(all.length);
  });

  it("its name covers none of the places that are kept clear when there is room", () => {
    const size = { width: 30, height: 6 }, first = tagSpot(carrier, size, scene, []);
    const second = tagSpot(carrier, size, scene, [{ ...first, ...size }]);
    const apart = second.x + size.width <= first.x || first.x + size.width <= second.x || second.y + size.height <= first.y || first.y + size.height <= second.y;
    expect(apart).toBe(true);
  });
});

const data = (construction: boolean): SketchData => ({
  points: [{ id: "p1", x: 20, y: 20 }, { id: "p2", x: 60, y: 20 }],
  lines: [{ id: "l1", p1: "p1", p2: "p2", construction }],
  circles: [],
  constraints: [],
});
const finished = (...sketches: DrawingSheetSketch[]) => {
  const input = inputFor("worktop", { ...sheet, sketches }), made = buildScene(input);
  return finishedSketches(input.sheet, made, input, (view) => viewOnPaper(made, input, view));
};

describe("finished sketches", () => {
  it("a drawn one is found on its line, one of construction lines stays reachable but pale", () => {
    const [drawn, pale] = finished({ id: "z90", sketch: data(false) }, { id: "z91", sketch: data(true) });
    expect(drawn).toMatchObject({ id: "z90", number: 1, shown: "drawn", lost: false });
    expect(pale).toMatchObject({ id: "z91", number: 2, shown: "pale" });
    expect(drawn!.d).not.toBe("");
    expect(pale!.d).toBe(drawn!.d);
  });

  it("says how many dimensions have nothing to draw, only while they are to be shown", () => {
    const distance = (id: string, kind: "distanceX" | "distanceY", value: number) => ({ id, kind, refs: ["p1", "p2"], value: { value, unit: "mm" as const }, driving: true, label: { x: 0, y: 10 } });
    const sketch: SketchData = { ...data(false), constraints: [distance("d1", "distanceX", 40), distance("d2", "distanceY", 0)] };
    expect(finished({ id: "z90", sketch, showDimensions: true })[0]!.undrawn).toBe(1);
    expect(finished({ id: "z90", sketch })[0]!.undrawn).toBe(0);
  });

  it("one that is tied to a view is clicked where its edges are now, a lost one where it was", () => {
    const view = carriersOf(sheet, scene).find((c) => c.view !== null)!.view!;
    const entry: DrawingSheetSketch = { id: "z90", view, sketch: data(false) };
    const own = inputFor("worktop", { ...sheet, sketches: [entry] });
    const moved = { ...data(false), points: data(false).points.map((p) => ({ ...p, y: p.y + 100 })) };
    const at = (state: "ok" | "lost") => {
      const input = { ...own, answers: { ...own.answers, sketches: new Map([["z90", { state, sketch: state === "ok" ? moved : entry.sketch, refs: [], gone: new Set<string>() }]]) } };
      const made = buildScene(input);
      return finishedSketches(input.sheet, made, input, (id) => viewOnPaper(made, input, id))[0]!;
    };
    const now = at("ok"), before = at("lost");
    expect(now.box.y).toBeLessThan(before.box.y - 1);
    expect([now.lost, before.lost]).toEqual([false, true]);
  });

  it("are counted by their place on the sheet, and a new one comes last", () => {
    const own = { ...sheet, sketches: [{ id: "z90", sketch: data(false) }] };
    expect(sketchName(de, own, "z90")).toBe("Skizze 1");
    expect(sketchName(de, own, "z95")).toBe("Skizze 2");
    expect(placeWords(de, own, undefined).phrase).toMatch(/Papier/);
  });
});

describe("what is wrong with a sketch", () => {
  it("is told once for a view, as an error", () => {
    const warnings = (["sketchLost", "sketchUnsolved", "sketchUnknown"] as const).flatMap((kind) => [{ kind, sketch: "z90", view: "z2" }, { kind, sketch: "z91", view: "z2" }]);
    const notices = sheetNotices(de, { ...scene, warnings: [...warnings, { kind: "sketchNoView", sketch: "z90", view: "z2", reason: "pictorial" }] }, () => "Vorderansicht");
    expect(notices).toHaveLength(4);
    for (const n of notices) {
      expect(n.tone).toBe("error");
      expect(n.text).toContain("Vorderansicht");
    }
  });
});

describe("the tools on a sheet", () => {
  const session = (offers?: typeof offeredOnSheet) => {
    const editor = new FakeEditor(), onNotOffered = vi.fn<() => void>();
    return {
      onNotOffered,
      session: new SketchSession({
        editor,
        layer: new FakeLayer(editor),
        options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
        reject: () => Promise.resolve("cancel"),
        decimalComma: false,
        settings: () => ({ lengthUnit: "mm" }),
        ...(offers ? { offers, onNotOffered, formulas: false } : {}),
      }),
    };
  };

  it("a tool the sheet does not have is not started and says so; in the part it is", () => {
    const on = session(offeredOnSheet);
    on.session.setTool("line");
    on.session.setTool("offset");
    expect(on.session.getState().tool).toBe("line");
    expect(on.onNotOffered).toHaveBeenCalledOnce();
    const part = session();
    part.session.setTool("offset");
    expect(part.session.getState().tool).toBe("offset");
  });
});

describe("finishing first", () => {
  it("goes on at once without a sketch, and after its end with one, even when that fails", async () => {
    const then = vi.fn<() => void>();
    afterSheetSketch({ sheetSketch: null, finishSketch: () => Promise.reject(new Error("never asked")) }, then);
    expect(then).toHaveBeenCalledOnce();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await finishSheetSketch({ sheetSketch: {} as never, finishSketch: () => Promise.reject(new Error("engine gone")) });
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
