// The bar of a chosen connection, at the top left of the view under the context badge: its symbol, name and kind, a slider and a value per value it can move by,
// "Ruhelage", "Bewegung prüfen" and "Abspielen". The parts follow the slider live; the new position is written on release or Enter, one undo step each, and Esc
// while dragging or typing puts everything back. While the motion is checked or played a progress line with "Abbrechen" lies over the buttons in the same room,
// and one quiet line under the bar keeps its height for what happened (a stop at a limit, the result of a check, a wrong value), so nothing moves. In the
// animation workspace the same bar makes movements: it has no check and no playing of its own, and its head says which movement a change is.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { ValueRange } from "../../assembly/joint-drive.ts";
import { valueKindsOf } from "../../assembly/joint-drive.ts";
import type { ValueKind } from "../../assembly/joint-types.ts";
import { jointsOf } from "../../document/joints.ts";
import type { HalfCubeDocument, LengthUnit } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { KIND_GLYPH } from "../../steps/joint/JointWindow.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { ValueField } from "../../ui/ValueField.tsx";
import { fieldText, numberText, readNumber, storedNumber, valueText } from "./joint-motion-text.ts";
import type { JointMotion, PlaySettings } from "./use-joint-motion.ts";
import { restOf } from "./use-joint-motion.ts";

const BUTTON =
  "relative inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-ctl border border-line-strong bg-surface px-3.5 text-[13.5px] font-medium whitespace-nowrap text-fg select-none hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-3 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-surface";

export interface JointBarProps {
  t: Translate;
  doc: HalfCubeDocument;
  motion: JointMotion;
  unit: LengthUnit;
  unitLabel: string;
  decimalComma: boolean;
  /**
   * The animation workspace: `motion.joint` carries the values at the play head, `rest` those of the model ("Ruhelage" goes back to them); check and playing are not
   * offered. Every change names the value it is about: `drag` while its slider is dragged, `set` on release or Enter, `step` for an arrow key; `note` says which
   * movement a change of that value is.
   */
  animation?: { rest: readonly number[]; note: (index: number) => string; drag: (index: number, value: number) => void; set: (index: number, value: number) => void; step: (index: number, value: number) => void };
}

/** The name of each value: "Winkel", "Weg", numbered when a kind has two of the same. */
function valueNames(t: Translate, kinds: readonly ValueKind[]): string[] {
  return kinds.map((k, i) => {
    const what = t(k === "angle" ? "steps.joint.motion.valueAngle" : "steps.joint.motion.valueLength");
    const same = kinds.filter((x) => x === k).length;
    return same > 1 ? t("steps.joint.motion.valueNumbered", { what, number: kinds.slice(0, i + 1).filter((x) => x === k).length }) : what;
  });
}

const snap = (value: number, kind: ValueKind): number => (kind === "angle" ? Math.round(value) : Math.round(value * 2) / 2);
const cut = (value: number, range: ValueRange): number => Math.min(range.max, Math.max(range.min, value));

interface SliderProps {
  label: string;
  valueLabel: string;
  shown: ValueRange;
  reachable: ValueRange;
  value: number;
  kind: ValueKind;
  disabled: boolean;
  testId: string;
  onDrag: (value: number) => void;
  onRelease: (value: number) => void;
  /** A value set by a key of the slider. */
  onStep: (value: number) => void;
  onCancel: () => void;
}

