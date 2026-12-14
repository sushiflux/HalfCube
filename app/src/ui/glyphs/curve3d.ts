// The symbol of the 3D curve (toolbar, dialog, browser tree, timeline, the chip of a path or rail): a curve in the function accent rising out of a
// neutral floor seen at a slant, so the curve reads as one that leaves the plane. Own drawing in the 24 px grid, in the scale of ../glyph-scale.ts,
// two-tone like the other construction symbols (glyphs/construction-more.ts): the curve, which the tool makes, in var(--c-fn), the floor in the text
// colour. The layers run tint, coloured stroke, neutral stroke (the curve and the floor do not touch).
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    fnCurve3d: true;
  }
}

const curve3d = {
  fnCurve3d: [
    {"t":"path","a":{"d":"M2.8 16.2L12 21.2L21.2 16.2L12 11.2Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M3.6 11.6C6.2 3.4 10.4 3 12.2 8.2S17.6 12.4 20.4 4.8","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M2.8 16.2L12 21.2L21.2 16.2L12 11.2Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
} as const satisfies GlyphSet;

export default curve3d;
