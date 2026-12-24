// "Parameter ändern": a window over the left of the view (ParametersWindow.tsx) with one flat table of every parameter of the document (columns: favourite star,
// name, expression, value and unit), a filter bar (All | Favourites | User | Model), a filter field and the actions Add, Copy and Delete. Under the
// table stands what belongs to the chosen row: where it is used, and its comment. A field
// is plain text until it is hovered, in use or wrong; it is checked on every keystroke (parameters-model.ts runs the real change on a scratch copy of
// the document); the one message line at the bottom shows the problem of the field in use (or, for a quiet field, its full text and what a formula
// gives), and its room is reserved, so nothing moves when a message comes or goes. Enter, or leaving a field, applies a valid text as one undo step
// through the commands of builtin-parameters.ts; Esc takes the typed text back (a second Esc closes the window). A click on a row chooses it for
// "Copy" and "Delete". A new parameter is a row of the table (Enter makes it, Esc discards it). The window changes values of the document, never
// settings. ParametersView is the drawn part (props only, tested by static markup); ParametersDialog holds the state.
//
// "Automatische Berechnung" (a checkbox, on by default: each change applies at once, as before) switches the dialog to a queue: with it off an expression that is
// typed and accepted is kept, not applied (its value shows "alt → neu", the whole queue is run together on a scratch copy of the document so a change that only
// fails with the others is marked too), and "Berechnen" applies all of them as ONE undo step through the command parameters.apply. Closing with queued changes asks
// in our own window (Berechnen und schließen / Verwerfen und schließen / Zurück). Names, comments, favourites, adding, copying and deleting stay immediate steps
// of their own: only an expression, the thing that makes the model calculate again, waits.
//
// The tab "Verwendung" (ParametersUsage.tsx, parameters-usage-model.ts) follows the chosen row:
// where the value is used (dimensions, fields of steps, formulas of other parameters, the same set that makes "Löschen" refuse) and, for a value of the model, which
// parameters it uses. A click on a dimension or a field asks the main window to show that place (onShow: it opens or selects the sketch, or selects the step) and
// closes the dialog; "Zurück" (ParametersBack.tsx) opens it again with the same row. A click on the formula of another parameter chooses that row in the table, resets
// a filter that hides it and lets the row flash briefly. The panel only shows; it never changes the document.
//
// CSV: the user parameters are exported through the system's save dialog (command parameters.exportCsv); an import reads a file through the system's open dialog,
// shows what it would add, change and skip with the reason for every skipped row (ParametersTableDialogs.tsx), and applies it as ONE undo step on "Importieren"
// (command parameters.importCsv). Only the user parameters travel: the values of the model belong to their steps.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { commandErrorText } from "../../commands/common.ts";
import { OPEN_PARAMETERS_EVENT, type OpenParametersRequest } from "../../commands/builtin-parameters.ts";
import { answerReading } from "../../commands/dialog-request.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { unitLabelOf } from "../../document/display.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import type { ModelValueKind } from "../../document/model-values.ts";
import { inferParameterKind } from "../../document/parameters.ts";
import { decodeCsvBytes, readParametersCsv } from "../../parameters/parameter-csv.ts";
import { planParameterImport, type ImportPlan } from "../../parameters/parameter-import.ts";
import { lockedReason } from "../../platform-limits.ts";
import { linkedText } from "../../model/linked-text.ts";
import { getDesktopBridge } from "../../platform.ts";
import { buildUsageIndex } from "../../document/expression-bindings.ts";
import { bindingRefusalText } from "../../model/expression-texts.ts";
import { Button } from "../../ui/Button.tsx";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { CopyButton } from "../../ui/CopyButton.tsx";
import { cx } from "../../ui/cx.ts";
import { IconAlert, IconCalculator, IconCopyPlus, IconFileExport, IconFileImport, IconStar, IconTrash } from "../../ui/icons.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { SearchField } from "../../ui/SearchField.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { setHelpDialogOpen } from "../../help/dialog-open.ts";
import { Tip } from "../../ui/Tip.tsx";
import type { Viewport } from "../../viewport/types.ts";
import { useDocument, useOpenSketch, useWorkspaceState } from "./hooks.ts";
import { ActionButton, Cell, ClippedText, FormulaCell, type CellProps } from "./parameter-cells.tsx";
import { ParametersWindow } from "./ParametersWindow.tsx";
import {
  buildRows,
  checkComment,
  checkExpression,
  checkName,
  checkNew,
  describeProblem,
  fieldInfo,
  filterCounts,
  freeCopyName,
  modelRowLabel,
  PARAMETER_FILTERS,
  problemCopyText,
  removeRefusal,
  stripMessage,
  visibleRows,
  type ExpressionCheck,
  type FieldProblem,
  type NewParameterCheck,
  type ParameterFilter,
  type ParameterRow,
  type ParameterRows,
  type ProblemText,
  type StripMessage,
} from "./parameters-model.ts";
import { usagePanel, type UsageEntry, type UsagePanel as UsagePanelModel } from "./parameters-usage-model.ts";
import { CloseConfirm, ImportSummary } from "./ParametersTableDialogs.tsx";
import { UsagePanel } from "./ParametersUsage.tsx";
import { revealRow } from "./scroll-reveal.ts";
import type { ParametersBackStore, ParametersJump, ShowPlace, ShowResult } from "./parameters-return.ts";
import {
  csvErrorText,
  pendingText,
  queueProblemText,
  queueState,
  readErrorText,
  writeErrorText,
  type PendingTexts,
  type QueueState,
  type ValuePreview,
} from "./parameters-table-model.ts";
import { patchUrl, readUrlState } from "./url-state.ts";

export type FieldName = "name" | "expression" | "comment";

/** The key of a draft: a row and one of its fields. */
export const draftKey = (rowKey: string, field: FieldName): string => `${rowKey}|${field}`;

/** The word of the command parameter.add for a kind. */
const commandKind = (kind: ModelValueKind): "length" | "angle" | "number" => (kind === "scalar" ? "number" : kind);
/** The table of a closed window. */
const NO_ROWS: ParameterRows = { favorite: [], user: [], model: [], all: [] };

/** The state of the row that makes a new parameter (null: none is being made). kind null: the kind follows the typed text. */
export interface NewState {
  name: string;
  expression: string;
  kind: ModelValueKind | null;
}

/** What stands under the table for the chosen row. */
export type DetailTab = "usage" | "comment";

export interface ParametersActions {
  onTab: (tab: DetailTab) => void;
  onDraft: (row: ParameterRow, field: FieldName, text: string) => void;
  onCommit: (row: ParameterRow, field: FieldName) => void;
  onRevert: (row: ParameterRow, field: FieldName) => void;
  onFocus: (row: ParameterRow, field: FieldName) => void;
  onBlur: (row: ParameterRow, field: FieldName) => void;
  onFavorite: (row: ParameterRow, on: boolean) => void;
  /** A click on a row (or the keyboard in one of its fields): the row is the one "Copy" and "Delete" work on. */
  onSelect: (row: ParameterRow) => void;
  onFilter: (filter: ParameterFilter) => void;
  onQuery: (query: string) => void;
  onResetFilter: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onStartNew: () => void;
  onNew: (patch: Partial<NewState>) => void;
  onCreateNew: () => void;
  onCancelNew: () => void;
  onFocusNew: (field: "name" | "expression" | null) => void;
  /** The checkbox "Automatische Berechnung". */
  onAuto: (on: boolean) => void;
  onImport: () => void;
  onExport: () => void;
}

