// The timeline docked at the bottom: an icon row by default (or icons with names, a setting). A sketch is ONE step with
// the sketch icon and a small plus; the plus unfolds the steps inside the sketch as one framed strip with dividers, the
// strip look. Body operations are steps of their own. A click on an inner step only highlights it: what
// else it should do is not decided yet. The height is fixed, so unfolding a sketch moves nothing.
//
// Editing: every step has a menu (right button, menu key, Shift + F10) with rename, suppress, roll back and delete, F2 renames and Delete
// deletes the focused step. A step that is switched off or lies behind the rollback marker is drawn with a dashed outline, its text and icon
// in the muted colour and a small sign (a slashed circle, an arrow back to a bar); never colour alone. The rollback marker is a bar over the space between
// two steps (at the end when nothing is rolled back); it takes no room of its own, so no step moves with it. Drag it, or move it with the arrow keys; a drag ends with one undo step when it is let
// go and Esc takes it back.
//
// Arranging: with the marker at the end a step can be dragged to another place (a hole stays, a ghost follows, an insert mark shows where it lands and, where it
// may not go, says why) or moved with Alt + arrow; Shift + click and Ctrl + click choose several steps, Ctrl + G (or the menu) makes them a group: a framed
// strip with the name and the count that unfolds like the sketch's plus.
//
// An assembly (more than one component): `steps` are only the ones of the active component (timeline-filter.ts), so every position here counts in shown steps.
// Every step has a stroke in the colour of its component, the steps of the component chosen in the browser tree are outlined, and at the end stands how many
// steps other components have and whether one of them failed. The playback bar at the end (TimelineTransport) moves the marker step by step.
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { keysBelongToTarget } from "../../ui/typing-target.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { TimelineLabelMode } from "../../prefs/settings.ts";
import { NamePopover, StateMark } from "./StepEdit.tsx";
import type { TimelineEditProps } from "./step-edit-props.ts";
import { DragLayer, InsertMark } from "./TimelineDrag.tsx";
import { GroupStrip } from "./TimelineGroups.tsx";
import { TimelineTransport } from "./TimelineTransport.tsx";
import { isGroupKey, markerKey, markerPosition, markerStepAt } from "./timeline-edit-model.ts";
import { beforeOfGap, keyGap, keyGapOfGroup, layoutTimeline, type LayoutGroup, type LayoutMember } from "./timeline-layout.ts";
import { foldParts, partRuns, positionPastParts, positionsInParts, type TimelinePart } from "./timeline-parts.ts";
import { PartStrip } from "./TimelinePartStrip.tsx";
import { MARKER_WIDTH, scrollForMarker } from "./timeline-marker-model.ts";
import { placeOf } from "./timeline-track-dom.ts";
import type { SubStep, TimelineStep } from "./timeline-model.ts";
import { useTimelineDrag } from "./use-timeline-drag.ts";

export interface TimelineAssembly {
  /** The colour of the component a step belongs to. */
  strokeOf: (step: TimelineStep) => string;
  /** What the tooltip says about a step: its name, its component and the bodies of others it changes. */
  describe: (step: TimelineStep) => string;
  /** The steps of the component that is chosen in the browser tree: outlined. */
  highlighted: ReadonlySet<string>;
  /** The line of an empty row. */
  emptyText: string;
  /** The place of the marker in the whole document, the tooltip of the position. */
  positionTip: string;
  /** How many steps other components have; null: the row shows all of them. */
  others: { text: string; tip: string } | null;
  /** A step that is not shown has failed: the note, and the click that goes there. */
  error: { text: string; tip: string; onShow: () => void } | null;
}

export interface TimelineProps {
  steps: readonly TimelineStep[];
  labels: TimelineLabelMode;
  componentName: string;
  /** Feature ids of the sketches that are unfolded. */
  expanded: ReadonlySet<string>;
  selectedStepId: string | null;
  /** "<featureId>/<elementId>" of the highlighted inner step. */
  selectedSubId: string | null;
  /** Id of the sketch step being edited. */
  editingId: string | null;
  onToggle: (featureId: string) => void;
  onSelectStep: (featureId: string) => void;
  onSelectSub: (featureId: string, subId: string) => void;
  onOpenSketch: (featureId: string) => void;
  /** Double-click on an extrusion opens it for editing. */
  onOpenExtrude: (featureId: string) => void;
  /** Present in an assembly: whose steps these are and what the row does not show. */
  assembly?: TimelineAssembly | undefined;
  /** Editing the steps: the menu, renaming, deleting and the rollback marker. Without it the timeline only shows the steps. */
  edit?: TimelineEditProps | undefined;
  /** The parts from a file, by the ids of their steps: each shows as one sign. */
  parts?: ReadonlyMap<string, TimelinePart> | undefined;
  /** Double-click or menu on such a sign. */
  onOpenPart?: ((component: string) => void) | undefined;
}

