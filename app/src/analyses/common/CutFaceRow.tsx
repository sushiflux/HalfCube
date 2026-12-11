// The row "Cut face" of a legend: while a section cuts the bodies and closes the cut, its cut faces are tinted (two tints that take turns, with hatching) and
// those tints can be near the colours of the analysis the legend belongs to (blue "reachable" next to the blue cut face). So every legend names them, with
// the same two tints and the hatching the 3D view draws (viewport/analysis-style.ts), and the cut faces cannot be taken for a result of the analysis.
import { useT } from "../../i18n/runtime.ts";
import { useTheme } from "../../theme/runtime.ts";
import { analysisStyle } from "../../viewport/analysis-style.ts";
import type { HalfCubeDocument } from "../../document/types.ts";

/** Whether a visible section of the document closes its cut: only then there are cut faces to name. */
export function cutFacesShown(doc: Pick<HalfCubeDocument, "analyses">): boolean {
  return (doc.analyses ?? []).some((a) => a.kind === "section" && a.visible && a.showCap);
}

/** The hatching over a tint: thin lines in the hatch colour, a little under the 45 degrees the view draws them at. */
const hatched = (fill: string, hatch: string): string => `repeating-linear-gradient(45deg, ${hatch} 0 1px, transparent 1px 4px), ${fill}`;

export function CutFaceRow({ doc }: { doc: Pick<HalfCubeDocument, "analyses"> }) {
  const t = useT();
  const { theme, mode } = useTheme();
  if (!cutFacesShown(doc)) return null;
  const { caps } = analysisStyle(theme, mode).section;
  return (
    <div className="flex items-center gap-2 py-[2px]" data-testid="analysis-legend-cut">
      <span aria-hidden="true" className="flex h-3.5 w-7 flex-none overflow-hidden rounded-[2px] border border-line-strong">
        {caps.map((cap, i) => (
          <span key={i} className="h-full flex-1" style={{ background: hatched(cap.fill, cap.hatch) }} />
        ))}
      </span>
      <span className="min-w-0 flex-1 truncate text-[12px] font-semibold">{t("main.analysis.legend.cutFace")}</span>
    </div>
  );
}