export interface ParametersViewProps {
  /** Every row of the document (for the counts of the filter bar). */
  rows: ParameterRows;
  /** The rows the table shows: those of the chosen view that contain the search text. */
  shown: readonly ParameterRow[];
  filter: ParameterFilter;
  query: string;
  /** The key of the chosen row (null: none). Only a user parameter can be copied or deleted. */
  selectedKey: string | null;
  /** What the user typed, by draftKey; a field without a draft shows the row's own text. */
  drafts: Readonly<Record<string, string>>;
  /** The problem of each draft that has one, by draftKey. */
  problems: Readonly<Record<string, FieldProblem>>;
  adding: NewState | null;
  addCheck: NewParameterCheck | null;
  /** The kind the new parameter has (chosen, or inferred from its text). */
  addKind: ModelValueKind;
  message: StripMessage;
  /** The text of "Kopieren" for an error in the message line. */
  copyText: string;
  decimalComma: boolean;
  sketchOpen: boolean;
  lengthUnit: string;
  /** "Automatische Berechnung": on = each change applies at once. */
  auto: boolean;
  /** The expressions that wait for "Berechnen", by the key of their row (always empty while auto is on). */
  pending: PendingTexts;
  /** The rows whose value changes when the queue is calculated, by row key. */
  previews: Readonly<Record<string, ValuePreview>>;
  /** Why importing cannot be done now (it is the tooltip of the button), or null. */
  importOff: string | null;
  /** Why exporting cannot be done now, or null. */
  exportOff: string | null;
  actions: ParametersActions;
  tab: DetailTab;
  /** Left of the button "Berechnen" the note of the queue; the button itself. */
  footer?: ReactNode;
  /** "Wird benutzt von" for the chosen row; absent: the tab says nothing (the markup tests of the table). */
  usage?: { panel: UsagePanelModel; onGo: (entry: UsageEntry) => void; onRow: (rowKey: string) => void };
  /** The row that flashes (a click on a formula of another parameter chose it): n counts the requests, so a second one flashes again. */
  flash?: { key: string; n: number } | null;
}

const FILTER_KEY = {
  all: "main.parameters.filterAll",
  favorite: "main.parameters.filterFavorite",
  user: "main.parameters.filterUser",
  model: "main.parameters.filterModel",
} as const satisfies Record<ParameterFilter, string>;

const TAB_KEY = { usage: "main.parameters.tabUsage", comment: "main.parameters.tabComment" } as const satisfies Record<DetailTab, string>;

const COLUMNS = (
  <colgroup>
    <col className="w-[30px]" />
    <col />
    <col className="w-[160px]" />
    <col className="w-[76px]" />
    <col className="w-[40px]" />
  </colgroup>
);

/** The width of a formula that is edited and does not fit its column: over the columns of the value and the unit (76 + 40 px) up to the edge of the table. */
const OVER_VALUE = "w-[calc(100%+114px)]";

const TH_BASE = "sticky top-0 z-10 h-7 border-b border-line bg-surface text-[12px] font-medium text-muted";
const TH = `${TH_BASE} px-2 text-left`;

