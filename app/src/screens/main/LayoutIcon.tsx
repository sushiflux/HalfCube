// The cells of a layout as a small icon: every cell an outlined rectangle, the active view's cell (a cell index, or -1 for none) filled in
// the function accent. Used by the layout button of the navigation bar and by the rows of its list.
import { layoutCells, type LayoutKind } from "../../viewport/view-layout.ts";

/** The cells of a layout in a 24 px box; `active` (a cell index or -1) is filled in the function accent. */
export function LayoutIcon({ kind, active = -1, className }: { kind: LayoutKind; active?: number; className?: string }) {
  return (
    <svg viewBox="0 3 24 18" width="1.25em" height="0.94em" aria-hidden="true" className={className}>
      {layoutCells(kind).map(([x, y, w, h], i) => (
        <rect
          key={i}
          x={x}
          y={y}
          width={w}
          height={h}
          rx={1}
          fill={i === active ? "var(--c-fn)" : "none"}
          fillOpacity={i === active ? 0.5 : 0}
          stroke={i === active ? "var(--c-fn)" : "currentColor"}
          strokeWidth={1.7}
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
