// The "Grafik" tab of the settings dialog: the quality level of the 3D view (a preset of the viewport), its individual options and
// the display accuracy of the model. The individual options sit in one section "Einzeln einstellen" below the level and the accuracy:
// closed at first, open while the level is "Benutzerdefiniert" or after the user opened it (remembered while the program runs), so the
// tab is about one screen high. A choice applies to the open view at once and is stored; there is no save button. Every
// text that can change with a choice has its room reserved (the candidates lie on top of each other, only the current one is
// visible), so nothing in the dialog moves when a level, an option or the accuracy changes.
import { useId, useMemo, useState } from "react";
import { useI18n } from "../../i18n/runtime.ts";
import { displayAccuracies, type DisplayAccuracy } from "../../model/display-accuracy.ts";
import {
  effectiveGraphics,
  graphicsOptionSpecs,
  graphicsQualitySettings,
  individualOptionsMemory,
  individualOptionsOpen,
  optionToText,
  patchForOption,
  patchForQuality,
  patchForReset,
  type GraphicsQualitySetting,
  type GraphicsSettings,
} from "../../prefs/graphics-settings.ts";
import { settingsStore, useSettings } from "../../prefs/settings-runtime.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { Toggle } from "../../ui/Toggle.tsx";
import { graphicsOptionRows, type GraphicsOptionRow } from "./graphics-options.ts";
import { RenderDeviceRow } from "./render/RenderDeviceRow.tsx";
import { SavedStepsRow } from "./SavedStepsRow.tsx";
import { Row } from "./SettingsRow.tsx";

const noteClass = "text-[12.5px] leading-[1.4] text-muted";

/** Texts that take turns in one place: all of them lie in the same grid cell, so the place is as high as the tallest one. */
function Reserved({ items, active, testId, className }: { items: readonly { id: string; text: string }[]; active: string; testId: string; className?: string }) {
  return (
    <div className={cx("grid", className)}>
      {items.map((item) => (
        <p key={item.id} aria-hidden={item.id === active ? undefined : true} data-testid={item.id === active ? testId : undefined} className={cx("col-start-1 row-start-1", noteClass, item.id !== active && "invisible")}>
          {item.text}
        </p>
      ))}
    </div>
  );
}

function OptionRow({ row, settings }: { row: GraphicsOptionRow; settings: GraphicsSettings }) {
  const { t } = useI18n();
  const spec = graphicsOptionSpecs[row.name];
  const value = effectiveGraphics(settings)[row.name];
  const change = (next: boolean | number) => settingsStore.setMany(patchForOption(settingsStore.getState(), row.name, next));
  const locked = row.needs !== undefined && !effectiveGraphics(settings)[row.needs];
  const label = t(row.label);
  return (
    <Row label={label} testId={`setting-graphics-${row.name}`}>
      {spec.kind === "switch" ? (
        <div className="flex min-h-9 items-center">
          <Toggle checked={value === true} onChange={change} label={value === true ? t("main.settings.on") : t("main.settings.off")} aria-label={label} testId={`graphics-${row.name}`} />
        </div>
      ) : (
        <Segmented<string>
          label={label}
          value={optionToText(row.name, value)}
          onChange={(text) => change(Number(text))}
          options={spec.values.map((v) => ({
            value: String(v),
            label: row.valueLabels?.[v] ? t(row.valueLabels[v]) : String(v),
            testId: `graphics-${row.name}-${v}`,
            ...(locked ? { disabled: true, hint: t("main.settings.graphics.needsGroundShadow") } : {}),
          }))}
        />
      )}
      <p className={cx("mt-1.5", noteClass)}>{t(row.help)}</p>
      <p className={cx("mt-1", noteClass)}>{t(row.cost)}</p>
    </Row>
  );
}

