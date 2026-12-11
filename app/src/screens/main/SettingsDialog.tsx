// The settings dialog (every setting lives here and nowhere in the work area). Six areas as a segmented tab bar (display,
// 3D view, graphics, navigation, sketch, updates), the active one in the URL (`?settings=display|view|graphics|navigation|sketch|updates`). A choice
// applies and is stored the moment it is made; there is no save button, and nothing in the window moves. Colour theme, light or
// dark and the language have their own stores; the rest goes through the settings store. The start values of the navigation
// bar (display style, projection, grid, orbit kind) set the state of a new window; the bar itself only switches the open window.
// The graphics tab is the opposite: its choices apply to the open view at once.
import { i18n, useI18n } from "../../i18n/runtime.ts";
import type { Language } from "../../i18n/types.ts";
import { settingsStore, useSettings } from "../../prefs/settings-runtime.ts";
import { themeStore, useTheme } from "../../theme/runtime.ts";
import { getTheme, themeKeys, type Mode, type ThemeKey } from "../../theme/themes.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Toggle } from "../../ui/Toggle.tsx";
import { UpdatesSettings } from "../../updates/UpdatesSettings.tsx";
import type { DisplayStyle, OrbitMode, Projection } from "../../viewport/types.ts";
import { GraphicsSettingsTab } from "./GraphicsSettings.tsx";
import { displayEntries, orbitEntries, projectionEntries } from "./nav-menu-model.ts";
import { Row } from "./SettingsRow.tsx";
import type { SettingsTab } from "./url-state.ts";

/** Three small chips with the theme's own colours, so the list shows what each theme looks like in the current mode. */
function Swatch({ themeKey, mode }: { themeKey: ThemeKey; mode: Mode }) {
  const tokens = getTheme(themeKey).tokens[mode];
  return (
    <span aria-hidden="true" className="inline-flex overflow-hidden rounded-sm border border-line-strong">
      {[tokens.bg, tokens.primary, tokens.accent1].map((colour, i) => (
        <span key={i} className="inline-block h-4 w-3.5" style={{ background: colour }} />
      ))}
    </span>
  );
}

export interface SettingsDialogProps {
  tab: SettingsTab | null;
  onTab: (tab: SettingsTab) => void;
  onClose: () => void;
}

