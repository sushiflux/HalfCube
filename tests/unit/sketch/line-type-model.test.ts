// The line type choice of the sketch palette (screens/sketch/line-type-model.ts): which selected elements it acts on, what type they have
// together and whether a centre line is possible; and what the palette shows of it (rendered to static markup, no browser).
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { SHOWN_ALL, SHOWN_ROWS } from "../../../app/src/screens/sketch/display-model.ts";
import { lineTypeChoice } from "../../../app/src/screens/sketch/line-type-model.ts";
import { FakeEditor } from "./fakes.ts";

// The component is loaded through a variable path: the node project of the tests has no JSX setting, Vitest compiles the file itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { SketchPalette } = await load<{ SketchPalette: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/sketch/SketchPalette.tsx");

function view() {
  const editor = new FakeEditor();
  editor.seed({ points: [["p1", 0, 0], ["p2", 10, 0]], lines: [["l1", "p1", "p2"], ["l2", "p1", "p2"], ["l3", "p1", "p2"]], circles: [["c1", "p1", 5]] });
  const v = editor.getView();
  v.lines[1] = { ...v.lines[1]!, construction: true };
  v.lines[2] = { ...v.lines[2]!, construction: true, role: "centerline" };
  return v;
}

describe("lineTypeChoice", () => {
  it("is null when nothing selected has a line type: nothing, points, constraints, dimensions", () => {
    const v = view();
    expect(lineTypeChoice(v, [])).toBeNull();
    expect(lineTypeChoice(v, ["p1", "k1", "d1", "nope"])).toBeNull();
  });

  it("reads the type of one element: normal, construction and centre line", () => {
    const v = view();
    expect(lineTypeChoice(v, ["l1"])).toEqual({ ids: ["l1"], current: "normal", canCenterline: true });
    expect(lineTypeChoice(v, ["l2"])).toEqual({ ids: ["l2"], current: "construction", canCenterline: true });
    expect(lineTypeChoice(v, ["l3"])).toEqual({ ids: ["l3"], current: "centerline", canCenterline: true });
  });

  it("keeps only the elements that have a type, once each, in the order of the selection", () => {
    const v = view();
    expect(lineTypeChoice(v, ["l2", "p1", "l1", "l2"])).toEqual({ ids: ["l2", "l1"], current: "mixed", canCenterline: true });
  });

  it("is one type when every element has it, mixed when they differ (a centre line is not just a construction line)", () => {
    const v = view();
    expect(lineTypeChoice(v, ["l2", "l2"])!.current).toBe("construction");
    expect(lineTypeChoice(v, ["l2", "l3"])!.current).toBe("mixed");
  });

  it("a circle (or any curve that is no line) has a type but cannot be a centre line, and takes the whole selection with it", () => {
    const v = view();
    expect(lineTypeChoice(v, ["c1"])).toEqual({ ids: ["c1"], current: "normal", canCenterline: false });
    expect(lineTypeChoice(v, ["l1", "c1"])).toEqual({ ids: ["l1", "c1"], current: "normal", canCenterline: false });
  });
});

describe("the palette", () => {
  i18n.setLanguage("de");
  const render = (selection: string[]) =>
    renderToStaticMarkup(
      createElement(SketchPalette, {
        name: "Skizze1",
        planeLabel: "Oben (XY)",
        view: view(),
        drawing: false,
        colour: "green",
        shown: SHOWN_ALL,
        onShow: () => undefined,
        selection,
        onLineType: () => undefined,
        onFinish: () => undefined,
        finishing: false,
      }),
    );
  /** The attributes of the line type button of a type. */
  const button = (html: string, type: string): string => new RegExp(`<button[^>]*data-testid="line-type-${type}"[^>]*>`).exec(html)![0];

  it("has the six display checkboxes, all checked, in their words", () => {
    const html = render([]);
    for (const row of SHOWN_ROWS) expect(html).toMatch(new RegExp(`<input[^>]*data-testid="${row.testId}"[^>]*checked`));
    for (const word of ["Abhängigkeiten", "Maße", "Profil", "Punkte", "Hilfsgeometrie", "Projizierte Geometrie"]) expect(html).toContain(word);
  });

  it("has the choice always, with the three types in their words", () => {
    const html = render([]);
    expect(html).toContain('data-testid="line-type-section"');
    expect(html).toContain("Linienart");
    for (const word of ["Standard", "Hilfslinie", "Mittellinie"]) expect(html).toContain(word);
  });

  it("is off while nothing with a line type is selected: every choice disabled, none active", () => {
    const html = render(["p1"]);
    for (const type of ["normal", "construction", "centerline"]) {
      expect(button(html, type)).toContain("disabled");
      expect(button(html, type)).toContain('aria-checked="false"');
    }
  });

  it("marks the type of the selection as the active one", () => {
    expect(button(render(["l1"]), "normal")).toContain('aria-checked="true"');
    expect(button(render(["l2"]), "construction")).toContain('aria-checked="true"');
    expect(button(render(["l3"]), "centerline")).toContain('aria-checked="true"');
    expect(button(render(["l1"]), "construction")).not.toContain("disabled");
  });

  it("a mixed selection has no active type, and every type can be chosen", () => {
    const html = render(["l1", "l2"]);
    for (const type of ["normal", "construction", "centerline"]) {
      expect(button(html, type)).toContain('aria-checked="false"');
      expect(button(html, type)).not.toContain("disabled");
    }
  });

  it("does not offer the centre line when something selected is no line, and says why", () => {
    const html = render(["l1", "c1"]);
    expect(button(html, "centerline")).toContain("disabled");
    expect(button(html, "normal")).not.toContain("disabled");
    expect(html).toContain("Nur Linien können Mittellinien sein.");
  });
});
