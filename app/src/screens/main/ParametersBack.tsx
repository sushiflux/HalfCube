// "Zurück zu „Parameter ändern“": the way back after a click on a dimension or a field in the panel "Wird benutzt von" of the parameter dialog (roadmap 2.3, Konzept E148).
// The dialog closed and the window shows the place; this small control floats over the 3D view under the context badge, names the row the user came from and opens the
// dialog again with that row chosen. It goes away when it is used, when it is dismissed with its own close button, and when the dialog is opened any other way. Only
// the control takes the pointer; the view around it keeps its mouse. Light and dark through the theme tokens.
import { useSyncExternalStore } from "react";
import { requestParametersDialog } from "../../commands/builtin-parameters.ts";
import { useT } from "../../i18n/runtime.ts";
import { IconArrowLeft } from "../../ui/icons.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { ParametersBackStore } from "./parameters-return.ts";

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

export function ParametersBack({ store, onRefused }: { store: ParametersBackStore; onRefused?: (reason: string) => void }) {
  const t = useT();
  const jump = useSyncExternalStore(store.subscribe, store.get);
  if (!jump) return null;
  const back = () => {
    // The dialog's host clears the control when it opens; a refusal (another dialog holds the preview) keeps it and says why.
    const answer = requestParametersDialog(jump.rowKey);
    if (!answer.ok) onRefused?.(answer.reason);
  };
  return (
    <div
      data-overlay=""
      data-testid="param-back"
      role="group"
      aria-label={t("main.parameters.backLabel")}
      className="absolute top-[calc(var(--view-top,0px)+var(--badge-clear,2.5rem))] left-3 flex items-stretch overflow-hidden rounded-ctl border border-line-strong bg-surface text-[12.5px] shadow-card"
    >
      <button
        type="button"
        data-testid="param-back-button"
        onClick={back}
        className={cx("inline-flex h-8 cursor-pointer items-center gap-2 px-3 font-medium text-fg hover:bg-surface-2", FOCUS)}
      >
        <IconArrowLeft size={16} />
        {t("main.parameters.backLabel")}
      </button>
      <span data-testid="param-back-context" className="flex items-center border-l border-line px-2.5 text-muted">
        {t("main.parameters.backContext", { name: jump.label })}
      </span>
      <Tip label={t("main.parameters.backDismiss")} fixed align="end">
        <button
          type="button"
          data-testid="param-back-dismiss"
          aria-label={t("main.parameters.backDismiss")}
          onClick={() => store.set(null)}
          className={cx("inline-grid h-8 w-8 cursor-pointer place-items-center border-l border-line text-[14px] text-muted hover:bg-surface-2 hover:text-fg", FOCUS)}
        >
          <Glyph name="close" strokeWidth={1.6} />
        </button>
      </Tip>
    </div>
  );
}
