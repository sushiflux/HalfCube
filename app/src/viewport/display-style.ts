// What each display style of the quick options draws (types.ts, DisplayStyle), and the see-through look that holds while the right Alt
// key (AltGr) is down (see-through-key.ts). Pure, tested in Node; the renderer only switches visibility and the face material by this
// table, so a switch is instant and uploads nothing.
import { sharedOpacity } from "../theme/themes.ts";
import type { DisplayStyle } from "./types.ts";

export interface DisplayLook {
  /**
   * How the faces of bodies are drawn: "shaded" in their colours; "depth" invisible but still hiding what lies behind them (a pass that
   * writes only depth: hidden-line removal); "none" not at all (see-through); "ghost" strongly translucent (see SEE_THROUGH_OPACITY), every
   * layer of a body seen through the ones in front, while the lines still tell the visible edges from the hidden ones as if the faces
   * were solid, and nothing else in the view is hidden by a body.
   */
  faces: "shaded" | "depth" | "none" | "ghost";
  /** The visible B-rep edges (bodyEdge style). Without faces ("none") every edge counts as visible. */
  edges: boolean;
  /** The edges behind a face, dashed in the hiddenEdge style. */
  hiddenEdges: boolean;
  /** The outlines of curved faces (silhouette style); behind a face they are hidden lines like the edges. */
  silhouettes: boolean;
  /**
   * Picking: true when nothing hides a line (see-through), so edges and sketch lines behind a body can be picked too. Faces stay
   * pickable in every style: the face under the pointer is the nearest one the ray meets, whether it is drawn or not. Picking reads
   * the look of the display style only, never SEE_THROUGH_LOOK: what the see-through look draws selects nothing.
   */
  linesSeeThrough: boolean;
}

const looks: Record<DisplayStyle, DisplayLook> = {
  shaded: { faces: "shaded", edges: false, hiddenEdges: false, silhouettes: false, linesSeeThrough: false },
  shadedHidden: { faces: "shaded", edges: true, hiddenEdges: true, silhouettes: true, linesSeeThrough: false },
  shadedEdges: { faces: "shaded", edges: true, hiddenEdges: false, silhouettes: true, linesSeeThrough: false },
  wireframe: { faces: "none", edges: true, hiddenEdges: false, silhouettes: true, linesSeeThrough: true },
  wireframeHidden: { faces: "depth", edges: true, hiddenEdges: true, silhouettes: true, linesSeeThrough: false },
  wireframeVisible: { faces: "depth", edges: true, hiddenEdges: false, silhouettes: true, linesSeeThrough: false },
};

export function displayLook(style: DisplayStyle): DisplayLook {
  return looks[style];
}

/** The start value of the view (the settings dialog can choose another one). */
export const DEFAULT_DISPLAY_STYLE: DisplayStyle = "shadedEdges";

/**
 * The see-through look while the key is held, whatever the display style is: strongly translucent faces, the visible edges solid (bodyEdge
 * style), the hidden ones dashed (hiddenEdge style), the outlines of curved faces shown. Display only: it changes no document, no setting
 * and no selection.
 */
export const SEE_THROUGH_LOOK: DisplayLook = { faces: "ghost", edges: true, hiddenEdges: true, silhouettes: true, linesSeeThrough: false };

/** How opaque a body is drawn in the see-through look: 25 % (75 % transparency, the value of the theme), unless the body is more transparent than that itself. */
export const SEE_THROUGH_OPACITY = sharedOpacity.seeThrough;

/** The opacity a body is drawn with while the see-through look holds (0..1): its own when that is lower, otherwise SEE_THROUGH_OPACITY. */
export function seeThroughOpacity(own: number): number {
  return Math.min(own, SEE_THROUGH_OPACITY);
}

/** The look that is drawn: the see-through look while the key is held, otherwise the one of the display style. */
export function drawnLook(style: DisplayStyle, seeThrough: boolean): DisplayLook {
  return seeThrough ? SEE_THROUGH_LOOK : looks[style];
}