export function ParametersView({
  rows,
  shown,
  filter,
  query,
  selectedKey,
  drafts,
  problems,
  adding,
  addCheck,
  addKind,
  message,
  copyText,
  sketchOpen,
  lengthUnit,
  auto,
  pending,
  previews,
  importOff,
  exportOff,
  actions,
  usage,
  flash,
  tab,
  footer,
}: ParametersViewProps) {
  const { t } = useI18n();
  const textOf = (row: ParameterRow, field: FieldName): string => {
    const draft = drafts[draftKey(row.key, field)];
    if (draft !== undefined) return draft;
    if (field === "expression" && pending[row.key] !== undefined) return pending[row.key] as string;
    return field === "name" ? row.name : field === "expression" ? row.expression : row.comment;
  };
  const invalid = (row: ParameterRow, field: FieldName): boolean => problems[draftKey(row.key, field)] !== undefined;
  const queued = (row: ParameterRow, field: FieldName): boolean => field === "expression" && pending[row.key] !== undefined;
  // Esc takes back a typed text, and a queued one when nothing is typed on top of it.
  const dirty = (row: ParameterRow, field: FieldName): boolean => drafts[draftKey(row.key, field)] !== undefined || queued(row, field);
  // The value of a row: while a queue waits, a row it changes shows the old value struck out and the one the queue gives.
  const valueOf = (row: ParameterRow, testId = `param-preview-${row.id}`) => {
    const preview = previews[row.key];
    if (!preview) return row.value;
    return (
      <span className="inline-flex flex-wrap items-center justify-end gap-x-1 text-[12.5px] leading-[1.15]" data-testid={testId}>
        <s className="text-muted">{preview.from}</s>
        <span aria-hidden="true">→</span>
        <span className="sr-only">{t("main.parameters.pendingMark")}</span>
        <b className="font-semibold">{preview.to}</b>
      </span>
    );
  };

  const counts = filterCounts(rows);
  const selected = selectedKey === null ? null : (shown.find((row) => row.key === selectedKey) ?? null);
  const canAct = selected !== null && selected.kind === "user";

  const fields = (row: ParameterRow, field: FieldName, extra: Pick<CellProps, "readOnly" | "tip">) => ({
    value: textOf(row, field),
    invalid: invalid(row, field),
    dirty: dirty(row, field),
    queued: queued(row, field),
    onChange: (text: string) => actions.onDraft(row, field, text),
    onCommit: () => actions.onCommit(row, field),
    onRevert: () => actions.onRevert(row, field),
    onFocus: () => actions.onFocus(row, field),
    onBlur: () => actions.onBlur(row, field),
    ...extra,
  });

  // scroll-mt-7: the heading row is sticky (28 px), a row scrolled into view stays under it. The flash alternates between two identical keyframes so a second one starts again.
  const rowClass = (row: ParameterRow): string =>
    cx(
      "group/row h-9 scroll-mt-7 cursor-default border-b border-line",
      row.key === selectedKey && "bg-primary-soft",
      flash?.key === row.key && (flash.n % 2 === 0 ? "animate-[hc-row-flash-a_1.1s_ease-out]" : "animate-[hc-row-flash-b_1.1s_ease-out]"),
    );
  // The chosen row carries the thin accent line on its left edge, flush with the table.
  const firstCell = (row: ParameterRow): string => cx("p-0 text-center", row.key === selectedKey && "shadow-[inset_3px_0_0_var(--c-primary)]");

  /** What a field of a row is read-only for when its part comes from a file. */
  const inFile = (row: ParameterRow): Pick<CellProps, "readOnly" | "tip"> => (row.linked ? { readOnly: true, tip: linkedText(t, row.linked) } : {});

  const userRow = (row: ParameterRow) => (
    <tr key={row.key} data-testid={`param-row-${row.id}`} data-selected={row.key === selectedKey || undefined} data-flash={flash?.key === row.key || undefined} className={rowClass(row)} onClick={() => actions.onSelect(row)}>
      <td className={firstCell(row)}>
        <Tip label={row.linked ? linkedText(t, row.linked) : t("main.parameters.favorite")} fixed>
          <button
            type="button"
            aria-pressed={row.favorite}
            aria-label={t("main.parameters.favoriteOf", { name: row.name })}
            data-testid={`param-favorite-${row.id}`}
            aria-disabled={row.linked ? true : undefined}
            aria-description={row.linked ? linkedText(t, row.linked) : undefined}
            onClick={() => {
              if (!row.linked) actions.onFavorite(row, !row.favorite);
            }}
            className={cx(
              row.linked && "!cursor-not-allowed !text-muted",
              "inline-grid size-8 cursor-pointer place-items-center rounded-ctl text-[17px] focus-visible:opacity-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
              row.favorite ? "text-primary" : cx("text-muted group-hover/row:opacity-100", row.key === selectedKey ? "opacity-100" : "opacity-0"),
            )}
          >
            <IconStar fill={row.favorite ? "currentColor" : "none"} />
          </button>
        </Tip>
      </td>
      <td className="px-1">
        <Cell {...fields(row, "name", inFile(row))} label={t("main.parameters.nameOf", { name: row.name })} testId={`param-name-${row.id}`} />
      </td>
      <td className="px-0.5">
        <FormulaCell {...fields(row, "expression", inFile(row))} widen={OVER_VALUE} label={t("main.parameters.expressionOf", { name: row.name })} testId={`param-expression-${row.id}`} />
      </td>
      <td className="px-2 text-right tabular-nums" data-testid={`param-value-${row.id}`}>
        {valueOf(row)}
      </td>
      <td className="px-1 text-muted">{row.unit}</td>
    </tr>
  );

  const modelRow = (row: ParameterRow) => (
    <tr key={row.key} data-testid={`param-row-${row.id}`} data-selected={row.key === selectedKey || undefined} data-flash={flash?.key === row.key || undefined} className={rowClass(row)} onClick={() => actions.onSelect(row)}>
      <td className={firstCell(row)} />
      <td className="px-2 text-muted">
        <ClippedText text={modelRowLabel(t, row)} />
      </td>
      <td className="px-0.5">
        <FormulaCell
          widen={OVER_VALUE}
          {...fields(row, "expression", row.linked ? inFile(row) : { readOnly: row.locked, ...(row.locked ? { tip: t("main.parameters.lockedTip") } : {}) })}
          label={t("main.parameters.expressionOf", { name: modelRowLabel(t, row) })}
          testId={`param-expression-${row.key}`}
        />
      </td>
      <td className="px-2 text-right tabular-nums" data-testid={`param-value-${row.key}`}>
        {valueOf(row)}
      </td>
      <td className="px-1 text-muted">{row.unit}</td>
    </tr>
  );

  const addRow = adding ? (
    <tr key="new" data-testid="param-new" className="border-b border-line">
      <td colSpan={5} className="px-2 py-1.5">
        {/* The name, the kind and the buttons in one line, the formula over the whole width under them; the keyboard goes from the name to the formula. */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5">
          <Cell
            value={adding.name}
            label={t("main.parameters.newName")}
            placeholder={t("main.parameters.colName")}
            testId="param-new-name"
            invalid={Boolean(addCheck?.name)}
            dirty
            framed
            onChange={(text) => actions.onNew({ name: text })}
            onCommit={actions.onCreateNew}
            onRevert={actions.onCancelNew}
            onFocus={() => actions.onFocusNew("name")}
            onBlur={() => actions.onFocusNew(null)}
          />
          <div className="col-span-2 row-start-2">
          <FormulaCell
            value={adding.expression}
            label={t("main.parameters.newExpression")}
            placeholder={t("main.parameters.colExpression")}
            testId="param-new-expression"
            invalid={Boolean(addCheck?.expression)}
            dirty
            framed
            onChange={(text) => actions.onNew({ expression: text })}
            onCommit={actions.onCreateNew}
            onRevert={actions.onCancelNew}
            onFocus={() => actions.onFocusNew("expression")}
            onBlur={() => actions.onFocusNew(null)}
          />
          </div>
          <div className="col-start-2 row-start-1 flex items-center gap-1">
          <Segmented<ModelValueKind>
            size="sm"
            label={t("main.parameters.newUnit")}
            value={addKind}
            onChange={(kind) => actions.onNew({ kind })}
            options={[
              { value: "length", label: lengthUnit, testId: "param-new-length", tip: t("main.parameters.unitLength") },
              { value: "angle", label: "°", testId: "param-new-angle", tip: t("main.parameters.unitAngle") },
              { value: "scalar", label: t("main.parameters.unitNumberShort"), testId: "param-new-number", tip: t("main.parameters.unitNumber") },
            ]}
          />
          <Tip label={t("main.parameters.create")} fixed>
            <button
              type="button"
              aria-label={t("main.parameters.create")}
              disabled={addCheck?.ready !== true}
              onClick={actions.onCreateNew}
              data-testid="param-create"
              className="inline-grid size-8 cursor-pointer place-items-center rounded-ctl text-[18px] text-create hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <Glyph name="check" />
            </button>
          </Tip>
          <Tip label={t("main.parameters.cancelNew")} fixed align="end">
            <button
              type="button"
              aria-label={t("main.parameters.cancelNew")}
              onClick={actions.onCancelNew}
              data-testid="param-cancel-new"
              className="inline-grid size-8 cursor-pointer place-items-center rounded-ctl text-[16px] text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
            >
              <Glyph name="close" strokeWidth={1.6} />
            </button>
          </Tip>
          </div>
        </div>
      </td>
    </tr>
  ) : null;

  // Where the table has nothing to show: the text depends on why (a search text, or an empty view), and a way back to the full list.
  const emptyText =
    query.trim() !== ""
      ? t("main.parameters.emptyMatch", { query: query.trim(), view: t(FILTER_KEY[filter]) })
      : filter === "favorite"
        ? t("main.parameters.emptyFavorite")
        : filter === "model"
          ? t("main.parameters.emptyModel")
          : t("main.parameters.emptyUser");
  const empty = (
    <tr key="empty" data-testid="param-empty">
      <td colSpan={5} className="px-3 py-4 text-muted">
        <div className="flex items-center gap-3">
          <span className="min-w-0 [overflow-wrap:anywhere]">{emptyText}</span>
          {query.trim() !== "" || filter !== "all" ? (
            <Button variant="quiet" size="sm" onClick={actions.onResetFilter} data-testid="param-empty-reset" className="flex-none text-primary">
              {t("main.parameters.resetFilter")}
            </Button>
          ) : null}
        </div>
      </td>
    </tr>
  );

  // The new row stands after the last user parameter of the view (the model values come after the user parameters).
  const userCount = shown.filter((row) => row.kind === "user").length;
  const body = shown.map((row) => (row.kind === "user" ? userRow(row) : modelRow(row)));
  if (addRow) body.splice(userCount, 0, addRow);
  if (body.length === 0) body.push(empty);

  const noteIcon = message.kind === "error" ? <IconAlert /> : <Glyph name="info" strokeWidth={1.8} />;
  return (
    <div data-testid="parameters-dialog" className="flex min-h-0 flex-1 flex-col">
      {/* The filter, the table and what belongs to the chosen row scroll together (never a small scroll area of its own); the tabs stay in sight. */}
      <ScrollArea className="-mx-3 min-h-0 flex-1" viewportClassName="h-full px-3" style={{ scrollPaddingTop: 48 }}>
      <div className="flex h-full flex-col pt-2.5">
      <Segmented<ParameterFilter>
        size="sm"
        className="flex-none self-start"
        label={t("main.parameters.filterLabel")}
        value={filter}
        onChange={actions.onFilter}
        options={PARAMETER_FILTERS.map((f) => ({
          value: f,
          testId: `param-filter-${f}`,
          label: (
            <>
              {t(FILTER_KEY[f])}
              <span className="font-normal tabular-nums">{counts[f]}</span>
            </>
          ),
        }))}
      />
      <div className="flex flex-none items-center gap-2 py-1.5">
        <SearchField className="min-w-[120px] flex-1" value={query} onChange={actions.onQuery} label={t("main.parameters.searchLabel")} clearLabel={t("main.parameters.searchClear")} testId="param-search" />
        <div role="toolbar" aria-label={t("main.parameters.actionsLabel")} className="flex flex-none items-center gap-0.5">
          <ActionButton label={t("main.parameters.add")} icon={<Glyph name="plus" strokeWidth={1.8} />} onClick={actions.onStartNew} off={adding !== null} tone="text-create" testId="param-add" />
          <ActionButton
            label={canAct ? t("main.parameters.copyOf", { name: selected.name }) : t("main.parameters.copyOff")}
            icon={<IconCopyPlus />}
            onClick={actions.onCopy}
            off={!canAct}
            tone="text-muted hover:text-fg"
            testId="param-copy"
          />
          <ActionButton
            label={selected?.linked ? linkedText(t, selected.linked) : canAct ? t("main.parameters.deleteOf", { name: selected.name }) : t("main.parameters.deleteOff")}
            icon={<IconTrash />}
            onClick={actions.onDelete}
            off={!canAct || selected.linked !== undefined}
            tone="text-destructive"
            testId="param-delete"
          />
          <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
          <ActionButton label={importOff ?? t("main.parameters.import")} icon={<IconFileImport />} onClick={actions.onImport} off={importOff !== null} tone="text-muted hover:text-fg" testId="param-import" />
          <ActionButton label={exportOff ?? t("main.parameters.export")} icon={<IconFileExport />} onClick={actions.onExport} off={exportOff !== null} tone="text-muted hover:text-fg" testId="param-export" />
        </div>
      </div>
          {/* The table has its share of the height, whatever it shows, so a filter or a search never moves what stands under it; the heading row stays while the rows scroll. */}
          <ScrollArea className="h-[max(112px,56%)] flex-none border-t border-line" data-testid="param-table-area">
            <table className="w-full table-fixed border-collapse text-[13.5px]" aria-label={t("main.parameters.tableLabel")}>
              {COLUMNS}
              <thead>
                <tr>
                  <th scope="col" className={`${TH_BASE} px-0 text-center`} data-testid="param-col-favorite">
                    <IconStar size={13} fill="currentColor" className="align-[-2px]" />
                    <span className="sr-only">{t("main.parameters.colFavorite")}</span>
                  </th>
                  <th scope="col" className={TH} data-testid="param-col-name">{t("main.parameters.colName")}</th>
                  <th scope="col" className={TH} data-testid="param-col-expression">{t("main.parameters.colExpression")}</th>
                  <th scope="col" className={`${TH_BASE} px-2 text-right`} data-testid="param-col-value">{t("main.parameters.colValue")}</th>
                  <th scope="col" className={`${TH_BASE} px-0`} data-testid="param-col-unit"><span className="sr-only">{t("main.parameters.colUnit")}</span></th>
                </tr>
              </thead>
              <tbody>{body}</tbody>
            </table>
          </ScrollArea>
          <div className="flex-none border-t border-line">
          <div className="sticky top-0 z-[2] flex items-center gap-3 bg-surface pt-2 pb-1.5">
            <Segmented<DetailTab>
              tabs
              size="sm"
              label={t("main.parameters.tabsLabel")}
              value={tab}
              onChange={actions.onTab}
              options={(["usage", "comment"] as const).map((v) => ({ value: v, label: t(TAB_KEY[v]), testId: `param-tab-${v}` }))}
            />
            {/* Whose uses or comment these are, with its value: its row in the table may be scrolled out of sight, this line never is. */}
            {selected ? (
              <span className="flex min-w-0 flex-1 items-center justify-end gap-2 text-[13px]" data-testid="param-chosen">
                <span className="min-w-0 text-muted"><ClippedText text={selected.kind === "user" ? selected.name : modelRowLabel(t, selected)} /></span>
                <span className="flex-none font-semibold tabular-nums" data-testid="param-chosen-value">{valueOf(selected, "param-chosen-preview")}{selected.unit ? ` ${selected.unit}` : ""}</span>
              </span>
            ) : null}
          </div>
          <div role="tabpanel" aria-label={t(TAB_KEY[tab])} className="pb-2" data-testid="param-detail">
            {tab === "usage" && usage ? (
              <UsagePanel panel={usage.panel} onGo={usage.onGo} onRow={usage.onRow} />
            ) : !selected ? (
              <div className="py-1 text-[13px] text-muted" data-testid="param-detail-none">{t("main.parameters.commentNothingChosen")}</div>
            ) : tab === "comment" ? (
              selected.kind === "user" ? (
                <Cell {...fields(selected, "comment", inFile(selected))} framed label={t("main.parameters.commentOf", { name: selected.name })} placeholder={t("main.parameters.colComment")} testId={`param-comment-${selected.id}`} />
              ) : (
                <div className="py-1 text-[13px] text-muted">{t("main.parameters.commentModel")}</div>
              )
            ) : null}
          </div>
          </div>
      </div>
      </ScrollArea>
      {/* The message line. Its room is reserved (three lines, scrolling inside for a longer text), so nothing moves when a message appears. */}
      <MessageLine message={message} icon={noteIcon} copyText={copyText} sketchOpen={sketchOpen} />
      <div className="mt-2 flex h-9 flex-none items-center gap-2">
        <Tip label={t("main.parameters.autoCalcTip")} fixed side="top" align="start">
          <Checkbox checked={auto} onChange={actions.onAuto} label={t("main.parameters.autoCalc")} tone="text" className="flex-none whitespace-nowrap" data-testid="param-auto" />
        </Tip>
        {footer}
      </div>
    </div>
  );
}

/** The reserved message line. Exported for the dialog's footer: it stays put while the table scrolls. */
export function MessageLine({ message, icon, copyText, sketchOpen }: { message: StripMessage; icon: ReactNode; copyText: string; sketchOpen: boolean }) {
  const { t } = useI18n();
  const error = message.kind === "error";
  return (
    <div
      className={cx(
        "mt-2 flex h-[84px] flex-none items-start gap-2.5 rounded-ctl border px-3 py-2 text-[13px] leading-[1.45]",
        error ? "border-destructive bg-destructive/10" : "border-line bg-surface-2",
      )}
      data-testid="param-message"
      role={error ? "alert" : "status"}
      aria-live="polite"
      data-kind={sketchOpen && message.kind === "note" ? "sketch-open" : message.kind}
    >
      <span className={cx("mt-[3px] inline-flex flex-none text-base", error ? "text-destructive" : "text-muted")}>{icon}</span>
      <ScrollArea className="h-full min-w-0 flex-1" viewportClassName="select-text">
        {/* The button stands in the corner and the text runs on under it, so the whole width is there for a longer message. */}
        {error ? <span className="float-right ml-2 pb-0.5"><CopyButton getText={() => copyText} size="sm" label={t("common.copy")} /></span> : null}
        {message.head ? <div className="font-semibold">{message.head}</div> : null}
        <div className={cx(message.kind === "note" && "text-muted")} data-testid="param-message-text">{message.text}</div>
      </ScrollArea>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The dialog with its state

export interface ParametersDialogProps {
  open: boolean;
  onClose: () => void;
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  /** A sketch is open: the model values stay read-only (the sketch owns them until it is finished). */
  sketchOpen: boolean;
  /**
   * Shows a place of the model in the window (the main window opens or selects the sketch of a dimension, or selects the step of a field) and, when that worked,
   * closes this dialog and keeps the way back (ParametersHost). Absent: the entries of the panel that lead to a place do nothing.
   */
  onShow?: (place: ShowPlace, from: ParametersJump) => Promise<ShowResult>;
  /** The row to choose when the dialog opens (the way back from a jump); consumed once per opening. */
  select?: string | null;
  /** The 3D view, to fit the model beside the window when it opens. */
  viewport: Viewport | null;
  /** Another panel owns the left of the view: the window steps aside (hidden, nothing typed is lost). */
  aside: boolean;
  /** Fit the model when the window appears. */
  fit: boolean;
}

interface Focus {
  row: ParameterRow;
  field: FieldName;
}

/** What an import shows before it is applied: the file's text (the command reads it again), its name and what the rows would do. */
interface ImportDraft {
  name: string;
  csv: string;
  plan: ImportPlan;
}

export function ParametersDialog({ open, onClose, model, doc, sketchOpen, onShow, select, viewport, aside, fit }: ParametersDialogProps) {
  const { t, language } = useI18n();
  const decimalComma = usesDecimalComma(language);
  // The window stays mounted while it is closed; its tables are built from the whole document, so only an open one builds them.
  const rows = useMemo(() => (open ? buildRows(doc, { decimalComma, sketchOpen }) : NO_ROWS), [open, doc, decimalComma, sketchOpen]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<DetailTab>("usage");
  const [focus, setFocus] = useState<Focus | null>(null);
  const [notice, setNotice] = useState<ProblemText | null>(null);
  const [adding, setAdding] = useState<NewState | null>(null);
  const [addFocus, setAddFocus] = useState<"name" | "expression" | null>(null);
  const [filter, setFilter] = useState<ParameterFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // "Automatische Berechnung": on = every change applies at once; off = expressions wait in `pending` (by row key) for "Berechnen". Stays as the user left it.
  const [auto, setAuto] = useState(true);
  const [pending, setPending] = useState<Record<string, string>>({});
  const [confirmClose, setConfirmClose] = useState(false);
  const [importing, setImporting] = useState<ImportDraft | null>(null);
  // A native file dialog or a command of the CSV import or export is running.
  const [fileBusy, setFileBusy] = useState(false);
  // What a finished action says in the quiet line ("3 Parameter exportiert").
  const [status, setStatus] = useState<string | null>(null);
  // The element that gets the keyboard back after a change of the table (set by an action, used once after the next render).
  const restore = useRef<string | null>(null);
  // The row that flashes (n counts the requests), and the row that is scrolled into view after the next render (a jump from the panel, the way back).
  const [flash, setFlash] = useState<{ key: string; n: number } | null>(null);
  const [reveal, setReveal] = useState<string | null>(null);
  // A jump to a place of the model is under way (the window may open a sketch first): a second click waits.
  const jumping = useRef(false);

  // Closed: nothing typed stays for the next time. Opened by the way back from a jump: that row is chosen.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      if (select) {
        setSelectedKey(select);
        setReveal(select);
      }
    } else {
      setReveal(null);
      setFlash(null);
      setDrafts({});
      setTab("usage");
      setFocus(null);
      setNotice(null);
      setAdding(null);
      setFilter("all");
      setQuery("");
      setSelectedKey(null);
      setPending({});
      setConfirmClose(false);
      setImporting(null);
      setStatus(null);
    }
  }

  const everyRow = rows.all;
  const shown = useMemo(() => visibleRows(rows, filter, query, t), [rows, filter, query, t]);
  const selectedRow = useMemo(() => (selectedKey === null ? null : (shown.find((r) => r.key === selectedKey) ?? null)), [shown, selectedKey]);
  // The panel "Wird benutzt von": the usage index is built once per document, the panel follows the chosen row.
  const usageIndex = useMemo(() => (open ? buildUsageIndex(doc) : null), [open, doc]);
  const panel = useMemo(() => (usageIndex ? usagePanel({ doc, index: usageIndex, row: selectedRow, rows: everyRow, t, decimalComma }) : null), [doc, usageIndex, selectedRow, everyRow, t, decimalComma]);
  const original = (row: ParameterRow, field: FieldName): string => (field === "name" ? row.name : field === "expression" ? row.expression : row.comment);

  // What every typed text would do, checked on every keystroke.
  const checks = useMemo(() => {
    const out: Record<string, { problem: FieldProblem | null; check: ExpressionCheck | null }> = {};
    for (const [key, text] of Object.entries(drafts)) {
      const [rowKey, field] = key.split("|") as [string, FieldName];
      const row = everyRow.find((r) => r.key === rowKey);
      if (!row) continue;
      if (field === "name") out[key] = { problem: checkName(doc, row.id, text), check: null };
      else if (field === "comment") out[key] = { problem: checkComment(text), check: null };
      else {
        const check = checkExpression(doc, row, text, decimalComma);
        out[key] = { problem: check.problem, check };
      }
    }
    return out;
  }, [drafts, everyRow, doc, decimalComma]);

  // The problems of the texts typed now (each against the document as it is).
  const draftProblems = useMemo(() => {
    const out: Record<string, FieldProblem> = {};
    for (const [key, { problem }] of Object.entries(checks)) if (problem) out[key] = problem;
    return out;
  }, [checks]);

  // The queue, run together on a scratch copy of the document: its values for the preview, and the changes that fail with the others.
  const queue: QueueState = useMemo(() => queueState(doc, rows, pending, { decimalComma, sketchOpen }), [doc, rows, pending, decimalComma, sketchOpen]);
  const shownPending = useMemo<PendingTexts>(() => Object.fromEntries(queue.rowKeys.map((key, i) => [key, (queue.changes[i] as { text: string }).text])), [queue]);
  // An entry that no longer changes anything (its row is gone, or an undo brought the old text back) leaves the queue.
  if (Object.keys(pending).length !== queue.changes.length) setPending(shownPending);

  const problems = useMemo(() => {
    const out: Record<string, FieldProblem> = { ...draftProblems };
    // A queued change that fails with the others marks its field, unless something is typed in the field right now.
    for (const [rowKey, problem] of Object.entries(queue.problems)) {
      const key = draftKey(rowKey, "expression");
      if (!(key in drafts)) out[key] = problem;
    }
    return out;
  }, [draftProblems, queue, drafts]);

  const addKind = adding ? (adding.kind ?? inferParameterKind(doc, adding.expression)) : "length";
  const addCheck = useMemo(() => (adding ? checkNew(doc, adding.name, adding.expression, adding.kind ?? inferParameterKind(doc, adding.expression)) : null), [adding, doc]);

  // ---- the commands -----------------------------------------------------------------------------------------------------------------

  const latest = useRef({ doc, drafts, checks, everyRow, adding, addCheck, addKind, selectedRow, auto, queue });
  useEffect(() => {
    latest.current = { doc, drafts, checks, everyRow, adding, addCheck, addKind, selectedRow, auto, queue };
  });

  const fail = useCallback(
    (head: string, text: string) => setNotice({ head, text }),
    [],
  );

  /** Runs a command of the dialog; a failure becomes the notice in the message line (a "busy" answer is ignored, like any input while the program is busy). */
  const runAnswer = useCallback(
    async (id: string, params: Record<string, unknown>): Promise<{ ok: true; result: unknown } | { ok: false }> => {
      const answer = await model.commands.run(id, params);
      if (answer.ok) return { ok: true, result: answer.result };
      if (answer.error.code !== "busy") fail(t("main.parameters.headFailed"), t("main.parameters.failed", { reason: commandErrorText(t, answer.error) }));
      return { ok: false };
    },
    [model, fail, t],
  );
  const run = useCallback(async (id: string, params: Record<string, unknown>): Promise<boolean> => (await runAnswer(id, params)).ok, [runAnswer]);

  /** Takes a typed text away: after it was applied only when the field still holds that text (something may have been typed while it was applied). */
  const drop = useCallback((key: string, text?: string) => {
    setDrafts((d) => {
      if (!(key in d) || (text !== undefined && d[key] !== text)) return d;
      const { [key]: _gone, ...rest } = d;
      return rest;
    });
  }, []);

  // The changes of the document run one after the other, in the order they were made (a click on a button also leaves the field before it).
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  /** Applies a text to a field of a row, or queues it while "Automatische Berechnung" is off. A text with a problem stays where it is. */
  const apply = useCallback(
    (row: ParameterRow, field: FieldName, text: string, problem: FieldProblem | null) => {
      const key = draftKey(row.key, field);
      if (problem) return;
      // An accepted expression is queued, not applied (the same text as the row holds takes the row out of the queue).
      if (field === "expression" && !latest.current.auto) {
        setNotice(null);
        setStatus(null);
        setPending((queued) => {
          const { [row.key]: _old, ...rest } = queued;
          return text.trim() === row.expression.trim() ? rest : { ...rest, [row.key]: text };
        });
        return drop(key);
      }
      if (field === "name" ? text.trim() === row.name : text === original(row, field)) return drop(key);
      setNotice(null);
      chain.current = chain.current.then(async () => {
        const ok =
          field === "name"
            ? await run("parameter.rename", { id: row.id, name: text.trim() })
            : field === "comment"
              ? await run("parameter.comment", { id: row.id, comment: text })
              : row.kind === "user"
                ? await run("parameter.set", { id: row.id, value: text })
                : await run("parameter.setModelValue", { slot: row.id, value: text });
        if (ok) drop(key, text);
      });
    },
    [drop, run],
  );

  const commit = useCallback(
    (row: ParameterRow, field: FieldName) => {
      const key = draftKey(row.key, field);
      const { drafts: typed, checks: checked } = latest.current;
      const text = typed[key];
      if (text !== undefined) apply(row, field, text, checked[key]?.problem ?? null);
    },
    [apply],
  );

  /** Applies the whole queue as one undo step. False: nothing was applied (a change fails with the others, shown in the message line, or the command failed). */
  const calculate = useCallback(async (): Promise<boolean> => {
    const q = latest.current.queue;
    if (q.changes.length === 0) return true;
    if (!q.ready) return false;
    setNotice(null);
    setStatus(null);
    const ok = await run("parameters.apply", { changes: q.changes.map((c) => ({ target: c.kind, id: c.id, value: c.text })) });
    if (ok) setPending({});
    return ok;
  }, [run]);

  /** The window is asked to close (X, Esc, the backdrop, "Schließen"): with queued changes our own question comes first. */
  const requestClose = useCallback(() => {
    if (latest.current.queue.changes.length > 0) setConfirmClose(true);
    else onClose();
  }, [onClose]);

  const importFile = useCallback(async () => {
    const bridge = getDesktopBridge()?.tables;
    if (!bridge) return;
    setNotice(null);
    setStatus(null);
    setFileBusy(true);
    try {
      const result = await bridge.open({ labels: { title: t("main.parameters.importDialogTitle"), filterName: t("main.parameters.fileFilterName") } });
      if (result.kind === "cancelled") return;
      if (result.kind === "error") return setNotice(readErrorText(t, language, result.error));
      // Excel's plain "CSV" is in Windows' code page, "CSV UTF-8" in UTF-8: the bytes are read as UTF-8 first and as the code page when that fails.
      const csv = decodeCsvBytes(result.bytes);
      const read = readParametersCsv(csv);
      if (!read.ok) return setNotice(csvErrorText(t, read.error));
      setImporting({ name: result.displayName, csv, plan: planParameterImport(doc, read.records) });
    } catch (error) {
      setNotice({ head: t("main.parameters.headImport"), text: t("main.parameters.failed", { reason: error instanceof Error ? error.message : String(error) }) });
    } finally {
      setFileBusy(false);
    }
  }, [doc, language, t]);

  const applyImport = useCallback(async () => {
    const draft = importing;
    if (!draft) return;
    setFileBusy(true);
    const answer = await model.commands.run("parameters.importCsv", { csv: draft.csv });
    setFileBusy(false);
    setImporting(null);
    if (!answer.ok) {
      if (answer.error.code !== "busy") setNotice({ head: t("main.parameters.headImport"), text: t("main.parameters.failed", { reason: commandErrorText(t, answer.error) }) });
      return;
    }
    const r = answer.result as { added: number; updated: number; skipped: number };
    // The new rows must be in the table: a search text that hides them goes, and so does a view that cannot hold them.
    setQuery("");
    setFilter((f) => (f === "favorite" || f === "model" ? "all" : f));
    restore.current = "param-import";
    setStatus(t("main.parameters.imported", { added: r.added, updated: r.updated, skipped: r.skipped }));
  }, [importing, model, t]);

  const exportFile = useCallback(async () => {
    setNotice(null);
    setStatus(null);
    setFileBusy(true);
    const answer = await model.commands.run("parameters.exportCsv", {});
    setFileBusy(false);
    if (!answer.ok) {
      const reason = answer.error.details?.["reason"];
      if (reason === "write_failed" || reason === "too_large") setNotice(writeErrorText(t, language, answer.error));
      else if (answer.error.code !== "busy") setNotice({ head: t("main.parameters.headExport"), text: t("main.parameters.failed", { reason: commandErrorText(t, answer.error) }) });
      return;
    }
    const r = answer.result as { saved: boolean; name?: string; count?: number };
    if (r.saved) setStatus(t("main.parameters.exported", { count: r.count ?? 0, name: r.name ?? "" }));
  }, [language, model, t]);

  /** Chooses a row of the table by its key: a view or a search that hides it is left, the row scrolls into sight and flashes. */
  const chooseRow = useCallback((rowKey: string) => {
    if (!latest.current.everyRow.some((r) => r.key === rowKey)) return;
    setNotice(null);
    setFilter("all");
    setQuery("");
    setSelectedKey(rowKey);
    setReveal(rowKey);
    setFlash((f) => ({ key: rowKey, n: (f?.n ?? 0) + 1 }));
  }, []);

  /** A click on an entry of the panel: the formula of another parameter chooses its row, a dimension or a field is shown in the window (the dialog closes). */
  const goEntry = useCallback(
    (entry: UsageEntry) => {
      if (entry.go.kind === "row") return chooseRow(entry.go.rowKey);
      const place = entry.go.place;
      const from = latest.current.selectedRow;
      if (!onShow || !from || jumping.current) return;
      // Waiting changes would be lost with the dialog (it asks before it closes), and the window shows the document as it is: calculate or discard first.
      if (latest.current.queue.changes.length > 0) return fail(t("main.parameters.headJump"), t("main.parameters.jumpPending"));
      jumping.current = true;
      setNotice(null);
      void onShow(place, { rowKey: from.key, label: from.kind === "user" ? from.name : modelRowLabel(t, from) })
        .then((result) => {
          if (!result.ok) fail(t("main.parameters.headJump"), result.reason);
        })
        .finally(() => {
          jumping.current = false;
        });
    },
    [chooseRow, fail, onShow, t],
  );

  /** Undo and redo of the document from inside the window; a text that is not applied is put back first, so the table shows the step. */
  const step = (id: "edit.undo" | "edit.redo") => {
    setDrafts({});
    setNotice(null);
    chain.current = chain.current.then(() => model.commands.run(id, {}));
  };

  const actions: ParametersActions = {
    onDraft: (row, field, text) => {
      setNotice(null);
      setStatus(null);
      setDrafts((d) => ({ ...d, [draftKey(row.key, field)]: text }));
    },
    onTab: setTab,
    onCommit: (row, field) => commit(row, field),
    // Esc takes back what is typed; with nothing typed on top, it takes a queued expression out of the queue.
    onRevert: (row, field) => {
      const key = draftKey(row.key, field);
      if (key in latest.current.drafts) drop(key);
      else if (field === "expression") {
        setPending((queued) => {
          const { [row.key]: _gone, ...rest } = queued;
          return rest;
        });
      }
    },
    onFocus: (row, field) => {
      setFocus({ row, field });
      setSelectedKey(row.key);
    },
    // Leaving a field with a valid text applies it; an invalid text stays, marked, with its message.
    onBlur: (row, field) => {
      setFocus((f) => (f && f.row.key === row.key && f.field === field ? null : f));
      commit(row, field);
    },
    onFavorite: (row, on) => {
      setNotice(null);
      setSelectedKey(row.key);
      restore.current = `param-favorite-${row.id}`;
      void run("parameter.favorite", { id: row.id, favorite: on });
    },
    onSelect: (row) => setSelectedKey(row.key),
    onFilter: setFilter,
    onQuery: setQuery,
    onResetFilter: () => {
      setFilter("all");
      setQuery("");
    },
    onCopy: () => {
      const row = latest.current.selectedRow;
      if (!row || row.kind !== "user") return;
      setNotice(null);
      void (async () => {
        // The copy has the expression and the kind of the original and a free name ("Höhe_2"); comment and favourite mark stay with the original.
        const made = await runAnswer("parameter.add", { name: freeCopyName(doc, row.name), value: row.expression, kind: commandKind(row.quantity) });
        if (!made.ok) return;
        const id = (made.result as { parameter?: { id: string } }).parameter?.id;
        if (id === undefined) return;
        // The new row must be in the table: a view that cannot hold it (favourites, model values) or a search text that hides it is left.
        setFilter((f) => (f === "favorite" || f === "model" ? "all" : f));
        setQuery("");
        setSelectedKey(`user:${id}`);
        restore.current = `param-name-${id}`;
      })();
    },
    onDelete: () => {
      const row = latest.current.selectedRow;
      if (!row || row.kind !== "user") return;
      if (row.linked) return fail(t("main.parameters.headDelete"), linkedText(t, row.linked));
      const refusal = removeRefusal(doc, row.id);
      if (refusal) return fail(t("main.parameters.headDelete"), bindingRefusalText(t, refusal));
      setNotice(null);
      restore.current = "param-search";
      void run("parameter.remove", { id: row.id });
    },
    onStartNew: () => {
      setNotice(null);
      setAdding({ name: "", expression: "", kind: null });
      // The new row stands among the user parameters: the view of the model values has none, so it is left.
      setFilter((f) => (f === "model" ? "all" : f));
      restore.current = "param-new-name";
    },
    onNew: (patch) => {
      setNotice(null);
      setAdding((a) => (a ? { ...a, ...patch } : a));
    },
    onCreateNew: () => {
      const { adding: a, addCheck: c, addKind: kind } = latest.current;
      if (!a || !c) return;
      if (!c.ready) return;
      void (async () => {
        const made = await runAnswer("parameter.add", { name: a.name.trim(), value: a.expression, kind: commandKind(kind) });
        if (made.ok) {
          setAdding(null);
          const id = (made.result as { parameter?: { id: string } }).parameter?.id;
          if (id !== undefined) setSelectedKey(`user:${id}`);
          restore.current = "param-add";
        }
      })();
    },
    onCancelNew: () => {
      setAdding(null);
      restore.current = "param-add";
    },
    onFocusNew: setAddFocus,
    onAuto: (on) => {
      // Switching on calculates what waits at once; when that fails the checkbox stays off and the message line says why.
      if (on && latest.current.queue.changes.length > 0) void calculate().then((ok) => ok && setAuto(true));
      else setAuto(on);
    },
    onImport: () => void importFile(),
    onExport: () => void exportFile(),
  };

  // A row that changes its place or a field that appears keeps the keyboard: the focus is put back (the text of a field is selected).
  useEffect(() => {
    const id = restore.current;
    if (id === null) return;
    restore.current = null;
    const target = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!target) return;
    target.focus();
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) target.select();
  });

  // A row that was chosen from the panel (or by the way back) scrolls into sight once it is in the table; the heading row stays above it.
  useEffect(() => {
    if (reveal === null) return;
    const row = latest.current.everyRow.find((r) => r.key === reveal);
    const el = row ? document.querySelector<HTMLElement>(`[data-testid="param-row-${row.id}"]`) : null;
    if (!el) return;
    setReveal(null);
    revealRow(el);
  }, [reveal, shown]);

  // ---- the message line --------------------------------------------------------------------------------------------------------------

  const words = (p: FieldProblem | null | undefined): ProblemText | null => (p ? describeProblem(t, p, decimalComma) : null);
  const focusedKey = focus ? draftKey(focus.row.key, focus.field) : null;
  const focusedProblem = words(focusedKey ? problems[focusedKey] : null) ?? (addFocus && addCheck ? words(addFocus === "name" ? addCheck.name : addCheck.expression) : null);
  const otherProblem =
    words(Object.entries(draftProblems).find(([key]) => key !== focusedKey)?.[1]) ??
    queueProblemText(t, rows, queue, decimalComma, (row) => (row.kind === "user" ? row.name : modelRowLabel(t, row))) ??
    (addCheck ? words(addCheck.name ?? addCheck.expression) : null);
  let info: string | null = null;
  if (focus && focusedKey) {
    const text = drafts[focusedKey] ?? original(focus.row, focus.field);
    info = fieldInfo(t, focus.field, text, focus.field === "expression" ? (checks[focusedKey]?.check?.result ?? null) : null);
  }
  // Why the chosen row cannot be changed is said in the message line, not only in the tooltips.
  const chosenInFile = selectedKey === null ? undefined : rows.all.find((row) => row.key === selectedKey)?.linked;
  const message = stripMessage({
    focusedProblem,
    notice,
    otherProblem,
    info,
    status,
    note: chosenInFile ? linkedText(t, chosenInFile) : sketchOpen ? t("main.parameters.sketchOpen") : auto ? t("main.parameters.note") : t("main.parameters.autoOffNote"),
  });

  const count = queue.changes.length;
  const desktop = getDesktopBridge()?.tables !== undefined;
  const tables = lockedReason("file", "table");
  const importOff = tables ?? (!desktop ? t("main.parameters.importNoDesktop") : count > 0 ? t("main.parameters.importBlocked") : fileBusy ? t("main.parameters.import") : null);
  const exportOff = tables ?? (!desktop ? t("main.parameters.exportNoDesktop") : doc.parameters.length === 0 ? t("main.parameters.exportOff") : fileBusy ? t("main.parameters.export") : null);

  return (
    <>
      {open ? (
        <ParametersWindow title={t("main.parameters.title")} aside={aside} viewport={viewport} fit={fit} onClose={requestClose} onUndo={() => step("edit.undo")} onRedo={() => step("edit.redo")}>
        <ParametersView
          rows={rows}
          shown={shown}
          filter={filter}
          query={query}
          selectedKey={selectedKey}
          drafts={drafts}
          problems={problems}
          adding={adding}
          addCheck={addCheck}
          addKind={addKind}
          message={message}
          copyText={problemCopyText({ head: message.head ?? "", text: message.text, ...(message.details ? { details: message.details } : {}) })}
          decimalComma={decimalComma}
          sketchOpen={sketchOpen}
          lengthUnit={unitLabelOf(doc.settings)}
          auto={auto}
          pending={shownPending}
          previews={queue.previews}
          importOff={importOff}
          exportOff={exportOff}
          actions={actions}
          {...(panel ? { usage: { panel, onGo: goEntry, onRow: chooseRow } } : {})}
          flash={flash}
          tab={tab}
          footer={
            <>
              {/* The note of the queue stands at the left; the button stays where it is, whether the queue is empty or not. */}
              <span className="min-w-0 flex-1 text-[12px] leading-[1.2] text-muted" data-testid="param-pending" aria-live="polite">
                {count > 0 ? pendingText(t, count) : ""}
              </span>
              {/* "Berechnen" is always there (invisible while the calculation is automatic), so its room is kept. */}
              <Tip label={count > 0 ? t("main.parameters.calculateTip") : t("main.parameters.calculateNone")} fixed side="top" align="end" className={cx(auto && "invisible")}>
                <Button
                  variant={count > 0 ? "primary" : "neutral"}
                  size="sm"
                  icon={<IconCalculator />}
                  onClick={() => void calculate()}
                  disabled={count === 0}
                  tabIndex={auto ? -1 : undefined}
                  aria-hidden={auto || undefined}
                  // A fixed minimum width: the button changes between filled and neutral (the weight of its text) and may not change its size or place.
                  className="min-w-28"
                  data-testid="param-calculate"
                >
                  {t("main.parameters.calculate")}
                </Button>
              </Tip>
            </>
          }
        />
        </ParametersWindow>
      ) : null}
      {importing ? (
        <ImportSummary open fileName={importing.name} plan={importing.plan} decimalComma={decimalComma} busy={fileBusy} onApply={() => void applyImport()} onCancel={() => setImporting(null)} />
      ) : null}
      <CloseConfirm
        open={confirmClose}
        count={count}
        onBack={() => setConfirmClose(false)}
        onDiscard={() => {
          setPending({});
          setConfirmClose(false);
          onClose();
        }}
        onCalculate={() => {
          void calculate().then((ok) => {
            setConfirmClose(false);
            if (ok) onClose();
          });
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The window's side: opening, the address bar

/**
 * The window as the main window hosts it: opened by the toolbar entries and the command parameters.open, remembered in the address bar. onShowPlace is the main
 * window's way to show a place of the model; after a jump the dialog closes and `back` keeps the row, so ParametersBack.tsx can lead back (opening the dialog
 * by any way ends that, the row is then chosen only when the way back opened it).
 */
export function ParametersHost({ model, back, onShowPlace, viewport, aside }: {
  model: HalfCubeModelImpl;
  back: ParametersBackStore;
  onShowPlace: (place: ShowPlace) => Promise<ShowResult>;
  viewport: Viewport | null;
  /** Another window of the main window stands at the left of the view ("Neue Komponente"). */
  aside: boolean;
}) {
  const [open, setOpen] = useState<boolean>(() => readUrlState().parameters === "1");
  const [select, setSelect] = useState<string | null>(null);
  const doc = useDocument(model);
  const sketch = useOpenSketch(model.commands.workspace);
  // A function with its own panel (an extrusion) owns the left of the view until it is confirmed or cancelled.
  const { dialog } = useWorkspaceState(model.commands.workspace);
  // Opened by the user, not by a reload of the page: the model is fitted beside the window.
  const [fit, setFit] = useState(false);
  useEffect(() => {
    setHelpDialogOpen("parameters", open);
    return () => setHelpDialogOpen("parameters", false);
  }, [open]);
  useEffect(() => {
    patchUrl({ parameters: open ? "1" : null });
  }, [open]);
  useEffect(() => {
    const onOpen = (event: Event) => {
      const request = (event as CustomEvent<OpenParametersRequest>).detail;
      // A dialog or a function (an extrusion) that holds the preview owns the document until it is confirmed or cancelled.
      if (answerReading(request, model.commands.workspace)) {
        setSelect(request.select ?? null);
        back.set(null);
        setFit(true);
        setOpen(true);
      }
    };
    window.addEventListener(OPEN_PARAMETERS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_PARAMETERS_EVENT, onOpen);
  }, [model, back]);
  const close = useCallback(() => setOpen(false), []);
  const show = useCallback(
    async (place: ShowPlace, from: ParametersJump): Promise<ShowResult> => {
      const result = await onShowPlace(place);
      if (result.ok) {
        back.set(from);
        setOpen(false);
      }
      return result;
    },
    [onShowPlace, back],
  );
  return <ParametersDialog open={open} onClose={close} model={model} doc={doc} sketchOpen={sketch !== null} onShow={show} select={select} viewport={viewport} aside={aside || dialog !== null} fit={fit} />;
}
