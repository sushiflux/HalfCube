// Symbols of a part that comes from a file, drawn for HalfCube in the 24 px grid: a sheet with a cube on it (the part is that of a file), and the filled sheet with an
// arrow down (the file has a newer state). The arrow is cut out of the filled sheet in the colour of the ground, which a row sets as --hc-glyph-ground.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    linkedFile: true;
    linkedFileNew: true;
  }
}

const line = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;

const linked = {
  linkedFile: [
    { t: "path", a: { ...line, strokeWidth: "1.7", d: "M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5zM13.5 3v5.5H19" } },
    { t: "path", a: { ...line, strokeWidth: "1.3", d: "M12 10.8l3.4 1.9v3.8L12 18.4l-3.4-1.9v-3.8zM8.6 12.7l3.4 1.9l3.4-1.9M12 14.6v3.8" } },
  ],
  linkedFileNew: [
    { t: "path", a: { fill: "currentColor", d: "M13 2.6H7a2.4 2.4 0 0 0-2.4 2.4v14a2.4 2.4 0 0 0 2.4 2.4h10a2.4 2.4 0 0 0 2.4-2.4V9z" } },
    { t: "path", a: { ...line, stroke: "none", strokeWidth: "2", d: "M12 8.6v8.2M8.7 13.7L12 17l3.3-3.3" }, s: { stroke: "var(--hc-glyph-ground, var(--c-surface))" } },
  ],
} as const satisfies GlyphSet;

export default linked;