/** A thin track over the stretch shown, the stretch the value can take filled, a round thumb. Keyboard: arrows 1 step (Shift 10), Home and End to the limits. */
function MotionSlider({ label, valueLabel, shown, reachable, value, kind, disabled, testId, onDrag, onRelease, onStep, onCancel }: SliderProps) {
  const track = useRef<HTMLSpanElement>(null);
  const drag = useRef<{ value: number; cancelled: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const span = shown.max - shown.min || 1;
  const at = (v: number) => `${(((cut(v, shown) - shown.min) / span) * 100).toFixed(2)}%`;
  const free = { min: Math.max(shown.min, reachable.min), max: Math.min(shown.max, reachable.max) };
  const valueAt = (clientX: number): number => {
    const box = track.current!.getBoundingClientRect();
    const raw = shown.min + ((clientX - box.left) / Math.max(1, box.width)) * span;
    return cut(snap(raw, kind), { min: Math.max(shown.min, reachable.min), max: Math.min(shown.max, reachable.max) });
  };
  // Esc during a drag puts the parts back; the release then writes nothing.
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || !drag.current) return;
      e.preventDefault();
      e.stopPropagation();
      drag.current.cancelled = true;
      onCancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [dragging, onCancel]);
  const down = (e: PointerEvent<HTMLSpanElement>) => {
    if (disabled || e.button !== 0) return;
    // Without this the browser may start a drag or a selection of its own and cancel the pointer after the first step.
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    const v = valueAt(e.clientX);
    drag.current = { value: v, cancelled: false };
    setDragging(true);
    onDrag(v);
  };
  const move = (e: PointerEvent<HTMLSpanElement>) => {
    if (!drag.current || drag.current.cancelled) return;
    const v = valueAt(e.clientX);
    if (v === drag.current.value) return;
    drag.current.value = v;
    onDrag(v);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (d && !d.cancelled) onRelease(d.value);
  };
  // The system took the pointer away: the drag ends like Esc, nothing is written.
  const lost = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (d && !d.cancelled) onCancel();
  };
  const key = (e: KeyboardEvent<HTMLSpanElement>) => {
    if (disabled) return;
    const step = (e.shiftKey ? 10 : 1) * (kind === "angle" ? 1 : 1);
    const go = (v: number) => {
      e.preventDefault();
      onStep(cut(v, reachable));
    };
    if (e.key === "ArrowRight" || e.key === "ArrowUp") go(value + step);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") go(value - step);
    else if (e.key === "Home" && Number.isFinite(reachable.min)) go(reachable.min);
    else if (e.key === "End" && Number.isFinite(reachable.max)) go(reachable.max);
  };
  return (
    <span
      ref={track}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuetext={valueLabel}
      aria-valuemin={Number.isFinite(free.min) ? free.min : undefined}
      aria-valuemax={Number.isFinite(free.max) ? free.max : undefined}
      aria-valuenow={value}
      aria-disabled={disabled || undefined}
      data-testid={testId}
      data-dragging={dragging ? "" : undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={lost}
      onKeyDown={key}
      className={cx(
        "group/slider relative mx-1 h-7 w-[180px] flex-none touch-none rounded-[4px] outline-offset-2 focus-visible:outline-2 focus-visible:outline-primary",
        disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer",
      )}
    >
      <i aria-hidden="true" className="absolute inset-x-0 top-3 h-1 rounded-sm bg-progress-track" />
      {free.max > free.min ? (
        <i aria-hidden="true" className="absolute top-3 h-1 rounded-sm bg-primary opacity-35" style={{ left: at(free.min), right: `calc(100% - ${at(free.max)})` }} />
      ) : null}
      <i
        aria-hidden="true"
        style={{ left: at(value) }}
        className={cx(
          "absolute top-1.5 -ml-2 size-4 rounded-full border-2 border-primary shadow-[0_1px_3px_rgb(0_0_0/0.2)] before:absolute before:-inset-1.5 before:content-['']",
          dragging ? "bg-primary" : "bg-surface group-hover/slider:bg-primary",
        )}
      />
    </span>
  );
}

