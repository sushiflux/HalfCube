// The symbols of the drawing workspace, HalfCube's own drawings in the 24 px grid: the workspace itself, the paper, the scale, the automatic
// dimensions and the views of a sheet. Lines are neutral, only the part a tool is about takes the function colour.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    workspaceDrawing: true;
    sheetPaper: true;
    sheetPaperUpright: true;
    sheetScale: true;
    autoDimensions: true;
    viewFromTop: true;
    viewFromFront: true;
    viewFromLeft: true;
    viewFromRight: true;
    viewFromBack: true;
    viewFromBottom: true;
    viewPictorial: true;
    viewSection: true;
    viewDetail: true;
    viewAuxiliary: true;
    sheetViews: true;
    sightEdge: true;
    grainDirection: true;
    sheetNote: true;
    ordinateDimension: true;
    pitchCircle: true;
    revisionMark: true;
  }
}

const round = { strokeLinecap: "round", strokeLinejoin: "round" } as const;
const line = { fill: "none", stroke: "currentColor" } as const;
const accent = { fill: "none", stroke: "var(--c-fn,currentColor)" } as const;
const path = (d: string, s: { fill: string; stroke: string } = line) => ({ t: "path", a: { d, strokeWidth: "1.6", ...round }, s });

const drawing = {
  workspaceDrawing: [path("M3 5h18v14H3z"), path("M13 19v-4h8"), path("M6.5 8.5h8v3h-8z", accent)],
  sheetPaper: [path("M3 6h18v12H3z"), path("M14 18v-3.5h7")],
  sheetPaperUpright: [path("M6 3h12v18H6z"), path("M11 21v-3.5h7")],
  sheetScale: [path("M3 15.5h18v4H3z"), path("M7.5 15.5v1.8M12 15.5v1.8M16.5 15.5v1.8"), path("M4 10.5h7M4 8.5v4M11 8.5v4", accent)],
  autoDimensions: [path("M5 4h14v7H5z"), path("M5 14.5v6M19 14.5v6M5 17.5h14M7 16.1l-2 1.4 2 1.4M17 16.1l2 1.4-2 1.4", accent)],
  viewFromTop: [path("M3 8h18v10H3z"), path("M12 2v3.4M10.4 4l1.6 1.6L13.6 4", accent)],
  viewFromFront: [path("M3 8h18v3.6H3z"), path("M12 20v-4.6M10.4 16.8l1.6-1.6 1.6 1.6", accent)],
  viewFromLeft: [path("M15 4h3.6v16H15z"), path("M4 12h6.4M8.8 10.4l1.6 1.6-1.6 1.6", accent)],
  viewFromRight: [path("M5.4 4H9v16H5.4z"), path("M20 12h-6.4M15.2 10.4l-1.6 1.6 1.6 1.6", accent)],
  viewFromBack: [path("M3 12.4h18V16H3z"), path("M12 4v4.6M10.4 7.2l1.6 1.6 1.6-1.6", accent)],
  viewFromBottom: [path("M3 6h18v10H3z"), path("M12 22v-3.4M10.4 20l1.6-1.6 1.6 1.6", accent)],
  viewPictorial: [path("M12 3.5l7 3.8v8.4l-7 4.8-7-4.8V7.3z"), path("M5 7.3l7 4 7-4M12 11.3v9.2", accent)],
  // The two halves of a cut part with the cutting line between them.
  viewSection: [path("M5 3h14v7H5zM5 14h14v7H5z"), path("M2 12h3M8 12h3M14 12h3M20 12h2", accent)],
  // The corner of a part under a magnifying glass.
  viewDetail: [path("M3 4h13v6M3 4v13h6"), path("M9 14.5a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0M18.5 18.5L22 22", accent)],
  // A part with a slanted side, and the arrow that looks straight at it.
  viewAuxiliary: [path("M3 8l12 6v6H3z"), path("M17.5 3.5l-3.4 6.8M17.3 8.2l-3.2 2.1.1-3.8", accent)],
  sheetViews: [path("M3 4h11v6H3z"), path("M17 4h4v6h-4z"), path("M3 14h11v6H3z", accent)],
  sightEdge: [path("M4 6h16v11H4z"), path("M4 20h16", { ...accent })],
  grainDirection: [path("M3 6h18v12H3z"), path("M7 12h10M9.5 9.5L7 12l2.5 2.5M14.5 9.5L17 12l-2.5 2.5", accent)],
  sheetNote: [path("M5 3h14v18H5z"), path("M8.5 8h7M8.5 11.5h7M8.5 15h4", accent)],
  ordinateDimension: [path("M9 7.5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M15.5 14a2 2 0 1 0 4 0a2 2 0 1 0-4 0"), path("M11 9.5V21M17.5 16v5M9 7.5H3M15.5 14H3", accent)],
  pitchCircle: [path("M9.8 4a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M16.7 16a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M2.9 16a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0"), path("M15.8 5.3A8 8 0 0 1 20 12.3M15.8 18.8a8 8 0 0 1-7.6 0M4 12.3a8 8 0 0 1 4.2-7", accent)],
  revisionMark: [path("M12 3.5l9.5 16.5h-19z"), path("M9.6 17l2.4-6.4 2.4 6.4M10.6 14.6h2.8", accent)],
} as const satisfies GlyphSet;

export default drawing;
