// Symbols of the inspect tools: measure, section analysis, overlap check, centre of mass, draft analysis, minimum radius, environment map, isocurves,
// accessibility, component colours, mesh face groups and insert mesh. Own drawings in the 24 px grid, in the scale of ../glyph-scale.ts (stroke widths
// 1.25 / 1 / 0.75, points of radius 1.15 and 1.5) and two-tone like the other tool symbols: what the tool shows or makes is in the function accent
// var(--c-fn), what it works on stays in the text colour. The same rules hold: 3D only where the function cannot be read without depth, a coloured
// stroke ends at the neutral line and never lies on top of it (the layers run tints, coloured strokes, neutral strokes and points last), coloured
// strokes have flat ends. One symbol leaves the single accent on purpose: the overlap check paints the strip both bodies share in its own red,
// var(--c-overlap) (theme/themes.ts, symbolColours).
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    fnMeasure: true;
    fnSection: true;
    fnInterference: true;
    fnCentreOfMass: true;
    fnDraftAnalysis: true;
    fnMinRadius: true;
    fnEnvMap: true;
    fnIsocurves: true;
    fnAccess: true;
    fnComponentColors: true;
    fnMeshGroups: true;
    fnInsertMesh: true;
  }
}

const inspect = {
  // Measure: a straight stretch between two end strokes, the line between them in the accent with three tick marks (what is measured), the end strokes neutral.
  fnMeasure: [
    {"t":"path","a":{"d":"M4.48 19.52L19.52 4.48M8.1 15.9L10.36 18.16M12 12L14.26 14.26M15.9 8.1L18.16 10.36","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M1.37 16.97L7.03 22.63M16.97 1.37L22.63 7.03","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Section analysis: a channel with a U-shaped profile cut across, seen slightly from the side. The cut face is tinted and hatched finely in the accent; a thin neutral frame around it is the cutting plane, larger than the profile and drawn in the same slant, broken where the body lies over it.
  fnSection: [
    {"t":"path","a":{"d":"M4.16 16.91L19.09 19.99L19.09 7.09L4.16 4.01Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M16.96 17.35L16.96 8.85L19.84 7.17L19.84 15.67Z"},"s":{"fill":"currentColor","fillOpacity":"0.16","stroke":"none"}},
    {"t":"path","a":{"d":"M16.96 8.85L13.66 8.17L16.54 6.49L19.84 7.17Z"},"s":{"fill":"currentColor","fillOpacity":"0.05","stroke":"none"}},
    {"t":"path","a":{"d":"M13.66 13.27L13.66 11L16.54 11.59Z"},"s":{"fill":"currentColor","fillOpacity":"0.05","stroke":"none"}},
    {"t":"path","a":{"d":"M9.59 12.43L9.59 7.33L12.47 5.65L12.47 10.75Z"},"s":{"fill":"currentColor","fillOpacity":"0.16","stroke":"none"}},
    {"t":"path","a":{"d":"M9.59 7.33L6.29 6.65L9.17 4.97L12.47 5.65Z"},"s":{"fill":"currentColor","fillOpacity":"0.05","stroke":"none"}},
    {"t":"path","a":{"d":"M6.29 15.15L16.96 17.35L16.96 8.85L13.66 8.17L13.66 13.27L9.59 12.43L9.59 7.33L6.29 6.65Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.3","stroke":"none"}},
    {"t":"path","a":{"d":"M7.2 8.89L8.12 7.97M7.2 10.99L8.68 9.51M7.2 13.09L8.68 11.61M7.84 14.55L9.16 13.23M9.6 14.89L10.86 13.63M11.34 15.25L12.6 13.99M14.58 12.01L16.06 10.53M13.08 15.61L16.06 12.63M14.82 15.97L16.06 14.73","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M4.16 16.91L19.09 19.99M19.09 19.99L19.09 16.07M16.48 6.55L12.31 5.69M9.14 5.04L4.16 4.01M4.16 4.01L4.16 16.91","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M16.96 17.35L19.84 15.67M19.84 15.67L19.84 7.17M16.96 8.85L19.84 7.17M19.84 7.17L16.54 6.49M13.66 8.17L16.54 6.49M13.69 11L12.47 10.75M9.59 12.43L12.47 10.75M12.47 10.75L12.47 5.65M9.59 7.33L12.47 5.65M12.47 5.65L9.17 4.97M6.29 6.65L9.17 4.97","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M6.29 15.15L16.96 17.35L16.96 8.85L13.66 8.17L13.66 13.27L9.59 12.43L9.59 7.33L6.29 6.65Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Overlap check: a block that sits too deep in a plate; the part both fill is a solid strip in the overlap red (--c-overlap), the two bodies stay neutral.
  fnInterference: [
    {"t":"path","a":{"d":"M2.5 11.5H21.5V21H2.5Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M6.5 3H17.5V16H6.5Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M6.5 11.5H17.5V16H6.5Z"},"s":{"fill":"var(--c-overlap,currentColor)","fillOpacity":"1","stroke":"none"}},
    {"t":"path","a":{"d":"M2.5 11.5H21.5V21H2.5Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M6.5 3H17.5V16H6.5Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Centre of mass: the quartered circle target with two opposite quarters filled, on fine centre lines.
  fnCentreOfMass: [
    {"t":"path","a":{"d":"M12 12L18.4 12A6.4 6.4 0 0 0 12 5.6Z M12 12L5.6 12A6.4 6.4 0 0 0 12 18.4Z"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
    {"t":"path","a":{"d":"M5.6 12A6.4 6.4 0 1 0 18.4 12A6.4 6.4 0 1 0 5.6 12Z","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M2.5 12H21.5M12 2.5V21.5","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Draft analysis: a profile with sloping walls, the sloping walls in the accent, floor and top neutral.
  fnDraftAnalysis: [
    {"t":"path","a":{"d":"M3 20H21L16 6H8Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M3 20L8 6M21 20L16 6","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M3 20H21M8 6H16","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Minimum radius: a contour with a tight bend, the radius as a line from the centre point to the bend in the accent.
  fnMinRadius: [
    {"t":"path","a":{"d":"M12 13L15.61 9.39","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"circle","a":{"cx":"12","cy":"13","r":"1.5"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
    {"t":"path","a":{"d":"M3 19H12A6 6 0 0 0 18 13V3","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M3 13H12M12 13V19","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round","strokeDasharray":"1.3 1.3"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Environment map: a sphere whose upper part (the sky) is tinted in the accent, separated by the curved horizon.
  fnEnvMap: [
    {"t":"path","a":{"d":"M3.6 12A8.4 8.4 0 0 1 20.4 12A8.4 3 0 0 0 3.6 12Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.28","stroke":"none"}},
    {"t":"path","a":{"d":"M3.6 12A8.4 3 0 0 0 20.4 12","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M3.6 12A8.4 8.4 0 1 0 20.4 12A8.4 8.4 0 1 0 3.6 12Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Isocurves: a curved patch of surface with three lines of equal parameter in the accent.
  fnIsocurves: [
    {"t":"path","a":{"d":"M3.6 12A8.4 8.4 0 1 0 20.4 12A8.4 8.4 0 1 0 3.6 12Z"},"s":{"fill":"currentColor","fillOpacity":"0.06","stroke":"none"}},
    {"t":"path","a":{"d":"M19.26 7.8L19.19 8.13L18.99 8.45L18.66 8.76L18.2 9.05L17.63 9.31L16.96 9.55L16.19 9.76L15.34 9.93L14.43 10.06L13.48 10.15L12.5 10.19L11.5 10.19L10.52 10.15L9.57 10.06L8.66 9.93L7.81 9.76L7.04 9.55L6.37 9.31L5.8 9.05L5.34 8.76L5.01 8.45L4.81 8.13L4.74 7.8","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M20.4 12L20.32 12.39L20.09 12.78L19.7 13.16L19.18 13.51L18.52 13.83L17.73 14.12L16.84 14.37L15.86 14.57L14.81 14.73L13.71 14.84L12.57 14.89L11.43 14.89L10.29 14.84L9.19 14.73L8.14 14.57L7.16 14.37L6.27 14.12L5.48 13.83L4.82 13.51L4.3 13.16L3.91 12.78L3.68 12.39L3.6 12","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M19.26 16.2L19.19 16.53L18.99 16.85L18.66 17.16L18.2 17.45L17.63 17.71L16.96 17.95L16.19 18.16L15.34 18.33L14.43 18.46L13.48 18.55L12.5 18.59L11.5 18.59L10.52 18.55L9.57 18.46L8.66 18.33L7.81 18.16L7.04 17.95L6.37 17.71L5.8 17.45L5.34 17.16L5.01 16.85L4.81 16.53L4.74 16.2","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M3.6 12A8.4 8.4 0 1 0 20.4 12A8.4 8.4 0 1 0 3.6 12Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Accessibility: a pocket in section with the ball tool in it, the corners the ball does not reach in the accent.
  fnAccess: [
    {"t":"path","a":{"d":"M3 5H8V15H16V5H21V20H3Z"},"s":{"fill":"currentColor","fillOpacity":"0.06","stroke":"none"}},
    {"t":"path","a":{"d":"M8 15H12A4 4 0 0 1 8 11Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.5","stroke":"none"}},
    {"t":"path","a":{"d":"M16 15H12A4 4 0 0 0 16 11Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.5","stroke":"none"}},
    {"t":"path","a":{"d":"M3 5H8V15H16V5H21V20H3Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M8 11A4 4 0 1 0 16 11A4 4 0 1 0 8 11Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 2.5V7","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round","strokeDasharray":"1.3 1.3"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Component colours: three swatches in three strengths of the accent next to neutral name lines, as in the tree.
  fnComponentColors: [
    {"t":"path","a":{"d":"M3.5 4.5H8.5V9.5H3.5Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.2","stroke":"none"}},
    {"t":"path","a":{"d":"M3.5 9.5H8.5V14.5H3.5Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.45","stroke":"none"}},
    {"t":"path","a":{"d":"M3.5 14.5H8.5V19.5H3.5Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.75","stroke":"none"}},
    {"t":"path","a":{"d":"M3.5 4.5H8.5V19.5H3.5Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M3.5 9.5H8.5M3.5 14.5H8.5","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M11.5 7H20.5M11.5 12H20.5M11.5 17H20.5","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Mesh face groups: a cube drawn with triangles, the top face (one group) tinted in the accent.
  fnMeshGroups: [
    {"t":"path","a":{"d":"M12 12L4.5 7.7L12 3.4L19.5 7.7Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.4","stroke":"none"}},
    {"t":"path","a":{"d":"M12 12L4.5 7.7L4.5 16.3L12 20.6Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M4.5 7.7L12 12M12 3.4L12 12M19.5 7.7L12 12M4.5 7.7L12 20.6M19.5 7.7L12 20.6","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 12L4.5 7.7L12 3.4L19.5 7.7Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M4.5 7.7V16.3L12 20.6L19.5 16.3V7.7M12 12V20.6","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Insert mesh: a faceted body in the accent set down on a neutral tray line.
  fnInsertMesh: [
    {"t":"path","a":{"d":"M4 12L8 5L16 4L21 11L17 19L7 19Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.14","stroke":"none"}},
    {"t":"path","a":{"d":"M4 12L8 5L16 4L21 11L17 19L7 19Z","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M8 5L12 11L16 4M12 11L21 11M12 11L17 19M12 11L7 19M12 11L4 12","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M3 22H21","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
} as const satisfies GlyphSet;

export default inspect;
