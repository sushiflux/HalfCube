// A host of the analysis parts for the tests (viewport/analysis-part.ts): its state can be changed between two calls, as the view changes it.
import { themeKeys } from "../../../app/src/theme/themes.ts";
import type { AnalysisHost } from "../../../app/src/viewport/analysis-part.ts";
import type { CutPlane } from "../../../app/src/viewport/section-clip.ts";
import { styleFromTheme, type ViewportStyle } from "../../../app/src/viewport/style.ts";
import type { BodyData } from "../../../app/src/viewport/types.ts";

export interface HostState {
  bodies: BodyData[];
  /** The order of the bodies where a test needs no bodies; else the one of `bodies`. */
  order: string[] | null;
  style: ViewportStyle;
  reversed: boolean;
  plane: CutPlane | null;
  /** The bodies the section cuts while there is a plane. */
  cut: string[];
  /** The opacity of the shaded faces by body; 1 for one that is not named. */
  opacity: Record<string, number>;
  pixelRatio: number;
}

export function testHost(over: Partial<HostState> = {}): { state: HostState; host: AnalysisHost } {
  const state: HostState = { bodies: [], order: null, style: styleFromTheme(themeKeys[0], "light"), reversed: true, plane: null, cut: [], opacity: {}, pixelRatio: 1, ...over };
  const host: AnalysisHost = {
    combStyles: () => ({ tooth: state.style.analysis.combTooth, envelope: state.style.analysis.combEnvelope }),
    reversedDepth: () => state.reversed,
    bodyIndex: (id) => (state.order ?? state.bodies.map((b) => b.id)).indexOf(id),
    style: () => state.style,
    bodies: () => state.bodies,
    cut: () => state.plane,
    isCut: (id) => state.plane !== null && state.cut.includes(id),
    faceOpacity: (id) => state.opacity[id] ?? 1,
    pixelRatio: () => state.pixelRatio,
  };
  return { state, host };
}
