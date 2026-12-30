// The dialog "Materialien verwalten": the appearances and the physical materials of the document with the shipped library beside them. Two areas (tabs), each a list of rows in
// two groups ("Im Dokument", "Bibliothek") with a filter (Alle | Im Dokument | Bibliothek | Eigene) and a search, and a property panel on the right: for an appearance two large
// spheres (light and dark ground), the name, the colour picker and the surface values; for a material the name, the density, the source and the use. A library entry is read-only
// (its panel says so and "Kopieren" puts a changeable copy into the document); an entry of the document is changed in place, one undo step per finished change. Texts and numbers are
// read on every keystroke (materials-model.ts, the colour picker); a value that is wrong marks its field and says why in a line whose room is reserved, and is never applied.
// "Löschen" asks first, in our own dialog, and takes the entry off every body in the same undo step. The dialog edits the document only; it is no setting and no work-area control.
// MaterialsView is the drawn part (props only, tested by static markup); MaterialsDialog holds the state; MaterialsHost is what the main window mounts once.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { answerReading } from "../../commands/dialog-request.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { AppearanceSphere } from "../../ui/appearance-preview/index.ts";
import { Button } from "../../ui/Button.tsx";
import { ColourPicker, ReservedMessage, SliderRow, checkNumber, fieldClass } from "../../ui/colour-picker/index.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { ErrorNotice } from "../../ui/ErrorNotice.tsx";
import { IconCopyPlus, IconLock, IconTrash } from "../../ui/icons.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { SearchField } from "../../ui/SearchField.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { useDocument } from "./hooks.ts";
import { revealRow } from "./scroll-reveal.ts";
import {
  MATERIALS_FILTERS,
  MATERIALS_TABS,
  MAX_MATERIAL_DENSITY,
  OPEN_MATERIALS_EVENT,
  addEntry,
  bundledLibrary,
  changeAppearance,
  changeMaterial,
  checkDensity,
  checkName,
  choiceAfterRemoval,
  copyEntry,
  deleteEntry,
  deleteImpact,
  findRow,
  formatDensity,
  fromPercent,
  groupRows,
  listOrder,
  moveChoice,
  toPercent,
  visibleRows,
  type ActionResult,
  type ActionWords,
  type AppearanceRow,
  type DensityCheck,
  type EntryRow,
  type MaterialRow,
  type MaterialsFilter,
  type MaterialsTab,
  type NameProblem,
  type OpenMaterialsRequest,
  appearanceRows,
  ballOfRow,
  materialRows,
} from "./materials-model.ts";
import { linkedText } from "../../model/linked-text.ts";

type TFn = Translate;
type Surface = "metalness" | "roughness";

/** The typed texts of the chosen entry that are not applied yet, by field. */
export interface Drafts {
  name?: string;
  density?: string;
  metalness?: string;
  roughness?: string;
}

export interface MaterialsActions {
  onTab: (tab: MaterialsTab) => void;
  onFilter: (filter: MaterialsFilter) => void;
  onQuery: (query: string) => void;
  onResetFilter: () => void;
  onSelect: (key: string) => void;
  onName: (text: string) => void;
  onNameApply: () => void;
  onNameRevert: () => void;
  onDensity: (text: string) => void;
  onDensityApply: () => void;
  onDensityRevert: () => void;
  /** A colour change on the way (a drag, a key, a complete typed colour) and the end of it. */
  onColour: (hex: string) => void;
  onColourCommit: (hex: string) => void;
  /** A surface value on the way (a percentage) and the end of it. */
  onSurface: (part: Surface, percent: number) => void;
  onSurfaceCommit: () => void;
  onSurfaceText: (part: Surface, text: string) => void;
  onSurfaceApply: (part: Surface) => void;
  onSurfaceRevert: (part: Surface) => void;
}

export interface MaterialsViewProps {
  tab: MaterialsTab;
  filter: MaterialsFilter;
  query: string;
  /** Every row of the tab, with the values of a gesture that is still going on already in the chosen one. */
  rows: readonly EntryRow[];
  selectedKey: string | null;
  drafts: Drafts;
  decimalComma: boolean;
  actions: MaterialsActions;
}

const FILTER_KEY = { all: "steps.materials.filterAll", document: "steps.materials.filterDocument", library: "steps.materials.filterLibrary", own: "steps.materials.filterOwn" } as const;

const isAppearance = (row: EntryRow): row is AppearanceRow => row.kind === "appearance";
const sourceWord = (t: TFn, row: EntryRow): string => t(row.sourceKind === "library" ? "steps.materials.sourceLibrary" : row.sourceKind === "copy" ? "steps.materials.sourceCopy" : "steps.materials.sourceOwn");

function usageText(t: TFn, count: number): string {
  return count === 0 ? t("steps.materials.usageNone") : count === 1 ? t("steps.materials.usageOne") : t("steps.materials.usage", { count });
}

