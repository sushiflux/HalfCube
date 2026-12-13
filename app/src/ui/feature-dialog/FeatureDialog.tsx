// The frame of every function dialog: a floating window in the 3D view with the notched close button, a head (symbol and title), one row per
// field, a message under the fields with two lines of room from the start, and Cancel / OK. A step kind hands it its fields as data
// (types.ts); the frame draws them, keeps the keyboard, confirms on Enter and never moves a row when a message, a hint or a problem
// comes or goes.
//
// What the frame does not own: the preview of the values through the engine and the one undo step at OK. Those belong to the command of
// the kind (it previews through model.sync and commits once), and the frame only calls what the command gives it: `onConfirm` and
// `onCancel`. Esc is wired with `useEscapeToCancel` (keys.ts) by the kind's UI module, because it holds for the whole command (also while
// the dialog is not yet open), not for the window alone.
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useT } from "../../i18n/runtime.ts";
import { Button } from "../Button.tsx";
import { cx } from "../cx.ts";
import { ErrorNotice, ErrorNoticeReserve, type ErrorNoticeReserveText } from "../ErrorNotice.tsx";
import { Glyph, type GlyphName } from "../Glyph.tsx";
import { NotchFrame, NOTCH_BUTTON } from "../NotchFrame.tsx";
import { ScrollArea } from "../ScrollArea.tsx";
import { BrowseField, CheckField, ChoiceField, ColumnsRow, FieldRow, HeadingRow, NumberField, OperationField, PairField, PickField, SelectField, SetsField, TargetsField, TextField, ValueRow } from "./fields.tsx";
import { failureBlocks, type FeatureFailure } from "./failure.ts";
import { LimitField } from "./LimitField.tsx";
import { placeHint, type HintPlace } from "./hint-place.ts";
import { confirmsOnKey, useTakeKeyboard } from "./keys.ts";
import type { DialogMessage, FieldApi, FieldSpec } from "./types.ts";
import { useLabelColumn } from "./label-column.ts";
import { lostMessageOf } from "./pick.ts";
import { checkFields, isCollapsed, messageHost } from "./validate.ts";

export interface FeatureDialogProps {
  /** The prefix of the test ids: `<id>-dialog`, `<id>-close`, `<id>-cancel`, `<id>-ok`, `<id>-hint`. */
  id: string;
  title: string;
  glyph: GlyphName;
  /** The name of the window for screen readers. */
  ariaLabel: string;
  /** The label of the close button of the notch. */
  closeLabel: string;
  fields: readonly FieldSpec[];
  /** The message under the fields: its hint while all is well, the problem otherwise. */
  message: DialogMessage;
  /** How many lines of room the message keeps from the start (the texts of messageReserve are to fit in them); default two. */
  messageLines?: 1 | 2;
  /**
   * Where the message stands: under the field it belongs to (default), or in the footer left of the buttons, which have the room anyway. The footer
   * keeps no gap between the fields and what follows them, and is as tall as the longest text of messageReserve at its narrower width.
   */
  messagePlace?: "fields" | "footer";
  /** The id of the field the message sits under; absent: under the last field. */
  messageAfter?: string;
  /**
   * Every message the dialog can show, in the active language: the room under the fields is as tall as the longest of them at the dialog's
   * width (the texts take room as invisible copies, never as page text), so no message of any length moves a row. Absent: two lines.
   */
  messageReserve?: readonly string[];
  /** Changes when the input of the command changes (another area or face was chosen): the primary field takes the keyboard again. */
  focusKey: string;
  /** OK works: the input is chosen and the values are valid. */
  canConfirm: boolean;
  /** OK was pressed and the answer has not come yet: the button shows its spinner. */
  confirming: boolean;
  onConfirm: () => unknown;
  onCancel: () => void;
  /** A preview is being computed (`data-pending`). */
  pending?: boolean;
  /** A new step or an existing one being edited (`data-mode`). */
  mode?: "create" | "edit";
  /** Words of the kind where they differ from the frame's ("OK" and "Abbrechen"). */
  cancelLabel?: string;
  confirmLabel?: string;
  /** Something under the rows of the fields, inside the same scrolling area (a list with a preview of the chosen entry); it brings its own keyboard and test ids. */
  below?: ReactNode;
}

