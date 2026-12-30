// The part of the card that says how far the size may be off: the kind, its fields and what follows from them. A value reads while it is typed; Enter or leaving
// the fields keeps it as one step, Esc puts back what was there. Nothing is filled in that the user did not give.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { DrawingDimension } from "../../../../document/types.ts";
import { generalToleranceText } from "../../../../drawing/title.ts";
import { toleranceHint, toleranceOf } from "../../../../drawing/tolerance.ts";
import type { SheetInput } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Segmented } from "../../../../ui/Segmented.tsx";
import { ValueField } from "../../../../ui/ValueField.tsx";
import { CardPopup } from "./CardPopup.tsx";
import { ClassList, classIssueText } from "./ClassList.tsx";
import {
  MOST_DEGREES,
  MOST_DEVIATION,
  checkDraft,
  draftOf,
  fieldText,
  fitFacts,
  sameTolerance,
  signedText,
  sizeText,
  switchKind,
  takesFit,
  unitOf,
  type Draft,
  type FieldName,
  type Kind,
  type Measure,
} from "./tolerance-model.ts";

const link = "cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline";
const line = "m-0 leading-[19px]";

/** Nothing but the start of a number: neither right nor wrong yet. */
const STARTED = /^[+\-−]?0*([.,]0*)?$/;

export interface ToleranceFieldsProps {
  t: Translate;
  dimension: DrawingDimension;
  value: number;
  measure: Measure;
  input: SheetInput;
  /** The dimension can be read on the sheet now, so a rounded number can be checked against the part. */
  read: boolean;
  /** Runs a command for this dimension; false: it was refused, and the reason stands in `refused`. */
  send: (command: string, params: Record<string, unknown>) => Promise<boolean>;
  refused: string | null;
  clearRefused: () => void;
  onPreview: (dimension: DrawingDimension | null) => void;
  onClose: () => void;
}

