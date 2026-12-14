// The symbol of "3D drucken": Tabler Icons (MIT, tabler.io/icons) "printer", unchanged, in the same 24 px grid as the rest. Tabler has no
// symbol of a 3D printer; the printer stands for the verb, the label "3D drucken" next to it says which kind.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    printer: true;
  }
}

const common = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2" } as const;

const print = {
  printer: [
    { t: "path", a: { ...common, d: "M17 17h2a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2" } },
    { t: "path", a: { ...common, d: "M17 9V5a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v4" } },
    { t: "path", a: { ...common, d: "M7 15a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-4" } },
  ],
} as const satisfies GlyphSet;

export default print;
