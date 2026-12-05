// The context badge over the 3D view (focus layout): which component is active and what the user is editing. It is a slim badge at the
// top left of the top-left view, not a row of its own, so the view gets the height. With one component it says so; in a sketch it shows the
// path and the plane. "Zur Baugruppe" and the occurrence note come with assemblies.
//
// Where it sits: 8 px below the top and 12 px from the left edge of the body of view 0 (the top-left view). With several views (or one shown
// alone) that is under the 30 px header of the view, and the badge is as wide as the view leaves room for beside its axis navigator; a longer
// text wraps to a second row instead of being cut. Everything else that opens at the top left or the top centre (sketch prompt, extrude panel,
// hints) starts under it: 40 px below the top of the view area, 56 px where the badge may wrap (the window sets --badge-clear).
// Only the badge itself takes the pointer; the view around it keeps its mouse.
import { useT } from "../../i18n/runtime.ts";
import { Glyph } from "../../ui/Glyph.tsx";

export interface ContextBarProps {
  componentName: string;
  /** Name of the sketch being edited and where it lies, as the whole phrase ("Ebene Oben (XY)", "auf Fläche von Körper1"). */
  sketch: { name: string; contextPlane: string } | null;
}

export function ContextBar({ componentName, sketch }: ContextBarProps) {
  const t = useT();
  return (
    <div
      data-overlay=""
      data-testid="context-bar"
      // Room is left for the axis navigator (top right of the same view).
      className="absolute top-2 left-3 z-[2] flex min-h-6 max-w-[calc(100%-164px)] flex-wrap items-center gap-x-2.5 gap-y-1 overflow-hidden rounded-ctl border border-muted bg-surface py-[3px] pr-2.5 pl-3.5 text-[12px] leading-none whitespace-nowrap"
    >
      <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
      <span className="font-medium text-muted">{sketch ? t("main.context.sketchEditing") : t("main.context.activeComponent")}</span>
      <span className="flex items-center gap-1 text-[13px] font-medium" data-testid="context-path">
        <span className="flex text-[15px] text-muted">
          <Glyph name="component" />
        </span>
        {sketch ? (
          <>
            <span>{componentName}</span>
            <span className="flex text-[15px] text-muted">
              <Glyph name="chevronRight" />
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="flex text-[15px] text-primary">
                <Glyph name="pencil" />
              </span>
              <b className="font-semibold">{sketch.name}</b>
            </span>
          </>
        ) : (
          <b className="font-semibold">{componentName}</b>
        )}
      </span>
      <span className="inline-flex items-center gap-1.5 font-medium text-muted" data-testid="context-plane">
        <span className="flex text-[14px]">
          <Glyph name={sketch ? "plane" : "info"} />
        </span>
        {sketch ? sketch.contextPlane : t("main.context.single")}
      </span>
    </div>
  );
}
