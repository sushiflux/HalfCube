// The symbol of "Neue Komponente": the cube of a component with its right corner open and a plus there, drawn with the line of the cube itself.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    newComponent: true;
  }
}

const component = {
  newComponent: [
    {
      t: "path",
      a: { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2", d: "M20 12.5v-5L12 3L4 7.5v9l8 4.5v-9m0 0l8-4.5M12 12L4 7.5M16 19h6m-3-3v6" },
    },
  ],
} as const satisfies GlyphSet;

export default component;
