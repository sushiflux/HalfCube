// The symbols of "report a bug": Tabler Icons (MIT, tabler.io/icons) "bug" and "send", unchanged, in the same 24 px grid as the rest.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    bug: true;
    send: true;
  }
}

const common = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2" } as const;

const report = {
  bug: [
    { t: "path", a: { ...common, d: "M9 9v-1a3 3 0 0 1 6 0v1" } },
    { t: "path", a: { ...common, d: "M8 9h8a6 6 0 0 1 1 3v3a5 5 0 0 1-10 0v-3a6 6 0 0 1 1-3" } },
    { t: "path", a: { ...common, d: "M3 13h4M17 13h4M12 20v-6M4 19l3.35-2M20 19l-3.35-2M4 7l3.75 2.4M20 7l-3.75 2.4" } },
  ],
  send: [
    { t: "path", a: { ...common, d: "M10 14l11-11" } },
    { t: "path", a: { ...common, d: "M21 3l-6.5 18a.55.55 0 0 1-1 0l-3.5-7l-7-3.5a.55.55 0 0 1 0-1l18-6.5" } },
  ],
} as const satisfies GlyphSet;

export default report;