/** What a screen reader says for a row (the visible text is split over columns and a tag). */
export function rowLabel(t: TFn, row: EntryRow, decimalComma: boolean): string {
  return isAppearance(row)
    ? t("steps.materials.rowAppearance", { name: row.name, metalness: toPercent(row.metalness), roughness: toPercent(row.roughness), source: sourceWord(t, row) })
    : t("steps.materials.rowMaterial", { name: row.name, density: formatDensity(row.density, decimalComma), source: sourceWord(t, row) });
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The list

const ROW_BASE =
  "group/row relative flex min-h-[46px] cursor-pointer scroll-mt-9 scroll-mb-2 items-center gap-2.5 py-1.5 pr-2.5 pl-3.5 text-[13px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

function OwnTag({ label }: { label: string }) {
  return <span className="flex-none rounded-sm border border-primary px-1.5 text-[11px] leading-4 font-semibold text-fg">{label}</span>;
}

function Row({ row, t, selected, tabStop, decimalComma, onSelect }: { row: EntryRow; t: TFn; selected: boolean; tabStop: boolean; decimalComma: boolean; onSelect: (key: string) => void }) {
  return (
    <div
      role="option"
      aria-selected={selected}
      aria-label={rowLabel(t, row, decimalComma)}
      tabIndex={tabStop ? 0 : -1}
      data-key={row.key}
      data-testid={`materials-row-${row.key}`}
      onClick={() => onSelect(row.key)}
      className={cx(ROW_BASE, selected ? "bg-primary-soft font-semibold" : "font-medium hover:bg-surface-2")}
    >
      {/* The chosen row carries the thin accent line on its left edge, flush with the list. */}
      {selected ? <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-primary" /> : null}
      {isAppearance(row) ? (
        <>
          <AppearanceSphere look={ballOfRow(row)} size={30} />
          <span className="min-w-0 flex-1 leading-[1.3] [overflow-wrap:anywhere]">
            {row.name}
            <span className="block text-[11px] font-medium text-muted tabular-nums">{t("steps.materials.appearanceValues", { metalness: toPercent(row.metalness), roughness: toPercent(row.roughness) })}</span>
          </span>
          {row.sourceKind === "own" ? <OwnTag label={t("steps.materials.sourceOwn")} /> : null}
          <span className="min-w-[56px] flex-none text-right text-[11px] font-medium text-muted tabular-nums">{row.usage > 0 ? usageText(t, row.usage) : ""}</span>
        </>
      ) : (
        <>
          <span className="min-w-0 flex-1 leading-[1.3] [overflow-wrap:anywhere]">{row.name}</span>
          <span className="w-[104px] flex-none text-right text-[12px] font-medium tabular-nums">{formatDensity(row.density, decimalComma)}</span>
          <span className="flex w-[96px] flex-none items-center text-[12px] font-medium text-muted">
            {row.sourceKind === "own" ? <OwnTag label={t("steps.materials.sourceOwn")} /> : sourceWord(t, row)}
          </span>
          <span className="w-[56px] flex-none text-right text-[11px] font-medium text-muted tabular-nums">{usageText(t, row.usage)}</span>
        </>
      )}
    </div>
  );
}

function GroupHeader({ id, title, count, top }: { id: string; title: string; count: number; top: string }) {
  return (
    <div id={id} className={cx("sticky z-10 flex items-center justify-between border-t border-line bg-surface-2 py-[5px] pr-3.5 pl-3.5 text-[12px] font-semibold", top)}>
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-primary" />
      {title}
      <span className="font-medium text-muted tabular-nums">{count}</span>
    </div>
  );
}

function EntryList({ tab, rows, filter, query, selectedKey, decimalComma, t, actions }: { tab: MaterialsTab; rows: readonly EntryRow[]; filter: MaterialsFilter; query: string; selectedKey: string | null; decimalComma: boolean; t: TFn; actions: MaterialsActions }) {
  const shown = visibleRows(rows, filter, query);
  const groups = groupRows(shown);
  const order = listOrder(groups);
  const tabStop = selectedKey !== null && order.includes(selectedKey) ? selectedKey : (order[0] ?? null);
  const physical = tab === "physical";
  const showDocument = filter !== "library";
  const showLibrary = filter === "all" || filter === "library";

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = moveChoice(order, selectedKey !== null && order.includes(selectedKey) ? selectedKey : null, event.key);
    if (next === null) return;
    event.preventDefault();
    actions.onSelect(next);
    const target = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-key]")).find((el) => el.dataset.key === next);
    target?.focus();
  };

  if (shown.length === 0) {
    const text = query.trim() !== "" ? t("steps.materials.emptyMatch", { query: query.trim() }) : filter === "own" ? t("steps.materials.emptyOwn") : t(filter === "library" ? "steps.materials.groupEmptyLibrary" : "steps.materials.groupEmptyDocument");
    return (
      <div data-testid="materials-empty" className="flex items-center gap-3 px-3.5 py-4 text-[13px] text-muted">
        <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
        {query.trim() !== "" || filter !== "all" ? (
          <Button variant="quiet" size="sm" onClick={actions.onResetFilter} data-testid="materials-empty-reset" className="flex-none text-primary">
            {t("steps.materials.resetFilter")}
          </Button>
        ) : null}
      </div>
    );
  }

  const empty = (text: string) => <p className="px-3.5 pb-2 text-[12.5px] text-muted">{text}</p>;
  const group = (id: string, title: string, list: readonly EntryRow[], none: string) => (
    <div role="group" aria-labelledby={id} data-testid={`materials-group-${id}`}>
      <GroupHeader id={id} title={title} count={list.length} top={physical ? "top-7" : "top-0"} />
      {list.length > 0 ? list.map((row) => <Row key={row.key} row={row} t={t} selected={row.key === selectedKey} tabStop={row.key === tabStop} decimalComma={decimalComma} onSelect={actions.onSelect} />) : empty(none)}
    </div>
  );
  return (
    <div role="listbox" aria-label={t(physical ? "steps.materials.listPhysical" : "steps.materials.listAppearance")} onKeyDown={onKeyDown} data-testid="materials-list">
      {physical ? (
        <div aria-hidden="true" className="sticky top-0 z-10 flex h-7 items-center gap-2.5 border-b border-line bg-surface pr-2.5 pl-3.5 text-[12px] font-medium text-muted">
          <span className="min-w-0 flex-1">{t("steps.materials.colName")}</span>
          <span className="w-[104px] flex-none whitespace-nowrap text-right">{t("steps.materials.colDensity")}</span>
          <span className="w-[96px] flex-none">{t("steps.materials.colSource")}</span>
          <span className="w-[56px] flex-none text-right">{t("steps.materials.colUsage")}</span>
        </div>
      ) : null}
      {showDocument ? group("document", t("steps.materials.groupDocument"), groups.document, query.trim() !== "" ? t("steps.materials.groupNoMatch") : t("steps.materials.groupEmptyDocument")) : null}
      {showDocument && showLibrary ? <div className="h-2.5" /> : null}
      {showLibrary ? group("library", t("steps.materials.groupLibrary"), groups.library, query.trim() !== "" ? t("steps.materials.groupNoMatch") : t("steps.materials.groupEmptyLibrary")) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The property panel

function SectionHeader({ children }: { children: ReactNode }) {
  return (
    <h3 className="relative -mx-3.5 mt-1 mb-2.5 border-t border-line bg-surface-2 py-[5px] pr-3.5 pl-3.5 text-[12px] font-semibold">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-primary" />
      {children}
    </h3>
  );
}

/** The two grounds of the preview as colours of the patch and of the word on it; fixed, not from the theme. */
const PREVIEW_PATCH = {
  light: { ground: "#f5f7f9", text: "#55606b" },
  dark: { ground: "#10151a", text: "#9fadba" },
} as const;

function PreviewFields({ row, t }: { row: AppearanceRow | null; t: TFn }) {
  return (
    <div className="mb-3 flex gap-2">
      {(["light", "dark"] as const).map((ground) => {
        const g = PREVIEW_PATCH[ground];
        const label = row === null ? t("steps.materials.previewNoneLabel") : t(ground === "light" ? "steps.materials.previewLightLabel" : "steps.materials.previewDarkLabel", { name: row.name });
        return (
          <div key={ground} data-testid={`materials-preview-${ground}`} className="relative grid h-[112px] min-w-0 flex-1 place-items-center rounded-card border border-line" style={{ background: g.ground }}>
            <AppearanceSphere look={row === null ? null : ballOfRow(row)} size={92} ground={ground} label={label} />
            <span aria-hidden="true" className="absolute bottom-1 left-2 text-[11px] font-medium" style={{ color: g.text }}>
              {t(ground === "light" ? "steps.materials.previewLight" : "steps.materials.previewDark")}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** The note under the preview: where the entry lives, read-only or not, and how many bodies use it. Its room (two lines) is reserved. */
function Note({ row, t }: { row: EntryRow; t: TFn }) {
  const locked = row.origin === "library";
  const used = isAppearance(row)
    ? row.usage === 0 ? t("steps.materials.usedAppearanceNone") : row.usage === 1 ? t("steps.materials.usedAppearanceOne") : t("steps.materials.usedAppearance", { count: row.usage })
    : row.usage === 0 ? t("steps.materials.usedMaterialNone") : row.usage === 1 ? t("steps.materials.usedMaterialOne") : t("steps.materials.usedMaterial", { count: row.usage });
  const lead = locked ? t("steps.materials.noteLibrary") : row.sourceKind === "copy" ? t("steps.materials.noteCopy") : t("steps.materials.noteOwn");
  return (
    <p data-testid="materials-note" className="mb-2 flex min-h-[34px] items-start gap-1.5 text-[12px] leading-[1.45] text-muted">
      {locked ? (
        <span aria-hidden="true" className="mt-px flex text-[15px]">
          <IconLock />
        </span>
      ) : null}
      <span>
        {lead}
        {locked ? "" : ` ${used}`}
      </span>
    </p>
  );
}

function nameMessage(t: TFn, problem: NameProblem | null): string {
  if (problem === null) return "";
  if (problem.problem === "empty") return t("steps.materials.nameEmpty");
  return problem.problem === "tooLong" ? t("steps.materials.nameTooLong", { max: problem.max }) : t("steps.materials.nameTaken", { name: problem.name });
}

function densityMessage(t: TFn, check: DensityCheck | null): string {
  if (check === null) return "";
  switch (check.state) {
    case "notNumber":
      return t("rules.notANumber");
    case "tooSmall":
      return t("steps.materials.densityTooSmall");
    case "tooBig":
      return t("steps.materials.densityTooBig", { value: check.value, max: MAX_MATERIAL_DENSITY });
    case "empty":
    case "ok":
      return "";
  }
}

function NameField({ row, rows, drafts, t, actions }: { row: EntryRow; rows: readonly EntryRow[]; drafts: Drafts; t: TFn; actions: MaterialsActions }) {
  const locked = row.origin === "library";
  const problem = drafts.name === undefined ? null : checkName(rows, row.key, drafts.name);
  const invalid = problem !== null;
  return (
    <>
      <div className="grid grid-cols-[78px_minmax(0,1fr)] items-start gap-2">
        <label htmlFor="materials-name" className="pt-1 text-[13px] font-medium">
          {t("steps.materials.fieldName")}
        </label>
        {locked ? (
          <div id="materials-name" data-testid="materials-name" className="flex min-h-7 items-center rounded-ctl border border-line bg-surface-2 px-2 py-1 text-[13px] leading-[1.3] text-muted [overflow-wrap:anywhere]">
            {row.name}
          </div>
        ) : (
          <input
            id="materials-name"
            value={drafts.name ?? row.name}
            aria-label={t("steps.materials.fieldNameOf", { name: row.name })}
            aria-invalid={invalid}
            aria-describedby={invalid ? "materials-name-message" : undefined}
            data-testid="materials-name"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => actions.onName(event.currentTarget.value)}
            onBlur={actions.onNameApply}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                actions.onNameApply();
              } else if (event.key === "Escape" && drafts.name !== undefined) {
                event.preventDefault();
                event.stopPropagation();
                actions.onNameRevert();
              }
            }}
            className={fieldClass({ invalid, className: "w-full" })}
          />
        )}
      </div>
      <ReservedMessage id="materials-name-message" text={nameMessage(t, problem)} testId="materials-name-message" className="mt-1" />
    </>
  );
}

function AppearancePanel({ row, rows, drafts, t, actions }: { row: AppearanceRow; rows: readonly EntryRow[]; drafts: Drafts; t: TFn; actions: MaterialsActions }) {
  const locked = row.origin === "library";
  const percentProblem = (part: Surface): boolean => {
    const draft = drafts[part];
    if (draft === undefined) return false;
    const r = checkNumber(draft, 0, 100, true);
    return r.state !== "ok" && r.state !== "empty";
  };
  const firstProblem = (["metalness", "roughness"] as const).find(percentProblem);
  const problemText = (() => {
    if (!firstProblem) return "";
    const r = checkNumber(drafts[firstProblem] ?? "", 0, 100, true);
    if (r.state === "notNumber") return t("rules.notANumber");
    if (r.state === "range") return t("rules.outOfRange", { value: r.value, min: 0, max: 100 });
    return "";
  })();
  const surfaceRow = (part: Surface, label: string) => {
    const percent = toPercent(row[part]);
    return (
      <SliderRow
        key={part}
        label={label}
        fieldLabel={t("steps.materials.colour.fieldOf", { label, unit: t("steps.materials.colour.unitPercent") })}
        valueText={`${percent} ${t("steps.materials.colour.unitPercent")}`}
        value={percent}
        min={0}
        max={100}
        track="linear-gradient(90deg,var(--c-surface-2),var(--c-line-strong))"
        disabled={locked}
        text={drafts[part] ?? String(percent)}
        invalid={percentProblem(part)}
        describedBy="materials-surface-message"
        dirty={drafts[part] !== undefined}
        onChange={(n) => actions.onSurface(part, n)}
        onCommit={actions.onSurfaceCommit}
        onText={(text) => actions.onSurfaceText(part, text)}
        onApply={() => actions.onSurfaceApply(part)}
        onRevert={() => actions.onSurfaceRevert(part)}
        testId={`materials-${part}`}
      />
    );
  };
  return (
    <>
      <NameField row={row} rows={rows} drafts={drafts} t={t} actions={actions} />
      <SectionHeader>{t("steps.materials.sectionColour")}</SectionHeader>
      <ColourPicker value={row.baseColor} disabled={locked} onChange={actions.onColour} onCommit={actions.onColourCommit} testId="materials-colour" />
      <SectionHeader>{t("steps.materials.sectionSurface")}</SectionHeader>
      {surfaceRow("metalness", t("steps.materials.metalness"))}
      {surfaceRow("roughness", t("steps.materials.roughness"))}
      <ReservedMessage id="materials-surface-message" text={problemText} testId="materials-surface-message" className="mt-1" />
    </>
  );
}

function MaterialPanel({ row, rows, drafts, decimalComma, t, actions }: { row: MaterialRow; rows: readonly EntryRow[]; drafts: Drafts; decimalComma: boolean; t: TFn; actions: MaterialsActions }) {
  const locked = row.origin === "library";
  const check = drafts.density === undefined ? null : checkDensity(drafts.density);
  const invalid = check !== null && check.state !== "ok" && check.state !== "empty";
  const sourceText =
    row.origin === "library"
      ? (row.sourceLine ?? "")
      : row.sourceKind === "copy"
        ? t("steps.materials.sourceCopyValue", { line: row.sourceLine ?? row.libraryKey ?? "" })
        : t("steps.materials.sourceOwnValue");
  return (
    <>
      <NameField row={row} rows={rows} drafts={drafts} t={t} actions={actions} />
      <div className="mt-2 grid grid-cols-[78px_minmax(0,1fr)] items-center gap-2">
        <label htmlFor="materials-density" className="text-[13px] font-medium">
          {t("steps.materials.density")}
        </label>
        <div className="flex items-center gap-1.5">
          <input
            id="materials-density"
            value={drafts.density ?? formatDensity(row.density, decimalComma)}
            readOnly={locked}
            tabIndex={locked ? -1 : undefined}
            aria-label={t("steps.materials.densityLabel")}
            aria-invalid={invalid}
            aria-describedby={invalid ? "materials-density-message" : undefined}
            aria-readonly={locked || undefined}
            data-testid="materials-density"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => actions.onDensity(event.currentTarget.value)}
            onBlur={actions.onDensityApply}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                actions.onDensityApply();
              } else if (event.key === "Escape" && drafts.density !== undefined) {
                event.preventDefault();
                event.stopPropagation();
                actions.onDensityRevert();
              }
            }}
            className={fieldClass({ invalid, locked, className: "w-[90px] text-right" })}
          />
          <span className="text-[13px] text-muted">{t("steps.materials.densityUnit")}</span>
        </div>
      </div>
      <ReservedMessage id="materials-density-message" text={densityMessage(t, check)} testId="materials-density-message" className="mt-1" />
      <div className="mb-2 grid grid-cols-[78px_minmax(0,1fr)] gap-2 text-[13px]">
        <span className="font-medium">{t("steps.materials.source")}</span>
        <span data-testid="materials-source" className="[overflow-wrap:anywhere]">{sourceText}</span>
      </div>
      <div className="mb-2 grid grid-cols-[78px_minmax(0,1fr)] gap-2 text-[13px]">
        <span className="font-medium">{t("steps.materials.fieldUsage")}</span>
        <span>{usageText(t, row.usage)}</span>
      </div>
    </>
  );
}

function Panel({ tab, row, rows, drafts, decimalComma, t, actions }: { tab: MaterialsTab; row: EntryRow | null; rows: readonly EntryRow[]; drafts: Drafts; decimalComma: boolean; t: TFn; actions: MaterialsActions }) {
  const appearance = tab === "appearance";
  return (
    <div data-testid="materials-panel">
      {appearance ? <PreviewFields row={row !== null && isAppearance(row) ? row : null} t={t} /> : null}
      {row === null ? (
        <div className="rounded-card border border-dashed border-line-strong px-3.5 py-4 text-center text-[12.5px] leading-[1.45] text-muted">
          <b className="mb-1 block text-[13px] text-fg">{t("steps.materials.nothingChosen")}</b>
          {t(appearance ? "steps.materials.nothingChosenAppearance" : "steps.materials.nothingChosenPhysical")}
        </div>
      ) : (
        <>
          <Note row={row} t={t} />
          {isAppearance(row) ? <AppearancePanel row={row} rows={rows} drafts={drafts} t={t} actions={actions} /> : <MaterialPanel row={row} rows={rows} drafts={drafts} decimalComma={decimalComma} t={t} actions={actions} />}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The drawn dialog and its footer

export function MaterialsView({ tab, filter, query, rows, selectedKey, drafts, decimalComma, actions }: MaterialsViewProps) {
  const { t } = useI18n();
  const selected = findRow(rows, selectedKey);
  return (
    <div data-testid="materials-dialog" className="flex h-[min(66vh,600px)] min-h-[360px] gap-3.5">
      <div role="tabpanel" aria-label={t(tab === "appearance" ? "steps.materials.tabAppearance" : "steps.materials.tabPhysical")} className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-none items-center pb-2.5">
          <Segmented<MaterialsTab>
            tabs
            label={t("steps.materials.tabsLabel")}
            value={tab}
            onChange={actions.onTab}
            options={MATERIALS_TABS.map((value) => ({ value, testId: `materials-tab-${value}`, label: t(value === "appearance" ? "steps.materials.tabAppearance" : "steps.materials.tabPhysical") }))}
          />
        </div>
        <div className="flex flex-none items-center gap-3 pb-2.5">
          <Segmented<MaterialsFilter>
            label={t("steps.materials.filterLabel")}
            value={filter}
            onChange={actions.onFilter}
            options={MATERIALS_FILTERS.map((value) => ({ value, testId: `materials-filter-${value}`, label: t(FILTER_KEY[value]) }))}
          />
          <SearchField
            className="min-w-[120px] flex-1"
            value={query}
            onChange={actions.onQuery}
            label={t(tab === "appearance" ? "steps.materials.searchAppearance" : "steps.materials.searchPhysical")}
            clearLabel={t("steps.materials.searchClear")}
            testId="materials-search"
          />
        </div>
        <ScrollArea className="min-h-0 flex-1 border-t border-line" viewportClassName="pb-1">
          <EntryList tab={tab} rows={rows} filter={filter} query={query} selectedKey={selectedKey} decimalComma={decimalComma} t={t} actions={actions} />
        </ScrollArea>
      </div>
      <ScrollArea className="w-[300px] flex-none border-l border-line">
        <div className="px-3.5 pb-3">
          <Panel tab={tab} row={selected} rows={rows} drafts={drafts} decimalComma={decimalComma} t={t} actions={actions} />
        </div>
      </ScrollArea>
    </div>
  );
}

export interface MaterialsFooterProps {
  tab: MaterialsTab;
  selected: EntryRow | null;
  onAdd: () => void;
  onCopy: () => void;
  onDelete: () => void;
}

/** A button that cannot act now says why in its tooltip and stays focusable, so the keyboard reads the reason too. */
function FooterButton({ label, tip, off, icon, variant, onClick, testId }: { label: string; tip: string; off: boolean; icon: ReactNode; variant: "neutral" | "destructiveOutline"; onClick: () => void; testId: string }) {
  return (
    <Tip label={tip} fixed align="start">
      <Button
        variant={variant}
        icon={icon}
        aria-disabled={off || undefined}
        aria-label={off ? `${label}. ${tip}` : undefined}
        data-testid={testId}
        onClick={off ? undefined : onClick}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-45 aria-disabled:hover:bg-transparent"
      >
        {label}
      </Button>
    </Tip>
  );
}

export function MaterialsFooter({ selected, onAdd, onCopy, onDelete }: MaterialsFooterProps) {
  const { t } = useI18n();
  const canDelete = selected !== null && selected.origin === "document";
  return (
    <>
      <div className="mr-auto flex flex-wrap items-center gap-2">
        <FooterButton label={t("steps.materials.add")} tip={t("steps.materials.addTip")} off={false} icon={<span className="text-create"><Glyph name="plus" strokeWidth={1.8} /></span>} variant="neutral" onClick={onAdd} testId="materials-add" />
        <FooterButton
          label={t("steps.materials.copy")}
          tip={selected ? t("steps.materials.copyTip", { name: selected.name }) : t("steps.materials.copyOff")}
          off={selected === null}
          icon={<IconCopyPlus />}
          variant="neutral"
          onClick={onCopy}
          testId="materials-copy"
        />
        <FooterButton
          label={t("steps.materials.delete")}
          tip={canDelete ? t("steps.materials.deleteTip", { name: selected.name }) : selected ? t("steps.materials.deleteOffLibrary") : t("steps.materials.deleteOffNone")}
          off={!canDelete}
          icon={<IconTrash />}
          variant="destructiveOutline"
          onClick={onDelete}
          testId="materials-delete"
        />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The dialog with its state

export interface MaterialsDialogProps {
  open: boolean;
  onClose: () => void;
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
}

/** The values of a gesture that is still going on (a drag, a typed colour that is complete): shown at once, written once when it ends. */
interface LiveValues {
  key: string;
  baseColor?: string;
  metalness?: number;
  roughness?: number;
}

interface Notice {
  headline: string;
  code: string;
  details: { kind: "text" | "code"; text: string }[];
}

export function MaterialsDialog({ open, onClose, model, doc }: MaterialsDialogProps) {
  const { t, language } = useI18n();
  const confirm = useConfirm();
  const decimalComma = usesDecimalComma(language);
  const store = model.document;
  const { library, problems: libraryProblems } = useMemo(() => bundledLibrary(), []);

  const [tab, setTab] = useState<MaterialsTab>("appearance");
  const [filter, setFilter] = useState<MaterialsFilter>("all");
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState<Record<MaterialsTab, string | null>>({ appearance: null, physical: null });
  const [drafts, setDrafts] = useState<Drafts>({});
  const [live, setLiveState] = useState<LiveValues | null>(null);
  // The live values also live in a ref, so the end of a gesture reads what the last change of it wrote, even before React has drawn it.
  const liveRef = useRef<LiveValues | null>(null);
  const setLive = (next: LiveValues | null) => {
    liveRef.current = next;
    setLiveState(next);
  };
  const updateLive = (key: string, patch: Omit<LiveValues, "key">) => setLive({ ...(liveRef.current !== null && liveRef.current.key === key ? liveRef.current : { key }), ...patch });
  const [notice, setNotice] = useState<Notice | null>(null);
  // What gets the keyboard back after a change of the list: the name field of a new entry, the chosen row after a deletion.
  const restore = useRef<string | null>(null);

  const selectedKey = choice[tab];
  const baseRows = useMemo((): readonly EntryRow[] => (tab === "appearance" ? appearanceRows(doc, library, language) : materialRows(doc, library, language)), [tab, doc, library, language]);
  const rows = useMemo(
    () =>
      live === null
        ? baseRows
        : baseRows.map((row) => (row.key === live.key && row.kind === "appearance" ? { ...row, ...(live.baseColor !== undefined ? { baseColor: live.baseColor } : {}), ...(live.metalness !== undefined ? { metalness: live.metalness } : {}), ...(live.roughness !== undefined ? { roughness: live.roughness } : {}) } : row)),
    [baseRows, live],
  );
  const selected = findRow(baseRows, selectedKey);

  const words: ActionWords = useMemo(
    () => ({ newAppearance: t("steps.materials.newAppearance"), newMaterial: t("steps.materials.newMaterial"), copy: t("steps.materials.copyWord") }),
    [t],
  );

  // Closed: nothing typed stays for the next time.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setTab("appearance");
      setFilter("all");
      setQuery("");
      setChoice({ appearance: null, physical: null });
      setDrafts({});
      setLiveState(null);
      setNotice(null);
    }
  }

  // The library file is unusable: said once per opening, in the notice.
  const libraryNotice = useMemo<Notice | null>(
    () =>
      libraryProblems.length === 0
        ? null
        : { headline: t("steps.materials.failLibrary"), code: "HC-MATERIAL-002", details: [{ kind: "text", text: t("steps.materials.failLibraryLead") }, { kind: "code", text: libraryProblems.join("\n") }] },
    [libraryProblems, t],
  );
  const [libraryDismissed, setLibraryDismissed] = useState(false);
  const shownNotice = notice ?? (libraryDismissed ? null : libraryNotice);

  const fail = (headline: string, result: Extract<ActionResult, { ok: false }>) =>
    setNotice({ headline, code: "HC-MATERIAL-001", details: [{ kind: "text", text: result.linked ? linkedText(t, result.linked) : result.reason }] });

  const latest = useRef({ drafts, selected, rows, baseRows });
  useEffect(() => {
    latest.current = { drafts, selected, rows, baseRows };
    liveRef.current = live;
  });

  const choose = (key: string | null) => {
    setChoice((c) => ({ ...c, [tab]: key }));
    setDrafts({});
    setLive(null);
  };

  // ---- changes of the chosen entry --------------------------------------------------------------------------------------------------

  const write = (headline: string, run: () => ActionResult): boolean => {
    const result = run();
    if (!result.ok) {
      fail(headline, result);
      return false;
    }
    setNotice(null);
    return true;
  };
  const dropDraft = (field: keyof Drafts) =>
    setDrafts((d) => {
      const { [field]: _gone, ...rest } = d;
      return rest;
    });
  const editable = (): EntryRow | null => {
    const row = latest.current.selected;
    return row !== null && row.origin === "document" && row.id !== null ? row : null;
  };

  const applyName = () => {
    const row = editable();
    const text = latest.current.drafts.name;
    if (!row || row.id === null || text === undefined) return;
    if (checkName(latest.current.baseRows, row.key, text) !== null) return;
    const name = text.trim();
    if (name === row.name) return dropDraft("name");
    const id = row.id;
    if (write(t("steps.materials.failChange"), () => (row.kind === "appearance" ? changeAppearance(store, id, { name }) : changeMaterial(store, id, { name })))) dropDraft("name");
  };
  const applyDensity = () => {
    const row = editable();
    const text = latest.current.drafts.density;
    if (!row || row.id === null || row.kind !== "material" || text === undefined) return;
    const check = checkDensity(text);
    if (check.state === "empty") return dropDraft("density");
    if (check.state !== "ok") return;
    const id = row.id;
    if (write(t("steps.materials.failChange"), () => changeMaterial(store, id, { density: check.value }))) dropDraft("density");
  };
  const commitLive = (patch: { baseColor?: string; metalness?: number; roughness?: number }) => {
    const row = editable();
    setLive(null);
    if (!row || row.id === null || row.kind !== "appearance") return;
    const id = row.id;
    write(t("steps.materials.failChange"), () => changeAppearance(store, id, patch));
  };

  const actions: MaterialsActions = {
    onTab: (next) => {
      setTab(next);
      setFilter("all");
      setQuery("");
      setDrafts({});
      setLive(null);
    },
    onFilter: setFilter,
    onQuery: setQuery,
    onResetFilter: () => {
      setFilter("all");
      setQuery("");
    },
    onSelect: choose,
    onName: (text) => setDrafts((d) => ({ ...d, name: text })),
    onNameApply: applyName,
    onNameRevert: () => dropDraft("name"),
    onDensity: (text) => setDrafts((d) => ({ ...d, density: text })),
    onDensityApply: applyDensity,
    onDensityRevert: () => dropDraft("density"),
    onColour: (hex) => {
      const row = editable();
      if (row && row.kind === "appearance") updateLive(row.key, { baseColor: hex });
    },
    onColourCommit: (hex) => commitLive({ baseColor: hex }),
    onSurface: (part, percent) => {
      const row = editable();
      if (!row || row.kind !== "appearance") return;
      dropDraft(part);
      updateLive(row.key, { [part]: fromPercent(percent) });
    },
    onSurfaceCommit: () => {
      const l = liveRef.current;
      const row = editable();
      if (!l || !row || l.key !== row.key) return;
      commitLive({ ...(l.metalness !== undefined ? { metalness: l.metalness } : {}), ...(l.roughness !== undefined ? { roughness: l.roughness } : {}) });
    },
    onSurfaceText: (part, text) => {
      setDrafts((d) => ({ ...d, [part]: text }));
      const row = editable();
      const r = checkNumber(text, 0, 100, true);
      if (row && row.kind === "appearance" && r.state === "ok") updateLive(row.key, { [part]: fromPercent(r.value) });
    },
    onSurfaceApply: (part) => {
      const text = latest.current.drafts[part];
      if (text === undefined) return;
      const r = checkNumber(text, 0, 100, true);
      if (r.state === "empty") {
        dropDraft(part);
        return setLive(null);
      }
      if (r.state !== "ok") return;
      dropDraft(part);
      commitLive({ [part]: fromPercent(r.value) });
    },
    onSurfaceRevert: (part) => {
      dropDraft(part);
      setLive(null);
    },
  };

  // ---- add, copy, delete ------------------------------------------------------------------------------------------------------------

  /** A new row has to be in the list: a filter or a search text that hides it is left. */
  const showNew = (key: string) => {
    setFilter((f) => (f === "library" ? "all" : f));
    setQuery("");
    setChoice((c) => ({ ...c, [tab]: key }));
    setDrafts({});
    setLive(null);
    restore.current = "materials-name";
  };
  const onAdd = () => {
    const result = addEntry(store, tab, words);
    if (!result.ok) return fail(t("steps.materials.failAdd"), result);
    setNotice(null);
    showNew(result.key);
  };
  const onCopy = () => {
    if (!selected) return;
    const result = copyEntry(store, selected, library, language, words);
    if (!result.ok) return fail(t("steps.materials.failCopy"), result);
    setNotice(null);
    showNew(result.key);
  };
  const onDelete = async () => {
    const row = editable();
    if (!row) return;
    const impact = deleteImpact(doc, row);
    const lines: string[] = [];
    if (row.kind === "appearance") {
      lines.push(impact.bodies === 0 ? t("steps.materials.deleteAppearanceNone") : impact.bodies === 1 ? t("steps.materials.deleteAppearanceOne") : t("steps.materials.deleteAppearanceMany", { count: impact.bodies }));
      if (impact.materials === 1) lines.push(t("steps.materials.deleteAppearanceLinkOne"));
      else if (impact.materials > 1) lines.push(t("steps.materials.deleteAppearanceLinkMany", { count: impact.materials }));
    } else {
      lines.push(impact.bodies === 0 ? t("steps.materials.deleteMaterialNone") : impact.bodies === 1 ? t("steps.materials.deleteMaterialOne") : t("steps.materials.deleteMaterialMany", { count: impact.bodies }));
    }
    lines.push(t("steps.materials.deleteUndo"));
    const yes = await confirm({
      title: t(row.kind === "appearance" ? "steps.materials.deleteTitleAppearance" : "steps.materials.deleteTitleMaterial", { name: row.name }),
      message: <p>{lines.join(" ")}</p>,
      confirmLabel: t("steps.materials.deleteConfirm"),
      tone: "destructive",
    });
    if (!yes) return;
    const order = listOrder(groupRows(visibleRows(latest.current.baseRows, filter, query)));
    const next = choiceAfterRemoval(order, row.key);
    const result = deleteEntry(store, row);
    if (!result.ok) return fail(t("steps.materials.failDelete"), result);
    setNotice(null);
    setChoice((c) => ({ ...c, [tab]: next }));
    setDrafts({});
    setLive(null);
    restore.current = "materials-list";
  };

  // A row that changes its place keeps the keyboard: the focus is put back (the text of a name field is selected).
  useEffect(() => {
    const id = restore.current;
    if (id === null) return;
    restore.current = null;
    const list = document.querySelector<HTMLElement>('[data-testid="materials-list"]');
    const target =
      id === "materials-list"
        ? (list?.querySelector<HTMLElement>('[role="option"][tabindex="0"]') ?? document.querySelector<HTMLElement>('[data-testid="materials-search"]'))
        : document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!target) return;
    // A new row may lie beyond the list's edge: it is brought into view with its neighbours around it (before the focus, which would scroll it flush to the edge).
    const shown = list?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    if (shown) revealRow(shown);
    target.focus({ preventScroll: true });
    if (target instanceof HTMLInputElement) target.select();
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("steps.materials.title")}
      showClose
      closeTestId="materials-close"
      size="xl"
      footer={<MaterialsFooter tab={tab} selected={selected} onAdd={onAdd} onCopy={onCopy} onDelete={() => void onDelete()} />}
    >
      <div className="relative">
        <MaterialsView tab={tab} filter={filter} query={query} rows={rows} selectedKey={selectedKey} drafts={drafts} decimalComma={decimalComma} actions={actions} />
        {shownNotice ? (
          // Rare, so it lies over the content instead of taking room in it; sticky, so it stands at the lower edge of what the dialog shows, also when it scrolls.
          <div className="sticky bottom-0 z-20 h-0">
            <div className="absolute inset-x-0 bottom-0">
              <ErrorNotice
                data-testid="materials-notice"
                headline={shownNotice.headline}
                code={shownNotice.code}
                details={shownNotice.details}
                close={{ label: t("common.closeNotice", { name: shownNotice.headline }), onClick: () => (notice ? setNotice(null) : setLibraryDismissed(true)), testId: "materials-notice-close" }}
              />
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The window's side: opening

/** The dialog as the main window hosts it: opened by the toolbar entry (the event of materials-model.ts). */
export function MaterialsHost({ model }: { model: HalfCubeModelImpl }) {
  const [open, setOpen] = useState(false);
  const doc = useDocument(model);
  useEffect(() => {
    const onOpen = (event: Event) => {
      const request = (event as CustomEvent<OpenMaterialsRequest>).detail;
      // A dialog or a function (an extrusion) that holds the preview owns the document until it is confirmed or cancelled.
      if (answerReading(request, model.commands.workspace)) setOpen(true);
    };
    window.addEventListener(OPEN_MATERIALS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_MATERIALS_EVENT, onOpen);
  }, [model]);
  const close = useCallback(() => setOpen(false), []);
  return <MaterialsDialog open={open} onClose={close} model={model} doc={doc} />;
}
