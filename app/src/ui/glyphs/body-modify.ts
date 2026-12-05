// Symbols of the body-changing tools (push/pull, chamfer, shell, draft, scale, combine, offset face, replace face, split face, split body, split along
// the silhouette, move/copy, align, remove, recompute all): own drawings in the 24 px grid, chosen by the owner on 2026-12-04 (decision E129).
// Fillet is not here: it keeps its existing symbol fnFillet in ../glyph-data.ts.
// Every symbol keeps to the scale of ../glyph-scale.ts (stroke widths 1.25 / 1 / 0.75, points of radius 1.15 and 1.5) and is two-tone:
// what the tool makes or changes is in the function accent var(--c-fn), what it works on or what stays is in the text colour. Two rules hold for all:
//   - 3D only where the function cannot be read without depth; everything else is drawn in top view, side view or section.
//   - a coloured stroke or fill ends at the neutral line and never lies on top of it: the layers run tints, coloured strokes, neutral strokes
//     and points last, coloured strokes have flat ends, and a coloured edge that would run along a neutral one is left out (the tint stays).
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    fnPushPull: true;
    fnChamfer: true;
    fnShell: true;
    fnDraft: true;
    fnScale: true;
    fnCombine: true;
    fnOffsetFace: true;
    fnReplaceFace: true;
    fnSplitFace: true;
    fnSplitBody: true;
    fnSplitSilhouette: true;
    fnMove: true;
    fnAlign: true;
    fnRemove: true;
    fnRecompute: true;
  }
}

