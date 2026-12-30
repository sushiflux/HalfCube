// What the small bar of the sheet offers for sections and details: turning the direction, another step, the letter, letting go of an edge, the scale of a detail,
// shortening a view, and which bodies are not cut.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { isDerivedKind, targetOfSheet } from "../../../../document/drawings.ts";
import type { DrawingScale, DrawingSheet, DrawingView } from "../../../../document/types.ts";
import { wholeOnSheet } from "../../../../drawing/needs.ts";
import { factorOf, SCALES } from "../../../../drawing/paper.ts";
import type { SheetInput, SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { cx } from "../../../../ui/cx.ts";
import { FloatingMenu, MenuItem } from "../../../../ui/FloatingMenu.tsx";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Tip } from "../../../../ui/Tip.tsx";
import { applyingField } from "../../../../ui/typing-target.ts";
import { viewTitle } from "../drawing-words.ts";
import type { DrawingEdit } from "../edit/use-drawing-edit.ts";
import { BreakPart, ExplodePart, GuideList, HalfCheck, HalfRows, SlantedNote, ThreadsCheck } from "../views/ViewBarParts.tsx";
import { detailScales } from "./section-geometry.ts";

/** The name of the chosen thing in the bar; one that is longer than the bar may be takes more lines. */
export const BAR_NAME = "inline-flex min-h-8 min-w-0 items-center whitespace-normal [overflow-wrap:anywhere]";

const link = "cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline";
const action = "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-ctl px-2 font-medium hover:bg-surface-2";
const row = "flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-ctl px-2 text-left font-medium hover:bg-surface-2";
const separator = <span aria-hidden="true" className="h-5 w-px flex-none bg-line" />;

/** Between a panel and its button, and between it and the edge of the table, in pixels. */
const PANEL_GAP = 16;

/** A button of the bar with a small panel under it; Esc closes the panel and gives the focus back. */
function More({ label, width, children, trigger, testId }: { label: string; width: number; children: ReactNode | ((close: (from: Element) => void) => ReactNode); trigger?: string; testId: string }) {
  const [open, setOpen] = useState(false);
  /** Upwards where it does not fit below and there is more room above. Asked again after every change: the bar can go to another side of its view. */
  const [up, setUp] = useState(false);
  /** It ends where the button ends; this much further right where it would else begin left of the sheet area, behind what stands there. */
  const [over, setOver] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  /** Closes the panel and gives its button the focus back, also for a row that takes itself away. */
  const close = (from: Element) => {
    from.closest("[data-more]")?.querySelector<HTMLButtonElement>("button")?.focus();
    setOpen(false);
  };
  useLayoutEffect(() => {
    const element = panel.current, anchor = element?.parentElement?.getBoundingClientRect(), table = element?.closest("[data-hint=drawingSheet]")?.getBoundingClientRect();
    if (!element || !anchor || !table) return;
    const below = table.bottom - anchor.bottom, above = anchor.top - table.top;
    setUp(below < element.offsetHeight + PANEL_GAP && above > below);
    setOver(Math.max(0, Math.min(table.left + PANEL_GAP + element.offsetWidth - anchor.right, table.right - PANEL_GAP - anchor.right)));
  }, [open, children]);
  const button = (
    <button
      type="button"
      aria-label={trigger ? undefined : label}
      aria-expanded={open}
      data-testid={testId}
      onClick={() => setOpen(!open)}
      className={trigger ? cx(action, open && "bg-primary-soft text-primary") : cx("inline-grid size-8 flex-none cursor-pointer place-items-center rounded-ctl text-[17px]", open ? "bg-primary-soft text-primary" : "text-muted hover:bg-surface-2 hover:text-fg")}
    >
      {trigger ?? <Glyph name="moreDots" />}
      {trigger ? <Glyph name={open ? "chevronUp" : "chevronDown"} /> : null}
    </button>
  );
  return (
    <span
      data-more=""
      className="relative flex-none"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.preventDefault();
        e.stopPropagation();
        close(e.currentTarget);
      }}
    >
      {trigger ? button : <Tip label={label} align="end" className="[--hc-tip-max:200px]">{button}</Tip>}
      {open ? (
        <div ref={panel} role="group" aria-label={label} data-testid={`${testId}-panel`} className={cx("absolute z-10 flex flex-col gap-1 rounded-card border border-line-strong bg-surface p-2 whitespace-normal shadow-dialog", up ? "bottom-full mb-2" : "top-full mt-2")} style={{ width, right: -over }}>
          {typeof children === "function" ? children(close) : children}
        </div>
      ) : null}
    </span>
  );
}

