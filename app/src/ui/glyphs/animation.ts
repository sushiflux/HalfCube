// The symbols of the animation tools, HalfCube's own drawings in the 24 px grid, in the style of the function symbols: faces in the text colour at a low opacity
// with a thin line, what the tool does in the function accent var(--c-fn). Parts coming together, a part on a turning plate, a text on its stretch of time, a
// part that becomes faint, and a strip of film.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    animAssemble: true;
    animTurntable: true;
    animText: true;
    animFade: true;
    animVideo: true;
  }
}

const round = { strokeLinecap: "round", strokeLinejoin: "round" } as const;
const face = (d: string, fillOpacity: string) => ({ t: "path", a: { d, strokeWidth: "1.3", ...round }, s: { fill: "currentColor", fillOpacity, stroke: "currentColor" } });
const accent = (d: string) => ({ t: "path", a: { d, strokeWidth: "1.4", ...round }, s: { fill: "none", stroke: "var(--c-fn,currentColor)" } });

const animation = {
  animAssemble: [
    face("M3.5 13h10v8h-10z", "0.2"),
    face("M3.5 4h10v3.5h-10z", "0.08"),
    face("M17.5 13h3.5v8h-3.5z", "0.08"),
    accent("M8.5 8.4L8.5 11.6M6.5 9L8.5 11.6L10.5 9M16.6 17L14.6 17M17.2 15L14.6 17L17.2 19"),
  ],
  animTurntable: [
    { t: "ellipse", a: { cx: "12", cy: "16", rx: "9", ry: "3.6", strokeWidth: "1.3" }, s: { fill: "currentColor", fillOpacity: "0.08", stroke: "currentColor" } },
    face("M8.5 6.5h7v9.4a11 11 0 0 1-7 0z", "0.2"),
    accent("M4.6 20.2C8.6 22.4 15.4 22.4 19.4 20.2M19.7 23L19.6 20.1L16.8 19.7"),
  ],
  animText: [face("M6 4.5h12M12 4.5V14.5", "0"), accent("M4 19.5h16M4 17.5v4M20 17.5v4")],
  animFade: [
    face("M3.5 6.5h8v11h-8z", "0.2"),
    { t: "path", a: { d: "M14.5 6.5v11M17.6 6.5v11M20.7 6.5v11", strokeWidth: "1.4", strokeDasharray: "2.2 2.2", ...round }, s: { fill: "none", stroke: "var(--c-fn,currentColor)" } },
  ],
  animVideo: [face("M3 5h18v14H3z", "0.08"), face("M3 5h3.6v14H3zM17.4 5H21v14h-3.6z", "0.2"), accent("M10 9.2L14.6 12L10 14.8Z")],
} as const satisfies GlyphSet;

export default animation;
