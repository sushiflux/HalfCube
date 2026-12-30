// The symbols of films in the render workspace, HalfCube's own drawings in the 24 px grid: a part that turns on its plate, and the two ways it can turn.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    turntable: true;
    turnLeft: true;
    turnRight: true;
  }
}

const round = { strokeLinecap: "round", strokeLinejoin: "round" } as const;
const accent = { fill: "none", stroke: "var(--c-fn,currentColor)" } as const;
const line = { fill: "none", stroke: "currentColor" } as const;

const film = {
  turntable: [
    { t: "path", a: { d: "M12 3l5.2 2.6v6L12 14.2l-5.2-2.6v-6z", strokeWidth: "1.3", ...round }, s: { fill: "currentColor", fillOpacity: "0.12", stroke: "currentColor" } },
    { t: "path", a: { d: "M6.8 5.6L12 8.2l5.2-2.6M12 8.2v6", strokeWidth: "1.3", ...round }, s: line },
    { t: "path", a: { d: "M4.6 12.4C2.9 13.3 2 14.4 2 15.5c0 2.8 4.5 5 10 5 4.6 0 8.5-1.5 9.6-3.7", strokeWidth: "1.5", ...round }, s: accent },
    { t: "path", a: { d: "M22.6 13.4l-.8 3.7-3.6-.9", strokeWidth: "1.5", ...round }, s: accent },
  ],
  turnLeft: [{ t: "path", a: { d: "M4 9a8.5 5 0 1 0 5-3.6M12.4 3 8.8 5.5l2.7 3.4", strokeWidth: "1.6", ...round }, s: line }],
  turnRight: [{ t: "path", a: { d: "M20 9a8.5 5 0 1 1-5-3.6M11.6 3l3.6 2.5-2.7 3.4", strokeWidth: "1.6", ...round }, s: line }],
} as const satisfies GlyphSet;

export default film;