type Translate = ReturnType<typeof useT>;

function stateText(t: Translate, step: TimelineStep, edit: TimelineEditProps | undefined): string {
  if (step.draft) return t("main.timeline.draft", { name: step.label });
  if (step.state === "error") return step.reason ? t("main.stepFailure.timeline", { name: step.label, reason: step.reason }) : t("main.timeline.stepFailed", { name: step.label });
  if (step.state === "warning") return step.reason ? t("main.stepFailure.timelineWarning", { name: step.label, reason: step.reason }) : t("main.timeline.stepWarning", { name: step.label });
  if (step.look && edit) return `${step.label}, ${edit.lookText(step.look)}`;
  return step.label;
}

interface StepButtonProps {
  step: TimelineStep;
  labels: TimelineLabelMode;
  selected: boolean;
  editing: boolean;
  /** Chosen with Shift or Ctrl + click for grouping or moving together. */
  picked?: boolean;
  onSelect: (event: React.MouseEvent) => void;
  onOpen?: () => void;
  edit?: TimelineEditProps | undefined;
  /** Part of a sketch strip: the strip draws the frame. */
  framed?: boolean;
  /** A press that may become a drag (not for a step being made in its dialog). */
  onPress?: ((event: React.PointerEvent) => void) | undefined;
  /** Alt + Left or Right: the step moves one place. */
  onArrange?: ((direction: -1 | 1) => void) | undefined;
  /** The step in the way of a refused drop: it blinks once. */
  blink?: boolean;
  /** An assembly: the words of the tooltip of every step. */
  tip?: string | undefined;
}

function StepButton({ step, labels, selected, editing, picked = false, onSelect, onOpen, edit, framed, onPress, onArrange, blink = false, tip }: StepButtonProps) {
  const t = useT();
  const named = labels === "names";
  const failed = step.state === "error";
  const marked = selected || editing || picked || step.draft === true;
  const look = step.look;
  const dim = look !== undefined;
  const button = (
    <button
      type="button"
      aria-label={stateText(t, step, edit)}
      aria-current={selected ? "step" : undefined}
      aria-keyshortcuts={edit && !step.draft ? "F2 Delete Alt+ArrowLeft Alt+ArrowRight" : undefined}
      data-testid={`timeline-step-${step.featureId}`}
      data-state={step.state}
      data-look={look?.kind}
      data-draft={step.draft || undefined}
      data-editing={editing || undefined}
      data-picked={picked || undefined}
      data-blink={blink || undefined}
      onPointerDown={onPress}
      onClick={onSelect}
      onDoubleClick={onOpen}
      onContextMenu={(event) => {
        // No menu of the browser; a step of the document has its own.
        event.preventDefault();
        if (!edit || step.draft) return;
        // A step that is one of the chosen ones keeps the choice: the menu then acts on all of them (Group).
        if (!picked) onSelect(event);
        edit.onMenu(step.featureId, { x: event.clientX, y: event.clientY });
      }}
      onKeyDown={(event) => {
        if (!edit || step.draft) return;
        if (event.altKey && !event.ctrlKey && !event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
          event.preventDefault();
          onArrange?.(event.key === "ArrowLeft" ? -1 : 1);
          return;
        }
        if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          edit.onMenu(step.featureId, { x: rect.left, y: rect.top });
        } else if (event.key === "F2") {
          event.preventDefault();
          edit.onStartRename(step.featureId);
        } else if (event.key === "Delete") {
          event.preventDefault();
          edit.onAskDelete(step.featureId);
        }
      }}
      className={cx(
        "relative inline-flex flex-none cursor-pointer items-center justify-center gap-1.5 text-[12px] font-medium whitespace-nowrap",
        dim ? "text-muted" : "text-fg",
        named ? "pr-2.5 pl-2" : "w-7",
        framed ? "h-[22px] bg-primary-soft" : "h-6 rounded-sm border bg-surface",
        !framed && (failed ? "border-[1.5px] border-error" : marked ? "border-primary bg-primary-soft" : dim ? "border-dashed border-muted" : "border-line-strong"),
        !framed && dim && marked && "border-dashed",
        "data-[blink]:outline-2 data-[blink]:outline-offset-1 data-[blink]:outline-destructive",
      )}
    >
      <span className={cx("flex text-[15px]", failed && "text-error")}>
        <Glyph name={step.glyph} />
      </span>
      {named ? <span>{step.label}</span> : null}
      {failed ? <span aria-hidden="true" className="absolute -top-[2px] -right-[2px] size-2 rounded-full border-[1.5px] border-surface bg-error" /> : null}
      {step.state === "warning" ? (
        // A step that built with a remark: the warning triangle on its corner, in the warning colour (the reason is the tooltip and the label).
        <span aria-hidden="true" data-testid="timeline-warning-mark" className="absolute -top-[6px] -right-[5px] flex size-[14px] items-center justify-center rounded-full bg-surface text-[13px] text-warning">
          <Glyph name="warning" />
        </span>
      ) : null}
      {look ? <StateMark kind={look.kind} className="absolute top-px right-px size-[11px] rounded-full bg-surface text-fg" /> : null}
      {marked && framed ? <span aria-hidden="true" className="absolute inset-0 shadow-[inset_0_0_0_1.5px_var(--c-primary)]" /> : null}
    </button>
  );
  // A failed or warned step shows its reason as a visible tooltip too (the same text as the label for screen readers); so does a step that is
  // switched off or rolled back. The box is fixed against the window: the track scrolls sideways, which would clip an ordinary one, and the
  // timeline sits at the bottom.
  const told = step.state === "error" || step.state === "warning" || (look !== undefined && edit !== undefined) ? stateText(t, step, edit) : undefined;
  const text = tip === undefined ? told : told === undefined ? tip : `${tip}: ${told}`;
  return text === undefined ? (
    button
  ) : (
    <Tip label={text} side="top" fixed>
      {button}
    </Tip>
  );
}

