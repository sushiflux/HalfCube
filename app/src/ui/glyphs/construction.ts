// Symbols of the construction tools (planes: offset, at an angle, midplane, through three points; axes: through a round face, along an edge,
// through two points) and of the two sketch tools that carry geometry of the model into a sketch (project, intersect): own drawings in the
// 24 px grid. The construction point uses the symbol of the sketch point (toolPoint).
// Every symbol keeps to the scale of ../glyph-scale.ts (stroke widths 1.25 / 1 / 0.75, points of radius 1.15 and 1.5) and is two-tone:
// what the tool makes or changes is in the function accent var(--c-fn), what it works on or what stays is in the text colour. Two rules hold for all:
//   - 3D only where the function cannot be read without depth (the new bodies, loft, pipe, plane through three points, project, intersect);
//     everything else is drawn in top view, side view or section.
//   - a coloured stroke or fill ends at the neutral line and never lies on top of it: the layers run tints, coloured strokes, neutral strokes
//     and points last, coloured strokes have flat ends, and a coloured edge that would run along a neutral one is left out (the tint stays).
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    fnPlaneOffset: true;
    fnPlaneAngle: true;
    fnPlaneMid: true;
    fnPlane3Pt: true;
    fnAxisCyl: true;
    fnAxisEdge: true;
    fnAxis2Pt: true;
    fnProject: true;
    fnIntersect: true;
  }
}

const construction = {
  // Offset plane: a body below, the new plane above it as an accent line with a distance arrow.
  fnPlaneOffset: [
    {"t":"path","a":{"d":"M4 13L20 13L20 20.5L4 20.5Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M2.5 5.5H21.5","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M4 13L20 13L20 20.5L4 20.5Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 7.5V11.5","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M13 8.4L12 6.7L11 8.4","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M11 10.6L12 12.3L13 10.6","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Plane at an angle: side view along the edge, the reference plane neutral, the tilted plane in the accent with the angle arc.
  fnPlaneAngle: [
    {"t":"path","a":{"d":"M5 17.5L17.54 8.39L17.54 17.5Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.12","stroke":"none"}},
    {"t":"path","a":{"d":"M5 17.5L17.54 8.39","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M2.5 17.5L21.5 17.5","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 17.5A7 7 0 0 0 11.04 13.96","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Midplane: two neutral planes seen edge-on, the plane halfway between them in the accent.
  fnPlaneMid: [
    {"t":"path","a":{"d":"M12 2.5V21.5","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M5 5.5V18.5","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M19 5.5V18.5","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M6.6 12H10.4","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M13.6 12H17.4","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M7.5 11.1L6 12L7.5 12.9","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M16.5 12.9L18 12L16.5 11.1","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Plane through three points: a cube with three neutral corner points, the plane through them in the accent (3D).
  fnPlane3Pt: [
    {"t":"path","a":{"d":"M3 18.5L15.5 18.5L21 5.5L8.5 5.5Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.3","stroke":"none"}},
    {"t":"path","a":{"d":"M4.35 18.5L14.15 18.5","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M16.03 17.26L20.47 6.74","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M19.65 5.5L8.5 5.5L3.53 17.26","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"circle","a":{"cx":"3","cy":"18.5","r":"1.15"},"s":{"fill":"currentColor","stroke":"none"}},
    {"t":"circle","a":{"cx":"15.5","cy":"18.5","r":"1.15"},"s":{"fill":"currentColor","stroke":"none"}},
    {"t":"circle","a":{"cx":"21","cy":"5.5","r":"1.15"},"s":{"fill":"currentColor","stroke":"none"}},
  ],
  // Axis through a cylinder: the dash-dot axis runs through the middle and beyond both ends.
  fnAxisCyl: [
    {"t":"path","a":{"d":"M7 6V18A5 2.2 0 0 0 17 18V6Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M12 2.5V21.5","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"4.2 1.5 1 1.5"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M7 6V18A5 2.2 0 0 0 17 18V6","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M7 6A5 2.2 0 1 0 17 6A5 2.2 0 1 0 7 6Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Axis along an edge: the chosen edge in the accent, continued by the dash-dot axis beyond its ends.
  fnAxisEdge: [
    {"t":"path","a":{"d":"M4 6.5L17 6.5L17 17.5L4 17.5Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M17 6.5V17.5","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M17 2.2V5","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"2.2 1.2"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M17 19V21.8","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"2.2 1.2"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M17 6.5H4V17.5H17","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Axis through two points: two neutral points, the axis solid through them with a small cross stroke at both ends.
  fnAxis2Pt: [
    {"t":"path","a":{"d":"M4.26 19.74L6.67 17.33","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M8.93 15.07L15.07 8.93","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M17.33 6.67L19.74 4.26","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M5.47 20.94L3.06 18.53","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M20.94 5.47L18.53 3.06","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"circle","a":{"cx":"7.8","cy":"16.2","r":"1.15"},"s":{"fill":"currentColor","stroke":"none"}},
    {"t":"circle","a":{"cx":"16.2","cy":"7.8","r":"1.15"},"s":{"fill":"currentColor","stroke":"none"}},
  ],
  // Project: a ball, parallel rays, its image on a wall as an accent ellipse (the wall is the sketch plane).
  fnProject: [
    {"t":"path","a":{"d":"M2.7 12A3.9 3.9 0 1 0 10.5 12A3.9 3.9 0 1 0 2.7 12Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M14.6 4L21.8 2L21.8 22L14.6 20Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M16.3 12A1.9 3.9 0 1 0 20.1 12A1.9 3.9 0 1 0 16.3 12Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.35","stroke":"none"}},
    {"t":"path","a":{"d":"M16.3 12A1.9 3.9 0 1 0 20.1 12A1.9 3.9 0 1 0 16.3 12Z","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M2.7 12A3.9 3.9 0 1 0 10.5 12A3.9 3.9 0 1 0 2.7 12Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M14.6 4L21.8 2L21.8 22L14.6 20Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M6.6 8.1L18.2 8.1","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"2 1.8"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M6.6 15.9L18.2 15.9","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"2 1.8"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Intersect: a wall pierces a floor, the line where they meet in the accent.
  fnIntersect: [
    {"t":"path","a":{"d":"M10.51 7.06L20.94 13.08L13.49 17.38L3.06 11.36Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M8.28 14.8L15.72 19.1L15.72 9.21L8.28 4.91Z"},"s":{"fill":"currentColor","fillOpacity":"0.12","stroke":"none"}},
    {"t":"path","a":{"d":"M8.28 10.07L15.72 14.36","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M10.51 7.06L20.94 13.08L13.49 17.38L3.06 11.36Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M8.28 14.8L15.72 19.1L15.72 9.21L8.28 4.91Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
} as const satisfies GlyphSet;

export default construction;
