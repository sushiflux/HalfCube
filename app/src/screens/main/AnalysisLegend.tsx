// The colour bar over the 3D view for the entry that has the word (use-analyses.tsx): the legend of its kind (analyses/<kind>/ui.tsx).
//
// Every legend stands in one layer that ends above the navigation bar (which is centred at the bottom edge and opens its menus upwards), so no legend of any
// kind, present or future, can lie on a button of the bar, at any width of the window. A legend places itself at the bottom left of that layer.
import { useEffect, useRef } from "react";
import { analysisUiOf } from "../../analyses/ui-registry.ts";
import type { LegendModel } from "./use-analyses.tsx";

/** What the navigation bar takes at the bottom of the view: its 12 px margin, its 42 px and a gap of 8 px with the legends' own 12 px: the layer ends 50 px above the edge. */
export const NAVBAR_ZONE_PX = 50;
/** The custom property on the view area that tells what the legend takes above the navigation bar (its height and a gap; absent without a legend). */
export const LEGEND_LIFT_PROPERTY = "--legend-lift";
/** The distance of the strip of the measure dimension look from the bottom edge: above the navigation bar. */
export const STRIP_BOTTOM_PX = 60;
/** The gap between the legend and what stands on it: the legend's own 12 px to the layer's bottom edge and 8 px of air. */
const LEGEND_BOTTOM_GAP_PX = 20;

export function AnalysisLegend({ legend, decimalComma }: { legend: LegendModel; decimalComma: boolean }) {
  const Legend = analysisUiOf(legend.entry.kind)?.Legend;
  const layer = useRef<HTMLDivElement>(null);
  // What stands above the navigation bar as well (the strip of the measure tool) lifts itself by the legend's height, so the two never lie on each other.
  useEffect(() => {
    const el = layer.current;
    const area = el?.closest<HTMLElement>("[data-view-area]");
    if (!el || !area) return;
    const lift = () => {
      const card = el.firstElementChild;
      if (card) area.style.setProperty(LEGEND_LIFT_PROPERTY, `${Math.ceil(card.getBoundingClientRect().height) + LEGEND_BOTTOM_GAP_PX + NAVBAR_ZONE_PX - STRIP_BOTTOM_PX}px`);
      else area.style.removeProperty(LEGEND_LIFT_PROPERTY);
    };
    lift();
    const observer = new ResizeObserver(lift);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      observer.disconnect();
      area.style.removeProperty(LEGEND_LIFT_PROPERTY);
    };
  }, [legend.entry.kind, Legend]);
  if (!Legend) return null;
  return (
    <div ref={layer} className="pointer-events-none absolute inset-x-0 top-0" style={{ bottom: NAVBAR_ZONE_PX }} data-testid="analysis-legend-layer">
      <Legend {...legend} decimalComma={decimalComma} />
    </div>
  );
}