function SubButton({ sub, labels, selected, onSelect }: { sub: SubStep; labels: TimelineLabelMode; selected: boolean; onSelect: () => void }) {
  const named = labels === "names";
  return (
    <button
      type="button"
      aria-label={sub.label}
      aria-pressed={selected}
      data-testid={`timeline-sub-${sub.id}`}
      onClick={onSelect}
      className={cx(
        "relative inline-flex h-[22px] min-w-7 flex-none cursor-pointer items-center justify-center gap-1.5 border-l border-line px-1.5 text-[12px] font-medium whitespace-nowrap text-fg hover:bg-surface-2",
        selected && "bg-primary-soft shadow-[inset_0_0_0_1.5px_var(--c-primary)]",
      )}
    >
      <span className="flex text-[14px]">
        <Glyph name={sub.glyph} />
      </span>
      {named ? <span>{sub.label}</span> : null}
    </button>
  );
}

interface RollMarkerProps {
  /** Number of steps before the marker. */
  position: number;
  /** The ids of the steps in the track, in order. */
  ids: readonly string[];
  /** The names of the steps, in the same order. */
  names: readonly string[];
  track: RefObject<HTMLDivElement | null>;
  onMove: (before: string | null) => void;
  /** Why the marker cannot be moved now, in words (null: it can): no drag starts, a key only says why, and the reason is the tooltip. */
  blocked: string | null;
  /** A drag or a key tried to move the marker while it is blocked. */
  onBlocked: () => void;
  /** Enter on the marker starts or pauses the playback (the Space bar is reserved for "repeat the last action"). */
  onPlay: () => void;
  /** The positions between two steps of one part from a file: the marker passes them. */
  skip: ReadonlySet<number>;
}

/**
 * The rollback marker: a bar over the space between two steps; it takes no room of its own, so the steps never move when it does. Pointer: pressed and dragged to another gap, a ghost bar shows where it would land, and it moves
 * (one command, one undo step) when the button is let go; Esc, or letting go where it stood, changes nothing. Keyboard: Left and Right move it one
 * step, Home and End to the ends (each key is one move).
 */
