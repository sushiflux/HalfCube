// The isocurves part of the analysis view (viewport/analysis-lines.ts): one line layer per body and direction, drawn in the colour and weight of the theme's
// line kind of the direction, in the depth slot of the body, restyled with the theme and made again for a body that moved in the list.
import { describe, expect, it } from "vitest";
import { getTheme, modes, themeKeys } from "../../../app/src/theme/themes.ts";
import { createLinesPart, linesDepthSlot } from "../../../app/src/viewport/analysis-lines.ts";
import { bodyDepthSlot } from "../../../app/src/viewport/depth.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";
import type { AnalysisLines } from "../../../app/src/viewport/types.ts";
import { testHost } from "./analysis-host.ts";

const segments = (n: number): Float32Array => Float32Array.from({ length: n * 6 }, (_, i) => i);
const item = (key: string, bodyId: string, look: AnalysisLines["look"], n = 2): AnalysisLines => ({ key, bodyId, look, segments: segments(n) });

function host(order: string[], themeKey = themeKeys[0], mode: (typeof modes)[number] = "light") {
  const { state, host: h } = testHost({ order, style: styleFromTheme(themeKey, mode) });
  return { state, h };
}

describe("the isocurves part", () => {
  it("draws nothing for no content, and counts its segments per direction", () => {
    const { h } = host(["b1"]);
    const part = createLinesPart(h);
    expect(part.info()).toEqual({});
    part.set([item("a:b1:u", "b1", "isocurveU", 3), item("a:b1:v", "b1", "isocurveV", 2)]);
    expect(part.info()).toEqual({ items: 2, uSegments: 3, vSegments: 2 });
    expect(part.group.children).toHaveLength(2);
    part.set([]);
    expect(part.info()).toEqual({});
    expect(part.group.children).toHaveLength(0);
    part.dispose();
  });

  it("replaces what it drew with the next list, nothing of the old one stays", () => {
    const { h } = host(["b1"]);
    const part = createLinesPart(h);
    part.set([item("x", "b1", "isocurveU")]);
    part.set([item("y", "b1", "isocurveV", 5)]);
    expect(part.info()).toEqual({ items: 1, uSegments: 0, vSegments: 5 });
    expect(part.group.children).toHaveLength(1);
    part.dispose();
  });

  it("takes the colour and the weight of the line kind of each direction from the theme, and again after a theme change", () => {
    const { h, state } = host(["b1"]);
    const part = createLinesPart(h);
    part.set([item("u", "b1", "isocurveU"), item("v", "b1", "isocurveV")]);
    expect(state.style.lines.isocurveU.color).not.toBe(state.style.lines.isocurveV.color);
    const colourOf = (index: number): string => {
      const layer = part.group.children[index] as unknown as { children: { material: { color: { getHexString(): string } } }[] };
      return `#${layer.children[0]!.material.color.getHexString()}`;
    };
    expect(colourOf(0)).toBe(state.style.lines.isocurveU.color.toLowerCase());
    expect(colourOf(1)).toBe(state.style.lines.isocurveV.color.toLowerCase());
    state.style = styleFromTheme(themeKeys[1], "dark");
    part.restyle();
    expect(colourOf(0)).toBe(state.style.lines.isocurveU.color.toLowerCase());
    expect(colourOf(1)).toBe(state.style.lines.isocurveV.color.toLowerCase());
    part.dispose();
  });

  it("lies in the depth slot of its body and is made again when the body moves in the list", () => {
    const { h, state } = host(["b1", "b2"]);
    const lines = item("u", "b2", "isocurveU");
    expect(linesDepthSlot(h, lines)).toBe(bodyDepthSlot(1));
    expect(linesDepthSlot(h, item("u", "gone", "isocurveU"))).toBe(bodyDepthSlot(0));
    const part = createLinesPart(h);
    part.set([lines]);
    const before = part.group.children[0];
    part.bodiesChanged();
    expect(part.group.children[0]).toBe(before);
    state.order = ["b2", "b1"];
    part.bodiesChanged();
    expect(part.group.children).toHaveLength(1);
    expect(part.group.children[0]).not.toBe(before);
    expect(part.info()).toEqual({ items: 1, uSegments: 2, vSegments: 0 });
    part.dispose();
  });

  it("has a line kind of its own per direction in every theme and mode, with a weight", () => {
    for (const key of themeKeys) {
      for (const mode of modes) {
        const lines = styleFromTheme(key, mode).lines;
        for (const kind of ["isocurveU", "isocurveV"] as const) {
          expect(lines[kind].color).toMatch(/^#[0-9a-f]{6}$/i);
          expect(lines[kind].width).toBe(getTheme(key).weights[kind]);
          expect(lines[kind].dash).toEqual([]);
        }
      }
    }
  });

  it("is cut by a section with the body it lies on, and only with that one", () => {
    const { state, h } = host(["a", "b"]);
    const part = createLinesPart(h);
    part.set([item("1", "a", "isocurveU"), item("2", "b", "isocurveU")]);
    expect([part.group.children.length, part.cutGroup!.children.length]).toEqual([2, 0]);
    const [ofA, ofB] = part.group.children;
    Object.assign(state, { plane: { point: [0, 0, 0], normal: [1, 0, 0] }, cut: ["a"] });
    part.shownChanged();
    expect([part.group.children, part.cutGroup!.children]).toEqual([[ofB], [ofA]]);
    // What comes while the section is there goes where it belongs at once.
    part.set([item("3", "a", "isocurveV")]);
    expect([part.group.children.length, part.cutGroup!.children.length]).toEqual([0, 1]);
    part.dispose();
  });
});
