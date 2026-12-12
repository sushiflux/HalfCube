// The parameter dialog "Parameter ändern": one flat table of every parameter of the document (columns: favourite star, name, unit, expression, value,
// comment, source), a filter bar (All | Favourites | User | Model), a wide filter field and the actions Add, Copy and Delete on the right. A field
// is plain text until it is hovered, in use or wrong; it is checked on every keystroke (parameters-model.ts runs the real change on a scratch copy of
// the document); the one message line under the table shows the problem of the field in use (or, for a quiet field, its full text and what a formula
// gives), and its room is reserved, so nothing moves when a message comes or goes. Enter, or leaving a field, applies a valid text as one undo step
// through the commands of builtin-parameters.ts; Esc takes the typed text back (a second Esc closes the dialog). A click on a row chooses it for
// "Copy" and "Delete". A new parameter is a row of the table (Enter makes it, Esc discards it). The dialog changes values of the document, never
// settings. ParametersView is the drawn part (props only, tested by static markup); ParametersDialog holds the state.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { commandErrorText } from "../../commands/common.ts";
import { OPEN_PARAMETERS_EVENT, type OpenParametersRequest } from "../../commands/builtin-parameters.ts";
import { answerReading } from "../../commands/dialog-request.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { unitLabelOf } from "../../document/display.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { bindingRefusalText } from "../../model/expression-texts.ts";
import { Button } from "../../ui/Button.tsx";
import { CopyButton } from "../../ui/CopyButton.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { IconAlert, IconCopyPlus, IconStar, IconTrash } from "../../ui/icons.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { SearchField } from "../../ui/SearchField.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { useDocument, useOpenSketch } from "./hooks.ts";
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
  inferKind,
  modelFieldLabel,
  modelRowLabel,
  PARAMETER_FILTERS,
  problemCopyText,
  removeRefusal,
  rowSource,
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
import { patchUrl, readUrlState } from "./url-state.ts";

export type FieldName = "name" | "expression" | "comment";

/** The key of a draft: a row and one of its fields. */
export const draftKey = (rowKey: string, field: FieldName): string => `${rowKey}|${field}`;

/** The state of the row that makes a new parameter (null: none is being made). kind null: the kind follows the typed text. */
export interface NewState {
  name: string;
  expression: string;
  kind: "length" | "angle" | null;
}

export interface ParametersActions {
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
  addKind: "length" | "angle";
  message: StripMessage;
  /** The text of "Kopieren" for an error in the message line. */
  copyText: string;
  decimalComma: boolean;
  sketchOpen: boolean;
  lengthUnit: string;
  actions: ParametersActions;
}

const FILTER_KEY = {
  all: "main.parameters.filterAll",
  favorite: "main.parameters.filterFavorite",
  user: "main.parameters.filterUser",
  model: "main.parameters.filterModel",
} as const satisfies Record<ParameterFilter, string>;

/** The input of a cell: plain text (no frame) until the row is hovered, the field is in use or its text is wrong. */
const INPUT =
  "h-7 w-full min-w-0 rounded-ctl border px-2 text-[13.5px] text-fg text-ellipsis focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-primary";

interface CellProps {
  value: string;
  label: string;
  testId: string;
  invalid: boolean;
  readOnly?: boolean;
  placeholder?: string;
  onChange?: (text: string) => void;
  onCommit?: () => void;
  onRevert?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  numeric?: boolean;
  /** The field has a typed text that differs from the stored one: Esc takes it back. */
  dirty?: boolean;
  /** Framed at rest (the row that makes a new parameter). */
  framed?: boolean;
  /** Our own tooltip with a fixed text (the reason a field is locked); without it the tooltip shows the full text, and only when the cell cuts it. */
  tip?: string;
}

/**
 * One text field of the table. Enter applies, Esc takes the typed text back (and only then keeps the dialog open). A text that is wider than the
 * cell is cut with an ellipsis; its full text is in our own tooltip on hover and in the message line while the field is in use.
 */
