// Symbols of the extended construction tools: four planes (tangent, normal to a curve, through two lines, along a path), two axes (normal to a face,
// through two planes), five points (through two curves, through three planes, at a centre, at a curve and a plane, along a path) and the coordinate
// system. Own drawings in the 24 px grid, in the scale of ../glyph-scale.ts (stroke widths 1.25 / 1 / 0.75, points of radius 1.15 and 1.5) and two-tone like
// the other construction symbols (glyphs/construction.ts): what the tool makes is in the function accent var(--c-fn), what it works on stays in the text colour.
// The same rules hold: 3D only where the function cannot be read without depth, a coloured stroke ends at the neutral line and never lies on top of it
// (the layers run tints, coloured strokes, neutral strokes and points last), coloured strokes have flat ends.
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    fnPlaneTangent: true;
    fnPlaneNormal: true;
    fnPlane2Lines: true;
    fnPlanePath: true;
    fnAxisNormal: true;
    fnAxis2Planes: true;
    fnPoint2Curves: true;
    fnPoint3Planes: true;
    fnPointCentre: true;
    fnPointCurvePlane: true;
    fnPointPath: true;
    fnCoordSystem: true;
  }
}

const constructionMore = {
  // Tangent plane: a section through the round body, the plane as a slanted line touching the circle, with the radius to the touching point.
  fnPlaneTangent: [
    {"t":"path","a":{"d":"M3.8 14A6.2 6.2 0 1 0 16.2 14A6.2 6.2 0 1 0 3.8 14Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M8.2 2.93L21.22 13.85","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M3.8 14A6.2 6.2 0 1 0 16.2 14A6.2 6.2 0 1 0 3.8 14Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M10 14L13.79 9.48","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round","strokeDasharray":"1.3 1.3"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Plane normal to a curve: side view, the curve neutral, the plane an accent line at a right angle through one of its points.
  fnPlaneNormal: [
    {"t":"path","a":{"d":"M9.01 8.51L13.52 13.02M15.11 14.61L19.62 19.12","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M18.84 4.73L18.52 6.37L18.04 7.97L17.38 9.51L16.57 10.98L15.61 12.35L14.51 13.61L13.28 14.76L11.95 15.76L10.51 16.63L8.99 17.33L7.41 17.88L5.78 18.26","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M16.08 15.58L14.31 17.35L12.55 15.58","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Plane through two lines: the lines as the rails of a strip, the surface between them is the new plane.
  fnPlane2Lines: [
    {"t":"path","a":{"d":"M3 17.5L15 17.5L21 6.5L9 6.5Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.22","stroke":"none"}},
    {"t":"path","a":{"d":"M3 17.5L9 6.5M15 17.5L21 6.5","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M1.8 17.5H16.2","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M7.8 6.5H22.2","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Plane along a path: the path with its start point, a dashed way beside it and the plane as an accent line at the end of that way.
  fnPlanePath: [
    {"t":"path","a":{"d":"M11.17 8.42L15.82 11.68M17.67 12.97L22.31 16.22","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M19.96 3.26L19.73 5.13L19.3 6.96L18.69 8.74L17.89 10.45L16.92 12.07L15.79 13.57L14.5 14.95L13.08 16.18L11.54 17.26L9.89 18.18L8.16 18.91L6.35 19.47L4.51 19.82","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M5.58 16.36A14.8 14.8 0 0 0 13.34 11.51","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round","strokeDasharray":"1.5 1.2"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"circle","a":{"cx":"4.51","cy":"19.82","r":"1.15"},"s":{"fill":"currentColor","stroke":"none"}},
  ],
  // Axis normal to a face: side view of a plate with the axis standing on it, a right-angle mark at the foot.
  fnAxisNormal: [
    {"t":"path","a":{"d":"M2.5 15H21.5V19.5H2.5Z"},"s":{"fill":"currentColor","fillOpacity":"0.09","stroke":"none"}},
    {"t":"path","a":{"d":"M12 2.8V13.9","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M10.4 2.8H13.6","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M2.5 15H21.5M2.5 15V19.5H21.5V15","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 12.4H14.4V15","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Axis through two planes: two planes meeting in an edge, the edge running on as the accent axis.
  fnAxis2Planes: [
    {"t":"path","a":{"d":"M3 6L12 9L12 19L3 16Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M12 9L21 6L21 16L12 19Z"},"s":{"fill":"currentColor","fillOpacity":"0.14","stroke":"none"}},
    {"t":"path","a":{"d":"M12 8.2V2.6M10.4 2.6H13.6","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M12 19.8V21.6M10.4 21.6H13.6","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M3 6L12 9L21 6V16L12 19L3 16Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 9V19","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Point through two curves: two crossing curves, the accent point on the crossing.
  fnPoint2Curves: [
    {"t":"path","a":{"d":"M3 17C9 17 14 13 21 7","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M3 7C9 7 14 11 21 17","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"circle","a":{"cx":"14.92","cy":"12","r":"1.5"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
  ],
  // Point through three planes: the corner of a floor and two walls, the accent point on the corner.
  fnPoint3Planes: [
    {"t":"path","a":{"d":"M12 13L5.5 16.75L12 20.5L18.5 16.75Z"},"s":{"fill":"currentColor","fillOpacity":"0.05","stroke":"none"}},
    {"t":"path","a":{"d":"M12 13L5.5 16.75L5.5 7.75L12 4Z"},"s":{"fill":"currentColor","fillOpacity":"0.12","stroke":"none"}},
    {"t":"path","a":{"d":"M12 13L18.5 16.75L18.5 7.75L12 4Z"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"none"}},
    {"t":"path","a":{"d":"M12 13L5.5 16.75L12 20.5L18.5 16.75Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M5.5 16.75V7.75L12 4L18.5 7.75V16.75M12 4V13","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"circle","a":{"cx":"12","cy":"13","r":"1.5"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
  ],
  // Point at a centre: the sketch point's cross on a circle with the accent point in the middle.
  fnPointCentre: [
    {"t":"path","a":{"d":"M4.6 12A7.4 7.4 0 1 0 19.4 12A7.4 7.4 0 1 0 4.6 12Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M3 12H21M12 3V21","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M4.6 12A7.4 7.4 0 1 0 19.4 12A7.4 7.4 0 1 0 4.6 12Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"circle","a":{"cx":"12","cy":"12","r":"1.5"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
  ],
  // Point at a curve and a plane: a curve passing through a plane, the accent point where it pierces it.
  fnPointCurvePlane: [
    {"t":"path","a":{"d":"M2.5 15.5L15.5 15.5L21.5 9.5L8.5 9.5Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M2.5 15.5L15.5 15.5L21.5 9.5L8.5 9.5Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M9.5 2.5C14 5 10.5 9 12 12.5","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 12.5C13 15.5 14.5 18 14 21.5","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round","strokeDasharray":"1.4 1.3"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"circle","a":{"cx":"12","cy":"12.5","r":"1.5"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
  ],
  // Point along a path: the same path as the plane along a path, the accent point at the end of the dashed way.
  fnPointPath: [
    {"t":"path","a":{"d":"M19.96 3.26L19.73 5.13L19.3 6.96L18.69 8.74L17.89 10.45L16.92 12.07L15.79 13.57L14.5 14.95L13.08 16.18L11.54 17.26L9.89 18.18L8.16 18.91L6.35 19.47L4.51 19.82","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M5.58 16.36A14.8 14.8 0 0 0 13.34 11.51","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round","strokeDasharray":"1.5 1.2"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"circle","a":{"cx":"4.51","cy":"19.82","r":"1.15"},"s":{"fill":"currentColor","stroke":"none"}},
    {"t":"circle","a":{"cx":"16.74","cy":"12.32","r":"1.5"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
  ],
  // Coordinate system: three axes from an origin with open arrow heads.
  fnCoordSystem: [
    {"t":"path","a":{"d":"M12 13.5L12 3.2","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M12 13.5L4.38 17.9","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M12 13.5L19.62 17.9","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M13.03 5.14L12 3.2L10.97 5.14","strokeWidth":"1.25","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M5.54 16.03L4.38 17.9L6.58 17.82","strokeWidth":"1.25","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M17.42 17.82L19.62 17.9L18.46 16.03","strokeWidth":"1.25","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"circle","a":{"cx":"12","cy":"13.5","r":"1.15"},"s":{"fill":"currentColor","stroke":"none"}},
  ],
} as const satisfies GlyphSet;

export default constructionMore;