/** The control of a field with a name on its left. */
function Control({ field, input, api, hint }: { field: Exclude<FieldSpec, { type: "heading" | "columns" | "sets" }>; input: RefObject<HTMLInputElement | null>; api: FieldApi; hint: string }) {
  switch (field.type) {
    case "pair":
      return <PairField spec={field} api={api} describedBy={hint} {...(field.first.primary || (field.second.type !== "node" && field.second.primary) ? { inputRef: input } : {})} />;
    case "pick":
      return <PickField spec={field} api={api} describedBy={hint} />;
    case "choice":
      return <ChoiceField spec={field} api={api} />;
    case "select":
      return <SelectField spec={field} />;
    case "browse":
      return <BrowseField spec={field} describedBy={hint} />;
    case "value":
      return <ValueRow spec={field} />;
    case "limit":
      return <LimitField spec={field} />;
    case "check":
      return <CheckField spec={field} />;
    case "operation":
      return <OperationField spec={field} />;
    case "targets":
      return <TargetsField spec={field} />;
    case "text":
      return <TextField spec={field} {...(field.primary ? { inputRef: input } : {})} />;
    case "length":
    case "angle":
    case "number":
      return <NumberField spec={field} describedBy={hint} {...(field.primary ? { inputRef: input } : {})} />;
  }
}

function Row({ field, input, api, hint }: { field: FieldSpec; input: RefObject<HTMLInputElement | null>; api: FieldApi; hint: string }) {
  const t = useT();
  // A collapsed row (hidden on purpose, for a switch of the function's mode) is not there at all and keeps no room.
  if (isCollapsed(field)) return null;
  // A section heading, the captions of the columns and a list of sets are rows of their own kind: no name on the left, no control. The rows inside
  // a set are drawn by this same function, so each keeps the room and the rules of any other row.
  const row =
    field.type === "heading" ? (
      <HeadingRow spec={field} />
    ) : field.type === "columns" ? (
      <ColumnsRow spec={field} />
    ) : field.type === "sets" ? (
      <SetsField spec={field} renderRow={(inner) => <Row field={inner} input={input} api={api} hint={hint} />} />
    ) : (
      // The bar of four operations is wider than the column beside a name (it measured 301 px against 258 px), so its name stands over it; the
      // bodies a result joins to or acts on stand under their question for the same reason: "Körper, mit dem verbunden wird" needs four lines in the column.
      <FieldRow
        label={field.type === "operation" ? (field.label ?? t("featureDialog.operation.label")) : field.label}
        stacked={(field.type === "operation" && (field.stacked ?? field.available.length > 3)) || field.type === "targets"}
        // A bar of words (a choice) stands beside its name while it fits and under it when it does not (see FieldRow).
        wrap={field.type === "choice" && field.vertical !== true}
        tall={(field.type === "choice" && field.vertical === true) || field.type === "limit"}
      >
        <Control field={field} input={input} api={api} hint={hint} />
      </FieldRow>
    );
  // A row that comes and goes keeps its room: invisible and out of the reading order, never removed.
  if (field.hidden === undefined) return row;
  return (
    <div className={cx(field.hidden && "invisible")} aria-hidden={field.hidden ? true : undefined}>
      {row}
    </div>
  );
}

/** The names of the rows, one string: it changes when a name does (another mode, another language), which is when the column of the names is measured again. */
function labelsKey(fields: readonly FieldSpec[]): string {
  const names = (list: readonly FieldSpec[]): string[] =>
    list.flatMap((f) => (f.type === "sets" ? f.sets.flatMap((set) => names(set.fields)) : f.type === "heading" ? [] : [f.label ?? ""]));
  return names(fields).join("\u0000");
}

