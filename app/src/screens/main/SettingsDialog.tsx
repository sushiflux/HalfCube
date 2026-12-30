// The settings dialog (every setting lives here and nowhere in the work area; the arrangement of the panels is changed in the work area by
// moving them, and reset only here). Ten areas as a segmented tab bar (display,
// 3D view, graphics, navigation, sketch, drawings, keyboard, print, help, updates), the active one in the URL (`?settings=display|lines|view|graphics|navigation|sketch|drawings|keys|print|help|updates`);
// the page "Tastatur" (`keys`) is KeysSettings.tsx; the area
// "Darstellung" has two pages as sub-tabs, "Farbthema" (`display`) and "Linien" (`lines`, LinesSettings.tsx). The dialog has one fixed size for every
// page, so it does not jump when the page changes; a page that is longer scrolls inside it. A choice
// applies and is stored the moment it is made; there is no save button, and nothing in the window moves. Colour theme, light or
// dark and the language have their own stores; the rest goes through the settings store. The start values of the navigation
// bar (display style, projection, grid, orbit kind) set the state of a new window; the bar itself only switches the open window.
// The graphics tab is the opposite: its choices apply to the open view at once.
import { useEffect, useState } from "react";
import { i18n, useI18n } from "../../i18n/runtime.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { lockedReason } from "../../platform-limits.ts";
import { settingsStore, useSettings } from "../../prefs/settings-runtime.ts";
import { resolveSketchColour } from "../../prefs/settings.ts";
import { themeStore, useTheme } from "../../theme/runtime.ts";
import { getTheme, themeKeys, type Mode, type ThemeKey } from "../../theme/themes.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { BarRoom, Segmented } from "../../ui/Segmented.tsx";
import { Toggle } from "../../ui/Toggle.tsx";
import { HelperRestart } from "../../help/HelperRestart.tsx";
import { PrintSettings } from "../../print/PrintSettings.tsx";
import { UpdatesSettings } from "../../updates/UpdatesSettings.tsx";
import type { DisplayStyle, OrbitMode, OrbitPivotMode, Projection } from "../../viewport/types.ts";
import { DrawingSettings } from "./drawing/output/DrawingSettings.tsx";
import { GraphicsSettingsTab } from "./GraphicsSettings.tsx";
import { LinesSettings } from "./LinesSettings.tsx";
import { MouseHelp, MouseRows } from "./MouseRows.tsx";
import { displayEntries, orbitEntries, projectionEntries } from "./nav-menu-model.ts";
import { KeysSettings } from "./KeysSettings.tsx";
import { LanguageChoice } from "./LanguageChoice.tsx";
import { isDefaultArrangement } from "./panels/panel-layout.ts";
import { panelLayoutStore } from "./panels/panel-runtime.ts";
import { usePanelLayout } from "./panels/panel-store.ts";
import { InterfaceScaleRow } from "./InterfaceScaleRow.tsx";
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

/**
 * "Anordnung zurücksetzen": the browser back on the left at its default width, the palette under the axis navigator. The button can only be
 * used while something is not at its default place; the line under it says which of the two holds (both texts share one cell, so the row
 * never changes its height).
 */
function PanelLayoutReset() {
  const { t } = useI18n();
  const layout = usePanelLayout(panelLayoutStore);
  const atDefault = isDefaultArrangement(layout);
  return (
    <div className="flex flex-col items-start gap-1.5">
      <p className="text-[12.5px] leading-[1.4] text-muted">{t("main.settings.panelLayoutHelp")}</p>
      <Button onClick={() => panelLayoutStore.reset()} disabled={atDefault} icon={<Glyph name="undo" />} data-testid="panel-layout-reset">
        {t("main.settings.panelLayoutReset")}
      </Button>
      <p className="grid text-[12.5px] leading-[1.4] text-muted" data-testid="panel-layout-state" data-default={atDefault ? "" : undefined}>
        <span className={cx("col-start-1 row-start-1", !atDefault && "invisible")} aria-hidden={atDefault ? undefined : true}>
          {t("main.settings.panelLayoutIsDefault")}
        </span>
        <span className={cx("col-start-1 row-start-1", atDefault && "invisible")} aria-hidden={atDefault ? true : undefined}>
          {t("main.settings.panelLayoutChanged")}
        </span>
      </p>
    </div>
  );
}

/** The row the command search asked for (`n` counts the requests, so the same row can be asked for again). */
export interface SettingsFocus {
  /** The `testId` of the row. */
  row: string;
  n: number;
}

/** How long a row found by the command search stays marked. */
const FOUND_MS = 2400;

/**
 * Brings the row the command search asked for into view and marks it for a moment (the attribute data-found, see SettingsRow.tsx). The dialog and its tab
 * come onto the page a moment after the request, so the row is looked for on the next frames; a row that does not exist (a tab that shows something else in
 * this state) is left alone: the dialog is on the right tab anyway.
 */
