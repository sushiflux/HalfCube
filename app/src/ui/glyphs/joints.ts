// Symbols of connections between parts: the tool "Verbinden" and the seven kinds of a connection (rigid, revolute, slider, cylindrical, pin in a slot, planar,
// ball). Own drawings in the 24 px grid, in the body style of the function symbols: faces in the text colour at a low opacity with a 1.3 line, what moves in the
// function accent var(--c-fn).
import type { GlyphSet } from "../glyph-data.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    fnJoint: true;
    jointRigid: true;
    jointRevolute: true;
    jointSlider: true;
    jointCylindrical: true;
    jointPinSlot: true;
    jointPlanar: true;
    jointBall: true;
  }
}

const joints = {
  jointRigid: [
    {"t":"path","a":{"d":"M3 6.5h9v11H3z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12 8.5h9v7h-9z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.08","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M9.5 10h5M9.5 14h5","strokeWidth":"1.7","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
  ],
  jointRevolute: [
    {"t":"path","a":{"d":"M7.5 18H21","strokeWidth":"1","strokeDasharray":"1.6 1.8","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"none","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M17.97 17.09A13 13 0 0 0 15.24 10M18.42 10.81L15.24 10L15.27 13.28","strokeWidth":"1.5","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M4.08 17.23L10.51 9.57L12.35 11.11L5.92 18.77Z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.12","stroke":"currentColor"}},
    {"t":"circle","a":{"cx":"5","cy":"18","r":"2.1","strokeWidth":"1.3"},"s":{"fill":"currentColor","fillOpacity":"0.25","stroke":"currentColor"}},
  ],
  jointSlider: [
    {"t":"path","a":{"d":"M2.5 16h19v3.5h-19z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M8 10h8v6H8z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M4.5 5.5L19.5 5.5M16.9 7.5L19.5 5.5L16.9 3.5M7.1 3.5L4.5 5.5L7.1 7.5","strokeWidth":"1.5","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
  ],
  jointCylindrical: [
    {"t":"path","a":{"d":"M2.5 10.5h19v3h-19z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.08","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M9 8h6v8H9z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M4.5 19.5L19.5 19.5M16.9 21.5L19.5 19.5L16.9 17.5M7.1 17.5L4.5 19.5L7.1 21.5","strokeWidth":"1.5","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M5.72 10.06A6.5 7.5 0 0 1 18.11 9.43M15.42 7.56L18.11 9.43L19.23 6.35","strokeWidth":"1.5","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
  ],
  jointPinSlot: [
    {"t":"path","a":{"d":"M2.5 5h19v14h-19z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.08","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M6.5 9.5h11a2.5 2.5 0 0 1 0 5h-11a2.5 2.5 0 0 1 0-5z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"currentColor"}},
    {"t":"circle","a":{"cx":"9","cy":"12","r":"2"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
    {"t":"path","a":{"d":"M12 12L18 12M15.4 14L18 12L15.4 10","strokeWidth":"1.4","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
  ],
  jointPlanar: [
    {"t":"path","a":{"d":"M2 18.5L7 8.5H22L17 18.5Z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.12","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M6 13.5L18 13.5M15.4 15.5L18 13.5L15.4 11.5M8.6 11.5L6 13.5L8.6 15.5","strokeWidth":"1.5","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
    {"t":"path","a":{"d":"M10.4 17.6L13.6 9.4M14.52 12.55L13.6 9.4L10.79 11.1M9.48 14.45L10.4 17.6L13.21 15.9","strokeWidth":"1.5","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
  ],
  jointBall: [
    {"t":"path","a":{"d":"M4 12.5a8 8 0 0 0 16 0h-2.6a5.4 5.4 0 0 1-10.8 0z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"currentColor"}},
    {"t":"circle","a":{"cx":"12","cy":"10.5","r":"4.6","strokeWidth":"1.3"},"s":{"fill":"currentColor","fillOpacity":"0.1","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M19.36 11.8A8.5 2.6 0 1 1 19.36 9.2M16.13 9.75L19.36 9.2L18 6.22","strokeWidth":"1.5","strokeLinecap":"round","strokeLinejoin":"round"},"s":{"fill":"none","stroke":"var(--c-fn,currentColor)"}},
  ],
  fnJoint: [
    {"t":"path","a":{"d":"M2.5 12.5h9v9h-9z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.2","stroke":"currentColor"}},
    {"t":"path","a":{"d":"M12.5 2.5h9v9h-9z","strokeWidth":"1.3","strokeLinejoin":"round","strokeLinecap":"round"},"s":{"fill":"currentColor","fillOpacity":"0.08","stroke":"currentColor"}},
    {"t":"circle","a":{"cx":"12","cy":"12","r":"3","strokeWidth":"1.6"},"s":{"fill":"var(--c-surface,#fff)","stroke":"var(--c-fn,currentColor)"}},
    {"t":"circle","a":{"cx":"12","cy":"12","r":"1.1"},"s":{"fill":"var(--c-fn,currentColor)","stroke":"none"}},
  ],
} as const satisfies GlyphSet;

export default joints;
