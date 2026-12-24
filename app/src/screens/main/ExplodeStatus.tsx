// What the status bar says while the exploded view is on. It follows the slider by itself, so the window is not drawn again for it.
import { useSyncExternalStore } from "react";
import { useT } from "../../i18n/runtime.ts";
import type { ExplodeView } from "./explode-view.ts";

export function ExplodeStatus({ view }: { view: ExplodeView }) {
  const t = useT();
  const { t: open } = useSyncExternalStore(view.subscribe, view.get);
  return (
    <span data-testid="status-explode" className="font-semibold text-fg tabular-nums">
      {t("steps.explode.status", { value: Math.round(open * 100) })}
    </span>
  );
}