function useFoundRow(focus: SettingsFocus | null): void {
  useEffect(() => {
    if (!focus) return;
    let frame = 0;
    let timer = 0;
    let marked: Element | null = null;
    let tries = 0;
    const look = () => {
      const row = document.querySelector(`[data-testid="settings-dialog"] [data-testid="${focus.row}"]`);
      if (row) {
        row.scrollIntoView({ block: "center" });
        row.setAttribute("data-found", "");
        marked = row;
        timer = window.setTimeout(() => row.removeAttribute("data-found"), FOUND_MS);
      } else if (++tries < 30) {
        frame = requestAnimationFrame(look);
      }
    };
    frame = requestAnimationFrame(look);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      marked?.removeAttribute("data-found");
    };
  }, [focus]);
}

/**
 * The areas of the tab bar in their order, each with its pages (the first page is the one the area opens on). An area with more than one page shows
 * them as sub-tabs under the tab bar. A new area or page is one entry here, its label in the catalogue and its value in url-state.ts (settingsTabs).
 */
export const SETTINGS_AREAS: readonly { id: string; label: MessageKey; pages: readonly { tab: SettingsTab; label?: MessageKey }[] }[] = [
  {
    id: "display",
    label: "main.settings.tabDisplay",
    pages: [
      { tab: "display", label: "main.lines.subTheme" },
      { tab: "lines", label: "main.lines.subLines" },
    ],
  },
  { id: "view", label: "main.settings.tabView", pages: [{ tab: "view" }] },
  { id: "graphics", label: "main.settings.tabGraphics", pages: [{ tab: "graphics" }] },
  { id: "navigation", label: "main.settings.tabNavigation", pages: [{ tab: "navigation" }] },
  { id: "sketch", label: "main.settings.tabSketch", pages: [{ tab: "sketch" }] },
  { id: "drawings", label: "main.drawingOutput.settings.tab", pages: [{ tab: "drawings" }] },
  { id: "keys", label: "main.keys.tab", pages: [{ tab: "keys" }] },
  { id: "print", label: "steps.print.settings.tab", pages: [{ tab: "print" }] },
  { id: "help", label: "main.help.settings.tab", pages: [{ tab: "help" }] },
  { id: "updates", label: "main.settings.tabUpdates", pages: [{ tab: "updates" }] },
];

/** The area a page belongs to. */
export const areaOf = (tab: SettingsTab) => SETTINGS_AREAS.find((area) => area.pages.some((page) => page.tab === tab)) ?? SETTINGS_AREAS[0]!;

export interface SettingsDialogProps {
  tab: SettingsTab | null;
  onTab: (tab: SettingsTab) => void;
  onClose: () => void;
  /** A row to bring into view and mark (the command search opened the dialog on its tab). */
  focusRow?: SettingsFocus | null;
}

