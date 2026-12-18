// The settings page "Darstellung → Linien": every line type of the 3D view
// and the sketch with its own colour, weight, dash style (where allowed) and fill opacity (where it has a fill), per colour theme and per light and dark.
// On the left the line types in groups (colour dot, name, "angepasst", a warning when the contrast is too low); on the right everything about the
// chosen line type: the sample scenes, the values for light and dark side by side (a click chooses which is edited), our own colour picker, weight,
// opacity and dash style, and the contrast against the view. Every change applies at once to the open 3D view and is stored (there is no save
// button); nothing in the window moves when a value, a warning or the edited mode changes. The chosen line type is in the address (`line=`).
import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { useI18n } from "../../i18n/runtime.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { LINE_CAPABILITIES, LINE_STYLE_IDS, isLineStyleId, type DashId, type LineMode, type LineOverride, type LineOverrides, type LineStyleId } from "../../prefs/line-styles-schema.ts";
import { DASH_PATTERNS, lineContrast, lineDefaults, lineValues, MIN_LINE_CONTRAST, normaliseOverride, type LineValues } from "../../theme/line-styles.ts";
import { lineStylesStore, useLineOverrides } from "../../theme/line-styles-runtime.ts";
import { useTheme } from "../../theme/runtime.ts";
import { getTheme, type Mode, type ThemeKey } from "../../theme/themes.ts";
import { Button, IconButton } from "../../ui/Button.tsx";
import { ColourPicker, fieldClass, GradientSlider, ReservedMessage } from "../../ui/colour-picker/index.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Tip } from "../../ui/Tip.tsx";
import {
  dashReason,
  formatRatio,
  formatWeight,
  hasDash,
  isLowContrast,
  LINE_GROUPS,
  lineOfRow,
  lineRowTestId,
  lockedDash,
  lowContrastLines,
  readOpacity,
  readWeight,
  stepLine,
  swatchColours,
} from "./lines-settings-model.ts";
import { Scene3d, SceneSketch, type PreviewLook } from "./LinesPreview.tsx";
import type { SettingsFocus } from "./SettingsDialog.tsx";
import { patchUrl, readUrlState } from "./url-state.ts";

const typeName = (id: LineStyleId): MessageKey => `main.lines.types.${id}` as MessageKey;

/** A small line in a line type's values on the view colour of a mode (the mode cards). */
function Sample({ values, background, width }: { values: LineValues; background: string; width: number }) {
  const dash = values.pattern === "" ? undefined : values.pattern.split(/[\s,]+/).join(",");
  return (
    <svg width={width} height={18} viewBox={`0 0 ${width} 18`} aria-hidden="true" className="block flex-none rounded-sm">
      <rect width={width} height={18} rx={3} fill={background} />
      {values.weight === null && values.opacity !== null ? <rect x={6} y={3} width={width - 12} height={12} fill={values.colour} fillOpacity={values.opacity / 100} /> : null}
      {values.weight === null && values.opacity === null ? (
        <text x={width / 2} y={13} textAnchor="middle" fontSize={12} fontFamily="Geist Mono, ui-monospace, monospace" fill={values.colour}>
          42,0
        </text>
      ) : null}
      {values.weight !== null ? (
        <>
          {values.opacity !== null ? <rect x={6} y={3} width={width - 12} height={12} fill={values.colour} fillOpacity={values.opacity / 100} /> : null}
          <line x1={4} x2={width - 4} y1={9} y2={9} stroke={values.colour} strokeWidth={Math.max(0.5, values.weight)} {...(dash ? { strokeDasharray: dash } : {})} />
        </>
      ) : null}
    </svg>
  );
}

/** The picture of a dash style in its segment. */
function DashIcon({ dash }: { dash: DashId }) {
  const pattern = DASH_PATTERNS[dash];
  return (
    <svg width={26} height={8} viewBox="0 0 26 8" aria-hidden="true">
      <line x1={1} x2={25} y1={4} y2={4} stroke="currentColor" strokeWidth={1.6} {...(pattern ? { strokeDasharray: pattern.split(" ").join(",") } : {})} />
    </svg>
  );
}

/**
 * A slider with a number field for a value of the line (weight in px, opacity in percent). The field is read on every keystroke: a number that is fine
 * is applied at once, one that is not marks the field and says the rule in the reserved message line under it (nothing moves).
 */
