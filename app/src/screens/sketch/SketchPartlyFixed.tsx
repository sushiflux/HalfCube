// The note for constraints that are partly fixed already: a small box of its own under the palette, like the list of what is still
// missing. It is a rare state, so it gets no reserved room inside the palette (that left a permanent hole of three empty lines); it appears under the
// palette, which keeps its size, and the text stands there in full (the list of names wraps; where the column is too short, the whole column scrolls, SketchMode.tsx).
// It comes last in the column, so its appearing or going moves nothing else.
import type { DocumentSettings } from "../../document/types.ts";
import { useI18n, useT } from "../../i18n/runtime.ts";
import type { SketchView } from "../../model/index.ts";
import { partlyFixedHint } from "./status-model.ts";

export function SketchPartlyFixed({ view, settings }: { view: SketchView; settings?: DocumentSettings }) {
  const t = useT();
  const { language } = useI18n();
  const text = partlyFixedHint(t, view, language === "de", settings);
  if (text === null) return null;
  return (
    <div
      role="status"
      data-overlay=""
      data-testid="sketch-status-partial"
      className="pointer-events-auto relative shrink-0 overflow-hidden rounded-card border border-line-strong bg-surface shadow-card"
    >
      <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-warning" />
      <p className="py-2 pr-3 pl-3.5 text-[12px] leading-[1.35] text-muted">{text}</p>
    </div>
  );
}
