// The symbols of the render workspace, HalfCube's own drawings in the 24 px grid: a picture of a ball (the workspace), the frame of a picture in two shapes, a lens
// with the light that goes through it, and the four shapes a picture can have.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    workspaceRender: true;
    renderFormat: true;
    renderLens: true;
    aspectWide: true;
    aspectClassic: true;
    aspectSquare: true;
    aspectPortrait: true;
  }
}

const round = { strokeLinecap: "round", strokeLinejoin: "round" } as const;
const accent = { fill: "none", stroke: "var(--c-fn,currentColor)" } as const;
const face = (fillOpacity: string) => ({ fill: "currentColor", fillOpacity, stroke: "currentColor" }) as const;
const outline = (d: string) => [{ t: "path", a: { d, strokeWidth: "1.5", ...round }, s: { fill: "none", stroke: "currentColor" } }] as const;

const render = {
  workspaceRender: [
    { t: "path", a: { d: "M3 4.5h18v15H3z", strokeWidth: "1.3", ...round }, s: { fill: "none", stroke: "currentColor" } },
    { t: "circle", a: { cx: "12.4", cy: "11.4", r: "4", strokeWidth: "1.3" }, s: face("0.2") },
    { t: "path", a: { d: "M9.9 10.9A2.6 2.6 0 0 1 12 8.9M10 16.6h7.4", strokeWidth: "1.4", ...round }, s: accent },
  ],
  renderFormat: [
    { t: "path", a: { d: "M3 7h18v10H3z", strokeWidth: "1.3", ...round }, s: face("0.12") },
    { t: "path", a: { d: "M8 3.5h8v17H8z", strokeWidth: "1.3", strokeDasharray: "2.2 2", ...round }, s: accent },
  ],
  renderLens: [
    { t: "path", a: { d: "M12 3.5C15.4 8.6 15.4 15.4 12 20.5C8.6 15.4 8.6 8.6 12 3.5Z", strokeWidth: "1.3", ...round }, s: face("0.2") },
    { t: "path", a: { d: "M3 7.5L12 7.5L21 12L12 16.5L3 16.5", strokeWidth: "1.4", ...round }, s: accent },
  ],
  aspectWide: outline("M3 7h18v10H3z"),
  aspectClassic: outline("M4 6h16v12H4z"),
  aspectSquare: outline("M5 5h14v14H5z"),
  aspectPortrait: outline("M7 3h10v18H7z"),
} as const satisfies GlyphSet;

export default render;