export function FeatureDialog({
  id,
  title,
  glyph,
  ariaLabel,
  closeLabel,
  fields,
  message,
  messageAfter,
  messageReserve,
  messageLines = 2,
  messagePlace = "fields",
  focusKey,
  canConfirm,
  confirming,
  onConfirm,
  onCancel,
  pending,
  mode,
  cancelLabel,
  confirmLabel,
  below,
}: FeatureDialogProps) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  useTakeKeyboard(input, focusKey);
  const api = useMemo<FieldApi>(
    () => ({
      focusPrimary: () => input.current?.focus(),
    }),
    [],
  );
  checkFields(id, fields, messageAfter);
  // The column of the row names is as wide as the widest name needs (label-column.ts); it is measured again when a name changes.
  const body = useRef<HTMLDivElement>(null);
  useLabelColumn(body, labelsKey(fields));
  const messageAt = messageHost(fields, messageAfter);
  const hint = `${id}-hint`;
  // A lost reference is said first (pick.ts): the line is the one place a message has its room, so it moves nothing.
  const lost = lostMessageOf(fields);
  const said = lost ?? message;
  // The same text twice takes the room once.
  const reserved = useMemo(() => [...new Set(messageReserve ?? [])], [messageReserve]);
  const inFooter = messagePlace === "footer";
  // The message and, invisible and in the same grid cell, every candidate, so the cell is as tall as the longest.
  const messageText = (lines: 1 | 2) => (
    <>
      <p
        id={hint}
        data-testid={hint}
        data-invalid={said.problem || undefined}
        data-source={lost ? "lost" : undefined}
        aria-live="polite"
        className={cx("col-start-1 row-start-1 text-[12px] leading-[1.35]", inFooter ? "min-h-[17px]" : lines === 1 ? "min-h-[17px]" : "min-h-[34px]", said.problem ? "text-error" : "text-muted")}
      >
        {said.text}
      </p>
      {reserved.map((text) => (
        <span key={text} aria-hidden="true" data-reserve={text} className="invisible col-start-1 row-start-1 text-[12px] leading-[1.35] after:content-[attr(data-reserve)]" />
      ))}
    </>
  );
  return (
    <NotchFrame
      role="dialog"
      aria-label={ariaLabel}
      data-testid={`${id}-dialog`}
      data-pending={pending || undefined}
      data-mode={mode}
      // The window never grows past the room the panel gives it: the content wrapper is a column, the fields scroll, head and buttons stay.
      className="flex max-h-full min-h-0 w-full flex-col"
      contentClassName="flex min-h-0 flex-1 flex-col"
      action={
        <button
          type="button"
          aria-label={closeLabel}
          onClick={onCancel}
          data-testid={`${id}-close`}
          style={{ width: NOTCH_BUTTON, height: NOTCH_BUTTON }}
          className="inline-grid cursor-pointer place-items-center rounded-ctl bg-destructive text-[16px] text-on-destructive hover:brightness-95 dark:hover:brightness-110"
        >
          <Glyph name="close" />
        </button>
      }
      onKeyDown={(event) => {
        const button = (event.target as HTMLElement).closest("button");
        if (!confirmsOnKey({ key: event.key, composing: event.nativeEvent.isComposing, button: button ? { role: button.getAttribute("role") } : null })) return;
        event.preventDefault();
        void onConfirm();
      }}
    >
      <div ref={body} className="flex min-h-0 flex-1 flex-col px-3.5 pt-[11px] pb-3.5">
        <h2 className="mb-3 flex shrink-0 min-h-[22px] items-center gap-2 text-[14px] font-semibold">
          <span className="text-[18px]">
            <Glyph name={glyph} />
          </span>
          {title}
        </h2>

        {/* The overlay scroll area spans the window's width (negative margin, equal padding), so its thumb sits at the window's edge, not on the fields. */}
        {/* 3 px of room above the first row (taken back by the negative margin): the ring of an active pick field is an outline outside the field and would be cut by the scroll area. */}
        {/* The area is a flex column and its viewport takes the height the window leaves (a percentage height does not resolve here, the window's own height is not fixed), so a window that is too short scrolls instead of clipping. */}
        <ScrollArea className="-mx-3.5 -mt-[3px] flex min-h-0 flex-col" viewportClassName="min-h-0 flex-1 px-3.5 pt-[3px]">
        {fields.map((field) => (
          <Fragment key={field.id}>
            <Row field={field} input={input} api={api} hint={hint} />
            {field.id === messageAt && !inFooter ? (
              <div className={cx("-mt-1 grid", messageLines === 1 ? "mb-0" : "mb-2.5")}>{messageText(messageLines)}</div>
            ) : null}
          </Fragment>
        ))}
        {below}
        </ScrollArea>

        <div className={cx("mt-3 flex shrink-0 gap-2", inFooter ? "items-center justify-between" : "justify-end")}>
          {inFooter ? <div className="grid min-w-0 flex-1 pr-1">{messageText(2)}</div> : null}
          <Button onClick={onCancel} data-testid={`${id}-cancel`}>
            {cancelLabel ?? t("featureDialog.cancel")}
          </Button>
          <Button variant="primary" disabled={!canConfirm} loading={confirming} onClick={() => void onConfirm()} data-testid={`${id}-ok`}>
            {confirmLabel ?? t("featureDialog.confirm")}
          </Button>
        </div>
      </div>
    </NotchFrame>
  );
}

