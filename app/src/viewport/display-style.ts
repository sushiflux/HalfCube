// What each display style of the quick options draws (types.ts, DisplayStyle). Pure, tested in Node; the renderer only switches
// visibility and the face material by this table, so a switch is instant and uploads nothing.
import type { DisplayStyle } from "./types.ts";

export interface DisplayLook {
  /**
   * How the faces of bodies are drawn: "shaded" in their colours; "depth" invisible but still hiding what lies behind them (a pass that
   * writes only depth: hidden-line removal); "none" not at all (see-through).
   */
  faces: "shaded" | "depth" | "none";
  /** The visible B-rep edges (bodyEdge style). Without faces ("none") every edge counts as visible. */
  edges: boolean;
  /** The edges behind a face, dashed in the hiddenEdge style. */
  hiddenEdges: boolean;
  /** The outlines of curved faces (silhouette style); behind a face they are hidden lines like the edges. */
  silhouettes: boolean;
  /**
   * Picking: true when nothing hides a line (see-through), so edges and sketch lines behind a body can be picked too. Faces stay
   * pickable in every style: the face under the pointer is the nearest one the ray meets, whether it is drawn or not.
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
