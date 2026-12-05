// Symbols of the 3D view's own controls. Tabler Icons (MIT, tabler.io/icons) "flip-horizontal": two triangles mirrored about a dashed middle
// line, the button "Gegenseite" beside the axis navigator (a general UI symbol: no cube, no face, edge or corner). Same 24 px grid as the rest.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    flipSide: true;
  }
}

const common = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2" } as const;

const view = {
  flipSide: [
    { t: "path", a: { ...common, d: "M12 3l0 18" } },
    { t: "path", a: { ...common, d: "M16 7l0 10l5 0l-5 -10" } },
    { t: "path", a: { ...common, d: "M8 7l0 10l-5 0l5 -10" } },
  ],
} as const satisfies GlyphSet;

export default view;