export function GraphicsSettingsTab() {
  const { t } = useI18n();
  const settings = useSettings();
  const quality = settings.graphicsQuality;
  // One text per state of the level row: a level's description, or the custom text for each level it can start from.
  const levelTexts = useMemo(
    () => [
      ...(["standard", "high", "maximum"] as const).map((level) => ({ id: level, text: t(`main.settings.graphics.${level}Help`) })),
      ...(["standard", "high", "maximum"] as const).map((level) => ({ id: `custom-${level}`, text: t("main.settings.graphics.customHelp", { level: t(`main.settings.graphics.${level}`) }) })),
    ],
    [t],
  );
  const individualId = useId();
  const [individualOpen, setIndividualState] = useState(() => individualOptionsOpen(quality, individualOptionsMemory.get()));
  const setIndividual = (open: boolean) => {
    individualOptionsMemory.set(open);
    setIndividualState(open);
  };
  // A level of "Benutzerdefiniert" shows its options: coming to it opens the section (state adjusted while rendering; it is not the
  // user's own choice, so the memory of the session stays as it was).
  const [seenQuality, setSeenQuality] = useState(quality);
  if (seenQuality !== quality) {
    setSeenQuality(quality);
    if (quality === "custom") setIndividualState(true);
  }
  const activeText = quality === "custom" ? `custom-${settings.graphicsBase}` : quality;

  return (
    <>
      <p className={cx("pt-1 pb-0.5", noteClass)} data-testid="graphics-note">
        {t("main.settings.graphics.note")}
      </p>
      <Row label={t("main.settings.graphics.quality")} testId="setting-graphics-quality">
        <Segmented<GraphicsQualitySetting>
          label={t("main.settings.graphics.qualityGroup")}
          value={quality}
          onChange={(q) => settingsStore.setMany(patchForQuality(q))}
          options={graphicsQualitySettings.map((q) => ({ value: q, label: t(`main.settings.graphics.${q}`), testId: `graphics-quality-${q}` }))}
        />
        <Reserved items={levelTexts} active={activeText} testId="graphics-quality-help" className="mt-1.5" />
        <div className="mt-2">
          {/* One element in both states (the focus stays on it after a click); the reason shows only while it is off. */}
          <Tip label={quality === "custom" ? "" : t("main.settings.graphics.resetNeeded")} align="start">
            <Button size="sm" disabled={quality !== "custom"} onClick={() => settingsStore.setMany(patchForReset(settingsStore.getState()))} data-testid="graphics-reset">
              {t("main.settings.graphics.reset")}
            </Button>
          </Tip>
        </div>
      </Row>
      <Row label={t("main.settings.graphics.accuracy")} testId="setting-display-accuracy">
        <Segmented<DisplayAccuracy>
          label={t("main.settings.graphics.accuracyGroup")}
          value={settings.displayAccuracy}
          onChange={(v) => settingsStore.set("displayAccuracy", v)}
          options={displayAccuracies.map((v) => ({
            value: v,
            label: t(v === "normal" ? "main.settings.graphics.accuracyNormal" : v === "fine" ? "main.settings.graphics.accuracyFine" : "main.settings.graphics.accuracyVeryFine"),
            testId: `display-accuracy-${v}`,
          }))}
        />
        <p className={cx("mt-1.5", noteClass)}>{t("main.settings.graphics.accuracyHelp")}</p>
        <p className={cx("mt-1", noteClass)}>{t("main.settings.graphics.accuracyCost")}</p>
      </Row>
      <SavedStepsRow />
      <RenderDeviceRow />
      {/* The section comes last, so opening it moves nothing above it. */}
      <div data-testid="setting-graphics-individual">
        <button
          type="button"
          aria-expanded={individualOpen}
          aria-controls={individualId}
          onClick={() => setIndividual(!individualOpen)}
          data-testid="graphics-individual-toggle"
          className="flex min-h-11 w-full cursor-pointer items-center gap-2 text-left text-[13.5px] font-medium text-fg hover:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        >
          <span className="text-[16px] text-muted">
            <Glyph name={individualOpen ? "chevronDown" : "chevronRight"} />
          </span>
          {t("main.settings.graphics.individual")}
        </button>
        {individualOpen ? (
          <div id={individualId} data-testid="graphics-individual" className="border-t border-line">
            {graphicsOptionRows.map((row) => (
              <OptionRow key={row.name} row={row} settings={settings} />
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
}