function ValueSlider(props: {
  label: string;
  fieldLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  text: string;
  read: (text: string) => number | null;
  rule: string;
  onChange: (value: number) => void;
  onCommit: () => void;
  testId: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const invalid = draft !== null && props.read(draft) === null;
  const messageId = `${props.testId}-message`;
  const apply = () => {
    if (draft === null) return;
    if (props.read(draft) !== null) {
      setDraft(null);
      props.onCommit();
    } else if (draft.trim() === "") setDraft(null);
  };
  return (
    <div data-testid={props.testId}>
      <div className="grid grid-cols-[78px_minmax(0,1fr)_64px] items-center gap-2">
        <span className="text-[13px] font-medium">{props.label}</span>
        <GradientSlider
          label={props.label}
          value={props.value}
          min={props.min}
          max={props.max}
          step={props.step}
          track="linear-gradient(90deg,var(--c-line),var(--c-line-strong))"
          valueText={`${props.text} ${props.unit}`}
          onChange={(n) => {
            setDraft(null);
            props.onChange(n);
          }}
          onCommit={props.onCommit}
          testId={`${props.testId}-slider`}
        />
        <span className="flex items-center gap-1">
          <input
            value={draft ?? props.text}
            aria-label={props.fieldLabel}
            aria-invalid={invalid}
            aria-describedby={invalid ? messageId : undefined}
            data-testid={`${props.testId}-field`}
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              const text = event.currentTarget.value;
              setDraft(text);
              const n = props.read(text);
              if (n !== null) props.onChange(n);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                apply();
              } else if (event.key === "Escape" && draft !== null) {
                event.preventDefault();
                event.stopPropagation();
                setDraft(null);
              }
            }}
            onBlur={apply}
            className={fieldClass({ invalid, className: "w-full text-right" })}
          />
          <span className="text-[12px] text-muted">{props.unit}</span>
        </span>
      </div>
      <ReservedMessage id={messageId} text={invalid ? props.rule : ""} testId={`${props.testId}-message`} className="mt-1 h-5" />
    </div>
  );
}

export interface LinesSettingsProps {
  /** A row the command search asked for: a line type's row chooses that line type. */
  focusRow: SettingsFocus | null;
}