const bodyModify = {
  // Push/pull: a block with the top face in the accent and a double arrow standing on it (3D, so the face and its normal can be read).
  fnPushPull: [
    {"t":"path","a":{"d":"M3.77 10.94L12 15.69L12 22.81L3.77 18.06Z"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"none"}},
    {"t":"path","a":{"d":"M20.23 10.94L12 15.69L12 22.81L20.23 18.06Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M12 6.19L20.23 10.94L12 15.69L3.77 10.94Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.5","stroke":"none"}},
    {"t":"path","a":{"d":"M12 12.94L12 7.09","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M12 5.29L12 2.94","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M13.05 3.54L12 1.54L10.95 3.54","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M10.95 12.34L12 14.34L13.05 12.34","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M3.77 10.94L12 15.69L12 22.81L3.77 18.06Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M20.23 10.94L12 15.69L12 22.81L20.23 18.06Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 6.19L20.23 10.94L12 15.69L3.77 10.94Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Chamfer: a block whose vertical front edge is replaced by a straight strip in the accent (3D).
  fnChamfer: [
    {"t":"path","a":{"d":"M3.77 7.25L8.54 10.01L8.54 19.51L3.77 16.75Z"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"none"}},
    {"t":"path","a":{"d":"M20.23 7.25L15.46 10.01L15.46 19.51L20.23 16.75Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M12 2.5L20.23 7.25L15.46 10.01L8.54 10.01L3.77 7.25Z"},"s":{"fill":"currentColor","fillOpacity":"0.06","stroke":"none"}},
    {"t":"path","a":{"d":"M15.46 10.01L8.54 10.01L8.54 19.51L15.46 19.51Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.5","stroke":"none"}},
    {"t":"path","a":{"d":"M3.77 7.25L8.54 10.01L8.54 19.51L3.77 16.75Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M20.23 7.25L15.46 10.01L15.46 19.51L20.23 16.75Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 2.5L20.23 7.25L15.46 10.01L8.54 10.01L3.77 7.25Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M15.46 10.01L8.54 10.01L8.54 19.51L15.46 19.51Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Shell: an open box, the hollow (inner walls and floor) in the accent, the wall seen as the rim (3D).
  fnShell: [
    {"t":"path","a":{"d":"M2.91 7.25L12 12.5L12 23L2.91 17.75Z"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"none"}},
    {"t":"path","a":{"d":"M21.09 7.25L12 12.5L12 23L21.09 17.75Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M12 2L21.09 7.25L12 12.5L2.91 7.25ZM12 3.57L18.37 7.25L12 10.92L5.63 7.25Z","fillRule":"evenodd"},"s":{"fill":"currentColor","fillOpacity":"0.06","stroke":"none"}},
    {"t":"path","a":{"d":"M12 3.57L5.63 7.25L5.63 7.25L9.27 9.35L12 7.78Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.4","stroke":"none"}},
    {"t":"path","a":{"d":"M12 3.57L18.37 7.25L18.37 7.25L14.73 9.35L12 7.78Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.28","stroke":"none"}},
    {"t":"path","a":{"d":"M12 7.78L14.73 9.35L12 10.92L9.27 9.35Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.5","stroke":"none"}},
    {"t":"path","a":{"d":"M2.91 7.25L12 12.5L12 23L2.91 17.75Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M21.09 7.25L12 12.5L12 23L21.09 17.75Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 2L21.09 7.25L12 12.5L2.91 7.25Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 3.57L18.37 7.25L12 10.92L5.63 7.25Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 3.57L5.63 7.25L5.63 7.25L9.27 9.35L12 7.78Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 3.57L18.37 7.25L18.37 7.25L14.73 9.35L12 7.78Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 7.78L14.73 9.35L12 10.92L9.27 9.35Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Draft: a block whose right wall leans back, that wall in the accent (3D).
  fnDraft: [
    {"t":"path","a":{"d":"M3.77 7.25L10.03 10.86L12 21.5L3.77 16.75Z"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"none"}},
    {"t":"path","a":{"d":"M12 2.5L18.25 6.11L10.03 10.86L3.77 7.25Z"},"s":{"fill":"currentColor","fillOpacity":"0.06","stroke":"none"}},
    {"t":"path","a":{"d":"M18.25 6.11L10.03 10.86L12 21.5L20.23 16.75Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.45","stroke":"none"}},
    {"t":"path","a":{"d":"M3.77 7.25L10.03 10.86L12 21.5L3.77 16.75Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M18.25 6.11L10.03 10.86L12 21.5L20.23 16.75Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 2.5L18.25 6.11L10.03 10.86L3.77 7.25Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Scale: top view, the small original neutral in the corner, the large square in the accent, a dashed ray from the shared corner with an arrowhead.
  fnScale: [
    {"t":"path","a":{"d":"M12 12H20V20H12Z"},"s":{"fill":"currentColor","fillOpacity":"0.12","stroke":"none"}},
    {"t":"path","a":{"d":"M4 4H20V20H4Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.14","stroke":"none"}},
    {"t":"path","a":{"d":"M20 12V4H4V20H12","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M12 12H20V20H12Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 12L6.6 6.6","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"2 1.8"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M7.99 6.44L5.8 5.8L6.44 7.99","strokeWidth":"0.75","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Combine: two overlapping circles, the common part in the accent (top view).
  fnCombine: [
    {"t":"path","a":{"d":"M12 6.1A6.2 6.2 0 0 1 12 17.9A6.2 6.2 0 0 1 12 6.1Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.45","stroke":"none"}},
    {"t":"path","a":{"d":"M13.63 6.9A6.2 6.2 0 0 1 13.63 17.1","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M12 6.1A6.2 6.2 0 1 0 12 17.9","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 6.1A6.2 6.2 0 1 1 12 17.9","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Offset face: side view of a stepped profile, the step wall moved to the right in the accent, its old place dashed, an arrow between.
  fnOffsetFace: [
    {"t":"path","a":{"d":"M3 20V12H15V5H21V20Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M15 5V12","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M9.9 8.5L12.8 8.5","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M12.2 9.55L14.2 8.5L12.2 7.45","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M15 5H21V20H3V12H15","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M9.5 5V12","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"1.5 1.3"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Replace face: side view, the new vaulted top in the accent over the dashed old flat top.
  fnReplaceFace: [
    {"t":"path","a":{"d":"M5 12V20H19V12Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M5 12C8 5 16 5 19 12Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.4","stroke":"none"}},
    {"t":"path","a":{"d":"M5 12C8 5 16 5 19 12","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M5 12V20H19V12","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M5 12H19","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"1.5 1.3"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Split face: top view, a curve in the accent divides the face, one half tinted.
  fnSplitFace: [
    {"t":"path","a":{"d":"M4 4H20V20H4Z"},"s":{"fill":"currentColor","fillOpacity":"0.07","stroke":"none"}},
    {"t":"path","a":{"d":"M4 4H20V9C14 8 10 16 4 15Z"},"s":{"fill":"var(--c-fn,currentColor)","fillOpacity":"0.35","stroke":"none"}},
    {"t":"path","a":{"d":"M4 15C10 16 14 8 20 9","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M4 4H20V20H4Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Split body: side view, two halves with a gap, the cut faces in the accent, the tool plane dashed above and below.
  fnSplitBody: [
    {"t":"path","a":{"d":"M10 6H3.5V18H10Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M14 6H20.5V18H14Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M10 6V18M14 6V18","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M10 6H3.5V18H10","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M14 6H20.5V18H14","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 1.6V5.2M12 18.8V22.4","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"1.2 1.1"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Split along the silhouette: a sphere, its outline seen from above (the equator) in the accent, the back half dashed, a neutral view arrow.
  fnSplitSilhouette: [
    {"t":"path","a":{"d":"M4.4 14A7.6 7.6 0 1 0 19.6 14A7.6 7.6 0 1 0 4.4 14Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M5.1 15.2A7.6 2.9 0 0 0 18.9 15.2","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M5.1 12.8A7.6 2.9 0 0 1 18.9 12.8","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"1.5 1.5"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M4.4 14A7.6 7.6 0 1 0 19.6 14A7.6 7.6 0 1 0 4.4 14Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 0.8L12 4.2","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M10.95 3.6L12 5.6L13.05 3.6","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Move/copy: a ghost (dashed) of the body at the old place, the body at the new one, an arrow in the accent between them (3D).
  fnMove: [
    {"t":"path","a":{"d":"M1.12 14.3L5.8 17L5.8 22.4L1.12 19.7Z"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"none"}},
    {"t":"path","a":{"d":"M10.48 14.3L5.8 17L5.8 22.4L10.48 19.7Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M5.8 11.6L10.48 14.3L5.8 17L1.12 14.3Z"},"s":{"fill":"currentColor","fillOpacity":"0.06","stroke":"none"}},
    {"t":"path","a":{"d":"M13.52 4.3L18.2 7L18.2 12.4L13.52 9.7Z"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"none"}},
    {"t":"path","a":{"d":"M22.88 4.3L18.2 7L18.2 12.4L22.88 9.7Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M18.2 1.6L22.88 4.3L18.2 7L13.52 4.3Z"},"s":{"fill":"currentColor","fillOpacity":"0.06","stroke":"none"}},
    {"t":"path","a":{"d":"M10.4 13.6L12.61 11.39","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M12.93 12.56L13.6 10.4L11.44 11.07","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M1.12 14.3L5.8 17L5.8 22.4L1.12 19.7Z","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"1.5 1.3"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M10.48 14.3L5.8 17L5.8 22.4L10.48 19.7Z","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"1.5 1.3"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M5.8 11.6L10.48 14.3L5.8 17L1.12 14.3Z","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"1.5 1.3"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M13.52 4.3L18.2 7L18.2 12.4L13.52 9.7Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M22.88 4.3L18.2 7L18.2 12.4L22.88 9.7Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M18.2 1.6L22.88 4.3L18.2 7L13.52 4.3Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Align: top view, the second rectangle moves under the first, the line of the aligned left edges in the accent, a neutral arrow.
  fnAlign: [
    {"t":"path","a":{"d":"M5 3H19V10H5Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M5 14H14V21H5Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M2.6 1.5V22.5","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M5 3H19V10H5Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M5 14H14V21H5Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M20 17.5L17 17.5","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M17.6 16.45L15.6 17.5L17.6 18.55","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Remove: side view, the healed top edge in the accent, the removed pin as a dashed outline above it.
  fnRemove: [
    {"t":"path","a":{"d":"M3 12H21V20H3Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M3 12H21","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M3 12V20H21V12","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M9 12V6H15V12","strokeWidth":"0.75","strokeLinecap":"butt","strokeLinejoin":"round","strokeDasharray":"1.5 1.3"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
  // Recompute all: a small cube with two circular arrows in the accent around it.
  fnRecompute: [
    {"t":"path","a":{"d":"M7.5 9.4L12 12L12 17.2L7.5 14.6Z"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"none"}},
    {"t":"path","a":{"d":"M16.5 9.4L12 12L12 17.2L16.5 14.6Z"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"none"}},
    {"t":"path","a":{"d":"M12 6.8L16.5 9.4L12 12L7.5 9.4Z"},"s":{"fill":"currentColor","fillOpacity":"0.06","stroke":"none"}},
    {"t":"path","a":{"d":"M3.17 8.79L3.93 7.18L4.98 5.75L6.28 4.54L7.78 3.6L9.44 2.96L11.18 2.64L12.96 2.65L14.7 2.99L16.34 3.66L17.83 4.63L19.11 5.85L20.14 7.3","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M17.83 6.09L20.14 7.3L20.25 4.69","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M20.83 15.21L20.07 16.82L19.02 18.25L17.72 19.46L16.22 20.4L14.56 21.04L12.82 21.36L11.04 21.35L9.3 21.01L7.66 20.34L6.17 19.37L4.89 18.15L3.86 16.7","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M6.17 17.91L3.86 16.7L3.75 19.31","strokeWidth":"1.25","strokeLinecap":"butt","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M7.5 9.4L12 12L12 17.2L7.5 14.6Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M16.5 9.4L12 12L12 17.2L16.5 14.6Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 6.8L16.5 9.4L12 12L7.5 9.4Z","strokeWidth":"1","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"currentColor"}},
  ],
} as const satisfies GlyphSet;

export default bodyModify;