export function ToleranceFields({ t, dimension, value, measure, input, read, send, refused, clearRefused, onPreview, onClose }: ToleranceFieldsProps) {
  /** What is typed or chosen and not stored; null: the fields show the dimension. */
  const [pending, setPending] = useState<Draft | null>(null);
  const [focused, setFocused] = useState<FieldName | null>(null);
  /** Enter or leaving was tried: from then on an unfinished value is a wrong one. */
  const [tried, setTried] = useState(false);
  const [list, setList] = useState<"code" | "partner" | null>(null);
  const codeButton = useRef<HTMLButtonElement>(null);
  const partnerButton = useRef<HTMLButtonElement>(null);

  const draft = pending ?? draftOf(dimension, measure);
  const checked = checkDraft(draft, measure);
  const changes = pending !== null && checked.state === "ok" && !sameTolerance(checked.tolerance, dimension.tolerance);
  // The dimension as the fields say it, for the sheet and for the hints below.
  let shown = dimension;
  if (changes && checked.state === "ok") {
    const { tolerance: _old, exact: _exact, bracket: _bracket, ...rest } = dimension;
    shown = checked.tolerance ? { ...rest, tolerance: checked.tolerance } : rest;
  }
  const previewKey = changes ? JSON.stringify(shown) : "";
  const preview = useRef(onPreview);
  useEffect(() => {
    preview.current = onPreview;
  });
  useEffect(() => {
    preview.current(previewKey ? (JSON.parse(previewKey) as DrawingDimension) : null);
  }, [previewKey]);
  useEffect(() => () => preview.current(null), []);

  // A right click drops what is not confirmed yet, like Esc. It is heard before the press takes the focus out of the field, which would keep the value.
  const dropped = useRef(false);
  const open = pending !== null;
  useEffect(() => {
    if (!open) return;
    const drop = (event: PointerEvent) => {
      if (event.button !== 2) return;
      dropped.current = true;
      setPending(null);
      setTried(false);
    };
    window.addEventListener("pointerdown", drop, true);
    return () => window.removeEventListener("pointerdown", drop, true);
  }, [open]);

  const commit = async (next: Draft) => {
    if (dropped.current) return;
    const result = checkDraft(next, measure);
    if (result.state !== "ok") return;
    if (sameTolerance(result.tolerance, dimension.tolerance)) return setPending((now) => (now === next ? null : now));
    if (await send("drawing.dimension.setTolerance", { tolerance: result.tolerance })) setPending((now) => (now === next ? null : now));
  };
  const change = (next: Draft) => {
    dropped.current = false;
    clearRefused();
    setTried(false);
    setPending(next);
  };
  const choose = (next: Draft) => {
    change(next);
    void commit(next);
  };

  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      setTried(true);
      if (pending) void commit(pending);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (pending) {
        setPending(null);
        setTried(false);
        clearRefused();
      } else onClose();
    }
  };

  const unit = unitOf(measure);
  const error = checked.state === "error" && (tried || focused !== checked.field || !STARTED.test(draft[checked.field])) ? checked : null;
  const field = (name: FieldName, label: string, visible: ReactNode) => (
    <span className="flex items-center gap-2 whitespace-nowrap">
      {visible}
      <ValueField
        label={label}
        unit={unit}
        value={draft[name]}
        invalid={error?.field === name}
        active={focused === name}
        data-testid={`tol-${name}`}
        onFocus={(event) => {
          setFocused(name);
          event.currentTarget.select();
        }}
        onBlur={() => setFocused(null)}
        onKeyDown={keys}
        onChange={(text) => change({ ...draft, [name]: text })}
      />
    </span>
  );
  const labelled = (name: FieldName, label: string) => field(name, label, <span className="text-muted">{label}</span>);

  const fitKind = draft.kind === "fit";
  const reading = fitKind && draft.code ? toleranceOf({ ...shown, tolerance: { kind: "fit", code: draft.code, show: draft.show } }, value, measure.format) : undefined;
  const facts = fitKind && draft.code && draft.partner ? fitFacts(draft.code, draft.partner, measure.nominal) : null;
  const hint = read && draft.kind !== "none" && checked.state === "ok" ? toleranceHint(shown, value, measure.format) : undefined;
  const titleText = input.sheet.title.tolerance ?? generalToleranceText(input.sheet.title.general, measure.format.decimalComma, measure.format.settings);

  const classButton = (which: "code" | "partner", button: typeof codeButton, chosen: string, empty: string) => (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <span className="text-muted">{t(which === "code" ? "main.drawingTolerance.class" : "main.drawingTolerance.partner")}</span>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={list === which}
        aria-label={`${t(which === "code" ? "main.drawingTolerance.class" : "main.drawingTolerance.partner")}: ${chosen || empty}`}
        // The other part is named for a class of this one.
        disabled={which === "partner" && !draft.code}
        data-testid={which === "code" ? "tol-class" : "tol-partner"}
        onClick={() => setList(list === which ? null : which)}
        className="flex h-7 min-w-[86px] cursor-pointer items-center justify-between gap-2 rounded-ctl border border-line-strong bg-surface px-2 hover:bg-surface-2 disabled:cursor-default disabled:opacity-70 disabled:hover:bg-surface"
      >
        <b className={chosen ? "font-semibold" : "font-normal text-muted"}>{chosen || empty}</b>
        <Glyph name="chevronDown" size={13} className="text-muted" />
      </button>
    </span>
  );
  const closeList = (focusBack: boolean) => {
    if (focusBack) (list === "partner" ? partnerButton : codeButton).current?.focus();
    setList(null);
  };

  const showBox = (part: "code" | "deviations", label: string) => {
    const on = draft.show === "both" || draft.show === part;
    const other = part === "code" ? "deviations" : "code";
    return (
      <Checkbox
        tone="text"
        label={label}
        checked={on}
        // One of the two always stands on the sheet.
        disabled={on && draft.show !== "both"}
        data-testid={`tol-show-${part}`}
        onChange={(checkedNow) => choose({ ...draft, show: checkedNow ? "both" : other })}
      />
    );
  };

  return (
    <>
      <Segmented<Kind>
        size="md"
        dense
        className="self-start"
        label={t("main.drawingTolerance.kinds.label")}
        value={draft.kind}
        onChange={(kind) => choose(switchKind(draft, kind, measure))}
        options={(["none", "even", "deviations", "limits", "fit"] as const).map((kind) => ({
          value: kind,
          label: t(`main.drawingTolerance.kinds.${kind}`),
          testId: `tol-kind-${kind}`,
          ...(kind === "fit" && !takesFit(dimension.kind) ? { disabled: true, hint: t("main.drawingTolerance.fitOnly") } : {}),
        }))}
      />
      {/* What is under the kinds grows downwards only; nothing above it moves. */}
      <div
        className="flex min-h-[54px] flex-col gap-2"
        onBlur={(event) => {
          // Going from one value to the other keeps nothing yet.
          if (!pending || !(event.target instanceof HTMLInputElement) || event.target.type !== "text") return;
          if (event.currentTarget.contains(event.relatedTarget)) return;
          setTried(true);
          void commit(pending);
        }}
      >
        {draft.kind === "none" ? null : (
          <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-2">
            {draft.kind === "even" ? labelled("value", t("main.drawingTolerance.evenLabel")) : null}
            {draft.kind === "deviations" ? (
              <>
                {labelled("upper", t("main.drawingTolerance.upper"))}
                {labelled("lower", t("main.drawingTolerance.lower"))}
              </>
            ) : null}
            {draft.kind === "limits" ? (
              <>
                {labelled("max", t("main.drawingTolerance.largest"))}
                {labelled("min", t("main.drawingTolerance.smallest"))}
              </>
            ) : null}
            {fitKind ? (
              <>
                {classButton("code", codeButton, draft.code, t("main.drawingTolerance.choose"))}
                {classButton("partner", partnerButton, draft.partner, t("main.drawingTolerance.noPartner"))}
              </>
            ) : null}
          </div>
        )}
        <div className="flex flex-col gap-1" data-testid="tol-info">
          {refused ? (
            <p role="alert" data-testid="tol-refused" className={cx(line, "text-error")}>
              {refused}
            </p>
          ) : null}
          {error ? (
            <p role="alert" data-testid="tol-issue" className={cx(line, "text-error")}>
              {t(`main.drawingTolerance.issue.${error.issue}`, { max: fieldText(measure.angle ? MOST_DEGREES : MOST_DEVIATION, measure), unit })}
            </p>
          ) : null}
          {draft.kind === "none" ? (
            <p className={cx(line, "text-muted")} data-testid="tol-title">
              {dimension.exact ? t("main.drawingTolerance.exactNote") : titleText ? t("main.drawingTolerance.titleTolerance", { text: titleText }) : t("main.drawingTolerance.noTitleTolerance")}
            </p>
          ) : null}
          {!error && checked.state === "incomplete" && !fitKind ? <p className={cx(line, "text-muted")}>{t("main.drawingTolerance.enterValue")}</p> : null}
          {fitKind && !draft.code ? <p className={cx(line, "text-muted")}>{t("main.drawingTolerance.chooseClass")}</p> : null}
          {reading?.state === "ok" ? (
            <p className={cx(line, "tabular-nums")} data-testid="tol-deviations">
              {t("main.drawingTolerance.fit.deviations", { upper: signedText(reading.upper, measure), lower: signedText(reading.lower, measure), unit })}
            </p>
          ) : null}
          {reading && reading.state !== "ok" ? (
            <p role="alert" className={cx(line, "text-error")}>
              {classIssueText(t, reading.state, draft.code)}
            </p>
          ) : null}
          {facts ? (
            <>
              <p className={cx(line, "font-semibold tabular-nums")} data-testid="tol-fit">
                {facts.kind === "transition"
                  ? t("main.drawingTolerance.fit.transition", { partner: draft.partner, play: fieldText(facts.play, measure), tight: fieldText(facts.tight, measure), unit })
                  : t(`main.drawingTolerance.fit.${facts.kind}`, { partner: draft.partner, from: fieldText(facts.from, measure), to: fieldText(facts.to, measure), unit })}
              </p>
              <p className={cx(line, "text-muted")}>{t("main.drawingTolerance.fit.untouched")}</p>
            </>
          ) : null}
          {dimension.kind === "chamfer" && draft.kind !== "none" ? <p className={cx(line, "text-muted")}>{t("main.drawingTolerance.chamfer")}</p> : null}
          {hint ? (
            <div role="status" data-testid="tol-rounded" className="grid grid-cols-[auto_1fr] items-start gap-x-2 gap-y-0.5">
              <Glyph name="warning" size={17} className="mt-px text-warning" />
              <p className={cx(line, "text-[12.5px]")}>
                {t(`main.drawingTolerance.rounded.${fitKind ? "fit" : "tolerance"}`, { value: sizeText(hint.value, measure, 6), nominal: sizeText(hint.nominal, measure, dimension.decimals), unit })}
              </p>
              {hint.decimals === undefined ? null : (
                <button
                  type="button"
                  data-testid="tol-show-exact"
                  className={cx(link, "col-start-2 -ml-1 justify-self-start")}
                  // More decimals move the printed number, and with it what a half-typed value counts from: keep the fields first.
                  onClick={() => void send("drawing.dimension.set", { decimals: hint.decimals })}
                >
                  {t("main.drawingTolerance.rounded.show", { value: sizeText(hint.value, measure, hint.decimals) })}
                </button>
              )}
            </div>
          ) : null}
          {fitKind && draft.code ? (
            <div role="group" aria-label={t("main.drawingTolerance.onSheet")} className="mt-1 flex flex-wrap items-center gap-x-3">
              <span className="text-muted">{t("main.drawingTolerance.onSheet")}</span>
              {showBox("code", t("main.drawingTolerance.showCode"))}
              {showBox("deviations", t("main.drawingTolerance.showDeviations"))}
            </div>
          ) : null}
        </div>
      </div>
      {list ? (
        <CardPopup
          key={list}
          anchor={list === "code" ? codeButton : partnerButton}
          width={400}
          label={t(list === "code" ? "main.drawingTolerance.class" : "main.drawingTolerance.partner")}
          testId="tol-classes"
          onClose={closeList}
        >
          <ClassList
            t={t}
            measure={measure}
            {...(list === "partner" ? { against: draft.code } : {})}
            chosen={list === "code" ? draft.code : draft.partner}
            onPick={(code) => {
              closeList(true);
              if (list === "partner") return choose({ ...draft, partner: code });
              // A partner of the same kind as the new class goes: the two parts are one hole and one shaft.
              const partner = draft.partner && (draft.partner[0] === draft.partner[0]!.toUpperCase()) === (code[0] === code[0]!.toUpperCase()) ? "" : draft.partner;
              choose({ ...draft, code, partner });
            }}
          />
        </CardPopup>
      ) : null}
    </>
  );
}