export function LinesSettings({ focusRow }: LinesSettingsProps) {
  const { t, language } = useI18n();
  const theme = useActiveTheme();
  const confirm = useConfirm();
  const decimalComma = usesDecimalComma(language);
  // Which mode is edited: the one the window shows when the page opens; the band and the mode cards switch it (the window's mode stays).
  const [edited, setEdited] = useState<LineMode>(theme.mode);
  const [chosen, setChosen] = useState<LineStyleId>(() => {
    const fromSearch = focusRow ? lineOfRow(focusRow.row) : null;
    const fromUrl = readUrlState().line;
    return fromSearch ?? (isLineStyleId(fromUrl) ? fromUrl : LINE_STYLE_IDS[0]);
  });
  // The command search asked for a line type's row while the page was open: choose it (the dialog brings the row into view and marks it).
  const [seenFocus, setSeenFocus] = useState(focusRow);
  if (focusRow !== seenFocus) {
    setSeenFocus(focusRow);
    const id = focusRow ? lineOfRow(focusRow.row) : null;
    if (id) setChosen(id);
  }
  const overrides = useLineOverrides(theme.key, edited);
  const overridesLight = useLineOverrides(theme.key, "light");
  const overridesDark = useLineOverrides(theme.key, "dark");
  const byMode: Record<Mode, LineOverrides> = { light: overridesLight, dark: overridesDark };

  useEffect(() => {
    patchUrl({ line: chosen });
  }, [chosen]);
  // Whatever waits is written when the page goes away (the dialog closes or another tab is chosen).
  useEffect(() => () => lineStylesStore.flush(), []);

  const themeName = t(`theme.${theme.key}` as MessageKey);
  const modeName = (m: Mode): string => t(m === "light" ? "main.settings.modeLight" : "main.settings.modeDark");
  const caps = LINE_CAPABILITIES[chosen];
  const values = lineValues(theme.key, edited, overrides, chosen);
  const defaults = lineDefaults(theme.key, edited, chosen);
  const modifiedCount = LINE_STYLE_IDS.filter((id) => overrides[id] !== undefined).length;
  const low = lowContrastLines(theme.key, edited, overrides);
  const tokens = getTheme(theme.key).tokens[edited];

  const look: PreviewLook = useMemo(
    () => ({
      values: Object.fromEntries(LINE_STYLE_IDS.map((id) => [id, lineValues(theme.key, edited, overrides, id)])) as Record<LineStyleId, LineValues>,
      background: tokens.viewport,
      faces: { top: tokens.faceTop, left: tokens.faceLeft, right: tokens.faceRight },
    }),
    [theme.key, edited, overrides, tokens],
  );

  /** Changes fields of the chosen line type in the edited mode; fields equal to the theme's value are dropped. */
  const change = (patch: LineOverride) => {
    const next = normaliseOverride(theme.key, edited, chosen, { ...overrides[chosen], ...patch });
    lineStylesStore.setLine(theme.key, edited, chosen, next);
  };
  const resetLine = () => {
    lineStylesStore.setLine(theme.key, edited, chosen, undefined);
    lineStylesStore.flush();
  };
  const resetAll = async () => {
    if (modifiedCount === 0) return;
    const other = modeName(edited === "light" ? "dark" : "light");
    const yes = await confirm({
      title: t("main.lines.confirmTitle"),
      message: modifiedCount === 1 ? t("main.lines.confirmOne", { theme: themeName, mode: modeName(edited), other }) : t("main.lines.confirmMany", { count: modifiedCount, theme: themeName, mode: modeName(edited), other }),
      confirmLabel: t("main.lines.confirmButton"),
      tone: "destructive",
    });
    if (yes) lineStylesStore.resetAll(theme.key, edited);
  };

  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = stepLine(chosen, event.key);
    if (!next) return;
    event.preventDefault();
    setChosen(next);
    // The focus follows the chosen row.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="${lineRowTestId(next)}"]`)?.focus());
  };

  const ratio = lineContrast(values.colour, theme.key, edited);
  const lowNow = ratio < MIN_LINE_CONTRAST;
  const modified = overrides[chosen] !== undefined;
  const reason = dashReason(chosen);

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="lines-settings" data-edited-mode={edited}>
      {/* The band: who is edited, light or dark, the contrast count, reset all. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line pt-1 pb-3" data-testid="setting-lines">
        <span className="inline-flex items-center gap-2 text-[13px]">
          <span className="text-[15px] text-muted">
            <Glyph name="pencil" />
          </span>
          <span data-testid="lines-editing">{t("main.lines.editing", { theme: themeName, mode: modeName(edited) })}</span>
        </span>
        <Segmented<LineMode>
          size="sm"
          label={t("main.lines.editMode")}
          value={edited}
          onChange={setEdited}
          options={(["light", "dark"] as const).map((m) => ({
            value: m,
            testId: `lines-mode-${m}`,
            label: (
              <>
                <span className="text-[14px]">
                  <Glyph name={m === "light" ? "sun" : "moon"} />
                </span>
                {modeName(m)}
              </>
            ),
          }))}
        />
        <span className="ml-auto grid text-[12.5px]" data-testid="lines-contrast-count" data-low={low.length}>
          {/* Both texts share one cell, so the band never changes its size. */}
          <span className={cx("col-start-1 row-start-1 inline-flex items-center justify-end gap-1.5 text-fg", low.length === 0 && "invisible")} aria-hidden={low.length === 0 ? true : undefined}>
            <span className="text-[15px] text-warning">
              <Glyph name="warning" />
            </span>
            {low.length === 1 ? t("main.lines.lowOne") : t("main.lines.lowMany", { count: low.length })}
          </span>
          <span className={cx("col-start-1 row-start-1 inline-flex items-center justify-end gap-1.5 text-muted", low.length > 0 && "invisible")} aria-hidden={low.length > 0 ? true : undefined}>
            <span className="text-[15px] text-toggle-on">
              <Glyph name="check" />
            </span>
            {t("main.lines.allOk")}
          </span>
        </span>
        <Tip label={modifiedCount === 0 ? t("main.lines.resetAllNone") : t("main.lines.resetAllSome", { count: modifiedCount })} fixed>
          <Button size="sm" icon={<Glyph name="undo" />} disabled={modifiedCount === 0} onClick={() => void resetAll()} data-testid="lines-reset-all">
            {t("main.lines.resetAll")}
          </Button>
        </Tip>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(200px,264px)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-5 pt-3 max-[760px]:grid-cols-1 max-[760px]:grid-rows-[minmax(0,2fr)_minmax(0,3fr)]">
        {/* The list of line types. */}
        <ScrollArea className="min-h-0" viewportClassName="h-full overflow-x-hidden pr-2 pb-3">
          <div role="listbox" aria-label={t("main.lines.list")} aria-activedescendant={undefined} onKeyDown={onListKey} data-testid="lines-list">
            {LINE_GROUPS.map((group) => (
              <div key={group.id} role="group" aria-label={t(`main.lines.groups.${group.id}` as MessageKey)} className="pb-2">
                <div className="px-3 pt-2 pb-1 text-[12px] font-semibold text-muted">{t(`main.lines.groups.${group.id}` as MessageKey)}</div>
                {group.lines.map((id) => {
                  const own = lineValues(theme.key, edited, overrides, id);
                  const on = id === chosen;
                  const lowRow = isLowContrast(theme.key, edited, overrides, id);
                  return (
                    <button
                      key={id}
                      type="button"
                      role="option"
                      aria-selected={on}
                      tabIndex={on ? 0 : -1}
                      data-testid={lineRowTestId(id)}
                      data-modified={overrides[id] !== undefined ? "" : undefined}
                      data-low={lowRow ? "" : undefined}
                      onClick={() => setChosen(id)}
                      className={cx(
                        "relative flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-sm px-3 py-1.5 text-left text-[13px] outline-offset-[-3px]",
                        "data-[found]:bg-primary-soft data-[found]:shadow-[inset_3px_0_0_var(--c-primary)]",
                        on ? "bg-primary-soft font-semibold text-fg" : "font-medium text-fg hover:bg-surface-2",
                      )}
                    >
                      <span aria-hidden="true" className="size-3 flex-none rounded-[3px] border border-line-strong" style={{ background: own.colour }} />
                      {/* A name that is longer than the list wraps (a row grows by a line), never cut. */}
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t(typeName(id))}</span>
                      {overrides[id] !== undefined ? <span className="flex-none text-[11px] font-medium text-muted">{t("main.lines.modified")}</span> : null}
                      {lowRow ? (
                        <span className="flex-none text-[14px] text-warning" role="img" aria-label={t("main.lines.lowMark")}>
                          <Glyph name="warning" />
                        </span>
                      ) : null}
                      {on ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </ScrollArea>

        {/* Everything about the chosen line type. */}
        <ScrollArea className="min-h-0 border-l border-line pl-5 max-[760px]:border-l-0 max-[760px]:pl-0" viewportClassName="h-full overflow-x-hidden pr-3 pb-3">
          <div data-testid="lines-detail" data-line={chosen}>
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="text-[15px] leading-snug font-semibold" data-testid="lines-detail-title">
                  {t(typeName(chosen))}
                </h3>
                <p className="text-[12.5px] text-muted">
                  {t(`main.lines.groups.${caps.group}` as MessageKey)}
                  {caps.opacity !== null ? ` · ${t("main.lines.withFill")}` : ""}
                </p>
              </div>
              <Tip label={modified ? t("main.lines.resetTip") : t("main.lines.resetNone")} fixed align="end">
                <IconButton label={t("main.lines.reset", { name: t(typeName(chosen)) })} disabled={!modified} onClick={resetLine} data-testid="lines-reset-line" className="-mt-1">
                  <Glyph name="undo" />
                </IconButton>
              </Tip>
            </div>

            <div className="mt-2 flex gap-3" role="group" aria-label={t("main.lines.preview")}>
              {/* The view colour fills the whole box; the scene keeps its proportions in the middle. */}
              <div className="h-[180px] min-w-0 flex-[33] overflow-hidden rounded-ctl border border-line" style={{ background: look.background }}>
                <Scene3d look={look} chosen={chosen} width={330} height={180} label={t("main.lines.preview3d", { theme: themeName, mode: modeName(edited) })} />
              </div>
              <div className="h-[180px] min-w-0 flex-[25] overflow-hidden rounded-ctl border border-line" style={{ background: look.background }}>
                <SceneSketch look={look} chosen={chosen} width={250} height={180} label={t("main.lines.previewSketch", { theme: themeName, mode: modeName(edited) })} valueText={decimalComma ? "150,0" : "150.0"} />
              </div>
            </div>

            {/* Light and dark side by side: each with its own view colour; a click chooses which one is edited. */}
            <div className="mt-3 grid grid-cols-2 gap-3" role="radiogroup" aria-label={t("main.lines.editMode")}>
              {(["light", "dark"] as const).map((m) => {
                const v = lineValues(theme.key, m, byMode[m], chosen);
                const r = lineContrast(v.colour, theme.key, m);
                const on = edited === m;
                return (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    data-testid={`lines-card-${m}`}
                    onClick={() => setEdited(m)}
                    className={cx(
                      "relative grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 overflow-hidden rounded-ctl border px-3 py-2 text-left outline-offset-2",
                      on ? "border-primary bg-primary-soft" : "border-line bg-surface hover:bg-surface-2",
                    )}
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] font-semibold">
                      <span className="text-[14px]">
                        <Glyph name={m === "light" ? "sun" : "moon"} />
                      </span>
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        {modeName(m)}
                        {/* Reserved: the mark is there invisible on the card that is not edited, so both cards keep one height. */}
                        <span className={cx("font-medium text-muted", !on && "invisible")}> · {t("main.lines.editingMark")}</span>
                      </span>
                    </span>
                    <span className={cx("inline-flex items-center gap-1 text-[12px] tabular-nums", r < MIN_LINE_CONTRAST ? "text-fg" : "text-muted")} data-testid={`lines-card-${m}-ratio`}>
                      <span className={cx("text-[13px]", r < MIN_LINE_CONTRAST ? "text-warning" : "text-toggle-on")}>
                        <Glyph name={r < MIN_LINE_CONTRAST ? "warning" : "check"} />
                      </span>
                      {formatRatio(r, decimalComma)} : 1
                    </span>
                    <span className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Sample values={v} background={getTheme(theme.key).tokens[m].viewport} width={150} />
                      <span className="min-w-0 font-mono text-[12px] [overflow-wrap:anywhere] text-muted" data-testid={`lines-card-${m}-value`}>
                        {v.colour}
                        {v.weight !== null ? ` · ${formatWeight(v.weight, decimalComma)} px` : ""}
                        {v.opacity !== null ? ` · ${v.opacity} %` : ""}
                      </span>
                    </span>
                    {on ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-5 max-[900px]:grid-cols-1">
              {/* The colour: the theme's colours as swatches (the first one is the default), then our own picker. */}
              <div data-testid="lines-colour">
                <div className="mb-2 text-[13px] font-semibold">{t("main.lines.colour")}</div>
                <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label={t("main.lines.themeColours", { theme: themeName })}>
                  <Tip label={t("main.lines.defaultSwatch", { hex: defaults.colour })} fixed>
                    <button
                      type="button"
                      aria-label={t("main.lines.defaultSwatch", { hex: defaults.colour })}
                      data-testid="lines-swatch-default"
                      onClick={() => change({ c: defaults.colour })}
                      className="grid size-6 cursor-pointer place-items-center rounded-sm border border-line-strong text-[13px] outline-offset-2"
                      style={{ background: defaults.colour, color: tokens.viewport }}
                    >
                      <Glyph name="undo" />
                    </button>
                  </Tip>
                  {swatchColours(theme.key, edited).map((c) => (
                    <Tip key={c} label={t("main.lines.swatch", { hex: c })} fixed>
                      <button
                        type="button"
                        aria-label={t("main.lines.swatch", { hex: c })}
                        aria-pressed={values.colour === c}
                        data-testid={`lines-swatch-${c.slice(1)}`}
                        onClick={() => change({ c })}
                        className={cx("size-6 cursor-pointer rounded-sm border outline-offset-2", values.colour === c ? "border-fg shadow-[0_0_0_1px_var(--c-text)]" : "border-line-strong")}
                        style={{ background: c }}
                      />
                    </Tip>
                  ))}
                </div>
                <ColourPicker value={values.colour} onChange={(hex) => change({ c: hex })} onCommit={() => lineStylesStore.flush()} testId="lines-picker" />
                {chosen === "sketchFull" ? <p className="text-[12px] leading-[1.4] text-muted">{t("main.lines.sketchFullNote")}</p> : null}
              </div>

              {/* The line: weight, opacity and dash style, as far as the line type takes them. */}
              <div data-testid="lines-line">
                <div className="mb-2 text-[13px] font-semibold">{t("main.lines.line")}</div>
                {values.weight !== null ? (
                  <ValueSlider
                    key={`w-${chosen}-${edited}`}
                    label={t("main.lines.weight")}
                    fieldLabel={t("main.lines.weightField")}
                    value={values.weight}
                    min={0.5}
                    max={6}
                    step={0.1}
                    unit={t("main.lines.unitPx")}
                    text={formatWeight(values.weight, decimalComma)}
                    read={readWeight}
                    rule={t("main.lines.weightRule")}
                    onChange={(w) => change({ w: Math.round(w * 10) / 10 })}
                    onCommit={() => lineStylesStore.flush()}
                    testId="lines-weight"
                  />
                ) : (
                  <p className="mb-3 text-[12.5px] leading-[1.4] text-muted" data-testid="lines-no-weight">
                    {chosen === "dimText" ? t("main.lines.noWeightText") : t("main.lines.noWeightFill")}
                  </p>
                )}
                {values.opacity !== null ? (
                  <ValueSlider
                    key={`o-${chosen}-${edited}`}
                    label={t("main.lines.opacity")}
                    fieldLabel={t("main.lines.opacityField")}
                    value={values.opacity}
                    min={0}
                    max={100}
                    step={5}
                    unit={t("main.lines.unitPercent")}
                    text={String(values.opacity)}
                    read={readOpacity}
                    rule={t("main.lines.opacityRule")}
                    onChange={(o) => change({ o: Math.round(o) })}
                    onCommit={() => lineStylesStore.flush()}
                    testId="lines-opacity"
                  />
                ) : null}
                <div className="mt-1 grid grid-cols-[78px_minmax(0,1fr)] items-center gap-2" data-testid="lines-dash">
                  <span className="text-[13px] font-medium">{t("main.lines.dash")}</span>
                  {caps.dashes.length > 0 ? (
                    <Segmented<DashId>
                      size="sm"
                      label={t("main.lines.dash")}
                      value={values.dash}
                      onChange={(d) => change({ d })}
                      options={caps.dashes.map((d) => ({ value: d, testId: `lines-dash-${d}`, tip: t(`main.lines.dashes.${d}` as MessageKey), label: <DashIcon dash={d} /> }))}
                      className="justify-self-start"
                    />
                  ) : (
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-[12.5px] [overflow-wrap:anywhere] text-muted" data-testid="lines-dash-locked">
                      <span className="text-[14px]">
                        <Glyph name="lock" />
                      </span>
                      {hasDash(chosen) ? t(`main.lines.dashes.${lockedDash(theme.key, edited, chosen)}` as MessageKey) : t("main.lines.dashNone")}
                    </span>
                  )}
                </div>
                {reason !== null ? (
                  <p className="mt-1.5 text-[12px] leading-[1.4] text-muted" data-testid="lines-dash-reason">
                    {t(`main.lines.why.${reason}` as MessageKey)}
                  </p>
                ) : null}
              </div>
            </div>

            {/* The contrast against the view of the edited mode. Its room holds the longer warning, so nothing moves when it comes or goes. */}
            <div
              role="status"
              aria-live="polite"
              data-testid="lines-contrast"
              data-low={lowNow ? "" : undefined}
              className={cx("relative mt-3 flex min-h-[58px] items-start gap-2 overflow-hidden rounded-ctl border py-2 pr-3 pl-4 text-[12.5px] leading-[1.45]", lowNow ? "border-warning" : "border-line")}
            >
              <span aria-hidden="true" className={cx("absolute top-0 bottom-0 left-0 w-[3px]", lowNow ? "bg-warning" : "bg-toggle-on")} />
              <span className={cx("mt-px text-[15px]", lowNow ? "text-warning" : "text-toggle-on")}>
                <Glyph name={lowNow ? "warning" : "check"} />
              </span>
              <span className="min-w-0 flex-1 select-text">
                {lowNow
                  ? t("main.lines.contrastLow", { ratio: formatRatio(ratio, decimalComma), mode: modeName(edited), preset: formatRatio(lineContrast(defaults.colour, theme.key, edited), decimalComma) })
                  : t("main.lines.contrastOk", { ratio: formatRatio(ratio, decimalComma), mode: modeName(edited) })}
              </span>
              {lowNow && overrides[chosen]?.c !== undefined ? (
                <Button size="sm" onClick={() => change({ c: defaults.colour })} data-testid="lines-take-default" className="flex-none">
                  {t("main.lines.takeDefault")}
                </Button>
              ) : null}
            </div>
          </div>
        </ScrollArea>
      </div>
    </div>
  );
}

/** The window's colour theme and mode (the page edits the theme's values; light or dark is chosen on the page itself). */
function useActiveTheme(): { key: ThemeKey; mode: Mode } {
  const { theme, mode } = useTheme();
  return { key: theme, mode };
}
