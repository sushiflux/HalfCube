// The timeline of the animation workspace, in the place of the history's timeline: start, play and end with the clock, the fields of a chosen bar or "Repeat", the
// ruler and one row per part with its bars. Its height never depends on the content (five rows, four in a low window; more rows scroll). The whole animation is
// always in view, and the scale is held while something is dragged. The play head and the clock are moved straight in the page while playing, never through React.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { animationById, animationEnd, jointValueUnit, moveTargetKey } from "../../../document/animations.ts";
import { componentColors } from "../../../document/components.ts";
import { movingSide } from "../../../document/joints.ts";
import type { AnimationMove, HalfCubeDocument, Joint } from "../../../document/types.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import { keyLabelOf } from "../../../keys/keymap-runtime.ts";
import { placeNames } from "../../../model/occurrence-edit.ts";
import { KIND_GLYPH } from "../../../steps/joint/JointWindow.tsx";
import { componentLine } from "../../../theme/component-colours.ts";
import { useTheme } from "../../../theme/runtime.ts";
import { Checkbox } from "../../../ui/Checkbox.tsx";
import { cx } from "../../../ui/cx.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import type { GlyphName } from "../../../ui/glyph-data.ts";
import { ScrollArea } from "../../../ui/ScrollArea.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import type { StatusMessage } from "../use-status-line.ts";
import type { AnimationController } from "./controller.ts";
import { HideChoice, TextContent, ViewChoice } from "./MoveExtras.tsx";
import { ICON_BUTTON, LostMove, MoveFields, type TargetChoice } from "./MoveFields.tsx";
import { barLabel, componentOfPart, moveWords, rowName, warningText, type ValueFormat } from "./move-words.ts";
import { TimelineBar, type BarGrip } from "./TimelineBar.tsx";
import { edgesOf, GRID_MS, lanesOf, roomOf, rowKeyOf, rowsOf, secondsText, shiftMove, snapEdge, snapMs, spanOf, stretchEnd, stretchStart, ticksOf, type Room, type TimelineRow, type Timing } from "./timeline-model.ts";
import { useAnimationKeys, useAnimationState, usePlayerState } from "./use-animation.ts";

/** How near a dragged edge has to come to another move's beginning or end to catch it (CSS px). */
const SNAP_PX = 7;
/** The column with the names of the rows, and where the scale begins behind it (10 px of room before and after). */
const NAMES = "w-[170px] max-[1100px]:w-[140px]";
const SCALE_LEFT = "left-[180px] max-[1100px]:left-[150px]";

export interface AnimationTimelineProps {
  controller: AnimationController;
  /** The document the view draws. */
  doc: HalfCubeDocument;
  format: ValueFormat;
  show: (message: StatusMessage) => void;
  /** A bar was chosen: the window chooses the part or joint it moves, so its bar or arrows stand in the view. */
  onPick: (move: AnimationMove) => void;
  /** The way of a part is drawn over the view. */
  trail: boolean;
  onTrail: (on: boolean) => void;
}