/** The field of one value: its text follows the value while it is not typed into; Enter writes it, Esc puts the text back. */
function MotionField({ label, value, kind, unit, unitLabel, decimalComma, disabled, testId, onCommit, onProblem }: {
  label: string;
  value: number;
  kind: ValueKind;
  unit: LengthUnit;
  unitLabel: string;
  decimalComma: boolean;
  disabled: boolean;
  testId: string;
  onCommit: (value: number) => void;
  onProblem: (text: string | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const shown = draft ?? fieldText(value, kind, unit, decimalComma);
  const wrong = draft !== null && readNumber(draft) === null;
  return (
    <ValueField
      value={shown}
      unit={kind === "angle" ? "°" : unitLabel}
      label={label}
      active={focused}
      invalid={wrong}
      disabled={disabled}
      data-testid={testId}
      onChange={(text) => {
        setDraft(text);
        onProblem(readNumber(text) === null ? text : null);
      }}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onBlur={() => {
        setFocused(false);
        setDraft(null);
        onProblem(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setDraft(null);
          onProblem(null);
          e.currentTarget.blur();
        } else if (e.key === "Enter") {
          e.preventDefault();
          const n = draft === null ? null : readNumber(draft);
          if (draft !== null && n === null) return;
          setDraft(null);
          onProblem(null);
          if (n !== null) onCommit(storedNumber(n, kind, unit));
        }
      }}
    />
  );
}

/** The small window of "Abspielen": from, to and the duration, below the arrow beside the button. */
function PlayOptions({ t, kind, settings, unit, unitLabel, decimalComma, onPlay, onClose }: {
  t: Translate;
  kind: ValueKind;
  settings: PlaySettings;
  unit: LengthUnit;
  unitLabel: string;
  decimalComma: boolean;
  onPlay: (settings: PlaySettings) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState(() => fieldText(settings.from, kind, unit, decimalComma));
  const [to, setTo] = useState(() => fieldText(settings.to, kind, unit, decimalComma));
  const [seconds, setSeconds] = useState(() => numberText(settings.seconds, decimalComma, 1));
  const f = readNumber(from);
  const tt = readNumber(to);
  const s = readNumber(seconds);
  const problem =
    f === null ? t("steps.joint.motion.notNumber", { text: from }) : tt === null ? t("steps.joint.motion.notNumber", { text: to }) : s === null ? t("steps.joint.motion.notNumber", { text: seconds }) : f === tt ? t("steps.joint.motion.playSame") : s < 0.5 || s > 60 ? t("steps.joint.motion.playDurationBad") : null;
  useEffect(() => {
    box.current?.querySelector("input")?.focus();
    const away = (e: globalThis.PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [onClose]);
  const play = () => {
    if (problem !== null || f === null || tt === null || s === null) return;
    onPlay({ from: storedNumber(f, kind, unit), to: storedNumber(tt, kind, unit), seconds: s });
  };
  const unitText = kind === "angle" ? "°" : unitLabel;
  const row = "grid grid-cols-[56px_auto] items-center gap-2";
  return (
    <div
      ref={box}
      role="dialog"
      aria-label={t("steps.joint.motion.playOptionsTitle")}
      data-testid="joint-play-options"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        } else if (e.key === "Enter") {
          e.preventDefault();
          play();
        }
      }}
      className="absolute top-[calc(100%+6px)] right-0 z-10 grid w-[260px] gap-2 rounded-card border border-muted bg-surface p-3 text-[13px] text-fg shadow-dialog"
    >
      <div className={row}>
        <span className="text-muted">{t("steps.joint.motion.playFrom")}</span>
        <ValueField value={from} onChange={setFrom} unit={unitText} label={t("steps.joint.motion.playFromLabel")} invalid={f === null} data-testid="joint-play-from" />
      </div>
      <div className={row}>
        <span className="text-muted">{t("steps.joint.motion.playTo")}</span>
        <ValueField value={to} onChange={setTo} unit={unitText} label={t("steps.joint.motion.playToLabel")} invalid={tt === null} data-testid="joint-play-to" />
      </div>
      <div className={row}>
        <span className="text-muted">{t("steps.joint.motion.playDuration")}</span>
        <ValueField value={seconds} onChange={setSeconds} unit={t("steps.joint.motion.seconds")} label={t("steps.joint.motion.playDurationLabel")} invalid={s === null || s < 0.5 || s > 60} data-testid="joint-play-seconds" />
      </div>
      <p aria-live="polite" className={cx("min-h-[36px] text-[12.5px] leading-[18px] font-medium select-text", problem ? "text-error" : "text-muted")}>
        {problem ?? ""}
      </p>
      <button type="button" data-testid="joint-play-start" disabled={problem !== null} onClick={play} className={cx(BUTTON, "justify-self-end border-primary bg-primary font-semibold text-on-primary hover:bg-primary hover:brightness-95 dark:hover:brightness-110")}>
        {t("steps.joint.motion.playStart")}
      </button>
    </div>
  );
}

export function JointBar({ t, doc, motion, unit, unitLabel, decimalComma, animation }: JointBarProps) {
  const joint = motion.joint!;
  const [problem, setProblem] = useState<string | null>(null);
  const [options, setOptions] = useState(false);
  // The value the note of the animation is about: the one under the pointer, else the one used last.
  const [used, setUsed] = useState(0);
  const [pointed, setPointed] = useState<number | null>(null);
  const kinds = valueKindsOf(joint);
  const names = valueNames(t, kinds);
  const run = motion.run;
  const text = (v: number, i: number) => valueText(v, kinds[i] ?? "length", unit, unitLabel, decimalComma);
  const rest = animation ? animation.rest : restOf(joint);
  const resting = rest.every((v, i) => Math.abs(v - (joint.values[i] ?? 0)) < 1e-9);
  const kindName = t(`steps.joint.kind.${joint.kind}`);
  const leader = joint.link ? jointsOf(doc).find((j) => j.id === joint.link!.joint) : undefined;
  const followers = jointsOf(doc).filter((j) => j.link?.joint === joint.id);

  const line: { text: string; tone: "info" | "warning" | "error" } | null = problem
    ? { text: t("steps.joint.motion.notNumber", { text: problem }), tone: "error" }
    : motion.message
      ? motion.message
      : leader
        ? { text: t("steps.joint.motion.follows", { name: leader.name, ratio: numberText(joint.link!.ratio, decimalComma, 4) }), tone: "info" }
        : followers.length > 0
          ? { text: t("steps.joint.motion.leads", { names: followers.map((f) => f.name).join("“, „") }), tone: "info" }
          : null;

  const head = (
    <div className="flex h-6 items-center gap-2 text-[13.5px] font-medium">
      <span aria-hidden="true" className="flex text-[20px] text-fg">
        <Glyph name={KIND_GLYPH[joint.kind]} />
      </span>
      <b className="max-w-[260px] truncate font-semibold">{joint.name}</b>
      <span className="text-muted">{kindName}</span>
      {animation ? (
        <span data-testid="joint-bar-note" className="ml-auto pl-6 text-[12.5px] font-medium whitespace-nowrap text-muted tabular-nums">
          {animation.note(pointed ?? used)}
        </span>
      ) : null}
    </div>
  );
  const shell = (inner: ReactNode) => (
    <div
      role="toolbar"
      aria-label={t("steps.joint.motion.barLabel", { name: joint.name })}
      data-testid="joint-bar"
      data-joint={joint.id}
      data-overlay=""
      className="absolute top-[calc(var(--view-top,0px)+var(--badge-clear,2.5rem))] left-3.5 z-[5] grid w-max gap-2 rounded-card border border-muted bg-surface px-2.5 pt-2 pb-2.5 text-fg shadow-dialog"
    >
      {head}
      {inner}
    </div>
  );
  if (kinds.length === 0) return shell(<p className="text-[13px] text-muted">{t("steps.joint.motion.rigid")}</p>);
  if (joint.suppressed) return shell(<p className="text-[13px] text-muted">{t("steps.joint.motion.suppressed")}</p>);

  const busy = run !== null;
  const playing = motion.play;
  const first = kinds[0] ?? "length";
  return shell(
    <>
      {kinds.map((kind, i) => (
        <div key={i} className="flex items-center gap-2" data-testid={`joint-row-${i}`} onPointerEnter={() => setPointed(i)} onPointerLeave={() => setPointed(null)} onFocus={() => setUsed(i)}>
          {kinds.length > 1 ? <span className="w-[64px] flex-none text-[13px] text-muted">{names[i]}</span> : null}
          <MotionSlider
            label={t("steps.joint.motion.sliderLabel", { what: names[i]!, name: joint.name })}
            valueLabel={text(motion.values[i] ?? 0, i)}
            shown={motion.shown[i] ?? { min: -180, max: 180 }}
            reachable={motion.reachable[i] ?? { min: -Infinity, max: Infinity }}
            value={motion.values[i] ?? 0}
            kind={kind}
            disabled={busy}
            testId={`joint-slider-${i}`}
            onDrag={(v) => (animation ? animation.drag(i, v) : motion.drag(motion.values.map((x, k) => (k === i ? v : x))))}
            onRelease={(v) => (animation ? animation.set(i, v) : void motion.commit(joint.values.map((x, k) => (k === i ? v : x))))}
            onStep={(v) => (animation ? animation.step(i, v) : void motion.commit(joint.values.map((x, k) => (k === i ? v : x))))}
            onCancel={motion.cancel}
          />
          <MotionField
            label={t("steps.joint.motion.fieldLabel", { what: names[i]!, name: joint.name })}
            value={motion.values[i] ?? 0}
            kind={kind}
            unit={unit}
            unitLabel={unitLabel}
            decimalComma={decimalComma}
            disabled={busy}
            testId={`joint-value-${i}`}
            onCommit={(v) => (animation ? animation.set(i, v) : void motion.commit(joint.values.map((x, k) => (k === i ? v : x))))}
            onProblem={setProblem}
          />
          {i === 0 ? (
            <>
              <span aria-hidden="true" className="mx-0.5 h-6 w-px bg-line" />
              <span className="relative flex gap-2">
                <span className={cx("flex gap-2", busy && "invisible")}>
                  <Tip
                    label={
                      animation
                        ? resting
                          ? t("main.animationTimeline.atRest")
                          : t("main.animationTimeline.restTip", { value: rest.map((v, k) => text(v, k)).join(", ") })
                        : resting
                          ? t("steps.joint.motion.atRest")
                          : t("steps.joint.motion.restTip", { value: rest.map((v, k) => text(v, k)).join(", ") })
                    }
                    side="bottom"
                  >
                    <button type="button" data-testid="joint-rest" disabled={resting || busy} aria-disabled={resting || undefined} onClick={() => void motion.toRest()} className={BUTTON}>
                      <span aria-hidden="true" className="flex text-[17px]">
                        <Glyph name="home" />
                      </span>
                      {t("steps.joint.motion.rest")}
                    </button>
                  </Tip>
                  {animation ? null : (
                  <>
                  <Tip label={t("steps.joint.motion.checkTip")} side="bottom">
                    <button type="button" data-testid="joint-check" disabled={busy} onClick={() => void motion.check()} className={BUTTON}>
                      {t("steps.joint.motion.check")}
                    </button>
                  </Tip>
                  <span className="relative flex">
                    <Tip label={playing ? t("steps.joint.motion.playTip", { from: text(playing.from, 0), to: text(playing.to, 0), seconds: numberText(playing.seconds, decimalComma, 1) }) : ""} side="bottom">
                      <button type="button" data-testid="joint-play" disabled={busy} onClick={() => motion.startPlay()} className={cx(BUTTON, "rounded-r-none")}>
                        {t("steps.joint.motion.play")}
                      </button>
                    </Tip>
                    <Tip label={t("steps.joint.motion.playOptions")} side="bottom">
                      <button
                        type="button"
                        data-testid="joint-play-more"
                        aria-label={t("steps.joint.motion.playOptions")}
                        aria-expanded={options}
                        aria-haspopup="dialog"
                        disabled={busy}
                        onClick={() => setOptions((o) => !o)}
                        className={cx(BUTTON, "-ml-px w-8 rounded-l-none px-0 text-[15px]")}
                      >
                        <Glyph name="chevronDown" />
                      </button>
                    </Tip>
                    {options && playing ? (
                      <PlayOptions
                        t={t}
                        kind={first}
                        settings={playing}
                        unit={unit}
                        unitLabel={unitLabel}
                        decimalComma={decimalComma}
                        onClose={() => setOptions(false)}
                        onPlay={(s) => {
                          setOptions(false);
                          motion.startPlay(s);
                        }}
                      />
                    ) : null}
                  </span>
                  </>
                  )}
                </span>
                {run ? (
                  <span role="status" data-testid="joint-run" data-what={run.what} className="absolute inset-0 flex items-center gap-2.5 pl-1">
                    <span className="min-w-[180px] flex-none text-[13px] font-medium tabular-nums">
                      {t(run.what === "check" ? "steps.joint.motion.checking" : "steps.joint.motion.playing", { percent: Math.round(run.progress * 100) })}
                    </span>
                    <span aria-hidden="true" className="relative h-1 min-w-10 flex-1 overflow-hidden rounded-sm bg-progress-track">
                      <i className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${(run.progress * 100).toFixed(1)}%` }} />
                    </span>
                    <button type="button" data-testid="joint-stop" onClick={motion.stop} className={BUTTON}>
                      {t("steps.joint.motion.stop")}
                    </button>
                  </span>
                ) : null}
              </span>
            </>
          ) : null}
        </div>
      ))}
      <p
        aria-live="polite"
        data-testid="joint-bar-line"
        data-tone={line?.tone}
        className={cx("ml-1 min-h-[18px] max-w-[620px] text-[12.5px] leading-[18px] font-medium whitespace-normal select-text", line?.tone === "error" ? "text-error" : line?.tone === "warning" ? "text-warning" : "text-muted")}
      >
        {line?.text ?? ""}
      </p>
    </>,
  );
}
