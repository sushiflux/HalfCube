// What the small bar of the sheet offers for the special views: how deep a broken-out place goes, whether a section reaches only to the axis, several breaks, how far the
// parts of an exploded view are moved apart, and whether a view shows threads.
import { useEffect, useRef, useState, type ReactElement } from "react";
import { bodyRefKey } from "../../../../document/drawing-places.ts";
import type { DrawingBodyRef, DrawingView } from "../../../../document/types.ts";
import { parseValueInput } from "../../../../document/expression-input.ts";
import { lengthUnitInfo, lengthUnitOf } from "../../../../document/units.ts";
import type { SheetInput } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Tip } from "../../../../ui/Tip.tsx";
import { RangeSlider } from "../../../../ui/RangeSlider.tsx";
import { ValueField } from "../../../../ui/ValueField.tsx";
import type { DrawingEdit } from "../edit/use-drawing-edit.ts";
import { breakCount } from "./breaks.ts";

const link = "cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline";
const name = "inline-flex min-h-8 min-w-0 items-center whitespace-normal [overflow-wrap:anywhere]";
const row = "flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-ctl px-2 text-left font-medium hover:bg-surface-2 disabled:cursor-default disabled:text-muted disabled:hover:bg-transparent";

/** The depth of a broken-out place, from the front of the parts: typed, or taken from an edge that is clicked. */
export function BrokenOutPart({ t, edit, view, index, input }: { t: Translate; edit: DrawingEdit; view: DrawingView; index: number; input: SheetInput }) {
  const { views } = edit, { settings, decimalComma } = input.format;
  const [draft, setDraft] = useState<string | null>(null);
  const depth = views.depthOf(view.id, index), shown = depth === null ? "" : input.words.number(depth);
  const read = draft === null ? null : parseValueInput(draft, { kind: "length", settings, decimalComma });
  const wrong = read !== null && !read.ok;
  const keep = () => {
    if (draft === null) return;
    if (read?.ok && draft !== shown) views.setDepth(view.id, index, read.value.value);
    setDraft(null);
  };
  const hung = view.brokenOut?.[index]?.depthHold !== undefined;
  return (
    <>
      <b className={name} data-testid="sheet-bar-name">{t("main.drawingEdit.views.bar.brokenOut")}</b>
      <span className="text-muted">{t("main.drawingEdit.views.bar.depth")}</span>
      <ValueField
        value={draft ?? shown}
        unit={lengthUnitInfo(lengthUnitOf(settings)).label}
        label={t("main.drawingEdit.views.bar.depthLabel")}
        data-testid="sheet-bar-depth"
        active={draft !== null}
        invalid={wrong}
        disabled={depth === null}
        title={wrong ? t("main.drawingEdit.views.refused.number") : undefined}
        onChange={setDraft}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (!wrong) keep();
          } else if (e.key === "Escape" && draft !== null) {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
          }
        }}
      />
      <button type="button" data-testid="sheet-bar-depth-edge" aria-pressed={hung} className={link} onClick={() => views.pickDepth(view.id, index)}>
        {t(hung ? "main.drawingEdit.views.bar.otherEdge" : "main.drawingEdit.views.bar.toEdge")}
      </button>
      <button type="button" data-testid="sheet-bar-redraw" className={link} onClick={() => views.redraw(view.id, index)}>
        {t("main.drawingEdit.views.bar.redraw")}
      </button>
    </>
  );
}

const isStraight = (view: DrawingView): boolean => view.cut?.legs.length === 1;

/** What a section with a bend does not take stays in sight and says why on hover and focus. */
const Locked = ({ t, children }: { t: Translate; children: ReactElement }) => (
  <Tip label={t("main.drawingEdit.section.bar.bentLocked")} fixed>
    {children}
  </Tip>
);

