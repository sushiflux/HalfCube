// The frame of a legend that stands at the bottom left of the 3D view: it only shows (no control, no pointer events: the work area is for working) and takes
// its colours from the theme's tokens, so it reads in every theme. The kinds put their rows into it. Its place is the bottom of the layer the window puts
// every legend in (screens/main/AnalysisLegend.tsx), which ends above the navigation bar.
import type { ReactNode } from "react";

export function LegendCard({ kind, label, title, unit, children, note }: { kind: string; label: string; title: string; unit?: string; children: ReactNode; note: string }) {
  return (
    <div
      role="group"
      aria-label={label}
      data-overlay=""
      data-testid="analysis-legend"
      data-kind={kind}
      className="pointer-events-none absolute bottom-3 left-3 z-[5] w-[300px] max-w-[calc(100%-24px)] overflow-hidden rounded-card border border-line-strong bg-surface py-[9px] pr-3 pl-[15px]"
    >
      <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
      <div className="mb-1.5 text-[12.5px] font-semibold">
        {title} {unit ? <span className="font-medium text-muted">{unit}</span> : null}
      </div>
      {children}
      <div className="mt-1.5 min-h-[32px] text-[11.5px] leading-[1.35] text-muted">{note}</div>
    </div>
  );
}

/** One row of a legend of colour bands: the swatch, the word and the angle or value it stands for. */
export function LegendBand({ colour, label, detail, testId }: { colour: string; label: string; detail: string; testId: string }) {
  return (
    <div className="flex items-center gap-2 py-[2px]" data-testid={testId}>
      <span aria-hidden="true" className="h-3.5 w-7 flex-none rounded-[2px] border border-line-strong" style={{ background: colour }} />
      <span className="min-w-0 flex-1 truncate text-[12px] font-semibold">{label}</span>
      <span className="mono flex-none text-[11.5px] font-semibold text-muted">{detail}</span>
    </div>
  );
}
