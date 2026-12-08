// The timeline docked at the bottom: an icon row by default (or icons with names, a setting). A sketch is ONE step with
// the sketch icon and a small plus; the plus unfolds the steps inside the sketch as one framed strip with dividers, the
// strip look. Body operations are steps of their own. A click on an inner step only highlights it: what
// else it should do is not decided yet. The height is fixed, so unfolding a sketch moves nothing.
//
// Editing: every step has a menu (right button, menu key, Shift + F10) with rename, suppress, roll back and delete, F2 renames and Delete
// deletes the focused step. A step that is switched off or lies behind the rollback marker is drawn with a dashed outline, its text and icon
// in the muted colour and a small sign (a slashed circle, an arrow back to a bar); never colour alone. The rollback marker is the bar between
// the steps (at the end when nothing is rolled back): drag it, or move it with the arrow keys; a drag ends with one undo step when it is let
// go and Esc takes it back.
import { useLayoutEffect, useRef, useState, type MutableRefObject, type RefObject } from "react";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { TimelineLabelMode } from "../../prefs/settings.ts";
import { NamePopover, StateMark } from "./StepEdit.tsx";
import type { TimelineEditProps } from "./step-edit-props.ts";
import { markerIndexAt, markerKey, markerPosition, markerStepAt } from "./timeline-edit-model.ts";
import type { SubStep, TimelineStep } from "./timeline-model.ts";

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
  /** Editing the steps: the menu, renaming, deleting and the rollback marker. Without it the timeline only shows the steps. */
  edit?: TimelineEditProps | undefined;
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
  onSelect: () => void;
  onOpen?: () => void;
  edit?: TimelineEditProps | undefined;
  /** Part of a sketch strip: the strip draws the frame. */
  framed?: boolean;
}

