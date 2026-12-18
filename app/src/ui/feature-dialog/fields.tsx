// The building blocks of a function dialog's rows. Each takes the data of one field (types.ts) and draws it in the one look every function
// dialog has: nothing here knows a step kind. Every row has its room from the start, so what changes inside a row never moves another.
import { Fragment, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { useT } from "../../i18n/runtime.ts";
import { Checkbox } from "../Checkbox.tsx";
import { cx } from "../cx.ts";
import { FloatingMenu, MenuItem } from "../FloatingMenu.tsx";
import { Glyph, type GlyphName } from "../Glyph.tsx";
import { BarRoom, Segmented } from "../Segmented.tsx";
import { Tip } from "../Tip.tsx";
import { ValueField, type ValueFieldProps } from "../ValueField.tsx";
import { operationOptions } from "./operation.ts";
import { isPairNode } from "./validate.ts";
import { fieldNames } from "./number.ts";
import { PICK_GLYPH, pickText } from "./pick.ts";
import { toggledTargets } from "./targets.ts";
import type {
  NewComponentSpec,
  BrowseFieldSpec,
  BrowseStep,
  CheckFieldSpec,
  ChoiceFieldSpec,
  ColumnsSpec,
  FeatureOperation,
  FieldApi,
  HeadingSpec,
  NumberFieldSpec,
  OperationFieldSpec,
  PairCell,
  PairFieldSpec,
  PickFieldSpec,
  SelectFieldSpec,
  SetRowSpec,
  SetsFieldSpec,
  TargetsFieldSpec,
  TextFieldSpec,
  ValueRowSpec,
} from "./types.ts";

/** The least width of the column of the row names, in px: the names of the rows and the captions over the columns of a table share it. */
export const LABEL_WIDTH = 78;

/**
 * The column of the row names is 78 px, and wider only in a dialog that has a name no wider column of 78 px can hold (a word that cannot break, like
 * "Werkzeugkörper"): the frame measures the names once they are drawn and sets this custom property on the window (label-column.ts), so every row and
 * every column caption of that one dialog uses the same width. Without the property (a row outside a frame, a test) it is 78 px.
 */
export const LABEL_COLUMN_VAR = "--hc-label-w";
const LABEL_COLUMNS = "grid-cols-[var(--hc-label-w,78px)_1fr]";
const LABEL_BOX = "w-[var(--hc-label-w,78px)]";

/**
 * A bar of words that turned into a vertical list (Segmented, "auto") has its name beside its first entry, not in the middle of the list's height,
 * as a tall control does (the `tall` rows below).
 */
const LIST_ALIGN = "has-[[data-bar-vertical]]:items-start";
const LIST_LABEL = "group-has-[[data-bar-vertical]]/row:pt-[6px]";

/**
 * One row: the name on the left (78 px), the control on the right. A `stacked` row puts the name over the control instead, for a control that
 * is wider than the column right of the name (a bar of four words); the row is then one line taller, in every state alike.
 *
 * A `wrap` row decides that by itself, from what the control needs: the name and the control stand in one line while the control fits in the column
 * right of the name, and the control drops under the name (and takes the full width) when it does not. What decides is the width of the words of the
 * control, which only the language changes, so the row has the same height in every state of a dialog and never moves while the user works. A control
 * that does not fit even then is a mistake of the kind (a list of long entries belongs to a select field), and the audit of the gallery reports it.
 */
export function FieldRow({ label, children, stacked = false, wrap = false, tall = false }: { label: string; children: ReactNode; stacked?: boolean; wrap?: boolean; tall?: boolean }) {
  // A tall control (a vertical list of choices) has its name beside its first entry, not in the middle of its height.
  if (tall && !stacked) {
    return (
      <div className={cx("mb-2.5 grid items-start gap-2", LABEL_COLUMNS)} data-tall="">
        <span className="pt-[6px] text-[12px] font-medium text-muted" data-row-label="">
          {label}
        </span>
        <div className="min-w-0">{children}</div>
      </div>
    );
  }
  if (wrap && !stacked) {
    return <WrapRow label={label}>{children}</WrapRow>;
  }
  if (stacked) {
    return (
      <div className="mb-2.5">
        <span className="mb-1 block text-[12px] font-medium text-muted">{label}</span>
        <div className="min-w-0">{children}</div>
      </div>
    );
  }
  return (
    <div className={cx("mb-2.5 grid min-h-7 items-center gap-2 group/row", LABEL_COLUMNS, LIST_ALIGN)}>
      <span className={cx("text-[12px] font-medium text-muted", LIST_LABEL)} data-row-label="">
        {label}
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** The wrapping row: a bar of words in it is measured against the whole line (it drops under the name before it turns into a list, see Segmented). */
function WrapRow({ label, children }: { label: string; children: ReactNode }) {
  const [line, setLine] = useState<HTMLElement | null>(null);
  return (
    <div ref={setLine} className={cx("mb-2.5 flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 group/row", LIST_ALIGN)} data-wrap="">
      <span className={cx("flex-none text-[12px] font-medium text-muted", LABEL_BOX, LIST_LABEL)} data-row-label="">
        {label}
      </span>
      <div className="min-w-0 flex-[1_0_auto]">
        <BarRoom.Provider value={line}>{children}</BarRoom.Provider>
      </div>
    </div>
  );
}

const TEXT_BUTTON =
  "ml-1.5 inline-flex h-7 cursor-pointer items-center rounded-ctl px-1.5 text-[12px] font-medium hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";

/** The heading of a section: a band over the full width of the dialog with the accent line on its left edge (the padding of the dialog is taken back). */
export function HeadingRow({ spec }: { spec: HeadingSpec }) {
  return (
    <h3 data-testid={`heading-${spec.id}`} className="relative -mx-3.5 mt-0.5 mb-2.5 border-t border-line bg-surface-2 px-3.5 pt-[5px] pb-[3px] text-[12px] font-semibold before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-primary">
      {spec.label}
    </h3>
  );
}

/** The width of a number field of a pair: the field's own fixed width, so the captions and the two columns line up with the fields of the other rows. */
const CELL_COLUMNS = "grid-cols-[112px_112px]";

/** The captions over the columns of the pair rows below: in the place of the fields, with the room of the row's name left empty. */
export function ColumnsRow({ spec }: { spec: ColumnsSpec }) {
  return (
    <div aria-hidden="true" data-testid={`columns-${spec.id}`} className={cx("-mt-1 mb-1 grid items-end gap-2", LABEL_COLUMNS)}>
      <span />
      <div className={cx("grid gap-2 text-[11px] font-medium text-muted", CELL_COLUMNS)}>
        <span>{spec.captions[0]}</span>
        <span>{spec.captions[1]}</span>
      </div>
    </div>
  );
}

/** One number field of a dialog, or one cell of a pair: its own tip, its own link to the message while it is wrong. */
function NumberCell({ spec, inputRef, describedBy }: { spec: NumberFieldSpec | PairCell; inputRef?: Ref<HTMLInputElement> | undefined; describedBy?: string | undefined }) {
  const field = (
    <ValueField
      value={spec.value}
      onChange={spec.onChange}
      unit={spec.unit}
      label={spec.ariaLabel}
      look="dimension"
      active
      invalid={spec.invalid === true}
      {...(spec.prefilled === true ? { prefilled: true } : {})}
      {...(spec.names ? { names: fieldNames(spec)! } : {})}
      {...(inputRef ? { inputRef } : {})}
      {...(spec.placeholder !== undefined ? { placeholder: spec.placeholder } : {})}
      {...(spec.invalid === true && describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
      data-testid={spec.testId}
      data-kind={spec.type}
      data-decimal={spec.decimal}
      {...(spec.extras as Partial<ValueFieldProps> | undefined)}
    />
  );
  return spec.tip ? (
    <Tip label={spec.tip} align="start" fixed>
      {field}
    </Tip>
  ) : (
    field
  );
}

export function NumberField({ spec, inputRef, describedBy }: { spec: NumberFieldSpec; inputRef?: Ref<HTMLInputElement>; describedBy?: string }) {
  return <NumberCell spec={spec} inputRef={inputRef} describedBy={describedBy} />;
}

/**
 * Two number fields side by side, left-aligned in the control column of the row, in the columns the captions row above uses. The second column may
 * hold a node instead of a field (a button), at the height of a field.
 */
export function PairField({ spec, inputRef, describedBy, api }: { spec: PairFieldSpec; inputRef?: Ref<HTMLInputElement>; describedBy?: string; api: FieldApi }) {
  const second = spec.second;
  const away = spec.secondHidden === true;
  return (
    <div className={cx("grid gap-2", CELL_COLUMNS)}>
      <NumberCell spec={spec.first} inputRef={spec.first.primary ? inputRef : undefined} describedBy={describedBy} />
      <div className={cx(isPairNode(second) && "flex h-[26px] items-center", away && "invisible")} aria-hidden={away ? true : undefined}>
        {isPairNode(second) ? (typeof second.node === "function" ? second.node(api) : second.node) : <NumberCell spec={second} inputRef={second.primary ? inputRef : undefined} describedBy={describedBy} />}
      </div>
    </div>
  );
}

/** A line of text: one input as wide as the row (a number field is a fixed 112 px and right-aligned, which does not suit words). */
export function TextField({ spec, inputRef }: { spec: TextFieldSpec; inputRef?: Ref<HTMLInputElement> }) {
  return (
    <input
      ref={inputRef}
      type="text"
      value={spec.value}
      onChange={(event) => spec.onChange(event.currentTarget.value)}
      aria-label={spec.ariaLabel}
      aria-invalid={spec.invalid === true ? true : undefined}
      placeholder={spec.placeholder}
      autoComplete="off"
      spellCheck={false}
      data-testid={spec.testId}
      data-kind="text"
      className={cx(
        "h-7 w-full min-w-0 rounded-ctl border bg-surface px-2 text-[13.5px] font-medium text-fg caret-primary placeholder:text-muted",
        "selection:bg-primary selection:text-on-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary",
        spec.invalid === true ? "border-error" : "border-line-strong",
      )}
    />
  );
}

/** `describedBy`: the id of the dialog's message line, where the sentence of a lost field stands (FeatureDialog). */
export function PickField({ spec, api, describedBy }: { spec: PickFieldSpec; api: FieldApi; describedBy?: string }) {
  const t = useT();
  const count = (n: number) => t("featureDialog.chosenCount", { n });
  const lost = spec.lost !== undefined;
  const chosen = spec.chosen.length > 0;
  // The field says it in a few words; the full sentence stands in the message line of the dialog (FeatureDialog).
  const lostWords = spec.lost?.kind === "ambiguous" ? t("featureDialog.ambiguous") : t("featureDialog.lost");
  const text = lost ? (spec.lost?.label ?? lostWords) : pickText(spec, count);
  const glyph: GlyphName = lost ? "linkOff" : (spec.glyph ?? PICK_GLYPH[spec.kind]);
  const active = spec.active === true;
  const props = {
    "data-testid": spec.testId,
    "data-kind": spec.kind,
    "data-accepts": (spec.accepts ?? [spec.kind]).join(" "),
    "data-chosen": chosen || undefined,
    "data-lost": lost || undefined,
    "data-lost-kind": lost ? (spec.lost?.kind ?? "lost") : undefined,
    "aria-describedby": lost && spec.lost?.text !== undefined ? describedBy : undefined,
    "data-active": active || undefined,
    // The ring is an outline: it takes no room, so choosing the active field moves nothing.
    className: cx(
      "inline-flex h-7 items-center gap-1.5 rounded-ctl border px-2 text-[12px] font-semibold",
      lost ? "border-error text-error" : chosen ? "border-primary text-primary" : "border-line-strong text-muted",
      active && "outline-2 outline-offset-1 outline-primary",
      spec.onActivate && "cursor-pointer hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary",
    ),
  };
  const inside = (
    <>
      <span className="text-[15px]">
        <Glyph name={glyph} />
      </span>
      {text}
    </>
  );
  const row = (
    <>
      <Tip label={lost ? (spec.lost?.tip ?? t("featureDialog.lostTip")) : (spec.tip ?? "")} align="start" fixed>
        {spec.onActivate ? (
          <button type="button" aria-pressed={active} onClick={spec.onActivate} {...props}>
            {inside}
          </button>
        ) : (
          <span {...props}>{inside}</span>
        )}
      </Tip>
      {lost && spec.lost ? (
        <Tip label={t("featureDialog.repickTip")} align="start" className="align-top" fixed>
          <button type="button" onClick={spec.lost.onRepick} data-testid={spec.testId ? `${spec.testId}-repick` : undefined} className={cx(TEXT_BUTTON, "text-primary")}>
            {t("featureDialog.repick")}
          </button>
        </Tip>
      ) : chosen && spec.onClear ? (
        <Tip label={t("featureDialog.clearTip")} align="start" className="align-top" fixed>
          <button type="button" onClick={spec.onClear} data-testid={spec.testId ? `${spec.testId}-clear` : undefined} className={cx(TEXT_BUTTON, "text-muted hover:text-fg")}>
            {t("featureDialog.clear")}
          </button>
        </Tip>
      ) : null}
      {spec.trailing !== undefined ? <span className="ml-1.5 inline-block flex-none align-top whitespace-nowrap">{typeof spec.trailing === "function" ? spec.trailing(api) : spec.trailing}</span> : null}
    </>
  );
  // With something right of the field, everything stays on one line while it fits. When the words need more than the line (a longer word of another language),
  // what trails drops under the field, and the row has the same two lines in every state: a trailing control that comes and goes keeps its room when it is gone
  // (invisible, see the pattern step), so nothing moves.
  return spec.trailing === undefined ? row : <div className="flex flex-wrap items-center gap-y-1 whitespace-nowrap">{row}</div>;
}

export function ChoiceField({ spec, api }: { spec: ChoiceFieldSpec; api: FieldApi }) {
  if (spec.options.length === 0 && spec.empty) {
    return (
      <span data-testid={spec.empty.testId} className="text-[12px] text-muted">
        {spec.empty.text}
      </span>
    );
  }
  const bar = <Segmented size="sm" {...(spec.dense ? { dense: true } : {})} {...(spec.vertical ? { orientation: "vertical" as const } : {})} label={spec.ariaLabel} value={spec.value} onChange={spec.onChange} options={spec.options} />;
  if (spec.trailing === undefined) return bar;
  return (
    <div className="flex items-center gap-1.5">
      {bar}
      {typeof spec.trailing === "function" ? spec.trailing(api) : spec.trailing}
    </div>
  );
}

/** The narrowest the list of a select is drawn, so short field widths do not make a cramped list. */
const SELECT_LIST_MIN_WIDTH = 200;

/**
 * A select field: the chosen entry and a chevron in the height and the look of the other fields; a press (or an arrow key) opens the shared
 * floating list under it, with the keyboard of that list (arrows, Home, End, Enter, Esc). The chosen text wraps in the width of the field, never cut,
 * and the longest entry reserves its lines, so the row keeps its height whatever is chosen; the entries of a `typed` field are names the user typed and
 * are cut instead. An entry's `tip` is its tooltip, a disabled entry says its `hint` as a second line.
 */
export function SelectField({ spec }: { spec: SelectFieldSpec }) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<{ el: HTMLElement; width: number } | null>(null);
  if (spec.options.length === 0 && spec.empty) {
    return (
      <span data-testid={spec.empty.testId} className="text-[12px] text-muted">
        {spec.empty.text}
      </span>
    );
  }
  const chosen = spec.options.find((o) => o.value === spec.value);
  const reserve = spec.options.reduce((longest, o) => (o.label.length > longest.length ? o.label : longest), spec.placeholder ?? "");
  const openList = () => {
    const el = button.current;
    if (el) setOpen({ el, width: Math.max(el.offsetWidth, SELECT_LIST_MIN_WIDTH) });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    openList();
  };
  const field = (
    <button
      ref={button}
      type="button"
      aria-haspopup="menu"
      aria-expanded={open !== null}
      aria-label={spec.ariaLabel}
      aria-invalid={spec.invalid === true ? true : undefined}
      data-testid={spec.testId}
      data-kind="select"
      data-value={chosen?.value}
      onClick={() => (open ? setOpen(null) : openList())}
      onKeyDown={onKeyDown}
      className={cx(
        "inline-flex min-h-7 w-full min-w-0 cursor-pointer items-center justify-between gap-1.5 rounded-ctl border bg-surface align-top py-[3px] pr-1.5 pl-2 text-left text-[12px] hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary",
        spec.invalid === true ? "border-error" : open ? "border-primary" : "border-line-strong",
        chosen ? "font-semibold text-fg" : "font-medium text-muted",
      )}
    >
      {spec.typed === true ? (
        <span className="min-w-0 flex-1 truncate">{chosen?.label ?? spec.placeholder ?? ""}</span>
      ) : (
        // The chosen entry wraps in the width of the field; the longest entry takes its room as a pseudo element (never page text), so the field keeps one height whatever is chosen.
        <span data-reserve={reserve} className="min-w-0 flex-1 [overflow-wrap:anywhere] before:invisible before:block before:h-0 before:overflow-hidden before:content-[attr(data-reserve)]">
          {chosen?.label ?? spec.placeholder ?? ""}
        </span>
      )}
      <span aria-hidden="true" className="relative top-px flex text-[14px] leading-none text-muted">
        <Glyph name="chevronDown" />
      </span>
    </button>
  );
  return (
    <>
      {spec.tip ? (
        <Tip label={spec.tip} align="start" className="w-full" fixed>
          {field}
        </Tip>
      ) : (
        field
      )}
      {open ? (
        <FloatingMenu
          anchor={{ el: open.el }}
          label={spec.ariaLabel}
          width={open.width}
          testId={spec.testId ? `${spec.testId}-list` : undefined}
          onClose={(focusBack) => {
            setOpen(null);
            if (focusBack) button.current?.focus();
          }}
        >
          {spec.options.map((o) => {
            const item = (
              <MenuItem
                key={o.value}
                role="menuitemradio"
                label={o.label}
                hint={o.disabled ? o.hint : undefined}
                checked={o.value === spec.value}
                disabled={o.disabled === true}
                testId={o.testId}
                onSelect={() => {
                  setOpen(null);
                  button.current?.focus();
                  if (o.value !== spec.value) spec.onChange(o.value);
                }}
              />
            );
            return o.tip && !o.disabled ? (
              <Tip key={o.value} label={o.tip} align="start" fixed className="w-full">
                {item}
              </Tip>
            ) : (
              item
            );
          })}
        </FloatingMenu>
      ) : null}
    </>
  );
}

/** One button of a browse bar: a chevron in a square the height of the bar; without an action it stays, dimmed, so the bar keeps its shape. */
function BrowseButton({ step, back }: { step: BrowseStep; back: boolean }) {
  const pressed = step.onPress;
  return (
    <button
      type="button"
      aria-label={step.label}
      disabled={pressed === undefined}
      onClick={pressed}
      data-testid={back ? "browse-prev" : "browse-next"}
      className={cx(
        "grid w-[34px] flex-none cursor-pointer place-items-center bg-transparent text-[17px] text-fg hover:bg-surface-2 focus-visible:relative focus-visible:z-[1] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
        // A dimmed button keeps the muted text at 70 % (3:1 in every theme, like a disabled segment of a bar) and no hover.
        "disabled:cursor-not-allowed disabled:text-muted disabled:opacity-70 disabled:hover:bg-transparent",
        back ? "rounded-l-sm" : "rounded-r-sm",
      )}
    >
      <span className={cx("grid place-items-center", back && "rotate-180")}>
        <Glyph name="chevronRight" />
      </span>
    </button>
  );
}

/**
 * A browse bar ("Blätterleiste"): back button, the position in words, forward button, one connected frame. The middle holds its text and, invisible in
 * the same grid cell, every text it can show, so it is as wide as the longest from the start and nothing moves when the text changes. The left and right
 * arrow keys press the buttons from anywhere in the bar; Enter on a button presses it (the dialog confirms only from outside the buttons). The middle is a
 * polite live region that says a whole sentence, so a screen reader hears the new position after every press.
 */
export function BrowseField({ spec, describedBy }: { spec: BrowseFieldSpec; describedBy?: string }) {
  const invalid = spec.invalid === true;
  const idle = spec.prev.onPress === undefined && spec.next.onPress === undefined;
  const reserved = [...new Set([...spec.reserve, spec.text])];
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowLeft" ? spec.prev : event.key === "ArrowRight" ? spec.next : null;
    if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    step.onPress?.();
  };
  const bar = (
    <div
      role="group"
      aria-label={spec.ariaLabel}
      {...(invalid && describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
      data-testid={spec.testId}
      data-kind="browse"
      data-invalid={invalid || undefined}
      onKeyDown={onKeyDown}
      className={cx("inline-flex h-8 max-w-full items-stretch rounded-ctl border", invalid ? "border-error" : "border-line-strong", idle ? "bg-surface-2" : "bg-surface")}
    >
      <BrowseButton step={spec.prev} back />
      <span role="status" data-testid="browse-position" className={cx("grid min-w-[104px] place-items-center border-x border-line px-3 text-[13.5px] leading-none font-semibold whitespace-nowrap tabular-nums", invalid && "text-error")}>
        <span className="sr-only">{spec.announce}</span>
        <span aria-hidden="true" className="col-start-1 row-start-1">
          {spec.text}
        </span>
        {reserved.map((text) => (
          <span key={text} aria-hidden="true" data-reserve={text} className="invisible col-start-1 row-start-1 after:content-[attr(data-reserve)]" />
        ))}
      </span>
      <BrowseButton step={spec.next} back={false} />
    </div>
  );
  return spec.tip ? (
    <Tip label={spec.tip} align="start" fixed>
      {bar}
    </Tip>
  ) : (
    bar
  );
}

/** A value shown and not typed: the height of an input, quiet (no frame colour of an input, no caret); a text longer than the row wraps (the field grows by a line), never cut. */
export function ValueRow({ spec }: { spec: ValueRowSpec }) {
  const value = (
    <span
      data-testid={spec.testId}
      data-kind="value"
      className={cx("inline-flex min-h-7 max-w-full min-w-0 items-center rounded-ctl border border-line bg-surface-2 px-2 py-[3px] text-[13.5px] font-medium text-fg", spec.mono && "mono")}
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">{spec.text}</span>
    </span>
  );
  return spec.tip ? (
    <Tip label={spec.tip} align="start" fixed>
      {value}
    </Tip>
  ) : (
    value
  );
}

export function CheckField({ spec }: { spec: CheckFieldSpec }) {
  const box = (
    <Checkbox
      checked={spec.checked}
      onChange={spec.onChange}
      label={spec.text}
      disabled={spec.disabled === true}
      data-testid={spec.testId}
      // Dimmed but readable (the muted text at 70 % keeps 3:1 in every theme, like a disabled segment of a bar).
      className={spec.disabled === true ? "cursor-not-allowed opacity-70" : undefined}
    />
  );
  return spec.tip ? (
    <Tip label={spec.tip} align="start" fixed>
      {box}
    </Tip>
  ) : (
    box
  );
}

/**
 * "As a new component", over the full width of the dialog: the check box and, on its right, the name. The name has its room from the start and is out of
 * the reading order until the box is ticked.
 */
export function NewComponentRow({ spec, testIdPrefix, describedBy }: { spec: NewComponentSpec; testIdPrefix: string; describedBy: string }) {
  const t = useT();
  const on = spec.checked && !spec.disabled;
  return (
    <div className="mb-2.5 flex min-h-7 items-center gap-2.5" data-testid={`${testIdPrefix}-new-component-row`}>
      <Tip label={spec.tip} align="start" fixed>
        <Checkbox
          checked={on}
          onChange={spec.onChange}
          label={t("featureDialog.newComponent.label")}
          disabled={spec.disabled}
          data-testid={`${testIdPrefix}-new-component`}
          className={cx("whitespace-nowrap", spec.disabled && "cursor-not-allowed opacity-70")}
        />
      </Tip>
      <input
        type="text"
        value={spec.name}
        onChange={(event) => spec.onName(event.currentTarget.value)}
        aria-label={t("featureDialog.newComponent.name")}
        aria-invalid={on && spec.problem !== null ? true : undefined}
        aria-describedby={describedBy}
        aria-hidden={on ? undefined : true}
        tabIndex={on ? undefined : -1}
        autoComplete="off"
        spellCheck={false}
        data-testid={`${testIdPrefix}-new-component-name`}
        className={cx(
          "ml-auto h-7 w-[150px] min-w-0 rounded-ctl border bg-surface px-2 text-[13.5px] font-medium text-fg caret-primary",
          "selection:bg-primary selection:text-on-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary",
          on && spec.problem !== null ? "border-error" : "border-line-strong",
          !on && "invisible",
        )}
      />
    </div>
  );
}

/**
 * A list of sets: a band per set with its name (a button when the kind lets the user aim the next click at it) and "Satz entfernen", the rows of the
 * set under it (drawn by `renderRow`, the frame's own row), and the button that adds one more under the last band. The bands run over the full width
 * of the dialog like the section headings (the padding of the dialog is taken back); the rows inside keep their usual room.
 */
export function SetsField({ spec, renderRow }: { spec: SetsFieldSpec; renderRow: (row: SetRowSpec) => ReactNode }) {
  const t = useT();
  const base = spec.testId ?? `sets-${spec.id}`;
  return (
    <div role="group" aria-label={spec.label} data-testid={base} data-count={spec.sets.length} className="mb-2.5">
      {spec.sets.map((set) => (
        <section
          key={set.id}
          aria-label={set.title}
          data-testid={`${base}-set-${set.id}`}
          data-active={set.active === true ? "" : undefined}
          className={cx("-mx-3.5 mb-2.5 border-t border-line px-3.5 pt-1.5", set.active === true && "bg-surface-2")}
        >
          <div className="mb-2 flex min-h-7 items-center justify-between gap-2">
            {set.onActivate ? (
              <button
                type="button"
                aria-pressed={set.active === true}
                onClick={set.onActivate}
                data-testid={`${base}-set-${set.id}-activate`}
                className="inline-flex h-7 cursor-pointer items-center rounded-ctl px-1.5 text-[12px] font-semibold hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
              >
                {set.title}
              </button>
            ) : (
              <h3 className="text-[12px] font-semibold">{set.title}</h3>
            )}
            {set.onRemove ? (
              <button type="button" onClick={set.onRemove} data-testid={`${base}-set-${set.id}-remove`} className={cx(TEXT_BUTTON, "text-muted hover:text-fg")}>
                {spec.removeLabel ?? t("featureDialog.sets.remove")}
              </button>
            ) : null}
          </div>
          {set.fields.map((row) => (
            <Fragment key={row.id}>{renderRow(row)}</Fragment>
          ))}
        </section>
      ))}
      <Tip label={spec.add.tip ?? ""} align="start" fixed>
        <button
          type="button"
          disabled={spec.add.disabled === true}
          onClick={spec.add.onAdd}
          data-testid={`${base}-add`}
          className={cx(TEXT_BUTTON, "ml-0 text-primary disabled:cursor-not-allowed disabled:opacity-70")}
        >
          {spec.add.label ?? t("featureDialog.sets.add")}
        </button>
      </Tip>
    </div>
  );
}

export function OperationField({ spec }: { spec: OperationFieldSpec }) {
  const t = useT();
  const words: Record<FeatureOperation, string> = {
    newBody: t("featureDialog.operation.newBody"),
    join: t("featureDialog.operation.join"),
    cut: t("featureDialog.operation.cut"),
    intersect: t("featureDialog.operation.intersect"),
  };
  return <Segmented size="sm" label={spec.label ?? t("featureDialog.operation.label")} value={spec.value} onChange={(operation) => spec.onChange(operation)} options={operationOptions(spec, words)} />;
}

/**
 * The target bodies of a join, cut or intersect: a bar to choose the one body of a join, a check box per body for a cut and an intersect (one
 * or more). What a click does is toggledTargets (targets.ts); the field only draws and reports the new choice.
 */
export function TargetsField({ spec }: { spec: TargetsFieldSpec }) {
  if (spec.options.length === 0) {
    return (
      <span data-testid={spec.empty.testId} className="text-[12px] text-muted">
        {spec.empty.text}
      </span>
    );
  }
  if (spec.operation === "join") {
    const options = spec.options.map((o) => ({ value: o.id, label: o.name, testId: `${spec.testIdPrefix}-${o.id}` }));
    return <Segmented size="sm" label={spec.ariaLabel} value={spec.chosen[0] ?? ""} onChange={(id) => spec.onChange(toggledTargets(spec.operation, spec.chosen, id))} options={options} />;
  }
  return (
    <div role="group" aria-label={spec.ariaLabel} data-testid={`${spec.testIdPrefix}-list`} className="flex flex-col gap-1">
      {spec.options.map((o) => (
        <Checkbox key={o.id} checked={spec.chosen.includes(o.id)} onChange={() => spec.onChange(toggledTargets(spec.operation, spec.chosen, o.id))} label={o.name} data-testid={`${spec.testIdPrefix}-${o.id}`} />
      ))}
    </div>
  );
}
