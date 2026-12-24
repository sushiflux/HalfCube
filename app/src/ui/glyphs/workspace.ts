// The symbol of the animation workspace, HalfCube's own drawing in the 24 px grid: where a part was (dashed outline), where it is now
// (the filled part) and the way between them (the arrow in the function colour). The design workspace shows the body symbol.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    workspaceAnimation: true;
  }
}

const round = { strokeLinecap: "round", strokeLinejoin: "round" } as const;

const workspace = {
  workspaceAnimation: [
    { t: "path", a: { d: "M3 8h7v9H3z", strokeWidth: "1.1", strokeDasharray: "1.6 1.9", ...round }, s: { fill: "none", stroke: "currentColor" } },
    { t: "path", a: { d: "M12.5 6h8.5v11h-8.5z", strokeWidth: "1.3", ...round }, s: { fill: "currentColor", fillOpacity: "0.2", stroke: "currentColor" } },
    { t: "path", a: { d: "M4 20.6h15M16.6 18.6L19 20.6L16.6 22.6", strokeWidth: "1.4", ...round }, s: { fill: "none", stroke: "var(--c-fn,currentColor)" } },
  ],
} as const satisfies GlyphSet;

export default workspace;
