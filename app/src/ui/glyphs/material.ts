// Symbols of the material tools: physical material, appearance, manage materials and bill of materials. Own drawings in the 24 px grid, in the scale of
// ../glyph-scale.ts and two-tone like the other tool symbols (what the tool makes is in the function accent var(--c-fn), the rest in the text colour),
// with the same layer order: tints, coloured strokes, neutral strokes, points last. The appearance symbol is the one exception: it shows four real
// paint colours through the fixed tokens var(--c-pal-*) with a thin rim each var(--c-pal-*-rim) (theme/themes.ts, symbolColours).
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    fnMaterial: true;
    fnAppearance: true;
    fnMaterials: true;
    fnBom: true;
  }
}

const material = {
  // Physical material: a three by three lattice of fine neutral lines, the nodes in the accent (the structure of the stuff).
  fnMaterial: [
    {"t":"circle","a":{"cx":"5","cy":"5","r":"1.6"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
    {"t":"circle","a":{"cx":"5","cy":"12","r":"1.6"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
    {"t":"circle","a":{"cx":"5","cy":"19","r":"1.6"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
    {"t":"circle","a":{"cx":"12","cy":"5","r":"1.6"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
    {"t":"circle","a":{"cx":"12","cy":"12","r":"1.6"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
    {"t":"circle","a":{"cx":"12","cy":"19","r":"1.6"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
    {"t":"circle","a":{"cx":"19","cy":"5","r":"1.6"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
    {"t":"circle","a":{"cx":"19","cy":"12","r":"1.6"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
    {"t":"circle","a":{"cx":"19","cy":"19","r":"1.6"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
    {"t":"path","a":{"d":"M5 5L19 5M5 5L5 19M5 12L19 12M12 5L12 19M5 19L19 19M19 5L19 19","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Appearance: a painter's palette with four dabs of real colour (red, yellow, green, blue), each with a thin rim; the only symbol with several colours besides the overlap check.
  fnAppearance: [
    {"t":"path","a":{"d":"M2.5 12.2C2.5 6.4 7.2 2.6 12.8 2.8C18.4 3 22.1 7 21.5 11.2C21.1 14.1 18.3 14.7 16.2 15.2C14.1 15.8 14.4 17.6 13.6 19.2C12.3 21.8 7.6 21.6 4.9 18.4C3.3 16.6 2.5 14.5 2.5 12.2Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"circle","a":{"cx":"6.5","cy":"12","r":"2.08","strokeWidth":"0.75"},"s":{"fill":"var(--c-pal-red,currentColor)","stroke":"var(--c-pal-red-rim,currentColor)"}},
    {"t":"circle","a":{"cx":"9.4","cy":"6.9","r":"2.08","strokeWidth":"0.75"},"s":{"fill":"var(--c-pal-yellow,currentColor)","stroke":"var(--c-pal-yellow-rim,currentColor)"}},
    {"t":"circle","a":{"cx":"15","cy":"6.5","r":"2.08","strokeWidth":"0.75"},"s":{"fill":"var(--c-pal-green,currentColor)","stroke":"var(--c-pal-green-rim,currentColor)"}},
    {"t":"circle","a":{"cx":"18","cy":"11","r":"2.08","strokeWidth":"0.75"},"s":{"fill":"var(--c-pal-blue,currentColor)","stroke":"var(--c-pal-blue-rim,currentColor)"}},
    {"t":"path","a":{"d":"M2.5 12.2C2.5 6.4 7.2 2.6 12.8 2.8C18.4 3 22.1 7 21.5 11.2C21.1 14.1 18.3 14.7 16.2 15.2C14.1 15.8 14.4 17.6 13.6 19.2C12.3 21.8 7.6 21.6 4.9 18.4C3.3 16.6 2.5 14.5 2.5 12.2Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M8.3 16.8A1.5 1.5 0 1 0 11.3 16.8A1.5 1.5 0 1 0 8.3 16.8Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Manage materials: three list rows, each with a small tinted ball in front of a neutral name line.
  fnMaterials: [
    {"t":"path","a":{"d":"M3.5 6.5A2.5 2.5 0 1 0 8.5 6.5A2.5 2.5 0 1 0 3.5 6.5Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.2","stroke":"none"}},
    {"t":"path","a":{"d":"M3.5 12A2.5 2.5 0 1 0 8.5 12A2.5 2.5 0 1 0 3.5 12Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.45","stroke":"none"}},
    {"t":"path","a":{"d":"M3.5 17.5A2.5 2.5 0 1 0 8.5 17.5A2.5 2.5 0 1 0 3.5 17.5Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.7","stroke":"none"}},
    {"t":"path","a":{"d":"M3.5 6.5A2.5 2.5 0 1 0 8.5 6.5A2.5 2.5 0 1 0 3.5 6.5Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M3.5 12A2.5 2.5 0 1 0 8.5 12A2.5 2.5 0 1 0 3.5 12Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M3.5 17.5A2.5 2.5 0 1 0 8.5 17.5A2.5 2.5 0 1 0 3.5 17.5Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M11 6.5H21M11 12H21M11 17.5H21","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Bill of materials: a table with a tinted header row and a neutral grid.
  fnBom: [
    {"t":"path","a":{"d":"M3.5 3.5H20.5V8.5H3.5Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.4","stroke":"none"}},
    {"t":"path","a":{"d":"M3.5 3.5H20.5V20.5H3.5Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M3.5 8.5H20.5M3.5 14.5H20.5M10 3.5V20.5","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
} as const satisfies GlyphSet;

export default material;
