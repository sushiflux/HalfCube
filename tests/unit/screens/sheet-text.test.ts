// The letters of a sheet on screen stand where they are measured: a sign the font lacks splits a text into runs, and no run may carry a space at its end, because a
// browser drops it and stretches the letters over its room ("2 ×⌀8" instead of "2× ⌀8").
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { SceneText } from "../../../app/src/drawing/types.ts";
import type { SheetPens } from "../../../app/src/screens/main/drawing/sheet-pens.ts";
import { Mark } from "../../../app/src/screens/main/drawing/SheetSvg.tsx";

/** Every letter is ten units wide, so the lengths tell the places. `space`: what the font calls a space; the usual one is a letter of it, the narrow ones are none. */
const pensOf = (space: "space" | "glyph"): SheetPens => ({
  letters: (text) => Array.from(text).map((c) => ({ kind: c === " " ? space : c === "\u2300" ? "sign" : "glyph", code: c.codePointAt(0)!, advance: 10 }) as never),
  unitsPerEm: 100,
  capHeight: 10,
  weights: { regular: 400, bold: 600 },
  checkMark: () => [],
});

const runs = (text: string, pens: SheetPens): { x: number; length: number; text: string }[] => {
  const mark = { kind: "text", owner: { kind: "dimension", id: "d1" }, text, at: { x: 0, y: 0 }, height: 10, bold: false, anchor: "start", upright: false } as unknown as SceneText;
  const html = renderToStaticMarkup(createElement("svg", null, createElement(Mark, { mark, pens, picture: undefined as never })));
  return [...html.matchAll(/<text x="([^"]+)"[^>]*textLength="([^"]+)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({ x: Number(m[1]), length: Number(m[2]), text: m[3]! }));
};

it.each(["space", "glyph"] as const)("sets each run without the spaces at its ends and keeps their room (%s)", (space) => {
  const pens = pensOf(space);
  expect(runs("2× \u23008 × 12 tief", pens)).toEqual([
    { x: 0, length: 20, text: "2×" },
    { x: 40, length: 110, text: "8 × 12 tief" },
  ]);
  expect(runs("\u2300 8 ", pens)).toEqual([{ x: 20, length: 10, text: "8" }]);
});
