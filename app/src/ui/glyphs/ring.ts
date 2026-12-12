// Symbols of the ring menu that no tool of the toolbar owns. Tabler Icons (MIT, tabler.io/icons): "repeat" (two arrows in a loop, the centre of the ring:
// repeat the last action), "focus-centered" (corner marks around a point: look at the sketch's plane) and "circle-dashed" (a dashed circle: toggle
// construction geometry). General UI symbols in the same 24 px grid as the rest.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    repeat: true;
    focusCentered: true;
    circleDashed: true;
  }
}

const common = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2" } as const;

const ring = {
  repeat: [{ t: "path", a: { ...common, d: "M4 12V9a3 3 0 0 1 3-3h13m-3-3l3 3l-3 3m3 3v3a3 3 0 0 1-3 3H4m3 3l-3-3l3-3" } }],
  focusCentered: [{ t: "path", a: { ...common, d: "M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0M4 8V6a2 2 0 0 1 2-2h2M4 16v2a2 2 0 0 0 2 2h2m8-16h2a2 2 0 0 1 2 2v2m-4 12h2a2 2 0 0 0 2-2v-2" } }],
  circleDashed: [
    {
      t: "path",
      a: {
        ...common,
        d: "M8.56 3.69a9 9 0 0 0-2.92 1.95M3.69 8.56A9 9 0 0 0 3 12m.69 3.44a9 9 0 0 0 1.95 2.92m2.92 1.95A9 9 0 0 0 12 21m3.44-.69a9 9 0 0 0 2.92-1.95m1.95-2.92A9 9 0 0 0 21 12m-.69-3.44a9 9 0 0 0-1.95-2.92m-2.92-1.95A9 9 0 0 0 12 3",
      },
    },
  ],
} as const satisfies GlyphSet;

export default ring;
