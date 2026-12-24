// The symbol of the exploded view: a box with its lid lifted off and its side moved away, two short arrows show where they went. Own drawing in the 24 px grid, in
// the body style of the function symbols: faces in the text colour at a low opacity with a 1.3 line, what the function does in the function accent var(--c-fn).
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    fnExplode: true;
  }
}

const explode = {
  fnExplode: [
    {"t":"path","a":{"d":"M3.5 13h10v8h-10z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M3.5 4h10v3.5h-10z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.08","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M17.5 13h3.5v8h-3.5z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.08","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M8.5 11.6L8.5 8.4M6.5 11L8.5 8.4L10.5 11M14.6 17L16.6 17M14 15L16.6 17L14 19","strokeWidth":"1.4","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
  ],
} as const satisfies GlyphSet;

export default explode;