export function SettingsDialog({ tab, onTab, onClose, focusRow = null }: SettingsDialogProps) {
  useFoundRow(focusRow);
  const { t, language } = useI18n();
  const { theme, mode } = useTheme();
  const settings = useSettings();
  // The dialog keeps showing the last area while it fades out.
  const asked: SettingsTab = tab ?? "display";
  // An area this build does not have (the command search or the address may still ask for it): the dialog opens on its first page.
  const shown: SettingsTab = lockedReason("settings", areaOf(asked).id) === undefined ? asked : "display";

  const area = areaOf(shown);
  // The tab bar turns into a list when the words of the areas need more than the width of the dialog (Segmented, "auto"); the list then stands in a column
  // of its own on the left, so the page keeps its height, and the sub-tabs and the page stand right of it. The tree is the same in both shapes.
  const [tabsListed, setTabsListed] = useState(false);
  const [body, setBody] = useState<HTMLElement | null>(null);

  return (
    <Dialog open={tab !== null} onClose={onClose} title={t("main.settings.title")} showClose closeTestId="settings-close" size="page">
      <div
        className={cx("flex min-h-0 flex-1", tabsListed ? "flex-row gap-5" : "flex-col")}
        data-testid="settings-dialog"
        ref={setBody}
      >
        <BarRoom.Provider value={body}>
          <Segmented<string>
            tabs
            label={t("main.settings.tabs")}
            value={area.id}
            onChange={(id) => {
              const next = SETTINGS_AREAS.find((a) => a.id === id);
              if (next) onTab(next.pages[0]!.tab);
            }}
            options={SETTINGS_AREAS.map((a) => {
              const locked = lockedReason("settings", a.id);
              return { value: a.id, label: t(a.label), testId: `settings-tab-${a.id}`, ...(locked !== undefined ? { disabled: true, hint: locked } : {}) };
            })}
            onOrientation={setTabsListed}
            className={cx("flex-none self-start", !tabsListed && "mb-2")}
          />
        </BarRoom.Provider>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {area.pages.length > 1 ? (
            <Segmented<SettingsTab>
              tabs
              size="sm"
              label={t(area.label)}
              value={shown}
              onChange={onTab}
              options={area.pages.map((page) => ({ value: page.tab, label: t(page.label ?? area.label), testId: `settings-sub-${page.tab}` }))}
              className="mb-1 self-start"
            />
          ) : null}
          {shown === "lines" ? (
            <div role="tabpanel" className="flex min-h-0 flex-1 flex-col pb-4">
              <LinesSettings focusRow={focusRow} />
            </div>
          ) : shown === "keys" ? (
            <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
              <KeysSettings />
            </div>
          ) : (
          <ScrollArea role="tabpanel" className="flex-1" viewportClassName="pb-4" edgeCues>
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
                  <LanguageChoice label={t("main.settings.language")} value={language} onChange={(l) => i18n.setLanguage(l)} />
                </Row>
                <InterfaceScaleRow />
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
                <Row label={t("main.settings.timelineGroups")} testId="setting-timeline-groups">
                  <div className="flex min-h-9 items-center">
                    <Toggle
                      checked={settings.timelineGroups === "on"}
                      onChange={(on) => settingsStore.set("timelineGroups", on ? "on" : "off")}
                      label={settings.timelineGroups === "on" ? t("main.settings.on") : t("main.settings.off")}
                      aria-label={t("main.settings.timelineGroups")}
                      testId="timeline-groups"
                    />
                  </div>
                  <p className="mt-1.5 text-[12.5px] leading-[1.4] text-muted">{t("main.settings.timelineGroupsHelp")}</p>
                </Row>
                <Row label={t("steps.component.bandSetting")} testId="setting-component-band">
                  <Segmented
                    label={t("steps.component.bandSetting")}
                    value={settings.componentBand}
                    onChange={(v) => settingsStore.set("componentBand", v)}
                    options={[
                      { value: "uniform", label: t("steps.component.bandEven"), testId: "component-band-uniform" },
                      { value: "own", label: t("steps.component.bandOwn"), testId: "component-band-own" },
                    ]}
                  />
                  <p className="mt-1.5 text-[12.5px] leading-[1.4] text-muted">{t("steps.component.bandHint")}</p>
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
                <Row label={t("main.settings.panelLayout")} testId="setting-panel-layout">
                  <PanelLayoutReset />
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
                    {settings.inputDevice === "mouse" ? <MouseHelp /> : t("main.settings.inputTouchpadHelp")}
                  </p>
                </Row>
                <MouseRows />
                <Row label={t("main.mouse.pivot")} testId="setting-orbit-pivot">
                  <Segmented<OrbitPivotMode>
                    label={t("main.mouse.pivot")}
                    value={settings.orbitPivot}
                    onChange={(v) => settingsStore.set("orbitPivot", v)}
                    options={[
                      { value: "auto", label: t("main.mouse.pivotAuto"), testId: "orbit-pivot-auto" },
                      { value: "pointer", label: t("main.mouse.pivotPointer"), testId: "orbit-pivot-pointer" },
                      { value: "target", label: t("main.mouse.pivotTarget"), testId: "orbit-pivot-target" },
                    ]}
                  />
                  <p className="mt-1.5 min-h-9 text-[12.5px] leading-[1.4] text-muted" data-testid="orbit-pivot-help">
                    {t(settings.orbitPivot === "auto" ? "main.mouse.pivotAutoHelp" : settings.orbitPivot === "pointer" ? "main.mouse.pivotPointerHelp" : "main.mouse.pivotTargetHelp")}
                  </p>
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
            ) : shown === "drawings" ? (
              <DrawingSettings />
            ) : shown === "print" ? (
              <PrintSettings />
            ) : shown === "help" ? (
              <>
                <Row label={t("main.help.settings.cards")} testId="setting-help-cards">
                  <div className="flex min-h-9 items-center">
                    <Toggle
                      checked={settings.helpCards === "on"}
                      onChange={(on) => settingsStore.set("helpCards", on ? "on" : "off")}
                      label={settings.helpCards === "on" ? t("main.settings.on") : t("main.settings.off")}
                      aria-label={t("main.help.settings.cards")}
                      testId="help-cards"
                    />
                  </div>
                  <p className="mt-1.5 text-[12.5px] leading-[1.4] text-muted">{t("main.help.settings.cardsHelp")}</p>
                </Row>
                <Row label={t("main.help.settings.clips")} testId="setting-help-clips">
                  <div className="flex min-h-9 items-center">
                    <Toggle
                      checked={settings.helpClips === "on"}
                      onChange={(on) => settingsStore.set("helpClips", on ? "on" : "off")}
                      label={settings.helpClips === "on" ? t("main.settings.on") : t("main.settings.off")}
                      aria-label={t("main.help.settings.clips")}
                      testId="help-clips"
                      disabled={settings.helpCards !== "on"}
                    />
                  </div>
                  <p className="mt-1.5 text-[12.5px] leading-[1.4] text-muted">{t("main.help.settings.clipsHelp")}</p>
                </Row>
                <Row label={t("main.liveHelper.settings.restart")} testId="setting-help-restart">
                  <HelperRestart />
                </Row>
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
                    value={resolveSketchColour(settings.sketchColour, theme, mode)}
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
          </ScrollArea>
          )}
        </div>
      </div>
    </Dialog>
  );
}