function Cell({ value, label, testId, invalid, readOnly, placeholder, onChange, onCommit, onRevert, onFocus, onBlur, numeric, dirty, framed, tip }: CellProps) {
  const [clipped, setClipped] = useState(false);
  const [focused, setFocused] = useState(false);
  const measure = (el: HTMLInputElement) => setClipped(el.scrollWidth > el.clientWidth);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onCommit?.();
    } else if (event.key === "Escape" && dirty) {
      event.preventDefault();
      event.stopPropagation();
      onRevert?.();
    }
  };
  const tipText = tip ?? (clipped && !focused ? value : "");
  return (
    <Tip label={tipText} fixed align="start" className="w-full min-w-0">
      <span className="relative block min-w-0 flex-1">
        <input
          value={value}
          readOnly={readOnly}
          placeholder={placeholder}
          aria-label={label}
          aria-invalid={invalid}
          aria-readonly={readOnly || undefined}
          data-testid={testId}
          autoComplete="off"
          spellCheck={false}
          inputMode={numeric ? "text" : undefined}
          onChange={(event) => onChange?.(event.currentTarget.value)}
          onKeyDown={onKeyDown}
          onPointerEnter={(event) => measure(event.currentTarget)}
          onFocus={(event) => {
            measure(event.currentTarget);
            setFocused(true);
            onFocus?.();
          }}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          className={cx(
            INPUT,
            numeric && "tabular-nums",
            invalid
              ? "border-destructive bg-surface pr-8"
              : readOnly
                ? "border-transparent bg-transparent text-muted"
                : framed
                  ? "border-line-strong bg-surface focus:border-primary"
                  : "border-transparent bg-transparent group-hover/row:border-line focus:border-primary focus:bg-surface",
          )}
        />
        {invalid ? <IconAlert size={16} className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-destructive" /> : null}
      </span>
    </Tip>
  );
}

/** A text of a cell that is cut with an ellipsis when it is too wide; the full text is in our own tooltip then. */
function ClippedText({ text, className, testId }: { text: string; className?: string; testId?: string }) {
  const [clipped, setClipped] = useState(false);
  return (
    <Tip label={clipped ? text : ""} fixed align="start" className="w-full min-w-0">
      <span
        data-testid={testId}
        className={cx("block min-w-0 flex-1 truncate", className)}
        onPointerEnter={(event) => setClipped(event.currentTarget.scrollWidth > event.currentTarget.clientWidth)}
      >
        {text}
      </span>
    </Tip>
  );
}

/** A frameless icon button of the action bar. A button that cannot act now says why in its tooltip (it stays focusable, so the keyboard reads it too). */
function ActionButton({ label, icon, onClick, off, tone, testId }: { label: string; icon: ReactNode; onClick: () => void; off: boolean; tone: string; testId: string }) {
  return (
    <Tip label={label} fixed>
      <button
        type="button"
        aria-label={label}
        aria-disabled={off || undefined}
        data-testid={testId}
        onClick={off ? undefined : onClick}
        className={cx(
          "inline-grid size-9 place-items-center rounded-ctl text-[18px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
          off ? "cursor-default text-muted opacity-40" : cx("cursor-pointer hover:bg-surface-2", tone),
        )}
      >
        {icon}
      </button>
    </Tip>
  );
}

const COLUMNS = (
  <colgroup>
    <col className="w-[36px]" />
    <col className="w-[176px]" />
    <col className="w-[80px]" />
    <col className="w-[200px]" />
    <col className="w-[84px]" />
    <col />
    <col className="w-[112px]" />
  </colgroup>
);

const TH_BASE = "sticky top-0 z-10 h-7 border-b border-line bg-surface text-[12px] font-medium text-muted";
const TH = `${TH_BASE} px-3 text-left`;

