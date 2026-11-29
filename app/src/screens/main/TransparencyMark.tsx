// The sign of a see-through body in the browser tree: a half-filled drop and the percentage, in the muted row colour, before the eye. A
// collapsed row that holds such a body shows only the drop. Never colour alone: the sign and the number say it. It takes room only while
// there is something to say (value above 0), and the name in front of it keeps its place.
import { useT } from "../../i18n/runtime.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { percentText } from "./transparency-model.ts";
import type { TreeRow } from "./tree-model.ts";

export function TransparencyMark({ row }: { row: TreeRow }) {
  const t = useT();
  const percent = row.transparency;
  if (percent === undefined && !row.transparentBelow) return null;
  const label = percent !== undefined ? t("main.tree.transparency", { percent: percentText(percent) }) : t("main.tree.transparentBelow");
  return (
    <Tip label={label} align="end">
      <span role="img" aria-label={label} data-testid={`tree-transparency-${row.id}`} data-percent={percent ?? "below"} className="inline-flex h-[22px] flex-none items-center gap-0.5 text-[11.5px] text-muted">
        <span className="text-[15px]">
          <Glyph name="dropletHalf" />
        </span>
        {percent !== undefined ? <span className="mono font-semibold">{percentText(percent)}</span> : null}
      </span>
    </Tip>
  );
}