export function SettingsDialog({ tab, onTab, onClose }: SettingsDialogProps) {
  const { t, language } = useI18n();
  const { theme, mode } = useTheme();
  const settings = useSettings();
  // The dialog keeps showing the last area while it fades out.
  const shown: SettingsTab = tab ?? "display";

  return (
    <Dialog open={tab !== null} onClose={onClose} title={t("main.settings.title")} showClose size="lg">
      <div className="pb-1" data-testid="settings-dialog">
        <Segmented<SettingsTab>
          tabs
          label={t("main.settings.tabs")}
          value={shown}
          onChange={onTab}
          options={[
            { value: "display", label: t("main.settings.tabDisplay"), testId: "settings-tab-display" },
            { value: "view", label: t("main.settings.tabView"), testId: "settings-tab-view" },
            { value: "graphics", label: t("main.settings.tabGraphics"), testId: "settings-tab-graphics" },
            { value: "navigation", label: t("main.settings.tabNavigation"), testId: "settings-tab-navigation" },
            { value: "sketch", label: t("main.settings.tabSketch"), testId: "settings-tab-sketch" },
            { value: "updates", label: t("main.settings.tabUpdates"), testId: "settings-tab-updates" },
          ]}
          className="mb-1"
        />
        <div role="tabpanel" className="min-h-[330px]">
          {shown === "display" ? (
            <>
              <Row label={t("main.settings.theme")} testId="setting-theme">
                <Segmented<ThemeKey>
                  orientation="vertical"
                  label={t("main.settings.theme")}
                  value={theme}
                  onChange={(key) => themeStore.setTheme(key)}
                  options={themeKeys.map((key) => ({
                    value: key,
                    testId: `theme-${key}`,
                    label: (
                      <>
                        <Swatch themeKey={key} mode={mode} />
                        {t(`theme.${key}`)}
                      </>
                    ),
                  }))}
                  className="min-w-[220px]"
                />
              </Row>
              <Row label={t("main.settings.mode")} testId="setting-mode">
                <Segmented<Mode>
                  label={t("main.settings.mode")}
                  value={mode}
                  onChange={(m) => themeStore.setMode(m)}
                  options={[
                    { value: "light", label: t("main.settings.modeLight"), testId: "mode-light" },
                    { value: "dark", label: t("main.settings.modeDark"), testId: "mode-dark" },
                  ]}
                />
              </Row>
              <Row label={t("main.settings.language")} testId="setting-language">
                <Segmented<Language>
                  label={t("main.settings.language")}
                  value={language}
                  onChange={(l) => i18n.setLanguage(l)}
                  options={[
                    { value: "de", label: "Deutsch", testId: "language-de" },
                    { value: "en", label: "English", testId: "language-en" },
                  ]}
                />
              </Row>
              <Row label={t("main.settings.timeline")} testId="setting-timeline">
                <Segmented
                  label={t("main.settings.timeline")}
                  value={settings.timelineLabels}
                  onChange={(v) => settingsStore.set("timelineLabels", v)}
                  options={[
                    { value: "icons", label: t("main.settings.timelineIcons"), testId: "timeline-icons" },
                    { value: "names", label: t("main.settings.timelineNames"), testId: "timeline-names" },
                  ]}
                />
              </Row>
              <Row label={t("main.settings.axisLabels")} testId="setting-axis-labels">
                <Segmented
                  label={t("main.settings.axisLabels")}
                  value={settings.axisLabels}
                  onChange={(v) => settingsStore.set("axisLabels", v)}
                  options={[
                    { value: "views", label: t("main.settings.axisViews"), testId: "axis-views" },
                    { value: "xyz", label: t("main.settings.axisXyz"), testId: "axis-xyz" },
                  ]}
                />
              </Row>
            </>
          ) : shown === "view" ? (
            <>
              <Row label={t("main.settings.bodyDisplay")} testId="setting-start-display">
                <Segmented<DisplayStyle>
                  orientation="vertical"
                  label={t("main.settings.bodyDisplay")}
                  value={settings.startDisplayStyle}
                  onChange={(v) => settingsStore.set("startDisplayStyle", v)}
                  options={displayEntries.map((entry) => ({
                    value: entry.value,
                    testId: `start-display-${entry.value}`,
                    label: (
                      <>
                        <span className="text-[18px]">
                          <Glyph name={entry.glyph} />
                        </span>
                        {t(entry.label)}
                      </>
                    ),
                  }))}
                  className="min-w-[300px]"
                />
              </Row>
              <Row label={t("main.settings.projection")} testId="setting-start-projection">
                <Segmented<Projection>
                  label={t("main.settings.projection")}
                  value={settings.startProjection}
                  onChange={(v) => settingsStore.set("startProjection", v)}
                  options={projectionEntries.map((entry) => ({ value: entry.value, label: t(entry.label), testId: `start-projection-${entry.value}` }))}
                />
              </Row>
              <Row label={t("main.settings.gridStart")} testId="setting-start-grid">
                <div className="flex min-h-9 items-center">
                  <Toggle
                    checked={settings.startGrid === "on"}
                    onChange={(on) => settingsStore.set("startGrid", on ? "on" : "off")}
                    label={settings.startGrid === "on" ? t("main.settings.on") : t("main.settings.off")}
                    aria-label={t("main.settings.gridStart")}
                    testId="start-grid"
                  />
                </div>
              </Row>
              <Row label={t("main.settings.measureLook")} testId="setting-measure-look">
                <Segmented
                  orientation="vertical"
                  label={t("main.settings.measureLook")}
                  value={settings.measureLook}
                  onChange={(v) => settingsStore.set("measureLook", v)}
                  options={[
                    { value: "ruler", label: t("main.settings.measureLookRuler"), testId: "measure-look-ruler" },
                    { value: "dimension", label: t("main.settings.measureLookDimension"), testId: "measure-look-dimension" },
                    { value: "leader", label: t("main.settings.measureLookLeader"), testId: "measure-look-leader" },
                  ]}
                />
                <p className="mt-1.5 text-[12.5px] leading-[1.4] text-muted">{t("main.settings.measureLookHelp")}</p>
              </Row>
              <p className="pt-3 text-[12.5px] leading-snug text-muted">{t("main.settings.viewNote")}</p>
            </>
          ) : shown === "graphics" ? (
            <GraphicsSettingsTab />
          ) : shown === "navigation" ? (
            <>
              <Row label={t("main.settings.inputDevice")} testId="setting-input-device">
                <Segmented
                  label={t("main.settings.inputDevice")}
                  value={settings.inputDevice}
                  onChange={(v) => settingsStore.set("inputDevice", v)}
                  options={[
                    { value: "mouse", label: t("main.settings.inputMouse"), testId: "input-mouse" },
                    { value: "touchpad", label: t("main.settings.inputTouchpad"), testId: "input-touchpad" },
                  ]}
                />
                <p className="mt-1.5 min-h-9 text-[12.5px] leading-[1.4] text-muted" data-testid="input-device-help">
                  {settings.inputDevice === "mouse" ? t("main.settings.inputMouseHelp") : t("main.settings.inputTouchpadHelp")}
                </p>
              </Row>
              <Row label={t("main.settings.orbitAtPointer")} testId="setting-orbit-at-pointer">
                <div className="flex min-h-9 items-center">
                  <Toggle
                    checked={settings.orbitAtPointer === "on"}
                    onChange={(on) => settingsStore.set("orbitAtPointer", on ? "on" : "off")}
                    label={settings.orbitAtPointer === "on" ? t("main.settings.on") : t("main.settings.off")}
                    aria-label={t("main.settings.orbitAtPointer")}
                    testId="orbit-at-pointer"
                  />
                </div>
                <p className="mt-1.5 text-[12.5px] leading-[1.4] text-muted">{t("main.settings.orbitAtPointerHelp")}</p>
              </Row>
              <Row label={t("main.settings.orbitKind")} testId="setting-start-orbit">
                <Segmented<OrbitMode>
                  label={t("main.settings.orbitKind")}
                  value={settings.startOrbitMode}
                  onChange={(v) => settingsStore.set("startOrbitMode", v)}
                  options={orbitEntries.map((entry) => ({
                    value: entry.value,
                    testId: `start-orbit-${entry.value}`,
                    label: (
                      <>
                        <span className="text-[18px]">
                          <Glyph name={entry.glyph} />
                        </span>
                        {t(entry.label)}
                      </>
                    ),
                  }))}
                />
              </Row>
              <Row label={t("main.settings.wheelZoom")} testId="setting-wheel-zoom">
                <Segmented
                  orientation="vertical"
                  label={t("main.settings.wheelZoom")}
                  value={settings.wheelZoom}
                  onChange={(v) => settingsStore.set("wheelZoom", v)}
                  options={[
                    { value: "down-out", label: t("main.settings.wheelZoomOut"), testId: "wheel-zoom-down-out" },
                    { value: "down-in", label: t("main.settings.wheelZoomIn"), testId: "wheel-zoom-down-in" },
                  ]}
                />
              </Row>
              <p className="pt-3 text-[12.5px] leading-snug text-muted">{t("main.settings.navigationNote")}</p>
            </>
          ) : shown === "updates" ? (
            <UpdatesSettings />
          ) : (
            <>
              <Row label={t("main.settings.sketchFill")} testId="setting-sketch-fill">
                <Segmented
                  label={t("main.settings.sketchFill")}
                  value={settings.sketchFill}
                  onChange={(v) => settingsStore.set("sketchFill", v)}
                  options={[
                    { value: "band", label: t("main.settings.sketchBand"), testId: "sketch-fill-band" },
                    { value: "fill", label: t("main.settings.sketchArea"), testId: "sketch-fill-fill" },
                  ]}
                />
              </Row>
              <Row label={t("main.settings.sketchColour")} testId="setting-sketch-colour">
                <Segmented
                  label={t("main.settings.sketchColour")}
                  value={settings.sketchColour}
                  onChange={(v) => settingsStore.set("sketchColour", v)}
                  options={[
                    { value: "green", label: t("main.settings.sketchGreen"), testId: "sketch-colour-green" },
                    { value: "blue", label: t("main.settings.sketchBlue"), testId: "sketch-colour-blue" },
                  ]}
                />
              </Row>
              <Row label={t("main.settings.fieldLook")} testId="setting-field-look">
                <Segmented
                  label={t("main.settings.fieldLook")}
                  value={settings.fieldLook}
                  onChange={(v) => settingsStore.set("fieldLook", v)}
                  options={[
                    { value: "dimension", label: t("main.settings.fieldLookDimension"), testId: "field-look-dimension" },
                    { value: "tag", label: t("main.settings.fieldLookTag"), testId: "field-look-tag" },
                  ]}
                />
              </Row>
              <Row label={t("main.settings.sketchAutoOnFinish")} testId="setting-sketch-auto-on-finish">
                <div className="flex min-h-9 items-center">
                  <Toggle
                    checked={settings.sketchAutoOnFinish === "on"}
                    onChange={(on) => settingsStore.set("sketchAutoOnFinish", on ? "on" : "off")}
                    label={settings.sketchAutoOnFinish === "on" ? t("main.settings.on") : t("main.settings.off")}
                    aria-label={t("main.settings.sketchAutoOnFinish")}
                    testId="sketch-auto-on-finish"
                  />
                </div>
                <p className="mt-1.5 text-[12.5px] leading-[1.4] text-muted">{t("main.settings.sketchAutoOnFinishHelp")}</p>
              </Row>
              <p className="pt-3 text-[12.5px] leading-snug text-muted">{t("main.settings.sketchNote")}</p>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