/** One or two capital letters: Enter or leaving the field keeps them, Esc puts the old ones back. */
function LetterField({ t, value, onCommit }: { t: Translate; value: string; onCommit: (next: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const keep = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <label className="flex min-h-8 items-center justify-between gap-3 px-2 text-muted">
      {t("main.drawingEdit.section.bar.letter")}
      <input
        type="text"
        value={draft ?? value}
        maxLength={2}
        data-testid="sheet-bar-letter"
        {...applyingField(draft !== null && draft !== value)}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => setDraft(e.currentTarget.value.toUpperCase())}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            keep();
          } else if (e.key === "Escape" && draft !== null) {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
          }
        }}
        className="h-7 w-14 rounded-ctl border border-line-strong bg-transparent px-2 text-center text-[13px] font-semibold text-fg outline-none focus:border-primary"
      />
    </label>
  );
}

/** At a section with a bend: the way back to a straight line, and what such a section does not take. */
const BendRows = ({ t, edit, view, close }: { t: Translate; edit: DrawingEdit; view: DrawingView; close: (from: Element) => void }) => (
  <>
    <button
      type="button"
      data-testid="sheet-bar-unbend"
      className={row}
      onClick={(e) => {
        close(e.currentTarget);
        edit.section.unbend(view.id);
      }}
    >
      {t("main.drawingEdit.section.bar.unbend")}
    </button>
    <p className="m-0 px-2 py-1 text-[11.5px] leading-[1.35] text-muted">{t("main.drawingEdit.section.bar.bentNote")}</p>
  </>
);

/** The line of a section or the circle of a detail is chosen. */
export function MarkPart({ t, edit, view, scene }: { t: Translate; edit: DrawingEdit; view: DrawingView; scene: SheetScene }) {
  const { section } = edit;
  const held = view.kind === "section" ? view.cut?.legs.some((l) => l.hold) === true || view.cut?.bend?.hold !== undefined || view.cut?.bend?.toHold !== undefined : view.circle?.hold !== undefined;
  const lost = scene.cuts?.get(view.id)?.states.includes("lost") === true;
  return (
    <>
      <b className={BAR_NAME} data-testid="sheet-bar-name">{viewTitle(t, view, scene)}</b>
      {lost ? (
        <>
          <span className="text-destructive">{t("main.drawingEdit.bar.lost")}</span>
          <button type="button" data-testid="sheet-bar-free" className={link} onClick={() => section.free(view.id)}>
            {t("main.drawingEdit.section.bar.release")}
          </button>
        </>
      ) : null}
      {view.kind === "section" ? (
        <>
          {separator}
          <HalfCheck t={t} edit={edit} view={view} />
          <button type="button" data-testid="sheet-bar-flip" className={action} onClick={() => section.flip(view.id)}>
            <span aria-hidden="true" className="text-[17px]">
              <Glyph name="flip" />
            </span>
            {t("main.drawingEdit.section.bar.flip")}
          </button>
        </>
      ) : (
        <DetailScale t={t} edit={edit} view={view} scene={scene} />
      )}
      <More label={t("main.drawingEdit.bar.more")} width={210} testId="sheet-bar-more">
        {(close) => (
          <>
            <LetterField t={t} value={view.letter ?? ""} onCommit={(letter) => section.setLetter(view.id, letter)} />
            {view.kind === "section" && !lost ? <HalfRows t={t} edit={edit} view={view} /> : null}
            {view.cut?.bend ? <BendRows t={t} edit={edit} view={view} close={close} /> : null}
            {/* A half section has one straight line. */}
            {view.kind === "section" && !view.cut?.half && !view.cut?.bend ? (
              <button type="button" data-testid="sheet-bar-step" className={row} onClick={() => section.addStep(view.id)}>
                {t("main.drawingEdit.section.bar.step")}
              </button>
            ) : null}
            {held && !lost ? (
              <button type="button" data-testid="sheet-bar-free" className={row} onClick={() => section.free(view.id)}>
                {t("main.drawingEdit.section.bar.release")}
              </button>
            ) : null}
          </>
        )}
      </More>
    </>
  );
}

