// The switches of the active tool (the switch "copy" of move, "chain" of offset): a small card under the hint line (the column of SketchMode.tsx),
// one shared Checkbox per switch (E59: switches in compact palettes are checkboxes). It lies over the view like the hint line and the text dialog,
// so nothing else moves when a tool with switches comes or goes; the palette on the right has no room left below it. Nothing is shown for a tool
// without switches. The hint line of such a tool names the switch ("Ganze Kette"), so the two stand together.
import { useT } from "../../i18n/runtime.ts";
import { Checkbox } from "../../ui/Checkbox.tsx";
import type { SessionState, SketchSession } from "./session.ts";
import type { ToolOptionId } from "./tool.ts";

const label = {
  copy: "sketch.transform.copy",
  chain: "sketch.offset.chain",
  wholeBody: "sketch.project.wholeBody",
} as const satisfies Record<ToolOptionId, string>;

export function SketchToolOptions({ session, state }: { session: SketchSession; state: SessionState }) {
  const t = useT();
  if (state.toolOptions.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={t(`sketch.tools.${state.tool as "move"}`)}
      data-overlay=""
      data-testid="sketch-tool-options"
      data-tool={state.tool}
      className="pointer-events-auto flex flex-col rounded-ctl border border-line-strong bg-surface px-3 py-0.5 shadow-card"
    >
      {state.toolOptions.map((o) => (
        <Checkbox
          key={o.id}
          checked={o.checked}
          onChange={(on) => session.setToolOption(o.id, on)}
          tone="text"
          label={t(label[o.id])}
          className="h-7 text-[12.5px]"
          data-testid={`tool-option-${o.id}`}
        />
      ))}
    </div>
  );
}
