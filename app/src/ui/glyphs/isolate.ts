// Symbols of isolating and of selection sets in the browser tree (roadmap 3.7, E152): "isolate" is the focus frame around a dot (Tabler "focus", drawn the same
// way as the frame of "fit"), "selectionSet" is a short list of boxes with one dashed line (own drawing, in the 24 px grid like the rest).
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    isolate: true;
    selectionSet: true;
  }
}

const line = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2" } as const;

const isolate = {
  isolate: [
    {
      t: "g",
      a: line,
      c: [
        { t: "circle", a: { cx: "12", cy: "12", r: "3" } },
        { t: "path", a: { d: "M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" } },
      ],
    },
  ],
  selectionSet: [
    {
      t: "g",
      a: line,
      c: [
        { t: "path", a: { d: "M4 5h4v4H4zM4 15h4v4H4z" } },
        { t: "path", a: { d: "M12 7h8M12 17h8" } },
        { t: "path", a: { d: "M13 12h5", strokeDasharray: "2 2" } },
      ],
    },
  ],
} as const satisfies GlyphSet;

export default isolate;
