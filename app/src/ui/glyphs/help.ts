// The symbols of the help: Tabler Icons (MIT, tabler.io/icons) "book" (the manual), "external-link" (open in the browser), "list" (the contents) and
// "help" (the question mark of the hints), unchanged, in the same 24 px grid as the rest.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    book: true;
    externalLink: true;
    list: true;
    help: true;
  }
}

const common = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2" } as const;

const help = {
  book: [{ t: "path", a: { ...common, d: "M3 19a9 9 0 0 1 9 0a9 9 0 0 1 9 0M3 6a9 9 0 0 1 9 0a9 9 0 0 1 9 0M3 6v13m9-13v13m9-13v13" } }],
  externalLink: [{ t: "path", a: { ...common, d: "M12 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6m-7 1l9-9m-5 0h5v5" } }],
  list: [{ t: "path", a: { ...common, d: "M9 6h11M9 12h11M9 18h11M5 6v.01M5 12v.01M5 18v.01" } }],
  help: [
    { t: "path", a: { ...common, d: "M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0" } },
    { t: "path", a: { ...common, d: "M12 17v.01" } },
    { t: "path", a: { ...common, d: "M12 13.5a1.5 1.5 0 0 1 1 -1.5a2.6 2.6 0 1 0 -3 -4" } },
  ],
} as const satisfies GlyphSet;

export default help;
