// Isolating in the browser tree (roadmap 3.7, Konzept 4.5 and E152): the button at the end of a body, sketch or component row and the bar under the heading that says
// what is isolated. The decisions are in isolation-model.ts and use-isolation.ts; this file only draws and forwards.
import { useT } from "../../i18n/runtime.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { TreeRow } from "./tree-model.ts";

/**
 * The isolate button of a row. It takes its place in every row that can be isolated, so showing it moves nothing: it is visible while the pointer is over the row or
 * the focus is on it, and always while that row is the isolated one (then it is filled and a click ends the isolation). Like the eye it stays out of the Tab
 * order except on the selected row; the keys of the tree reach it through the row.
 */
export function IsolateButton({ row, isolated, tabbable, onToggle }: { row: TreeRow; isolated: boolean; tabbable: boolean; onToggle: () => void }) {
  const t = useT();
  const name = row.label;
  const label = isolated ? t("main.isolate.buttonEndLabel", { name }) : t("main.isolate.buttonLabel", { name });
  return (
    <Tip label={isolated ? t("main.isolate.buttonEnd") : t("main.isolate.button", { name })} align="end" className="[--hc-tip-max:230px]">
      <button
        type="button"
        tabIndex={tabbable ? 0 : -1}
        aria-label={label}
        aria-pressed={isolated}
        data-testid={`tree-isolate-${row.id}`}
        data-isolated={isolated ? "true" : "false"}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        className={cx(
          "inline-grid size-[22px] flex-none cursor-pointer place-items-center rounded-sm text-[15px]",
          isolated ? "bg-primary text-on-primary" : "text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-surface-2 hover:text-fg",
        )}
      >
        <Glyph name="isolate" />
      </button>
    </Tip>
  );
}

/** The bar under the heading of the tree while something is isolated: its name and "Beenden". It takes the height once and keeps it, so the list starts at the same place for every name. */
export function IsolationBar({ label, onEnd }: { label: string; onEnd: () => void }) {
  const t = useT();
  return (
    <div
      role="status"
      aria-label={t("main.isolate.barLabel")}
      data-testid="iso-strip"
      className="relative flex h-[31px] flex-none items-center gap-2 border-b border-line-strong bg-primary-soft pr-2.5 pl-3.5 text-[12.5px] before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']"
    >
      <span aria-hidden="true" className="inline-grid text-[16px]">
        <Glyph name="isolate" />
      </span>
      <span className="min-w-0 flex-1 overflow-hidden whitespace-nowrap" data-testid="iso-strip-text">
        {t("main.isolate.barText")} <b className="font-semibold">{label}</b>
      </span>
      <Tip label={t("main.isolate.endTip")} align="end">
        <Button variant="neutral" onClick={onEnd} data-testid="iso-end" className="!h-[22px] !border-muted !px-2 text-[12.5px]">
          {t("main.isolate.endButton")}
        </Button>
      </Tip>
    </div>
  );
}