export function ParametersView({ rows, shown, filter, query, selectedKey, drafts, problems, adding, addCheck, addKind, message, copyText, sketchOpen, lengthUnit, actions }: ParametersViewProps) {
  const { t } = useI18n();
  const textOf = (row: ParameterRow, field: FieldName): string => {
    const draft = drafts[draftKey(row.key, field)];
    if (draft !== undefined) return draft;
    return field === "name" ? row.name : field === "expression" ? row.expression : row.comment;
  };
  const invalid = (row: ParameterRow, field: FieldName): boolean => problems[draftKey(row.key, field)] !== undefined;
  const dirty = (row: ParameterRow, field: FieldName): boolean => drafts[draftKey(row.key, field)] !== undefined;

  const counts = filterCounts(rows);
  const selected = selectedKey === null ? null : (shown.find((row) => row.key === selectedKey) ?? null);
  const canAct = selected !== null && selected.kind === "user";

  const fields = (row: ParameterRow, field: FieldName, extra: Pick<CellProps, "numeric" | "readOnly" | "tip">) => ({
    value: textOf(row, field),
    invalid: invalid(row, field),
    dirty: dirty(row, field),
    onChange: (text: string) => actions.onDraft(row, field, text),
    onCommit: () => actions.onCommit(row, field),
    onRevert: () => actions.onRevert(row, field),
    onFocus: () => actions.onFocus(row, field),
    onBlur: () => actions.onBlur(row, field),
    ...extra,
  });

  const rowClass = (row: ParameterRow): string =>
    cx("group/row h-9 cursor-default border-b border-line", row.key === selectedKey && "bg-primary-soft");
  // The chosen row carries the thin accent line on its left edge, flush with the table.
  const firstCell = (row: ParameterRow): string => cx("p-0 text-center", row.key === selectedKey && "shadow-[inset_3px_0_0_var(--c-primary)]");

  const userRow = (row: ParameterRow) => (
    <tr key={row.key} data-testid={`param-row-${row.id}`} data-selected={row.key === selectedKey || undefined} className={rowClass(row)} onClick={() => actions.onSelect(row)}>
      <td className={firstCell(row)}>
        <Tip label={t("main.parameters.favorite")} fixed>
          <button
            type="button"
            aria-pressed={row.favorite}
            aria-label={t("main.parameters.favoriteOf", { name: row.name })}
            data-testid={`param-favorite-${row.id}`}
            onClick={() => actions.onFavorite(row, !row.favorite)}
            className={cx(
              "inline-grid size-8 cursor-pointer place-items-center rounded-ctl text-[17px] focus-visible:opacity-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
              row.favorite ? "text-primary" : cx("text-muted group-hover/row:opacity-100", row.key === selectedKey ? "opacity-100" : "opacity-0"),
            )}
          >
            <IconStar fill={row.favorite ? "currentColor" : "none"} />
          </button>
        </Tip>
      </td>
      <td className="px-1">
        <Cell {...fields(row, "name", {})} label={t("main.parameters.nameOf", { name: row.name })} testId={`param-name-${row.id}`} />
      </td>
      <td className="px-3 text-muted">{row.unit}</td>
      <td className="px-1">
        <Cell {...fields(row, "expression", { numeric: true })} label={t("main.parameters.expressionOf", { name: row.name })} testId={`param-expression-${row.id}`} />
      </td>
      <td className="px-3 text-right tabular-nums" data-testid={`param-value-${row.id}`}>
        {row.value}
      </td>
      <td className="px-1">
        <Cell {...fields(row, "comment", {})} label={t("main.parameters.commentOf", { name: row.name })} testId={`param-comment-${row.id}`} />
      </td>
      <td className="px-3 text-muted">{rowSource(t, row)}</td>
    </tr>
  );

  const modelRow = (row: ParameterRow) => (
    <tr key={row.key} data-testid={`param-row-${row.id}`} data-selected={row.key === selectedKey || undefined} className={rowClass(row)} onClick={() => actions.onSelect(row)}>
      <td className={firstCell(row)} />
      <td className="px-3 text-muted">
        <ClippedText text={modelFieldLabel(t, row)} />
      </td>
      <td className="px-3 text-muted">{row.unit}</td>
      <td className="px-1">
        <Cell
          {...fields(row, "expression", { numeric: true, readOnly: row.locked, ...(row.locked ? { tip: t("main.parameters.lockedTip") } : {}) })}
          label={t("main.parameters.expressionOf", { name: modelRowLabel(t, row) })}
          testId={`param-expression-${row.key}`}
        />
      </td>
      <td className="px-3 text-right tabular-nums" data-testid={`param-value-${row.key}`}>
        {row.value}
      </td>
      <td className="px-3 text-muted">–</td>
      <td className="px-3 text-muted">
        <ClippedText text={rowSource(t, row)} />
      </td>
    </tr>
  );

  const addRow = adding ? (
    <tr key="new" data-testid="param-new" className="h-9 border-b border-line">
      <td />
      <td className="px-1">
        <Cell
          value={adding.name}
          label={t("main.parameters.newName")}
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
      </td>
      <td className="px-1">
        <Segmented<"length" | "angle">
          size="sm"
          label={t("main.parameters.newUnit")}
          value={addKind}
          onChange={(kind) => actions.onNew({ kind })}
          options={[
            { value: "length", label: lengthUnit, testId: "param-new-length", hint: t("main.parameters.unitLength") },
            { value: "angle", label: "°", testId: "param-new-angle", hint: t("main.parameters.unitAngle") },
          ]}
        />
      </td>
      <td className="px-1">
        <Cell
          value={adding.expression}
          label={t("main.parameters.newExpression")}
          testId="param-new-expression"
          invalid={Boolean(addCheck?.expression)}
          dirty
          framed
          numeric
          onChange={(text) => actions.onNew({ expression: text })}
          onCommit={actions.onCreateNew}
          onRevert={actions.onCancelNew}
          onFocus={() => actions.onFocusNew("expression")}
          onBlur={() => actions.onFocusNew(null)}
        />
      </td>
      <td className="px-3 text-right text-muted">–</td>
      <td className="px-1" colSpan={2}>
        <div className="flex items-center gap-1">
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
          <Tip label={t("main.parameters.cancelNew")} fixed>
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
      <td colSpan={7} className="px-3 py-4 text-muted">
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
    <div data-testid="parameters-dialog">
      <div className="flex items-center gap-3 pb-2.5">
        <Segmented<ParameterFilter>
          label={t("main.parameters.filterLabel")}
          value={filter}
          onChange={actions.onFilter}
          options={PARAMETER_FILTERS.map((f) => ({
            value: f,
            testId: `param-filter-${f}`,
            label: (
              <>
                {t(FILTER_KEY[f])}
                <span className="text-[12px] font-normal tabular-nums">{counts[f]}</span>
              </>
            ),
          }))}
        />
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
            label={canAct ? t("main.parameters.deleteOf", { name: selected.name }) : t("main.parameters.deleteOff")}
            icon={<IconTrash />}
            onClick={actions.onDelete}
            off={!canAct}
            tone="text-destructive"
            testId="param-delete"
          />
        </div>
      </div>
      {/* The table has a fixed height, so a filter or a search never changes the size of the dialog; the heading row stays while the rows scroll. */}
      <ScrollArea className="h-[clamp(168px,calc(66vh-210px),392px)] border-t border-line">
        <table className="w-full table-fixed border-collapse text-[13.5px]" aria-label={t("main.parameters.tableLabel")}>
          {COLUMNS}
          <thead>
            <tr>
              <th scope="col" className={`${TH_BASE} px-0 text-center`} data-testid="param-col-favorite">
                <IconStar size={13} fill="currentColor" className="align-[-2px]" />
                <span className="sr-only">{t("main.parameters.colFavorite")}</span>
              </th>
              <th scope="col" className={TH} data-testid="param-col-name">{t("main.parameters.colName")}</th>
              <th scope="col" className={TH} data-testid="param-col-unit">{t("main.parameters.colUnit")}</th>
              <th scope="col" className={TH} data-testid="param-col-expression">{t("main.parameters.colExpression")}</th>
              <th scope="col" className={`${TH_BASE} px-3 text-right`} data-testid="param-col-value">{t("main.parameters.colValue")}</th>
              <th scope="col" className={TH} data-testid="param-col-comment">{t("main.parameters.colComment")}</th>
              <th scope="col" className={TH} data-testid="param-col-source">{t("main.parameters.colSource")}</th>
            </tr>
          </thead>
          <tbody>{body}</tbody>
        </table>
      </ScrollArea>
      {/* The message line. Its room is reserved (three lines, scrolling inside for a longer text), so nothing moves when a message appears. */}
      <MessageLine message={message} icon={noteIcon} copyText={copyText} sketchOpen={sketchOpen} />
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
        "mt-2 flex h-[84px] items-start gap-2.5 rounded-ctl border px-3 py-2 text-[13px] leading-[1.45]",
        error ? "border-destructive bg-destructive/10" : "border-line bg-surface-2",
      )}
      data-testid="param-message"
      role={error ? "alert" : "status"}
      aria-live="polite"
      data-kind={sketchOpen && message.kind === "note" ? "sketch-open" : message.kind}
    >
      <span className={cx("mt-[3px] inline-flex flex-none text-base", error ? "text-destructive" : "text-muted")}>{icon}</span>
      <ScrollArea className="h-full min-w-0 flex-1" viewportClassName="select-text">
        {message.head ? <div className="font-semibold">{message.head}</div> : null}
        <div className={cx(message.kind === "note" && "text-muted")} data-testid="param-message-text">{message.text}</div>
      </ScrollArea>
      {error ? <CopyButton getText={() => copyText} size="sm" label={t("common.copy")} /> : null}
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
}