function RollMarker({ position, ids, names, track, onMove, blocked, onBlocked, onPlay, skip }: RollMarkerProps) {
  const t = useT();
  const el = useRef<HTMLSpanElement>(null);
  const [drag, setDrag] = useState<{ index: number; left: number } | null>(null);
  const dragRef = useRef<{ pointer: number; index: number } | null>(null);
  const count = ids.length;

  // Where the bar lies: measured from the steps after every drawing of the timeline (a step, a name, an unfolded sketch or group moves the places) and put
  // there before the picture is painted, without a drawing of its own. A marker that moved out of the visible part of a long timeline brings the track on by a
  // page (never at the first drawing, never when only the user scrolled).
  const holder = useRef<HTMLDivElement>(null);
  const scrolledFor = useRef(position);
  useLayoutEffect(() => {
    const box = track.current;
    const bar = holder.current;
    const x = box ? placeOf(box, position) : null;
    if (!box || !bar || x === null) return;
    bar.style.left = `${x - MARKER_WIDTH / 2}px`;
    if (scrolledFor.current === position) return;
    scrolledFor.current = position;
    const to = scrollForMarker(x, box.scrollLeft, box.clientWidth, box.scrollWidth);
    if (to !== null) box.scrollTo({ left: to });
  });

  /**
   * Where the pointer at x would put the marker: the number of steps in front of it and the x of that gap inside the track's content. Every visible item
   * (a step, or a folded group as one item) says which positions it spans, so a folded group's hidden steps are not counted as places.
   */
  const landing = (x: number): { index: number; left: number } | null => {
    const box = track.current;
    if (!box) return null;
    const items = Array.from(box.querySelectorAll<HTMLElement>("[data-step-item]"));
    if (items.length === 0) return null;
    let index = count;
    for (const item of items) {
      const rect = item.getBoundingClientRect();
      if (x < rect.left + rect.width / 2) {
        index = Number(item.dataset["posFirst"]);
        break;
      }
    }
    const centre = placeOf(box, index);
    return centre === null ? null : { index, left: centre - MARKER_WIDTH / 2 };
  };

  const end = (apply: boolean) => {
    const was = dragRef.current;
    dragRef.current = null;
    const target = drag;
    setDrag(null);
    if (!apply || !was || !target || target.index === position) return;
    onMove(markerStepAt(ids, target.index));
  };

  const text = position >= count ? t("steps.timeline.markerValueTextEnd", { total: count }) : position === 0 ? t("steps.timeline.markerValueTextStart") : t("steps.timeline.markerValueText", { name: names[position] ?? "", built: position, total: count });

  return (
    <>
      {/* The bar lies over the space between two steps and takes no room in the row: no step moves with it. Its tooltip box sits on the bar, so nothing moves when it says why the bar is off. */}
      <div ref={holder} className="absolute top-[2px] z-[1] h-[26px]" style={{ width: MARKER_WIDTH }}>
      <Tip label={blocked ?? ""} side="top" fixed className="flex-none">
        <span
          ref={el}
          role="separator"
          aria-orientation="vertical"
          aria-label={t("steps.timeline.markerLabel")}
          aria-valuemin={0}
          aria-valuemax={count}
          aria-valuenow={position}
          aria-valuetext={text}
          aria-disabled={blocked !== null || undefined}
          aria-description={blocked ?? undefined}
          tabIndex={0}
          data-testid="timeline-marker"
          data-position={position}
          data-dragging={drag ? "" : undefined}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            // Refused up front: no drag starts (and no ghost bar shows a landing that would not happen), the reason goes to the status line.
            if (blocked !== null) {
              onBlocked();
              return;
            }
            event.currentTarget.setPointerCapture(event.pointerId);
            dragRef.current = { pointer: event.pointerId, index: position };
            setDrag({ index: position, left: landing(event.clientX)?.left ?? 0 });
          }}
          onPointerMove={(event) => {
            if (dragRef.current?.pointer !== event.pointerId) return;
            const next = landing(event.clientX);
            if (next) setDrag(next);
          }}
          onPointerUp={(event) => {
            if (dragRef.current?.pointer !== event.pointerId) return;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
            end(true);
          }}
          onPointerCancel={() => end(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && dragRef.current) {
              event.preventDefault();
              event.stopPropagation();
              end(false);
              return;
            }
            if (event.key === "Enter") {
              event.preventDefault();
              onPlay();
              return;
            }
            const wanted = markerKey(event.key, position, count);
            if (wanted === null) return;
            event.preventDefault();
            const next = positionPastParts(position, wanted, skip);
            if (next === position) return;
            if (blocked !== null) {
              onBlocked();
              return;
            }
            onMove(markerStepAt(ids, next));
          }}
          className={cx(
            "relative h-[26px] w-[3px] flex-none touch-none bg-primary before:pointer-events-none before:absolute before:-top-px before:-left-1 before:h-[7px] before:w-[11px] before:rounded-t-sm before:bg-primary before:content-[''] after:absolute after:-inset-x-[6px] after:inset-y-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg",
            blocked !== null ? "cursor-not-allowed" : "cursor-ew-resize",
          )}
        />
      </Tip>
      </div>
      {drag && drag.index !== position ? (
        <span
          aria-hidden="true"
          data-testid="timeline-marker-ghost"
          data-index={drag.index}
          style={{ left: drag.left }}
          className="pointer-events-none absolute top-[3px] z-10 h-[26px] w-[3px] border-l-[3px] border-dashed border-primary"
        />
      ) : null}
    </>
  );
}

