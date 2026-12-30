// The sentence under "fully constrained" in the palette of a sketch: in the 3D view it speaks of the area that can become a body, on a sheet of a drawing of the paper.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { catalogueOf, lookup } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { SketchView } from "../../../app/src/model/index.ts";
import { SHOWN_ROWS } from "../../../app/src/screens/sketch/display-model.ts";

// Loaded through a variable path: the node project of the tests has no JSX setting, Vitest compiles the file itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { SketchPalette } = await load<{ SketchPalette: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/sketch/SketchPalette.tsx");

const nothing = () => undefined;
const full = { points: [{ id: "p1", x: 0, y: 0 }], lines: [{ id: "l1", p1: "p1", p2: "p1" }], circles: [], arcs: [], ellipses: [], ellipseArcs: [], splines: [], conics: [], texts: [], constraints: [], dimensions: [], dof: 0, status: "solved", conflicting: [], redundant: [], entityStates: {} } as unknown as SketchView;
const shown = Object.fromEntries(SHOWN_ROWS.map((r) => [r.key, true]));
const words = (rows?: typeof SHOWN_ROWS): string =>
  renderToStaticMarkup(createElement(SketchPalette, { view: full, drawing: false, colour: "green", shown, onShow: nothing, rows, selection: [], onLineType: nothing, onFinish: nothing, finishing: false, head: null }));

it("says what a fully constrained sketch means where it lies", () => {
  const texts = catalogueOf(i18n.getState().language), body = lookup(texts, "sketch.status.fullWhy"), paper = lookup(texts, "main.drawingSheetSketch.fullWhy");
  expect(body).not.toBe(paper);
  expect(words()).toContain('data-status="full"');
  expect([words().includes(body), words().includes(paper)]).toEqual([true, false]);
  expect([words(SHOWN_ROWS.slice(0, 2)).includes(body), words(SHOWN_ROWS.slice(0, 2)).includes(paper)]).toEqual([false, true]);
});
