// The symbols of the lights, HalfCube's own drawings in the 24 px grid: the four kinds of lamps, each a plain shape with its light in the accent colour, and a group
// of lights; and a picture of everything around, with its sun, for light of one's own. They stand in the list, in the browser tree and, small, on the model. The three dots of a menu are Tabler's, like every general sign.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    lampSpot: true;
    lampBulb: true;
    lampPanel: true;
    lampStrip: true;
    lightGroup: true;
    ownLight: true;
    moreDots: true;
  }
}

const round = { strokeLinecap: "round", strokeLinejoin: "round" } as const;
const accent = { fill: "none", stroke: "var(--c-fn,currentColor)" } as const;
const face = { fill: "currentColor", fillOpacity: "0.2", stroke: "currentColor" } as const;
const dot = { fill: "var(--c-fn,currentColor)", stroke: "none" } as const;

const lights = {
  lampSpot: [
    { t: "path", a: { d: "M9.2 3h5.6v4.6l2.6 3.9H6.6l2.6-3.9Z", strokeWidth: "1.4", ...round }, s: face },
    { t: "path", a: { d: "M7.2 14.8L4.4 20.6M12 14.8V20.6M16.8 14.8L19.6 20.6", strokeWidth: "1.6", ...round }, s: accent },
  ],
  lampBulb: [
    { t: "path", a: { d: "M9.4 15.9C9.4 13.9 5.9 12.8 5.9 9a6.1 6.1 0 0 1 12.2 0C18.1 12.8 14.6 13.9 14.6 15.9Z", strokeWidth: "1.4", ...round }, s: face },
    { t: "path", a: { d: "M9.6 18.4h4.8M10.7 20.9h2.6", strokeWidth: "1.4", ...round }, s: { fill: "none", stroke: "currentColor" } },
    { t: "path", a: { d: "M12 15.6V11.4M9.8 9.2L12 11.4L14.2 9.2", strokeWidth: "1.5", ...round }, s: accent },
  ],
  lampPanel: [
    { t: "path", a: { d: "M3.2 4.2h17.6v7H3.2z", strokeWidth: "1.4", ...round }, s: face },
    { t: "path", a: { d: "M6 14.6V19M10 14.6V20.6M14 14.6V20.6M18 14.6V19", strokeWidth: "1.6", ...round }, s: accent },
  ],
  lampStrip: [
    { t: "path", a: { d: "M2.8 15.6L17.4 4.6L21.2 8.4L6.6 19.4Z", strokeWidth: "1.4", ...round }, s: face },
    ...[["7.6", "15.2"], ["12", "12"], ["16.4", "8.7"]].map(([cx, cy]) => ({ t: "circle", a: { cx: cx!, cy: cy!, r: "1.6" }, s: dot })),
  ],
  lightGroup: [
    { t: "path", a: { d: "M4.6 3.4h14.8a1.2 1.2 0 0 1 1.2 1.2v14.8a1.2 1.2 0 0 1-1.2 1.2H4.6a1.2 1.2 0 0 1-1.2-1.2V4.6a1.2 1.2 0 0 1 1.2-1.2Z", strokeWidth: "1.4", strokeDasharray: "3 2.2", strokeLinecap: "round" }, s: { fill: "none", stroke: "currentColor" } },
    ...[["8.6", "9.2"], ["15.4", "9.2"], ["12", "15.2"]].map(([cx, cy]) => ({ t: "circle", a: { cx: cx!, cy: cy!, r: "2.3" }, s: dot })),
  ],
  ownLight: [
    { t: "path", a: { d: "M2.4 7C8.6 9 15.4 9 21.6 7V17C15.4 15 8.6 15 2.4 17Z", strokeWidth: "1.4", ...round }, s: face },
    { t: "circle", a: { cx: "12", cy: "11.9", r: "1.9" }, s: dot },
  ],
  moreDots: [{ t: "path", a: { d: "M4 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0m7 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0m7 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0", strokeWidth: "2", ...round }, s: { fill: "none", stroke: "currentColor" } }],
} as const satisfies GlyphSet;

export default lights;
