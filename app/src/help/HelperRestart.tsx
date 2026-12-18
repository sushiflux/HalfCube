// The restart of the live helper in the settings (the page "Hilfe"): the intro comes again once the settings are closed and every view shows its hints by itself again.
// The answer under the button has its room from the start (it is there, only invisible), so nothing moves when it appears.
import { useState } from "react";
import { useI18n } from "../i18n/runtime.ts";
import { Button } from "../ui/Button.tsx";
import { cx } from "../ui/cx.ts";
import { Glyph } from "../ui/Glyph.tsx";
import { helperStore } from "./live-helper-runtime.ts";
import type { HelperStore } from "./live-helper-store.ts";

export function HelperRestart({ store = helperStore }: { store?: HelperStore }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  return (
    <div className="flex flex-col items-start gap-1.5">
      <p className="text-[12.5px] leading-[1.4] text-muted">{t("main.liveHelper.settings.restartHelp")}</p>
      <Button
        onClick={() => {
          store.restartAll();
          setDone(true);
        }}
        icon={<Glyph name="undo" />}
        data-testid="help-restart"
      >
        {t("main.liveHelper.settings.restartButton")}
      </Button>
      <p className="grid text-[12.5px] leading-[1.4] text-muted" role="status" data-testid="help-restart-state">
        <span className={cx("col-start-1 row-start-1", !done && "invisible")} aria-hidden={done ? undefined : true}>
          {t("main.liveHelper.settings.restartDone")}
        </span>
      </p>
    </div>
  );
}