const NO_GROUPS: readonly never[] = [];
const NO_OPEN: ReadonlySet<string> = new Set();
const NO_PARTS: ReadonlyMap<string, TimelinePart> = new Map();

export function Timeline({ steps, labels, componentName, expanded, selectedStepId, selectedSubId, editingId, onToggle, onSelectStep, onSelectSub, onOpenSketch, onOpenExtrude, assembly, edit, parts = NO_PARTS, onOpenPart }: TimelineProps) {
  const t = useT();
  const track = useRef<HTMLDivElement>(null);
  const ids = steps.map((s) => s.featureId);
  const position = markerPosition(ids, edit?.markerBefore ?? null);
  const renaming = edit?.renamingId ? steps.find((s) => s.featureId === edit.renamingId) : undefined;
  const grouping = edit?.grouping;
  const groups = grouping?.groups ?? NO_GROUPS;
  const open = grouping?.open ?? NO_OPEN;
  const items = foldParts(layoutTimeline(steps, groups, open, position), parts, open, position);
  const picked = grouping?.picked ?? [];
  const drag = useTimelineDrag({ track, ids, move: edit?.move });
  const lifted = new Set(drag.view?.ids ?? []);
  const renamingGroup = grouping?.renamingId ? groups.find((g) => g.id === grouping.renamingId) : undefined;

  const marker = edit && steps.length > 0 ? <RollMarker key="marker" position={position} ids={ids} names={steps.map((s) => s.label)} track={track} onMove={edit.onMarker} blocked={edit.markerBlocked} onBlocked={edit.onMarkerBlocked} onPlay={edit.play.onToggle} skip={positionsInParts(ids, parts)} /> : null;
  const behind = edit ? position : steps.length;

  /** A click on a step: Shift chooses a range from the selected step, Ctrl one more or one less; a plain click selects it alone. */
  const choose = (step: TimelineStep, event: React.MouseEvent) => {
    if (drag.takeClick()) return;
    const g = edit?.grouping;
    if (g && !step.draft && (event.shiftKey || event.ctrlKey || event.metaKey)) {
      const at = ids.indexOf(step.featureId);
      if (event.shiftKey) {
        const from = Math.max(0, ids.indexOf(selectedStepId ?? step.featureId));
        g.onPick(ids.slice(Math.min(from, at), Math.max(from, at) + 1));
      } else {
        const base = g.picked.length > 0 ? g.picked : selectedStepId ? [selectedStepId] : [];
        const next = base.includes(step.featureId) ? base.filter((id) => id !== step.featureId) : [...base, step.featureId];
        g.onPick(ids.filter((id) => next.includes(id)));
      }
      return;
    }
    if (g && g.picked.length > 0) g.onPick([]);
    onSelectStep(step.featureId);
  };

  /** The steps that move when this one is pressed or arrowed: the chosen steps when it is one of several, else it alone. */
  const blockOf = (id: string): readonly string[] => (picked.length >= 2 && picked.includes(id) ? picked : [id]);
  const press = (step: TimelineStep) => (event: React.PointerEvent) => {
    if (step.draft) return;
    const block = blockOf(step.featureId);
    drag.press(event, block, { glyph: step.glyph, label: block.length > 1 ? t("steps.timeline.groupSelected", { count: block.length }) : step.label });
  };
  const arrangeStep = (step: TimelineStep) => (direction: -1 | 1) => {
    if (!edit) return;
    const block = blockOf(step.featureId);
    const first = ids.indexOf(block[0]!);
    const last = ids.indexOf(block[block.length - 1]!);
    const gap = keyGap(items, direction === -1 ? first : last, direction);
    if (gap === null) return;
    edit.move.onKeyMove(block, beforeOfGap(ids, gap));
  };
  const arrangeGroup = (group: LayoutGroup) => (event: React.KeyboardEvent<HTMLElement>) => {
    if (!edit || !event.altKey || event.ctrlKey || event.shiftKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    const gap = keyGapOfGroup(items, group.id, event.key === "ArrowLeft" ? -1 : 1);
    if (gap === null) return;
    edit.move.onKeyMove(group.members.map((m) => m.step.featureId), beforeOfGap(ids, gap));
  };
  const pressGroup = (group: LayoutGroup) => (event: React.PointerEvent) => {
    drag.press(event, group.members.map((m) => m.step.featureId), { glyph: "stepGroup", label: group.name });
  };

  const stepItem = (member: LayoutMember, group: LayoutGroup | undefined): React.ReactNode => {
    const { step, index } = member;
    // A step of a part from a file is only looked at: it is not moved, and nothing is dropped between it and the next one.
    const inPart = group?.part !== undefined;
    const selected = step.featureId === selectedStepId;
    const editing = step.featureId === editingId;
    const attrs = {
      role: "listitem",
      "data-step-item": inPart ? undefined : step.featureId,
      "data-pos-first": inPart ? undefined : index,
      "data-pos-last": inPart ? undefined : index + 1,
      // The first step of an unfolded group has no gap of its own: the strip's edge is the gap before the group.
      "data-gap-before": inPart || (group && index === group.first) ? undefined : index,
      // A step inside the strip of an unfolded group touches its neighbours: the marker lies on the line between them.
      "data-in-group": group !== undefined ? "" : undefined,
      "data-lifted": lifted.has(step.featureId) || undefined,
      "data-highlighted": assembly?.highlighted.has(step.featureId) || undefined,
      className: "relative flex flex-none data-[highlighted]:rounded-sm data-[highlighted]:outline-2 data-[highlighted]:outline-primary data-[lifted]:rounded-sm data-[lifted]:outline-1 data-[lifted]:outline-dashed data-[lifted]:outline-muted data-[lifted]:[&>*]:invisible",
    } as const;
    // The stroke in the colour of the component, inside the lower edge of the step's box.
    const stroke = assembly ? <span aria-hidden="true" data-testid={`timeline-stroke-${step.featureId}`} style={{ background: assembly.strokeOf(step) }} className={cx("pointer-events-none absolute bottom-0 h-[3px]", group ? "right-0 left-0" : "right-px left-px rounded-b-sm")} /> : null;
    const common = { ...(assembly ? { tip: assembly.describe(step) } : {}), step, labels, selected, editing, edit, picked: picked.includes(step.featureId), blink: drag.blink === step.featureId, onSelect: (event: React.MouseEvent) => choose(step, event), onPress: edit && !step.draft && !inPart ? press(step) : undefined, onArrange: inPart ? undefined : arrangeStep(step) };
    if (step.kind !== "sketch") {
      return (
        <div {...attrs}>
          <StepButton {...common} framed={group !== undefined} {...(step.draft ? {} : { onOpen: () => onOpenExtrude(step.featureId) })} />
          {stroke}
        </div>
      );
    }
    const open = expanded.has(step.featureId);
    const dim = step.look !== undefined;
    return (
      <div {...attrs}>
        <div
          role="group"
          aria-label={step.label}
          className={cx("relative inline-flex h-6 flex-none overflow-hidden rounded-sm border bg-surface", dim && "border-dashed", open ? "border-muted" : selected || editing || picked.includes(step.featureId) ? "border-primary" : dim ? "border-muted" : "border-line-strong")}
        >
          <StepButton {...common} framed onOpen={() => onOpenSketch(step.featureId)} />
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? t("main.timeline.collapse", { name: step.label }) : t("main.timeline.expand", { name: step.label })}
            data-testid={`timeline-expand-${step.featureId}`}
            onClick={() => onToggle(step.featureId)}
            className="relative grid h-[22px] w-4 cursor-pointer place-items-center border-l border-line-strong bg-transparent text-[12px] text-muted before:absolute before:-inset-x-[5px] before:-inset-y-[4px] before:content-[''] hover:text-fg"
          >
            <span className={open ? "text-primary" : ""}>
              <Glyph name={open ? "minus" : "plus"} />
            </span>
          </button>
          {open ? (
            <div className="inline-flex" data-testid={`timeline-sub-steps-${step.featureId}`}>
              {step.subSteps.map((sub) => (
                <SubButton key={sub.id} sub={sub} labels={labels} selected={selectedSubId === `${step.featureId}/${sub.id}`} onSelect={() => onSelectSub(step.featureId, sub.id)} />
              ))}
            </div>
          ) : null}
          {open && !assembly ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-0.5 bg-primary" /> : null}
        </div>
        {stroke}
      </div>
    );
  };

  const failedText = (group: LayoutGroup): string =>
    [t(group.failed.length === 1 ? "steps.timeline.groupFailedOne" : "steps.timeline.groupFailedMore", { name: group.name, count: group.failed.length }), ...group.failed.map((s) => stateText(t, s, edit))].join(" ");

  /** A part from a file as one item of the row (or of a group of the user). */
  const partItem = (g: LayoutGroup, within: LayoutGroup | undefined): React.ReactNode => {
    const whole = g.members.every((m) => lifted.has(m.step.featureId));
    return (
      <div key={g.id} role="none" className="contents">
        <div
          role="listitem"
          // One item for the marker and the drag, folded or not: nothing goes between its steps.
          data-step-item={g.id}
          data-pos-first={g.first}
          data-pos-last={g.last + 1}
          data-gap-before={within && g.first === within.first ? undefined : g.first}
          data-in-group={within ? "" : undefined}
          data-lifted={whole || undefined}
          className="flex flex-none data-[lifted]:rounded-sm data-[lifted]:outline-1 data-[lifted]:outline-dashed data-[lifted]:outline-muted data-[lifted]:[&>*]:invisible"
        >
          <PartStrip
            group={g}
            file={g.part!.file}
            chosen={!g.open && g.members.some((m) => m.step.featureId === selectedStepId)}
            failedText={g.failed.length > 0 && !g.open ? failedText(g) : null}
            onToggle={() => grouping?.onToggle(g.id)}
            onOpen={() => onOpenPart?.(g.id)}
            onKey={within ? () => undefined : arrangeGroup(g)}
            onPress={edit ? pressGroup(g) : undefined}
            strokes={assembly ? [...new Set(g.members.map((m) => assembly.strokeOf(m.step)))] : undefined}
            highlighted={assembly !== undefined && g.members.some((m) => assembly.highlighted.has(m.step.featureId))}
          >
            {g.members.map((m) => (
              <div key={m.step.featureId} role="none" className="contents">
                {stepItem(m, g)}
              </div>
            ))}
          </PartStrip>
        </div>
      </div>
    );
  };

  return (
    <section
      aria-label={t("main.timeline.label")}
      className="flex h-[40px] flex-none items-center gap-3 border-t border-line bg-surface px-2.5"
      data-testid="timeline"
      data-hint="timeline"
      onKeyDown={(event) => {
        // Ctrl + G groups the chosen steps (or the selected one, which then says that a group needs two); not while typing (the rename field of a step).
        if (!edit || !grouping || !isGroupKey(event, keysBelongToTarget(event.target))) return;
        event.preventDefault();
        grouping.onGroup(picked.length > 0 ? picked : selectedStepId ? [selectedStepId] : []);
      }}
    >
      <div
        ref={track}
        role="list"
        className="relative flex h-8 min-w-0 flex-1 items-center gap-3 overflow-x-auto rounded-ctl border border-line bg-surface px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        data-testid="timeline-track"
        data-dragging={drag.view ? "" : undefined}
      >
        {steps.length === 0 ? <span className="px-1 text-[12.5px] text-muted">{assembly?.emptyText ?? t("main.timeline.empty")}</span> : null}
        {items.map((item) => {
          if (item.kind === "step") {
            return (
              <div key={item.member.step.featureId} role="none" className="contents">
                {stepItem(item.member, undefined)}
              </div>
            );
          }
          const g = item.group;
          if (g.part) return partItem(g, undefined);
          const whole = g.members.every((m) => lifted.has(m.step.featureId));
          const strip = (
            <GroupStrip
              group={g}
              chosen={!g.open && g.members.some((m) => m.step.featureId === selectedStepId)}
              renaming={grouping?.renamingId === g.id}
              failedText={g.failed.length > 0 && !g.open ? failedText(g) : null}
              onToggle={() => grouping?.onToggle(g.id)}
              onMenu={(at) => grouping?.onMenu(g.id, at)}
              onRename={() => grouping?.onStartRename(g.id)}
              onGroupKey={arrangeGroup(g)}
              onPress={edit ? pressGroup(g) : undefined}
              strokes={assembly ? [...new Set(g.members.map((m) => assembly.strokeOf(m.step)))] : undefined}
              highlighted={assembly !== undefined && g.members.some((m) => assembly.highlighted.has(m.step.featureId))}
            >
              {partRuns(g.members, parts, open, position).map((run) =>
                run.kind === "part" ? (
                  partItem(run.group, g)
                ) : (
                  <div key={run.member.step.featureId} role="none" className="contents">
                    {stepItem(run.member, g)}
                  </div>
                ),
              )}
            </GroupStrip>
          );
          return (
            <div key={g.id} role="none" className="contents">
              <div
                role="listitem"
                // A folded group is one item for the marker and the drag; an unfolded one is its steps.
                {...(g.open ? {} : { "data-step-item": g.id, "data-pos-first": g.first, "data-pos-last": g.last + 1 })}
                data-gap-before={g.first}
                data-lifted={whole || undefined}
                className="flex flex-none data-[lifted]:rounded-sm data-[lifted]:outline-1 data-[lifted]:outline-dashed data-[lifted]:outline-muted data-[lifted]:[&>*]:invisible"
              >
                {strip}
              </div>
            </div>
          );
        })}
        {marker}
        {drag.view ? <InsertMark view={drag.view} /> : null}
      </div>
      {assembly && (assembly.others || assembly.error) ? (
        <div className="flex flex-none items-center gap-2 text-[12px] whitespace-nowrap text-muted" data-testid="timeline-others">
          {assembly.error ? (
            <Tip label={assembly.error.tip} side="top" align="end" fixed>
              <button
                type="button"
                data-testid="timeline-other-error"
                onClick={assembly.error.onShow}
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-ctl border border-line-strong bg-surface px-1.5 text-[12px] font-semibold text-error hover:bg-surface-2"
              >
                <span className="flex text-[14px]">
                  <Glyph name="warning" />
                </span>
                {assembly.error.text}
              </button>
            </Tip>
          ) : null}
          {assembly.others ? (
            <Tip label={assembly.others.tip} side="top" align="end" fixed>
              <span data-testid="timeline-others-count">{assembly.others.text}</span>
            </Tip>
          ) : null}
        </div>
      ) : null}
      {edit ? <TimelineTransport play={edit.play} /> : null}
      <div className="min-w-[210px] flex-none text-right text-[12px] whitespace-nowrap text-muted" data-testid="timeline-position">
        <Tip label={assembly?.positionTip ?? ""} side="top" align="end" fixed>
          <span>
            {t("main.timeline.position", { current: behind, total: steps.length })} · <b className="font-semibold text-fg">{componentName}</b>
          </span>
        </Tip>
      </div>
      {drag.view ? <DragLayer view={drag.view} /> : null}
      {edit && renaming ? (
        <NamePopover
          key={renaming.featureId}
          anchorTestId={`timeline-step-${renaming.featureId}`}
          initial={renaming.label}
          ariaLabel={t("steps.timeline.renameLabel", { name: renaming.label })}
          testId="timeline-rename"
          issue={(draft) => edit.nameIssue(renaming.featureId, draft)}
          onCommit={(draft, focusBack) => edit.onRename(renaming.featureId, draft, focusBack)}
          onCancel={edit.onCancelRename}
        />
      ) : null}
      {grouping && renamingGroup ? (
        <NamePopover
          key={renamingGroup.id}
          anchorTestId={`timeline-group-${renamingGroup.id}`}
          initial={renamingGroup.name}
          ariaLabel={t("steps.timeline.renameLabel", { name: renamingGroup.name })}
          testId="timeline-group-rename"
          issue={(draft) => grouping.nameIssue(renamingGroup.id, draft)}
          onCommit={(draft, focusBack) => grouping.onRename(renamingGroup.id, draft, focusBack)}
          onCancel={grouping.onCancelRename}
        />
      ) : null}
    </section>
  );
}
