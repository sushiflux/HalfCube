// The line at the top centre of the view after a click on something of a component that is not active: it was only chosen as a reference, a double-click makes
// its component the active one.
import { useT } from "../../i18n/runtime.ts";
import { Glyph } from "../../ui/Glyph.tsx";

export function PaleHint({ body, component }: { body: string; component: string }) {
  const t = useT();
  return (
    <div
      role="status"
      data-overlay=""
      data-testid="pale-hint"
      className="pointer-events-none absolute top-[calc(var(--view-top,0px)+var(--badge-clear,2.5rem))] left-1/2 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-ctl border border-line-strong bg-surface px-3 py-1.5 text-[12.5px] font-medium shadow-card"
    >
      <span className="text-[16px] text-muted">
        <Glyph name="info" />
      </span>
      {t("steps.component.paleHint", { name: body, component })}
      <span aria-hidden="true" className="h-4 w-px bg-line" />
      <span className="shrink-0 text-muted">{t("steps.component.paleHintActivate")}</span>
    </div>
  );
}