function StepButton({ step, labels, selected, editing, onSelect, onOpen, edit, framed }: StepButtonProps) {
  const t = useT();
  const named = labels === "names";
  const failed = step.state === "error";
  const marked = selected || editing || step.draft === true;
  const look = step.look;
  const dim = look !== undefined;
  const button = (
    <button
      type="button"
      aria-label={stateText(t, step, edit)}
      aria-current={selected ? "step" : undefined}
      aria-keyshortcuts={edit && !step.draft ? "F2 Delete" : undefined}
      data-testid={`timeline-step-${step.featureId}`}
      data-state={step.state}
      data-look={look?.kind}
      data-draft={step.draft || undefined}
      data-editing={editing || undefined}
      onClick={onSelect}
      onDoubleClick={onOpen}
      onContextMenu={(event) => {
        // No menu of the browser; a step of the document has its own.
        event.preventDefault();
        if (!edit || step.draft) return;
        onSelect();
        edit.onMenu(step.featureId, { x: event.clientX, y: event.clientY });
      }}
      onKeyDown={(event) => {
        if (!edit || step.draft) return;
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
  return step.state === "error" || step.state === "warning" || (look && edit) ? (
    <Tip label={stateText(t, step, edit)} side="top" fixed>
      {button}
    </Tip>
  ) : (
    button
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
  /** Set by a key that moves the marker: the bar is drawn again at its new place (a new element), which takes the focus. */
  refocusRef: MutableRefObject<boolean>;
}

/**
 * The rollback marker: a bar between the steps. Pointer: pressed and dragged to another gap, a ghost bar shows where it would land, and it moves
 * (one command, one undo step) when the button is let go; Esc, or letting go where it stood, changes nothing. Keyboard: Left and Right move it one
 * step, Home and End to the ends (each key is one move).
 */
function RollMarker({ position, ids, names, track, onMove, blocked, onBlocked, refocusRef }: RollMarkerProps) {
  const t = useT();
  const el = useRef<HTMLSpanElement>(null);
  const [drag, setDrag] = useState<{ index: number; left: number } | null>(null);
  const dragRef = useRef<{ pointer: number; index: number } | null>(null);
  const count = ids.length;

  // The bar is a new element at every position (it stands between other steps), and a new element has no focus: the keyboard keeps it.
  useLayoutEffect(() => {
    if (refocusRef.current) {
      refocusRef.current = false;
      el.current?.focus();
    }
  }, [refocusRef]);

  /** Where the pointer at x would put the marker: its index and the x of that gap inside the track's content. */
  const landing = (x: number): { index: number; left: number } | null => {
    const box = track.current;
    if (!box) return null;
    const items = Array.from(box.querySelectorAll<HTMLElement>("[data-step-item]"));
    if (items.length === 0) return null;
    const rects = items.map((i) => i.getBoundingClientRect());
    const index = markerIndexAt(x, rects.map((r) => r.left + r.width / 2));
    const origin = box.getBoundingClientRect().left - box.scrollLeft;
    const edge = index < rects.length ? (rects[index]?.left ?? 0) - 3 : (rects[rects.length - 1]?.right ?? 0) + 2;
    return { index, left: edge - origin };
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
      {/* The tooltip box takes the marker's place in the row (its margin and no shrinking move here), so nothing moves when it says why the marker is off. */}
      <Tip label={blocked ?? ""} side="top" fixed className="ml-1 flex-none">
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
            const next = markerKey(event.key, position, count);
            if (next === null) return;
            event.preventDefault();
            if (next === position) return;
            if (blocked !== null) {
              onBlocked();
              return;
            }
            refocusRef.current = true;
            onMove(markerStepAt(ids, next));
          }}
          className={cx(
            "relative h-[26px] w-[3px] flex-none touch-none bg-primary before:absolute before:-top-px before:-left-1 before:h-[7px] before:w-[11px] before:rounded-t-sm before:bg-primary before:content-[''] after:absolute after:-inset-x-[6px] after:inset-y-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg",
            blocked !== null ? "cursor-not-allowed" : "cursor-ew-resize",
          )}
        />
      </Tip>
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

export function Timeline({ steps, labels, componentName, expanded, selectedStepId, selectedSubId, editingId, onToggle, onSelectStep, onSelectSub, onOpenSketch, onOpenExtrude, edit }: TimelineProps) {
  const t = useT();
  const track = useRef<HTMLDivElement>(null);
  const refocusMarker = useRef(false);
  const ids = steps.map((s) => s.featureId);
  const position = markerPosition(ids, edit?.markerBefore ?? null);
  const renaming = edit?.renamingId ? steps.find((s) => s.featureId === edit.renamingId) : undefined;

  const marker = edit && steps.length > 0 ? <RollMarker key="marker" position={position} ids={ids} names={steps.map((s) => s.label)} track={track} onMove={edit.onMarker} blocked={edit.markerBlocked} onBlocked={edit.onMarkerBlocked} refocusRef={refocusMarker} /> : null;
  const behind = edit ? position : steps.length;
  return (
    <section aria-label={t("main.timeline.label")} className="flex h-[40px] flex-none items-center gap-3 border-t border-line bg-surface px-2.5" data-testid="timeline">
      <div
        ref={track}
        role="list"
        className="relative flex h-8 min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-ctl border border-line bg-surface px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        data-testid="timeline-track"
      >
        {steps.length === 0 ? <span className="px-1 text-[12.5px] text-muted">{t("main.timeline.empty")}</span> : null}
        {steps.map((step, index) => {
          const selected = step.featureId === selectedStepId;
          const editing = step.featureId === editingId;
          const before = index === position ? marker : null;
          if (step.kind !== "sketch") {
            return (
              <div key={step.featureId} role="none" className="contents">
                {before}
                <div role="listitem" data-step-item={step.featureId} className="flex flex-none">
                  <StepButton
                    step={step}
                    labels={labels}
                    selected={selected}
                    editing={editing}
                    edit={edit}
                    onSelect={() => onSelectStep(step.featureId)}
                    {...(step.draft ? {} : { onOpen: () => onOpenExtrude(step.featureId) })}
                  />
                </div>
              </div>
            );
          }
          const open = expanded.has(step.featureId);
          const dim = step.look !== undefined;
          return (
            <div key={step.featureId} role="none" className="contents">
              {before}
              <div role="listitem" data-step-item={step.featureId} className="flex flex-none">
                <div
                  role="group"
                  aria-label={step.label}
                  className={cx(
                    "relative inline-flex h-6 flex-none overflow-hidden rounded-sm border bg-surface",
                    dim && "border-dashed",
                    open ? "border-muted" : selected || editing ? "border-primary" : dim ? "border-muted" : "border-line-strong",
                  )}
                >
                  <StepButton
                    step={step}
                    labels={labels}
                    selected={selected}
                    editing={editing}
                    framed
                    edit={edit}
                    onSelect={() => onSelectStep(step.featureId)}
                    onOpen={() => onOpenSketch(step.featureId)}
                  />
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
                  {open ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-0.5 bg-primary" /> : null}
                </div>
              </div>
            </div>
          );
        })}
        {position >= steps.length ? marker : null}
      </div>
      <div className="min-w-[210px] flex-none text-right text-[12px] whitespace-nowrap text-muted" data-testid="timeline-position">
        {t("main.timeline.position", { current: behind, total: steps.length })} · <b className="font-semibold text-fg">{componentName}</b>
      </div>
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
    </section>
  );
}
