// The lines of the isocurves on the faces of bodies, with a colour for each of their two families. One line layer per body and family: the colour and the
// weight are the theme's line kinds isocurveU and isocurveV (what the settings dialog lists as adjustable lines), so a change of the theme restyles them at
// once and nothing is uploaded again. A line lies on a face of its body: it is pulled towards the eye a little and sits in the depth slot of its body, so
// the faces of the same body never cover it while a face of another body in front of it does.
import * as THREE from "three/webgpu";
import { bodyDepthSlot } from "./depth.ts";
import { hangIn, type AnalysisHost, type AnalysisPart } from "./analysis-part.ts";
import { LineLayer } from "./three-lines.ts";
import type { AnalysisLines } from "./types.ts";

/** Above the faces of the bodies and the comb lines, below the manipulators. */
const RENDER_ORDER = 21;

interface Drawn {
  readonly item: AnalysisLines;
  readonly slot: number;
  readonly layer: LineLayer;
}

/** The depth slot of the body an item lies on; a body that is not in the list (it just went) takes the first slot. */
export const linesDepthSlot = (host: Pick<AnalysisHost, "bodyIndex">, item: AnalysisLines): number => bodyDepthSlot(Math.max(0, host.bodyIndex(item.bodyId)));

export function createLinesPart(host: AnalysisHost): AnalysisPart<AnalysisLines> {
  const group = new THREE.Group();
  const cutGroup = new THREE.Group();
  let drawn: Drawn[] = [];

  const home = (item: AnalysisLines): THREE.Group => (host.isCut(item.bodyId) ? cutGroup : group);

  const make = (item: AnalysisLines): Drawn => {
    const slot = linesDepthSlot(host, item);
    // A layer without segments is hidden by itself; an item that has none is kept (it still counts as an entry's content) and draws nothing.
    const layer = new LineLayer({ positions: item.segments }, { renderOrder: RENDER_ORDER, polygonOffset: true, depthSlot: slot });
    layer.setReversedDepth(host.reversedDepth());
    layer.applyStyle(host.style().lines[item.look]);
    home(item).add(layer.group);
    return { item, slot, layer };
  };

  const clear = (): void => {
    for (const d of drawn) {
      d.layer.group.removeFromParent();
      d.layer.dispose();
    }
    drawn = [];
  };

  return {
    group,
    cutGroup,
    set(content) {
      clear();
      drawn = content.map(make);
    },
    restyle() {
      const style = host.style();
      for (const d of drawn) {
        d.layer.setReversedDepth(host.reversedDepth());
        d.layer.applyStyle(style.lines[d.item.look]);
      }
    },
    bodiesChanged() {
      // A body that moved in the list has another depth slot: only the layers that lie in a slot that changed are made again.
      drawn = drawn.map((d) => {
        if (linesDepthSlot(host, d.item) === d.slot) return d;
        d.layer.group.removeFromParent();
        d.layer.dispose();
        return make(d.item);
      });
    },
    shownChanged() {
      for (const d of drawn) hangIn(home(d.item), d.layer.group);
    },
    updateFrame: () => undefined,
    info(): Record<string, number> {
      if (drawn.length === 0) return {};
      const count = (look: AnalysisLines["look"]): number => drawn.filter((d) => d.item.look === look).reduce((n, d) => n + d.item.segments.length / 6, 0);
      return { items: drawn.length, uSegments: count("isocurveU"), vSegments: count("isocurveV") };
    },
    dispose() {
      clear();
      group.removeFromParent();
      cutGroup.removeFromParent();
    },
  };
}

