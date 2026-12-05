// Symbols of references to things in the model: the link that is broken (a dialog field whose chosen face, edge or body is gone).
// Tabler Icons (MIT, tabler.io/icons) "link", struck through, in the same 24 px grid as the rest.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    linkOff: true;
  }
}

const reference = {
  linkOff: [
    {
      t: "path",
      a: {
        fill: "none",
        stroke: "currentColor",
        strokeLinecap: "round",
        strokeLinejoin: "round",
        strokeWidth: "2",
        d: "m9 15l6-6m-4-3l.463-.536a5 5 0 0 1 7.071 7.072L18 13m-5 5l-.397.534a5.07 5.07 0 0 1-7.127 0a4.97 4.97 0 0 1 0-7.071L6 11M3 3l18 18",
      },
    },
  ],
} as const satisfies GlyphSet;

export default reference;
