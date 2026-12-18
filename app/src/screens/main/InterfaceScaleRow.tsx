// The setting "Größe der Oberfläche" of the settings dialog (tab "Darstellung"): five levels in percent on top of the scale of Windows, applied at once. In a
// window too small for the chosen level the program uses the next smaller one until the window is bigger (prefs/interface-scale.ts); the line under the control says
// so, with room reserved for it from the start so nothing moves when it appears.
import { useEffect, useState } from "react";
import { useI18n } from "../../i18n/runtime.ts";
import { effectiveInterfaceScale, interfaceScaleFactor, INTERFACE_SCALES, type InterfaceScale } from "../../prefs/interface-scale.ts";
import { settingsStore, useSettings } from "../../prefs/settings-runtime.ts";
import { getDesktopBridge } from "../../platform.ts";
import { lockedReason } from "../../platform-limits.ts";
import { Segmented } from "../../ui/Segmented.tsx";
import { Row } from "./SettingsRow.tsx";

/** The level that applies in the program's window now (the chosen one, or a smaller one while the window is too small), in percent; null when it cannot be told. */
function useAppliedPercent(chosen: InterfaceScale): number | null {
  const [applied, setApplied] = useState<number | null>(null);
  useEffect(() => {
    const bridge = getDesktopBridge()?.panels;
    if (!bridge) return;
    let alive = true;
    const ask = () => {
      void bridge.mainBounds().then((bounds) => {
        if (alive && bounds) setApplied(Math.round(effectiveInterfaceScale(interfaceScaleFactor(chosen), bounds) * 100));
      });
    };
    ask();
    window.addEventListener("resize", ask);
    return () => {
      alive = false;
      window.removeEventListener("resize", ask);
    };
  }, [chosen]);
  return applied;
}

export function InterfaceScaleRow() {
  const { t } = useI18n();
  const settings = useSettings();
  const chosen = settings.interfaceScale;
  const applied = useAppliedPercent(chosen);
  const locked = lockedReason("settings", "interfaceScale");
  const smaller = applied !== null && applied < Number(chosen);
  return (
    <Row label={t("main.settings.interfaceScale")} testId="setting-interface-scale">
      <Segmented<InterfaceScale>
        label={t("main.settings.interfaceScale")}
        value={chosen}
        onChange={(v) => settingsStore.set("interfaceScale", v)}
        options={INTERFACE_SCALES.map((value) => ({ value, label: `${value} %`, testId: `interface-scale-${value}`, ...(locked !== undefined && value !== chosen ? { disabled: true, hint: locked } : {}) }))}
      />
      <p className="mt-1.5 text-[12.5px] leading-[1.4] text-muted">{t("main.settings.interfaceScaleHelp")}</p>
      {/* The room of the notice is always there (two lines), so it appearing moves nothing below it. */}
      <p data-testid="interface-scale-limited" role="status" className="mt-1.5 min-h-[2.8em] text-[12.5px] leading-[1.4] text-warning">
        {smaller ? t("main.settings.interfaceScaleLimited", { chosen, applied }) : ""}
      </p>
    </Row>
  );
}
