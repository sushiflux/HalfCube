// The row "Bilder rendern mit" of the graphics settings: what calculates the pictures, and what the program found for it. With one device there is nothing to choose
// and no row.
import { useSyncExternalStore } from "react";
import { useT } from "../../../i18n/runtime.ts";
import { settingsStore, useSettings } from "../../../prefs/settings-runtime.ts";
import { knownDevices } from "../../../render/known-devices.ts";
import { RENDER_DEVICE_CHOICES, type RenderDeviceChoice } from "../../../render/output.ts";
import { Segmented } from "../../../ui/Segmented.tsx";
import { Row } from "../SettingsRow.tsx";
import { hasDeviceChoice } from "./device-choice.ts";

export function RenderDeviceRow() {
  const t = useT();
  const { renderDevice } = useSettings();
  const devices = useSyncExternalStore(knownDevices.subscribe, knownDevices.get);
  if (!hasDeviceChoice()) return null;
  const usable = devices.filter((d) => d.usable), old = devices.filter((d) => !d.usable);
  const note = "text-[12.5px] leading-[1.4] text-muted";
  return (
    <Row label={t("main.render.device.label")} testId="setting-render-device">
      <Segmented<RenderDeviceChoice>
        label={t("main.render.device.label")}
        value={renderDevice}
        onChange={(v) => settingsStore.set("renderDevice", v)}
        options={RENDER_DEVICE_CHOICES.map((v) => ({ value: v, label: t(`main.render.device.${v}`), testId: `render-device-${v}` }))}
      />
      <p className={`mt-1.5 ${note}`}>{t("main.render.device.help")}</p>
      {usable.length > 0 ? <p className={`mt-1 ${note}`} data-testid="render-devices">{t("main.render.device.found", { names: usable.map((d) => d.name).join(", ") })}</p> : null}
      {old.map((d) => (
        <p key={d.id} className="mt-1 text-[12.5px] leading-[1.4] text-fg" data-testid={`render-device-old-${d.id}`}>
          {d.minDriver ? t("main.render.device.oldDriver", { name: d.name, version: d.minDriver }) : t("main.render.device.notUsable", { name: d.name })}
        </p>
      ))}
    </Row>
  );
}