/** The check mark at a straight section. One with steps has none: there is no one axis it could end at. */
export function HalfCheck({ t, edit, view }: { t: Translate; edit: DrawingEdit; view: DrawingView }) {
  if (view.cut?.bend) {
    return (
      <Locked t={t}>
        <Checkbox tone="text" data-testid="sheet-bar-half" aria-disabled checked={false} onChange={() => undefined} className="cursor-default! opacity-60 [&>input]:cursor-default" label={t("main.drawing.sheet.halfSection")} />
      </Locked>
    );
  }
  return isStraight(view) ? <Checkbox tone="text" data-testid="sheet-bar-half" checked={view.cut?.half !== undefined} onChange={(on) => edit.views.half(view.id, on)} label={t("main.drawing.sheet.halfSection")} /> : null;
}

/** Which half is open and where the axis lies, in the panel of the bar. */
export function HalfRows({ t, edit, view }: { t: Translate; edit: DrawingEdit; view: DrawingView }) {
  if (!isStraight(view) || view.cut?.bend) return null;
  const off = view.cut?.half === undefined;
  return (
    <>
      <button type="button" data-testid="sheet-bar-half-side" disabled={off} className={row} onClick={() => edit.views.otherHalf(view.id)}>
        {t("main.drawingEdit.views.bar.otherHalf")}
      </button>
      <button type="button" data-testid="sheet-bar-half-axis" disabled={off} className={row} onClick={() => edit.views.pickAxis(view.id)}>
        {t("main.drawingEdit.views.bar.axis")}
      </button>
    </>
  );
}

/** Shortening a view: the suggestion of the program, one more place by hand, and back to the whole view. */
export function BreakPart({ t, edit, view }: { t: Translate; edit: DrawingEdit; view: DrawingView }) {
  const count = breakCount(view.shorten);
  if (view.cut?.bend && count === 0) {
    return (
      <Locked t={t}>
        <button type="button" data-testid="sheet-bar-shorten" aria-disabled className="cursor-default rounded-sm px-1 font-semibold text-muted">
          {t("main.drawingEdit.section.bar.shorten")}
        </button>
      </Locked>
    );
  }
  if (count === 0) {
    return (
      <button type="button" data-testid="sheet-bar-shorten" aria-pressed={false} className={link} onClick={() => edit.section.shorten(view.id, true)}>
        {t("main.drawingEdit.section.bar.shorten")}
      </button>
    );
  }
  return (
    <>
      <span className="text-muted" data-testid="sheet-bar-breaks">{count === 1 ? t("main.drawingEdit.views.bar.breakOne") : t("main.drawingEdit.views.bar.breakMany", { count })}</span>
      <button type="button" data-testid="sheet-bar-break-more" className={link} onClick={() => edit.views.start("break", view.id)}>
        {t("main.drawingEdit.views.bar.breakMore")}
      </button>
      <button type="button" data-testid="sheet-bar-shorten" aria-pressed className={link} onClick={() => edit.section.shorten(view.id, false)}>
        {t("main.drawingEdit.section.bar.full")}
      </button>
    </>
  );
}

const STEP = 5;
const slideKey = (key: string, value: number | null): number | null => {
  const now = value ?? 0;
  const to: Record<string, number> = { ArrowLeft: now - STEP, ArrowDown: now - STEP, ArrowRight: now + STEP, ArrowUp: now + STEP, PageDown: now - 25, PageUp: now + 25, Home: 0, End: 100 };
  return to[key] === undefined ? null : Math.min(100, Math.max(0, to[key]));
};

/** A pictorial view of several parts: together or apart, how far, and whether thin lines show the ways. */
export function ExplodePart({ t, edit, view }: { t: Translate; edit: DrawingEdit; view: DrawingView }) {
  const { views } = edit, { explode } = view, held = useRef(false);
  const amount = views.slide?.view === view.id ? views.slide.amount : (explode?.amount ?? 0), percent = Math.round(amount * 100);
  return (
    <>
      <Checkbox tone="text" data-testid="sheet-bar-explode" checked={explode !== undefined} onChange={(on) => views.setExplode(view.id, on ? {} : null)} label={t("main.drawingEdit.views.bar.explode")} />
      {explode ? (
        <>
          <span
            className="w-[150px] flex-none"
            onPointerDownCapture={() => (held.current = true)}
            onPointerUp={() => {
              held.current = false;
              views.endSlide();
            }}
            onPointerCancel={() => {
              held.current = false;
              views.endSlide();
            }}
            onBlur={() => views.endSlide()}
          >
            <RangeSlider min={0} max={100} step={1} value={percent} label={t("main.drawingEdit.views.bar.amount")} valueText={`${percent} %`} testId="sheet-bar-amount" onChange={(value) => views.slideTo(view.id, value / 100, held.current)} keyValue={slideKey} />
          </span>
          <span className="w-[42px] text-right text-muted tabular-nums" data-testid="sheet-bar-percent">{percent} %</span>
          <Checkbox tone="text" data-testid="sheet-bar-guides" checked={explode.guides === true} onChange={(guides) => views.setExplode(view.id, { guides })} label={t("main.drawingEdit.views.bar.guides")} />
        </>
      ) : null}
    </>
  );
}