const scaleWord = (s: DrawingScale): string => `${s.paper} : ${s.model}`;
const sameScale = (a: DrawingScale, b: DrawingScale): boolean => Math.abs(factorOf(a) - factorOf(b)) < 1e-9;

/** The scale of a view as a button with a list. `sheet`: the view can also go by the scale of the sheet, which is this one. */
function ScaleButton({ t, label, now, scales, sheet, onPick }: { t: Translate; label: string; now: DrawingScale | null; scales: readonly DrawingScale[]; sheet?: DrawingScale; onPick: (scale: DrawingScale | null) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const word = now ? scaleWord(now) : t("main.drawingEdit.views.bar.sheetScale");
  const item = (scale: DrawingScale | null) => {
    const checked = scale && now ? sameScale(scale, now) : scale === now;
    return (
      <MenuItem
        key={scale ? scaleWord(scale) : "sheet"}
        role="menuitemradio"
        checked={checked}
        initial={checked}
        label={scale ? scaleWord(scale) : `${t("main.drawingEdit.views.bar.sheetScale")} (${scaleWord(sheet!)})`}
        testId={`sheet-bar-scale-${scale ? `${scale.paper}-${scale.model}` : "sheet"}`}
        onSelect={() => {
          setAnchor(null);
          button.current?.focus();
          if (!checked) onPick(scale);
        }}
      />
    );
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-label={`${label}: ${word}`}
        data-testid="sheet-bar-scale"
        onClick={() => setAnchor(anchor ? null : button.current)}
        className={cx(action, "text-muted tabular-nums", anchor && "bg-primary-soft text-primary")}
      >
        {word}
        <Glyph name="chevronDown" />
      </button>
      {anchor ? (
        <FloatingMenu
          anchor={{ el: anchor }}
          label={label}
          width={sheet ? 240 : 150}
          testId="sheet-bar-scales"
          onClose={(back) => {
            setAnchor(null);
            if (back) button.current?.focus();
          }}
        >
          {sheet ? item(null) : null}
          {scales.map(item)}
        </FloatingMenu>
      ) : null}
    </>
  );
}

/** A detail always has a scale of its own. */
const DetailScale = ({ t, edit, view, scene }: { t: Translate; edit: DrawingEdit; view: DrawingView; scene: SheetScene }) =>
  view.kind === "detail" && view.scale ? <ScaleButton t={t} label={t("main.drawingEdit.section.bar.scale")} now={view.scale} scales={detailScales(scene.scale, view.scale)} onPick={(scale) => scale && edit.section.setScale(view.id, scale)} /> : null;

/** A pictorial or an auxiliary view goes by the sheet until it gets a scale of its own. */
function OwnScaleRow({ t, edit, view, scene }: { t: Translate; edit: DrawingEdit; view: DrawingView; scene: SheetScene }) {
  const now = view.scale ?? null, scales = now && !SCALES.some((s) => sameScale(s, now)) ? [...SCALES, now].sort((a, b) => factorOf(b) - factorOf(a)) : SCALES;
  return (
    <span className="flex min-h-8 items-center justify-between gap-2 pl-2 text-muted">
      {t("main.drawingEdit.views.bar.scale")}
      <ScaleButton t={t} label={t("main.drawingEdit.views.bar.scale")} now={now} scales={scales} sheet={scene.scale} onPick={(scale) => edit.views.setScale(view.id, scale)} />
    </span>
  );
}

/** What a chosen view offers besides its own check marks. */
export function ViewPart({ t, edit, view, scene, input }: { t: Translate; edit: DrawingEdit; view: DrawingView; scene: SheetScene; input: SheetInput }) {
  const parts = input.answers.bodies.length > 1, ownScale = view.kind === "auxiliary" || view.kind === "pictorial";
  return (
    <>
      {view.kind === "auxiliary" ? <SlantedNote t={t} /> : null}
      {view.kind === "section" ? (
        <>
          <HalfCheck t={t} edit={edit} view={view} />
          <WholeList t={t} edit={edit} input={input} />
        </>
      ) : null}
      {view.kind === "pictorial" ? (parts || view.explode ? <ExplodePart t={t} edit={edit} view={view} /> : null) : null}
      {view.kind === "pictorial" || view.kind === "detail" || view.brokenOut ? null : <BreakPart t={t} edit={edit} view={view} />}
      <DetailScale t={t} edit={edit} view={view} scene={scene} />
      <More label={t("main.drawingEdit.bar.more")} width={ownScale ? 260 : 210} testId="sheet-bar-more">
        {(close) => (
          <>
            {view.cut?.half ? (
              <>
                <HalfRows t={t} edit={edit} view={view} />
                <button type="button" data-testid="sheet-bar-flip" className={row} onClick={() => edit.section.flip(view.id)}>
                  {t("main.drawingEdit.section.bar.flip")}
                </button>
              </>
            ) : null}
            {view.cut?.bend ? <BendRows t={t} edit={edit} view={view} close={close} /> : null}
            {ownScale ? <OwnScaleRow t={t} edit={edit} view={view} scene={scene} /> : null}
            <ThreadsCheck t={t} edit={edit} view={view} />
            {view.explode?.guides ? <GuideList t={t} edit={edit} view={view} input={input} /> : null}
          </>
        )}
      </More>
    </>
  );
}

/** The bodies the sections of the drawing leave whole, to be cut again. Nothing when there are none. */
function WholeList({ t, edit, input }: { t: Translate; edit: DrawingEdit; input: SheetInput }) {
  const entries = input.answers.bodies;
  const whole = entries.length < 2 ? [] : wholeOnSheet(input.drawing, input.sheet, entries);
  if (whole.length === 0) return null;
  const names = whole.map((entry) => entries[entry]?.name ?? "");
  const label = (i: number): string => (names.filter((n) => n === names[i]).length === 1 ? names[i]! : `${names[i]} (${names.slice(0, i + 1).filter((n) => n === names[i]).length})`);
  return (
    <More label={t("main.drawingEdit.section.bar.kept")} trigger={t("main.drawingEdit.section.bar.kept")} width={240} testId="sheet-bar-kept">
      <div className="flex max-h-[200px] flex-col gap-1.5 overflow-y-auto px-2 py-1">
        {whole.map((entry, i) => (
          <Checkbox key={entry} tone="text" checked data-testid={`sheet-bar-kept-${entry}`} onChange={() => edit.section.keepWhole(entry, false)} label={label(i)} />
        ))}
      </div>
      <p className="m-0 border-t border-line px-2 pt-1.5 text-[11.5px] leading-[1.35] text-muted">{t("main.drawingEdit.section.bar.keptNote")}</p>
    </More>
  );
}

/** A cut face is chosen: its body can be left whole, with all of the same number when there is a parts list. */
export function FacePart({ t, edit, entry, input, sheet }: { t: Translate; edit: DrawingEdit; entry: number; input: SheetInput; sheet: DrawingSheet }) {
  const [same, setSame] = useState(false);
  const body = input.answers.bodies[entry];
  if (!body) return null;
  const part = input.parts?.rows.find((r) => r.part !== undefined && r.number !== undefined && r.count > 1 && r.bodies.includes(body.body));
  // A sheet of one body alone always cuts it, or it would show nothing.
  const alone = input.answers.bodies.length < 2 && targetOfSheet(input.drawing, sheet).kind === "body";
  return (
    <>
      <b className={BAR_NAME} data-testid="sheet-bar-name">{body.name}</b>
      {alone ? null : (
        <>
          {part ? <Checkbox tone="text" data-testid="sheet-bar-same" checked={same} onChange={setSame} label={t("main.drawingEdit.section.bar.same", { number: part.number! })} /> : null}
          <button type="button" data-testid="sheet-bar-keep" className={link} onClick={() => edit.section.keepWhole(entry, true, same)}>
            {t("main.drawingEdit.section.bar.keep")}
          </button>
        </>
      )}
    </>
  );
}

/** Whether the bar of this view stands below it, where it covers neither its name nor its numbers. */
export const barBelow = (view: Pick<DrawingView, "kind"> | undefined): boolean => view !== undefined && isDerivedKind(view.kind);