interface Focus {
  row: ParameterRow;
  field: FieldName;
}

export function ParametersDialog({ open, onClose, model, doc, sketchOpen }: ParametersDialogProps) {
  const { t, language } = useI18n();
  const decimalComma = language === "de";
  const rows = useMemo(() => buildRows(doc, { decimalComma, sketchOpen }), [doc, decimalComma, sketchOpen]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [focus, setFocus] = useState<Focus | null>(null);
  const [notice, setNotice] = useState<ProblemText | null>(null);
  const [adding, setAdding] = useState<NewState | null>(null);
  const [addFocus, setAddFocus] = useState<"name" | "expression" | null>(null);
  const [filter, setFilter] = useState<ParameterFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // The element that gets the keyboard back after a change of the table (set by an action, used once after the next render).
  const restore = useRef<string | null>(null);

  // Closed: nothing typed stays for the next time.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setDrafts({});
      setFocus(null);
      setNotice(null);
      setAdding(null);
      setFilter("all");
      setQuery("");
      setSelectedKey(null);
    }
  }

  const everyRow = rows.all;
  const shown = useMemo(() => visibleRows(rows, filter, query, t), [rows, filter, query, t]);
  const selectedRow = useMemo(() => (selectedKey === null ? null : (shown.find((r) => r.key === selectedKey) ?? null)), [shown, selectedKey]);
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

  const problems = useMemo(() => {
    const out: Record<string, FieldProblem> = {};
    for (const [key, { problem }] of Object.entries(checks)) if (problem) out[key] = problem;
    return out;
  }, [checks]);

  const addKind = adding ? (adding.kind ?? inferKind(adding.expression)) : "length";
  const addCheck = useMemo(() => (adding ? checkNew(doc, adding.name, adding.expression, adding.kind ?? inferKind(adding.expression)) : null), [adding, doc]);

  // ---- the commands -----------------------------------------------------------------------------------------------------------------

  const latest = useRef({ drafts, checks, everyRow, adding, addCheck, addKind, selectedRow });
  useEffect(() => {
    latest.current = { drafts, checks, everyRow, adding, addCheck, addKind, selectedRow };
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

  const drop = useCallback((key: string) => {
    setDrafts((d) => {
      if (!(key in d)) return d;
      const { [key]: _gone, ...rest } = d;
      return rest;
    });
  }, []);

  const commit = useCallback(
    async (row: ParameterRow, field: FieldName) => {
      const key = draftKey(row.key, field);
      const state = latest.current;
      const text = state.drafts[key];
      if (text === undefined) return;
      const same = field === "name" ? text.trim() === row.name : text === original(row, field);
      if (same) return drop(key);
      if (state.checks[key]?.problem) return;
      setNotice(null);
      const ok =
        field === "name"
          ? await run("parameter.rename", { id: row.id, name: text.trim() })
          : field === "comment"
            ? await run("parameter.comment", { id: row.id, comment: text })
            : row.kind === "user"
              ? await run("parameter.set", { id: row.id, value: text })
              : await run("parameter.setModelValue", { slot: row.id, value: text });
      if (ok) drop(key);
    },
    [drop, run],
  );

  const actions: ParametersActions = {
    onDraft: (row, field, text) => {
      setNotice(null);
      setDrafts((d) => ({ ...d, [draftKey(row.key, field)]: text }));
    },
    onCommit: (row, field) => void commit(row, field),
    onRevert: (row, field) => drop(draftKey(row.key, field)),
    onFocus: (row, field) => {
      setFocus({ row, field });
      setSelectedKey(row.key);
    },
    // Leaving a field with a valid text applies it; an invalid text stays, marked, with its message.
    onBlur: (row, field) => {
      setFocus((f) => (f && f.row.key === row.key && f.field === field ? null : f));
      void commit(row, field);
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
        const made = await runAnswer("parameter.add", { name: freeCopyName(doc, row.name), value: row.expression, kind: row.quantity === "angle" ? "angle" : "length" });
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
        const made = await runAnswer("parameter.add", { name: a.name.trim(), value: a.expression, kind });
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
  };

  // A row that changes its place or a field that appears keeps the keyboard: the focus is put back (the text of a field is selected).
  useEffect(() => {
    const id = restore.current;
    if (id === null) return;
    restore.current = null;
    const target = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!target) return;
    target.focus();
    if (target instanceof HTMLInputElement) target.select();
  });

  // ---- the message line --------------------------------------------------------------------------------------------------------------

  const words = (p: FieldProblem | null | undefined): ProblemText | null => (p ? describeProblem(t, p, decimalComma) : null);
  const focusedKey = focus ? draftKey(focus.row.key, focus.field) : null;
  const focusedProblem = words(focusedKey ? problems[focusedKey] : null) ?? (addFocus && addCheck ? words(addFocus === "name" ? addCheck.name : addCheck.expression) : null);
  const otherProblem =
    words(Object.entries(problems).find(([key]) => key !== focusedKey)?.[1]) ?? (addCheck ? words(addCheck.name ?? addCheck.expression) : null);
  let info: string | null = null;
  if (focus && focusedKey) {
    const text = drafts[focusedKey] ?? original(focus.row, focus.field);
    info = fieldInfo(t, focus.field, text, focus.field === "expression" ? (checks[focusedKey]?.check?.result ?? null) : null);
  }
  const message = stripMessage({ focusedProblem, notice, otherProblem, info, note: sketchOpen ? t("main.parameters.sketchOpen") : t("main.parameters.note") });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("main.parameters.title")}
      showClose
      size="xl"
      footer={
        <Button variant="primary" onClick={onClose} data-testid="param-close">
          {t("main.parameters.close")}
        </Button>
      }
    >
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
        actions={actions}
      />
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The window's side: opening, the address bar

/** The dialog as the main window hosts it: opened by the toolbar entries and the command parameters.open, remembered in the address bar. */
export function ParametersHost({ model }: { model: HalfCubeModelImpl }) {
  const [open, setOpen] = useState<boolean>(() => readUrlState().parameters === "1");
  const doc = useDocument(model);
  const sketch = useOpenSketch(model.commands.workspace);
  useEffect(() => {
    patchUrl({ parameters: open ? "1" : null });
  }, [open]);
  useEffect(() => {
    const onOpen = (event: Event) => {
      const request = (event as CustomEvent<OpenParametersRequest>).detail;
      // A dialog or a function (an extrusion) that holds the preview owns the document until it is confirmed or cancelled.
      if (answerReading(request, model.commands.workspace)) setOpen(true);
    };
    window.addEventListener(OPEN_PARAMETERS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_PARAMETERS_EVENT, onOpen);
  }, [model]);
  const close = useCallback(() => setOpen(false), []);
  return <ParametersDialog open={open} onClose={close} model={model} doc={doc} sketchOpen={sketch !== null} />;
}