/** The thin lines of an exploded view one by one, each named after the bodies that came along it. */
export function GuideList({ t, edit, view, input }: { t: Translate; edit: DrawingEdit; view: DrawingView; input: SheetInput }) {
  const { guideWays, setExplode } = edit.views, { explode } = view;
  const [ways, setWays] = useState<readonly (readonly DrawingBodyRef[])[] | null>(null);
  useEffect(() => {
    let current = true;
    void guideWays().then((found) => {
      if (current) setWays(found);
    });
    return () => {
      current = false;
    };
  }, [guideWays]);
  const keyOf = (r: DrawingBodyRef) => bodyRefKey(r.body, r.path);
  const nameOf = (r: DrawingBodyRef): string => input.answers.bodies.find((b) => bodyRefKey(b.body, b.path) === keyOf(r))?.name ?? "";
  const without = new Set((explode?.noGuide ?? []).map(keyOf));
  const names = (ways ?? []).map((bodies) => bodies.map(nameOf).join(", "));
  const label = (i: number): string => (names.filter((n) => n === names[i]).length === 1 ? names[i]! : `${names[i]} (${names.slice(0, i + 1).filter((n) => n === names[i]).length})`);
  const show = (bodies: readonly DrawingBodyRef[], on: boolean) => {
    const own = new Set(bodies.map(keyOf)), rest = (explode?.noGuide ?? []).filter((r) => !own.has(keyOf(r)));
    setExplode(view.id, { noGuide: on ? rest : [...rest, ...bodies] });
  };
  return (
    // With no line to see there is no heading over nothing; the room stays, so the window keeps its size.
    <div role="group" aria-label={t("main.drawingEdit.views.bar.guidesOf")} className={ways?.length === 0 ? "invisible border-t border-line pt-1.5" : "border-t border-line pt-1.5"}>
      <p className="m-0 px-2 pb-1 text-[11.5px] text-muted">{t("main.drawingEdit.views.bar.guidesOf")}</p>
      <div className="flex max-h-[180px] min-h-8 flex-col gap-1.5 overflow-y-auto px-2 py-1" data-testid="sheet-bar-guide-list">
        {(ways ?? []).map((bodies, i) => (
          <Checkbox key={bodies.map(keyOf).join("|")} tone="text" data-testid={`sheet-bar-guide-${i}`} checked={!bodies.every((r) => without.has(keyOf(r)))} onChange={(on) => show(bodies, on)} label={label(i)} />
        ))}
      </div>
    </div>
  );
}

/** Whether a view shows the threads of its holes. */
export const ThreadsCheck = ({ t, edit, view }: { t: Translate; edit: DrawingEdit; view: DrawingView }) => (
  <span className="flex min-h-8 items-center px-2">
    <Checkbox tone="text" data-testid="sheet-bar-threads" checked={view.noThreads !== true} onChange={(on) => edit.views.showThreads(view.id, on)} label={t("main.drawingEdit.views.bar.threads")} />
  </span>
);

/** The word under the name of a view that looks at a slanted face. */
export const SlantedNote = ({ t }: { t: Translate }) => (
  <span className="inline-flex items-center gap-1.5 text-muted">
    <Glyph name="viewAuxiliary" />
    {t("main.drawingEdit.views.bar.slanted")}
  </span>
);
