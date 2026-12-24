// The small window of the tool "Verbinden", at the top left of the view: the kind first (Fest, Drehen and Schieben with their names, the four rarer ones under
// "Mehr", each with one sentence), then the two points as numbered steps, then the other position, "Wie gebaut", "Abbrechen" and "Verbinden". Its size never
// changes while it is open: the steps keep one line each and the line under them has room for two lines of a note, so nothing below moves when a note comes or goes.
import { useEffect, useRef, type KeyboardEvent } from "react";
import type { Translate } from "../../i18n/core.ts";
import { Button } from "../../ui/Button.tsx";
import { CornerTabFrame, CornerTabHeader } from "../../ui/CornerTabFrame.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { JointPoint } from "./pick.ts";
import { MAIN_KINDS, MORE_KINDS, stepOf, type JointKind, type JointToolState } from "./session.ts";

export const KIND_GLYPH: Readonly<Record<JointKind, GlyphName>> = {
  rigid: "jointRigid",
  revolute: "jointRevolute",
  slider: "jointSlider",
  cylindrical: "jointCylindrical",
  pinSlot: "jointPinSlot",
  planar: "jointPlanar",
  ball: "jointBall",
};

export interface JointWindowProps {
  t: Translate;
  state: JointToolState;
  /** The line under the steps: a note in the tone it has, or a quiet hint. */
  message: { text: string; tone: "hint" | "warning" | "error" };
  onKind: (kind: JointKind) => void;
  onMore: (open: boolean) => void;
  onFlip: () => void;
  onAsBuilt: () => void;
  onCancel: () => void;
  onCreate: () => void;
}

const pointText = (t: Translate, p: JointPoint): string =>
  t(p.what === "face" ? "steps.joint.pointFace" : p.what === "edge" ? "steps.joint.pointEdge" : "steps.joint.pointVertex", { part: p.partName });

const SEGMENT = "relative inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap px-2.5 text-[13.5px] outline-offset-[-3px]";