export interface FeatureDialogPanelProps {
  /** The prefix of the test ids: `<id>-panel`, `<id>-failure`. */
  id: string;
  /** The dialog (a FeatureDialog). */
  children: ReactNode;
  /** A failure of the command (failure.ts): shown as a short headline with the code, and the reason as the first block behind the arrow. */
  failure?: FeatureFailure | null;
  /**
   * A step that built with a remark (state "warning"): the same card as a failure, with the warning colour and the warning triangle, and the same
   * details and copy. A failure wins where both are given. `testId` replaces `<id>-warning` as the test id of the card.
   */
  warning?: (FeatureFailure & { testId?: string }) | null;
  /** A short note laid under the dialog where there is no failure (a calm sentence: the chosen area is gone). */
  note?: { testId: string; text: string } | null;
  /** Absent: the reserve of the short headlines below. A kind names its own candidates with failureReserveOf (failure.ts); the failure shown is always counted too. */
  failureReserve?: readonly ErrorNoticeReserveText[];
}

/** The room of a folded notice: a short headline with the longest code a kind can make (HC-PATTERN-PATTERN_DIRECTIONS_PARALLEL), and a longer tool name. */
const SAMPLE_RESERVE: readonly ErrorNoticeReserveText[] = [
  { headline: "Vorschau nicht möglich", code: "HC-PATTERN-PATTERN_DIRECTIONS_PARALLEL" },
  { headline: "Gewindeverbindung nicht übernommen", code: "HC-PATTERN-PATTERN_DIRECTIONS_PARALLEL" },
];

/** The gap between the window and the notice under it, and the least room the unfolded details need below the folded notice, in CSS px. */
const NOTICE_GAP = 8;
const LEAST_DETAILS_ROOM = 88;

/**
 * Where a function dialog stands over the 3D view: top left under the context badge, 372 px wide. It never grows past the room of the view: the
 * folded notice of a failure keeps its room under the window from the start (invisible, so a failure that appears or goes away moves nothing), and
 * the window shrinks (its fields scroll) to leave it. The notice or a short note lies over that room; when the unfolded details would run past the
 * bottom of the view, the notice grows upwards instead (over the lower part of the window) and its details scroll inside it.
 */