export function AnimationTimeline({ controller, doc, format, show, onPick, trail, onTrail }: AnimationTimelineProps) {
  const { t, decimalComma } = useI18n();
  const { theme, mode } = useTheme();
  const state = useAnimationState(controller);
  const player = usePlayerState(controller);
  const stored = state.animation === null ? undefined : animationById(doc, state.animation);
  const shown = state.pending ?? stored;
  const rows = shown ? rowsOf(doc, shown) : [];
  // Held while something is dragged, so the bars do not move under the pointer.
  const end = stored ? animationEnd(stored) : 0;
  const span = spanOf(end);
  const [dragged, setDragged] = useState<string | null>(null);
  const [width, setWidth] = useState(0);

  const ruler = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLSpanElement>(null);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ruler.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // ---- the play head and the clock, straight in the page ----------------------------------------------------------------------------
  const place = useRef<(time: number) => void>(() => undefined);
  useLayoutEffect(() => {
    place.current = (time) => {
      const value = t("main.animationTimeline.seconds", { value: secondsText(time, decimalComma, true) });
      if (clock.current) clock.current.textContent = value;
      if (head.current) head.current.style.left = `${Math.min(1, time / span) * 100}%`;
      slider.current?.setAttribute("aria-valuenow", String(Math.round(time / 100) / 10));
      slider.current?.setAttribute("aria-valuetext", value);
    };
    place.current(controller.player.time());
  });
  useEffect(() => controller.player.onTime((_picture, time) => place.current(time)), [controller]);

  const msPerPixel = () => span / Math.max(1, ruler.current?.clientWidth ?? 1);
  const scrubbing = useRef(false);
  const scrubTo = (clientX: number) => {
    const box = ruler.current!.getBoundingClientRect();
    controller.seek(Math.min(span, Math.max(0, (clientX - box.left) * msPerPixel())));
  };
  const scrub = {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !stored) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      scrubbing.current = true;
      scrubTo(e.clientX);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      if (scrubbing.current) scrubTo(e.clientX);
    },
    onPointerUp: () => {
      scrubbing.current = false;
    },
    onPointerCancel: () => {
      scrubbing.current = false;
    },
  };
  const headKey = (e: ReactKeyboardEvent) => {
    const by = e.key === "ArrowLeft" ? -GRID_MS : e.key === "ArrowRight" ? GRID_MS : e.key === "PageUp" ? 1000 : e.key === "PageDown" ? -1000 : 0;
    if (by !== 0) controller.seek(controller.player.time() + by);
    else if (e.key === "Home") controller.seek(0);
    else if (e.key === "End") controller.seek(end);
    else return;
    e.preventDefault();
  };

  // ---- edits -------------------------------------------------------------------------------------------------------------------------
  const nameOfMove = (move: AnimationMove): string => rowName(t, doc, { key: rowKeyOf(doc, move) }, controller.names).name;
  const sayStop = (timing: Timing, room: Room) => {
    const time = (ms: number) => secondsText(ms, decimalComma);
    const text =
      timing.stop === "zero"
        ? t("main.animationTimeline.atZero")
        : timing.stop === "before" && room.before
          ? t("main.animationTimeline.roomBefore", { time: time(room.min), name: nameOfMove(room.before) })
          : timing.stop === "after" && room.after
            ? t("main.animationTimeline.roomAfter", { time: time(room.max), name: nameOfMove(room.after) })
            : timing.stop === "short"
              ? t("main.animationTimeline.tooShort", { time: time(100) })
              : timing.stop === "long"
                ? t("main.animationTimeline.tooLong", { time: time(60_000) })
                : null;
    if (text) show({ text, tone: "info" });
  };
  const write = async (move: string, timing: Timing) => {
    const outcome = await controller.commit({ kind: "time", move, timing });
    if (outcome.kind === "failed") show({ text: t("main.animationTimeline.notSaved"), tone: "warning" });
  };
  /** A change from the keyboard or a field: said when it bumps, written when it differs. */
  const retime = (move: AnimationMove, timed: (room: Room) => Timing) => {
    if (!stored) return;
    const room = roomOf(doc, stored, move);
    const timing = timed(room);
    sayStop(timing, room);
    if (timing.start !== move.start || timing.duration !== move.duration) void write(move.id, timing);
  };
  const find = (id: string) => stored?.moves.find((m) => m.id === id);
  const remove = async (id: string) => {
    if (await controller.remove(id)) show({ text: t("main.animationTimeline.deleted"), tone: "info" });
  };
  useAnimationKeys(controller, {
    animating: true,
    onNudge: (id, by) => {
      const move = find(id);
      if (!move) return;
      retime(move, (room) => shiftMove(move, room, move.start + by));
      if (state.selected !== id) select(move);
    },
    onDelete: (id) => void remove(id),
  });

  const dragFor = (move: AnimationMove) => (grip: BarGrip, start: Pick<AnimationMove, "start" | "duration">, room: Room, ms: number): Timing => {
    const edges = stored ? edgesOf(stored, move.id) : [];
    const near = SNAP_PX * msPerPixel();
    if (grip === "start") return stretchStart(start, room, snapEdge(start.start + ms, edges, near));
    if (grip === "end") return stretchEnd(start, room, snapEdge(start.start + start.duration + ms, edges, near));
    const at = start.start + ms;
    // Its beginning catches first, else its end.
    let to = snapEdge(at, edges, near);
    if (to === snapMs(at)) {
      const caught = snapEdge(at + start.duration, edges, near);
      if (caught !== snapMs(at + start.duration)) to = caught - start.duration;
    }
    return shiftMove(start, room, to);
  };

  // ---- the chosen bar ------------------------------------------------------------------------------------------------------------------
  const chosen = shown?.moves.find((m) => m.id === (dragged ?? state.selected));
  const select = (move: AnimationMove) => {
    controller.select(move.id);
    onPick(move);
  };
  // A bar that is chosen or newly made is brought into sight when there are more rows than room.
  useEffect(() => {
    if (state.selected === null) return;
    root.current?.querySelector(`[data-move="${CSS.escape(state.selected)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [state.selected]);

  const takeStartView = async () => {
    const outcome = await controller.setStartView();
    if (outcome === "failed") show({ text: t("main.animationTimeline.notSaved"), tone: "warning" });
    else show({ text: outcome === "set" ? t("steps.animation.startViewSet", { name: stored?.name ?? "" }) : t("main.animationTimeline.startViewSame"), tone: "info" });
  };

  /** What the button offers, by what the movement lost: a connection, a view, a part, or bodies where only those are there to take it. */
  const retargetLabel = (move: AnimationMove): string => {
    if (move.kind === "joint") return t("main.animationTimeline.chooseJoint");
    if (move.kind === "view") return t("main.animationTimeline.chooseView");
    const bodies = new Set(doc.components.flatMap((c) => c.bodies.map((b) => b.id)));
    const offered = choicesFor(move);
    return offered.length > 0 && offered.every((c) => bodies.has(c.id)) ? t("main.animationTimeline.chooseBody") : t("main.animationTimeline.chooseTarget");
  };

  const choicesFor = (move: AnimationMove): TargetChoice[] => {
    if (!stored) return [];
    const overlaps = (changed: AnimationMove): string | undefined => {
      const key = moveTargetKey(doc, changed);
      const hit = stored.moves.some((m) => m.id !== move.id && moveTargetKey(doc, m) === key && m.start < move.start + move.duration && move.start < m.start + m.duration);
      return hit ? t("main.animationTimeline.overlap") : undefined;
    };
    const choice = (id: string, label: string, changed: AnimationMove, index?: number): TargetChoice => {
      const refused = overlaps(changed);
      return { id, label, ...(index === undefined ? {} : { index }), ...(refused ? { refused } : {}) };
    };
    const names = placeNames(doc);
    if (move.kind === "joint") {
      const moving = (j: Joint) => names.get(movingSide(j).path[0] ?? "") ?? j.name;
      return (doc.joints ?? []).flatMap((j) =>
        [0, 1, 2].flatMap((index) => (j.id !== move.joint && jointValueUnit(j, index) === move.unit ? [choice(j.id, t("main.animationTimeline.jointChoice", { part: moving(j), joint: j.name }), { ...move, joint: j.id, index }, index)] : [])),
      );
    }
    if (move.kind === "view") return (doc.views ?? []).filter((v) => v.id !== move.view).map((v) => choice(v.id, v.name, move));
    if (move.kind !== "place" && move.kind !== "fade") return [];
    const stage = controller.stage();
    const placed = new Set((doc.occurrences ?? []).map((o) => o.component));
    const parts = [...(doc.occurrences ?? []).map((o) => ({ id: o.id, name: names.get(o.id) ?? o.id })), ...doc.components.filter((c) => !placed.has(c.id)).flatMap((c) => c.bodies)];
    return parts
      .filter((p) => move.kind === "fade" || !stage?.holdOf(p.id))
      .map((p) => choice(p.id, p.name, move.kind === "place" ? { ...move, part: p.id } : { ...move, target: p.id }));
  };

  const glyphOf = (move: AnimationMove): GlyphName => {
    switch (move.kind) {
      case "joint": {
        const joint = doc.joints?.find((j) => j.id === move.joint);
        return joint ? KIND_GLYPH[joint.kind] : "component";
      }
      case "explode":
        return "fnExplode";
      case "view":
        return "camera";
      case "turntable":
        return "animTurntable";
      case "text":
        return "animText";
      case "fade":
        return "animFade";
      case "place":
        return "component";
    }
  };

  const extraOf = (move: AnimationMove) => {
    switch (move.kind) {
      case "text":
        return (
          <TextContent
            t={t}
            text={move.text}
            takeFocus={() => controller.takeTyping(move.id)}
            onCommit={(text) => void controller.change(move.id, { text })}
            onEmpty={() => show({ text: t("main.animationTools.text.empty"), tone: "warning" })}
          />
        );
      case "view":
        return <ViewChoice t={t} views={doc.views ?? []} view={move.view} onChoose={(view) => void controller.retarget(move.id, view.id)} />;
      case "fade":
        return <HideChoice t={t} hidden={move.hidden} onChange={(hidden) => void controller.change(move.id, { hidden })} />;
      case "explode":
      case "joint":
      case "place":
      case "turntable":
        return null;
    }
  };

  const fields = (move: AnimationMove) => {
    const marks = player.marks.get(move.id) ?? [];
    if (marks.some((m) => m.kind === "lost")) {
      return (
        <LostMove
          key={move.id}
          t={t}
          text={warningText(t, doc, move, { kind: "lost" }, controller.names, format)}
          buttonLabel={retargetLabel(move)}
          choices={() => choicesFor(move)}
          onChoose={(choice) =>
            void controller.retarget(move.id, choice.id, choice.index).then((done) => {
              if (done) show({ text: t("main.animationTimeline.retargeted", { name: choice.label }), tone: "info" });
            })
          }
          onNone={() => show({ text: t("main.animationTimeline.noOtherTarget"), tone: "warning" })}
          onDelete={() => void remove(move.id)}
        />
      );
    }
    const mark = marks[0];
    return (
      <MoveFields
        key={move.id}
        t={t}
        decimalComma={decimalComma}
        name={nameOfMove(move)}
        glyph={glyphOf(move)}
        warning={mark ? warningText(t, doc, move, mark, controller.names, format) : null}
        start={move.start}
        duration={move.duration}
        extra={extraOf(move)}
        gentle={move.kind === "text" ? null : !move.even}
        {...(move.kind === "view" || move.kind === "turntable" ? { onStartView: () => void takeStartView() } : {})}
        onStart={(ms) => retime(move, (room) => shiftMove(move, room, ms))}
        onDuration={(ms) => retime(move, (room) => stretchEnd(move, room, move.start + ms))}
        onGentle={(gentle) => void controller.setEven(move.id, !gentle)}
        onProblem={() => show({ text: t("main.animationTimeline.badNumber"), tone: "warning" })}
        onDelete={() => void remove(move.id)}
      />
    );
  };

  const colours = componentColors(doc);
  const colourOf = (part: string | null): string => {
    const component = part === null ? null : componentOfPart(doc, part);
    return component === null ? "var(--c-primary)" : componentLine(theme, mode, colours.get(component) ?? null);
  };

  const rowView = (row: TimelineRow) => {
    const { name, part } = rowName(t, doc, row, controller.names);
    const lost = row.moves.map((m) => player.marks.get(m.id)?.some((x) => x.kind === "lost") ?? false);
    const allLost = lost.every(Boolean);
    // A part keeps the sign of its one joint; fading does not change what the row stands for.
    const driven = row.moves.filter((m) => m.kind === "joint");
    const joints = new Set(driven.map((m) => m.joint));
    const glyph: GlyphName = allLost ? "warning" : joints.size > 1 ? "component" : glyphOf(driven[0] ?? row.moves[0]!);
    const { lane, count } = lanesOf(row.moves);
    const colour = colourOf(part);
    const active = row.moves.some((m) => m.id === state.selected);
    return (
      <div key={row.key} role="group" aria-label={name} data-testid="animation-row" data-row={row.key} className="flex h-[29px] flex-none border-b border-line">
        <div className={cx("relative flex flex-none items-center gap-2 pr-2.5 pl-3.5 whitespace-nowrap", NAMES, active ? "font-semibold" : "font-medium")}>
          <i aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px]" style={{ background: colour }} />
          <span aria-hidden="true" className={cx("flex flex-none text-[16px]", allLost ? "text-error" : "text-muted")}>
            <Glyph name={glyph} />
          </span>
          <span className="min-w-0 truncate" title={name}>{name}</span>
        </div>
        <div className="relative mx-[10px] flex-1 touch-none" {...scrub}>
          {row.moves.map((move, i) => {
            const marks = player.marks.get(move.id) ?? [];
            const isLost = lost[i]!;
            const words = moveWords(t, doc, move, format, isLost);
            const warning = marks[0] ? warningText(t, doc, move, marks[0], controller.names, format) : null;
            const label = barLabel(t, name, words, move, decimalComma);
            return (
              <TimelineBar
                key={move.id}
                move={move}
                words={words}
                label={warning ? `${label}. ${warning}` : label}
                colour={colour}
                left={move.start / span}
                width={move.duration / span}
                lane={lane.get(move.id) ?? 0}
                lanes={count}
                selected={state.selected === move.id}
                lost={isLost}
                warned={marks.length > 0}
                pale={marks.some((m) => m.kind === "suppressed")}
                room={() => (stored ? roomOf(doc, stored, move) : { min: 0, max: 0 })}
                dragged={dragFor(move)}
                msPerPixel={msPerPixel}
                onPreview={(timing, room) => {
                  setDragged(move.id);
                  controller.preview({ kind: "time", move: move.id, timing });
                  sayStop(timing, room);
                }}
                onCommit={(timing) =>
                  void write(move.id, timing).then(() => {
                    setDragged(null);
                    controller.pick(move.id);
                    onPick(move);
                  })
                }
                onCancel={() => {
                  setDragged(null);
                  controller.cancel();
                }}
                onSelect={() => select(move)}
              />
            );
          })}
        </div>
      </div>
    );
  };

  const busy = player.playing || player.waiting;
  const transport = (label: string, glyph: GlyphName, testId: string, run: () => void) => (
    <Tip label={label} side="top" align="start" fixed>
      <button type="button" data-testid={testId} aria-label={label} aria-disabled={!stored || undefined} onClick={run} className={cx(ICON_BUTTON, !stored && "cursor-default opacity-45")}>
        <Glyph name={glyph} />
      </button>
    </Tip>
  );
  const playLabel = t(busy ? "main.animationTimeline.pause" : "main.animationTimeline.play");
  const playKey = keyLabelOf("animation:play");

  return (
    <section
      ref={root}
      aria-label={t("main.workspace.timeline")}
      data-testid="animation-timeline"
      className="flex h-[185px] flex-none flex-col border-t border-line bg-surface text-[13px] text-fg [@media(min-height:720px)]:h-[214px]"
    >
      <div className="flex h-[43px] flex-none items-center gap-3 border-b border-line pr-3 pl-2.5">
        <span className="flex flex-none items-center gap-px">
          {transport(t("main.animationTimeline.toStart"), "playerSkipBack", "animation-to-start", () => controller.seek(0))}
          <Tip label={playKey ? `${playLabel} (${playKey})` : playLabel} side="top" align="start" fixed>
            <button
              type="button"
              data-testid="animation-play"
              data-playing={busy ? "" : undefined}
              aria-label={playLabel}
              aria-disabled={!stored || undefined}
              onClick={() => controller.toggle()}
              className={cx(
                "inline-grid size-8 flex-none cursor-pointer place-items-center rounded-ctl bg-primary text-[18px] text-on-primary select-none hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:hover:brightness-110",
                !stored && "cursor-default opacity-45",
              )}
            >
              <Glyph name={busy ? "playerPause" : "playerPlay"} />
            </button>
          </Tip>
          {transport(t("main.animationTimeline.toEnd"), "playerSkipForward", "animation-to-end", () => controller.seek(end))}
        </span>
        <span className="flex-none font-medium whitespace-nowrap text-muted tabular-nums" data-testid="animation-clock">
          <b ref={clock} data-testid="animation-time" className="inline-block min-w-[7ch] text-right font-semibold text-fg" /> {t("main.animationTimeline.clockOf", { total: secondsText(end, decimalComma, true) })}
        </span>
        <div className="flex min-w-0 flex-1 items-center justify-end">
          {chosen ? (
            fields(chosen)
          ) : (
            <span className="flex flex-none items-center gap-5 whitespace-nowrap">
              <Checkbox checked={trail} onChange={onTrail} label={t("main.animationTools.trail.label")} tone="text" data-testid="animation-trail" />
              <Checkbox checked={player.repeat} onChange={(on) => controller.player.setRepeat(on)} label={t("main.animationTimeline.repeat")} tone="text" data-testid="animation-repeat" />
            </span>
          )}
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* The line between names and bars, also where there is no row. */}
        <i aria-hidden="true" className={cx("pointer-events-none absolute inset-y-0 left-0 border-r border-line", NAMES)} />
        <div className="flex h-[25px] flex-none border-b border-line">
          <div role="status" className={cx("flex flex-none items-center px-3.5 text-[12px] font-medium", NAMES, player.failed ? "text-warning" : "text-muted")}>
            <span className="truncate">{player.computing !== null ? t("main.animationTimeline.computing") : player.failed ? t("main.animationTimeline.notComputed") : ""}</span>
          </div>
          <div ref={ruler} data-testid="animation-ruler" className="relative mx-[10px] flex-1 cursor-pointer touch-none" {...scrub}>
            {ticksOf(span, width).map((tick) => (
              <span key={tick.time} aria-hidden="true" className="pointer-events-none absolute bottom-0" style={{ left: `${(tick.time / span) * 100}%` }}>
                <i className={cx("absolute bottom-0 w-px bg-line-strong", tick.label === undefined ? "h-1" : "h-[7px]")} />
                {tick.label === undefined ? null : (
                  <b className={cx("absolute bottom-[6px] left-0 text-[11.5px] leading-[14px] font-medium whitespace-nowrap text-muted", tick.time > 0 && "-translate-x-1/2")}>
                    {tick.time === 0 ? "0 s" : tick.label}
                  </b>
                )}
              </span>
            ))}
          </div>
        </div>
        {rows.length === 0 ? (
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-4">
            <p data-testid="animation-timeline-empty" className="relative bg-surface px-3 text-center font-medium text-muted">
              {t("main.workspace.timelineEmpty")}
            </p>
          </div>
        ) : (
          <ScrollArea className="flex-1" data-testid="animation-rows">
            {rows.map(rowView)}
          </ScrollArea>
        )}
        {stored ? (
          <div className={cx("pointer-events-none absolute top-0 right-[10px] bottom-0 z-[3]", SCALE_LEFT)}>
            <div ref={head} className="absolute top-1 bottom-0 w-0">
              <i aria-hidden="true" className="absolute inset-y-0 -left-px w-[2px] bg-primary" />
              <span
                ref={slider}
                role="slider"
                tabIndex={0}
                data-testid="animation-playhead"
                aria-label={t("main.animationTimeline.playHead")}
                aria-valuemin={0}
                aria-valuemax={span / 1000}
                onKeyDown={headKey}
                {...scrub}
                className="pointer-events-auto absolute top-0 -left-[6px] h-[9px] w-3 cursor-ew-resize touch-none rounded-t-[2px] bg-primary outline-offset-2 before:absolute before:-inset-x-1.5 before:-inset-y-1 before:content-[''] focus-visible:outline-2 focus-visible:outline-primary"
              />
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