function KindSegment({ on, first, glyph, label, tip, onClick, more, testId, expanded }: { on: boolean; first: boolean; glyph: GlyphName | null; label: string; tip: string; onClick: () => void; more?: boolean; testId: string; expanded?: boolean }) {
  return (
    <Tip label={tip} side="bottom">
      <button
        type="button"
        role={more ? undefined : "radio"}
        aria-checked={more ? undefined : on}
        aria-haspopup={more ? "menu" : undefined}
        aria-expanded={more ? expanded : undefined}
        data-testid={testId}
        data-on={on ? "" : undefined}
        onClick={onClick}
        className={cx(SEGMENT, !first && "border-l border-line", on ? "bg-primary-soft font-semibold text-fg" : "font-medium text-muted hover:bg-surface-2 hover:text-fg")}
      >
        {glyph ? (
          <span aria-hidden="true" className="flex text-[20px]">
            <Glyph name={glyph} />
          </span>
        ) : null}
        {/* The bold width is held by an invisible copy, so choosing a kind never moves the others. */}
        <span data-label={label} className="inline-grid max-w-32 overflow-hidden text-ellipsis after:invisible after:h-0 after:overflow-hidden after:font-semibold after:content-[attr(data-label)]">
          {label}
        </span>
        {more ? (
          <span aria-hidden="true" className="flex text-[13px] text-muted">
            <Glyph name="chevronDown" />
          </span>
        ) : null}
        {on ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[3px] bg-primary" /> : null}
      </button>
    </Tip>
  );
}

function MoreMenu({ t, kind, onKind, onClose }: { t: Translate; kind: JointKind; onKind: (kind: JointKind) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  // The focus goes to the chosen kind once, when the menu opens.
  const first = useRef(Math.max(0, MORE_KINDS.indexOf(kind as (typeof MORE_KINDS)[number])));
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    items.current[first.current]?.focus();
    const away = (e: PointerEvent) => {
      const el = box.current;
      if (el && !el.contains(e.target as Node) && !(e.target as HTMLElement).closest?.("[data-testid='joint-kind-more']")) close.current();
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, []);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = items.current.findIndex((el) => el === document.activeElement);
    const go = (n: number) => items.current[(n + MORE_KINDS.length) % MORE_KINDS.length]?.focus();
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(MORE_KINDS.length - 1);
    else if (e.key === "Escape") onClose();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div
      ref={box}
      role="menu"
      aria-label={t("steps.joint.moreMenu")}
      data-testid="joint-more-menu"
      onKeyDown={onKeyDown}
      className="absolute top-10 right-0 z-10 w-80 overflow-hidden rounded-ctl border border-line-strong bg-surface py-1 text-fg shadow-[0_4px_12px_rgb(0_0_0/0.16)]"
    >
      {MORE_KINDS.map((k, i) => (
        <button
          key={k}
          ref={(el) => {
            items.current[i] = el;
          }}
          type="button"
          role="menuitemradio"
          aria-checked={kind === k}
          tabIndex={-1}
          data-testid={`joint-kind-${k}`}
          onClick={() => onKind(k)}
          className={cx("relative flex min-h-[46px] w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left text-[13px] font-medium outline-offset-[-3px] hover:bg-surface-2", kind === k && "bg-primary-soft")}
        >
          {kind === k ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
          <span aria-hidden="true" className="grid w-[22px] place-items-center text-[22px]">
            <Glyph name={KIND_GLYPH[k]} />
          </span>
          <span className="min-w-0 flex-1">
            {t(`steps.joint.kind.${k}`)}
            <small className="line-clamp-2 block text-[12px] leading-4 text-muted">{t(`steps.joint.kindTip.${k}`)}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

function StepRow({ n, title, point, now, t }: { n: number; title: string; point: JointPoint | null; now: boolean; t: Translate }) {
  return (
    <li
      data-testid={`joint-step-${n}`}
      data-now={now ? "" : undefined}
      data-done={point ? "" : undefined}
      aria-current={now ? "step" : undefined}
      className={cx("relative grid grid-cols-[22px_1fr] items-center gap-2.5 border-b border-line py-2 pr-2 pl-2.5 text-[13px] leading-[18px]", now ? "bg-primary-soft text-fg" : point ? "text-fg" : "text-muted")}
    >
      {now ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
      <span
        aria-hidden="true"
        className={cx(
          "grid size-[22px] place-items-center rounded-full border-[1.5px] text-[12px] font-semibold",
          point ? "border-primary bg-primary text-[14px] text-on-primary" : now ? "border-primary text-fg" : "border-line-strong text-muted",
        )}
      >
        {point ? <Glyph name="check" /> : n}
      </span>
      <span className="min-w-0">
        <b className="block font-semibold text-fg">{title}</b>
        <span className="block truncate">{point ? pointText(t, point) : now ? t("steps.joint.stepNow") : t("steps.joint.stepLater")}</span>
        {point ? <span className="sr-only">{t("steps.joint.stepDone")}</span> : null}
      </span>
    </li>
  );
}

export function JointWindow({ t, state, message, onKind, onMore, onFlip, onAsBuilt, onCancel, onCreate }: JointWindowProps) {
  const step = stepOf(state);
  const ready = step === 3 && state.preview.state === "ready";
  const rare = (MORE_KINDS as readonly JointKind[]).includes(state.kind) ? state.kind : null;
  const title = t("steps.joint.title");
  return (
    <div className="absolute top-[calc(var(--view-top,0px)+var(--badge-clear,2.5rem))] left-3.5 z-[5] w-[468px] max-w-[calc(100%-1.75rem)]">
      <CornerTabFrame
        role="dialog"
        aria-label={title}
        data-overlay=""
        data-testid="joint-window"
        onKeyDown={(e) => {
          // Typing in the window never reaches the shortcuts of the program behind it; Esc and Enter are the tool's own.
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            if (state.more) onMore(false);
            else onCancel();
          }
        }}
      >
        <CornerTabHeader action={{ kind: "close", label: t("steps.joint.closeWindow"), onClick: onCancel, testId: "joint-close" }} contentClassName="gap-2 px-4">
          <span aria-hidden="true" className="flex text-[18px]">
            <Glyph name="fnJoint" />
          </span>
          <h2 className="text-[15px] font-semibold">{title}</h2>
        </CornerTabHeader>
        <div className="grid gap-3.5 px-4 pt-3.5 pb-4 text-[13.5px] leading-5">
          <div className="flex items-center gap-2.5">
            <span className="w-[34px] font-medium text-muted">{t("steps.joint.kindLabel")}</span>
            <div className="relative flex-none">
              <div role="radiogroup" aria-label={t("steps.joint.kindGroup")} data-testid="joint-kinds" className="inline-flex overflow-hidden rounded-ctl border border-line-strong bg-surface">
                {MAIN_KINDS.map((k, i) => (
                  <KindSegment key={k} on={state.kind === k} first={i === 0} glyph={KIND_GLYPH[k]} label={t(`steps.joint.kind.${k}`)} tip={`${t(`steps.joint.kind.${k}`)}: ${t(`steps.joint.kindTip.${k}`)}`} onClick={() => onKind(k)} testId={`joint-kind-${k}`} />
                ))}
                <KindSegment
                  on={rare !== null}
                  first={false}
                  glyph={rare ? KIND_GLYPH[rare] : null}
                  label={rare ? t(`steps.joint.kind.${rare}`) : t("steps.joint.more")}
                  tip={t("steps.joint.moreTip")}
                  onClick={() => onMore(!state.more)}
                  more
                  expanded={state.more}
                  testId="joint-kind-more"
                />
              </div>
              {state.more ? <MoreMenu t={t} kind={state.kind} onKind={onKind} onClose={() => onMore(false)} /> : null}
            </div>
          </div>
          <ol className="m-0 grid list-none border-t border-line p-0">
            <StepRow n={1} title={t("steps.joint.stepMoving")} point={state.moving} now={step === 1} t={t} />
            <StepRow n={2} title={t("steps.joint.stepTarget")} point={state.target} now={step === 2} t={t} />
          </ol>
          <p
            role="status"
            data-testid="joint-message"
            data-tone={message.tone}
            className={cx("-mt-1 line-clamp-2 min-h-9 text-[13px] leading-[18px] select-text", message.tone === "error" ? "text-error" : message.tone === "warning" ? "text-warning" : "text-muted")}
          >
            {message.text}
          </p>
          <div className="flex items-center gap-2">
            <Tip label={t("steps.joint.flipTip")} side="bottom">
              <Button aria-label={t("steps.joint.flip")} disabled={step !== 3 || state.busy} onClick={onFlip} data-testid="joint-flip" data-enter-connects="" aria-pressed={state.flip} className="w-9 px-0">
                <span aria-hidden="true" className="flex text-[18px]">
                  <Glyph name="flip" />
                </span>
              </Button>
            </Tip>
            <Tip label={t("steps.joint.asBuiltTip")} side="bottom">
              <Button disabled={step !== 3 || state.busy} onClick={onAsBuilt} data-testid="joint-as-built" data-enter-connects="" aria-pressed={state.asBuilt} className={cx("relative", state.asBuilt && "bg-primary-soft")}>
                {t("steps.joint.asBuilt")}
                {state.asBuilt ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[3px] rounded-b-ctl bg-primary" /> : null}
              </Button>
            </Tip>
            <span className="flex-1" />
            <Button onClick={onCancel} data-testid="joint-cancel">
              {t("common.cancel")}
            </Button>
            {ready || state.busy ? (
              <Button variant="primary" loading={state.busy} onClick={onCreate} data-testid="joint-create">
                {t("steps.joint.create")}
              </Button>
            ) : (
              <Tip label={step === 3 ? t("steps.joint.computing") : t("steps.joint.createWaiting")} side="bottom">
                <Button variant="primary" disabled onClick={onCreate} data-testid="joint-create">
                  {t("steps.joint.create")}
                </Button>
              </Tip>
            )}
          </div>
        </div>
      </CornerTabFrame>
    </div>
  );
}