export function FeatureDialogPanel({ id, children, failure = null, warning = null, note = null, failureReserve }: FeatureDialogPanelProps) {
  // One card at a time: the failure, else the remark of a step that built.
  const shown = failure ?? warning;
  const blocks = useMemo(() => (shown ? failureBlocks(shown) : undefined), [shown]);
  const box = useRef<HTMLDivElement>(null);
  // The room between the bottom of the panel and the bottom of the view (14 px margin kept).
  const [room, setRoom] = useState(999);
  useLayoutEffect(() => {
    const el = box.current;
    const view = el?.offsetParent;
    if (!el || !(view instanceof HTMLElement)) return;
    const measure = () => setRoom(Math.max(0, view.clientHeight - el.offsetTop - el.offsetHeight - 14));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(view);
    return () => observer.disconnect();
  }, []);
  const candidates = [...(failureReserve ?? SAMPLE_RESERVE), ...(shown ? [{ headline: shown.headline, code: shown.code }] : [])];
  const pinned = room < LEAST_DETAILS_ROOM;
  const place = pinned ? "inset-x-0" : "inset-x-0 top-0";
  const placeStyle = pinned ? { bottom: -room } : undefined;
  return (
    <div
      ref={box}
      data-overlay=""
      className="pointer-events-none absolute top-[calc(var(--view-top,0px)+var(--badge-clear,2.5rem)+var(--back-clear,0px))] left-3.5 z-[3] flex max-h-[calc(100%-var(--view-top,0px)-var(--badge-clear,2.5rem)-var(--back-clear,0px)-14px)] w-[372px] flex-col [&>*]:pointer-events-auto"
      data-testid={`${id}-panel`}
    >
      {children}
      <div className="relative shrink-0" style={{ marginTop: NOTICE_GAP }}>
        <ErrorNoticeReserve candidates={candidates} />
        {shown ? (
          <div className={cx("absolute", place)} style={placeStyle} data-testid={failure ? `${id}-failure` : (warning?.testId ?? `${id}-warning`)} data-code={shown.code}>
            <ErrorNotice
              headline={shown.headline}
              code={shown.code}
              details={blocks}
              tone={failure ? "error" : "warning"}
              detailsMaxHeight={pinned ? "min(32vh, 220px)" : `${Math.min(220, Math.max(72, room - 16))}px`}
            />
          </div>
        ) : note ? (
          <p role="status" data-testid={note.testId} className={cx("absolute rounded-card border border-line-strong bg-surface px-3.5 py-2.5 text-[12.5px] leading-[1.4] shadow-card", place)} style={placeStyle}>
            {note.text}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The hint bar over the view while a command asks for its input (like the hint when a sketch plane is chosen). While a dialog is open it stands
 * in the free band right of it (hint-place.ts), so it never reaches into the window or under its notched corner; without a dialog it stays
 * centred in the view.
 */
export function PickHint({ testId, glyph, text, keyLabel }: { testId: string; glyph: GlyphName; text: string; keyLabel: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<HintPlace | null>(null);
  useLayoutEffect(() => {
    const el = wrap.current;
    const view = el?.offsetParent;
    if (!el || !(view instanceof HTMLElement)) return;
    const measure = () => {
      const box = view.getBoundingClientRect();
      const dialog = view.querySelector('[data-testid$="-panel"][data-overlay]');
      const controls = view.querySelector('[data-testid^="view-controls-"]')?.getBoundingClientRect();
      const next = placeHint({
        viewWidth: box.width,
        dialogRight: dialog ? dialog.getBoundingClientRect().right - box.left : null,
        controls: controls ? { left: controls.left - box.left, bottom: controls.bottom - box.top } : null,
      });
      setPlace((previous) => (previous?.left === next?.left && previous?.right === next?.right && previous?.top === next?.top ? previous : next));
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(view);
    // The dialog and the controls come and go beside the card (they are its siblings in the view).
    const mutation = new MutationObserver(measure);
    mutation.observe(view, { childList: true });
    return () => {
      resize.disconnect();
      mutation.disconnect();
    };
  }, []);
  return (
    <div
      ref={wrap}
      data-hint-place={place ? (place.top === undefined ? "beside" : "below") : "centred"}
      className={cx(
        "pointer-events-none absolute z-[3]",
        place ? "flex justify-center" : "left-1/2 -translate-x-1/2",
        place?.top === undefined && "top-[calc(var(--view-top,0px)+var(--badge-clear,2.5rem))]",
      )}
      style={place ? { left: place.left, right: place.right, ...(place.top !== undefined ? { top: place.top } : {}) } : undefined}
    >
      <div
        role="status"
        data-overlay=""
        data-testid={testId}
        className="pointer-events-auto flex max-w-full items-center gap-2 rounded-ctl border border-line-strong bg-surface px-3 py-1.5 text-[12.5px] font-medium shadow-card"
      >
        <span className="text-[16px] text-primary">
          <Glyph name={glyph} />
        </span>
        {text}
        <span aria-hidden="true" className="h-4 w-px bg-line" />
        <kbd className="mono rounded-sm border border-line-strong px-1.5 text-[11px] text-muted">{keyLabel}</kbd>
      </div>
    </div>
  );
}
