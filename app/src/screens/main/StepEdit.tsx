// The small parts of timeline editing that are drawn: the entries of the menu of a step or a body row, the menu of an extrusion step, the
// field a name is typed in, and the marks of a step that is switched off or lies behind the rollback marker. What they do is decided in
// timeline-edit-model.ts and run by use-timeline-edit.tsx; these only draw it.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useT } from "../../i18n/runtime.ts";
import { linkedText } from "../../model/linked-text.ts";
import { cx } from "../../ui/cx.ts";
import { FloatingMenu } from "../../ui/FloatingMenu.tsx";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { lineAboveEntry, type EditAction, type EditEntry, type EditReason, type EditTarget } from "./timeline-edit-model.ts";
import { useHostWindow } from "../../ui/host-window.tsx";

const ACTION_GLYPH: Record<EditAction, GlyphName> = {
  showError: "warning",
  repick: "pointer",
  rename: "pencil",
  suppress: "eyeOff",
  unsuppress: "eye",
  rollBefore: "undo",
  rollEnd: "redo",
  delete: "trash",
};

/** The reason an entry is off, in words. */
export function reasonText(t: ReturnType<typeof useT>, reason: EditReason): string {
  return t(`steps.timeline.menuReason${reason}`);
}

function labelOf(t: ReturnType<typeof useT>, action: EditAction, target: EditTarget): string {
  const body = target.kind === "body";
  switch (action) {
    case "showError":
      return t("steps.timeline.menuShowError");
    // The same words as the button of the same name in the step's dialog (one source, so the two never differ).
    case "repick":
      return t("featureDialog.repick");
    case "rename":
      return t("steps.timeline.menuRename");
    case "suppress":
      return t(body ? "steps.timeline.menuSuppressBody" : "steps.timeline.menuSuppress");
    case "unsuppress":
      return t(body ? "steps.timeline.menuUnsuppressBody" : "steps.timeline.menuUnsuppress");
    case "rollBefore":
      return t("steps.timeline.menuRollBefore");
    case "rollEnd":
      return t("steps.timeline.menuRollEnd");
    case "delete":
      return t("steps.timeline.menuDelete");
  }
}

export interface EditEntriesProps {
  entries: readonly EditEntry[];
  target: EditTarget;
  /** An entry that can be used was chosen. */
  onRun: (action: EditAction) => void;
  /** A line above the first entry, whatever the entry says itself (the menus that have an entry of their own before these). */
  separatorFirst?: boolean;
}

/**
 * The entries of the editing menu, in the same look as the entry "Skizzenebene neu wählen": icon, name, an accent line on the left on
 * hover and focus. An entry that cannot be used stays in place and reachable, does nothing, and says why in its own tooltip.
 */
export function EditEntries({ entries, target, onRun, separatorFirst = false }: EditEntriesProps) {
  const t = useT();
  // The entry that deletes is told apart by its icon in the destructive colour and its place below a line; its words stay in the text colour,
  // because the destructive colour does not reach 4.5:1 on the hovered entry in every theme.
  return (
    <>
      {entries.map((entry, i) => {
        const blocked = entry.reason !== null || entry.linked !== undefined;
        // What belongs to a file says so even when something else is in the way too: it is the reason that stays.
        const reason = entry.linked !== undefined ? linkedText(t, entry.linked) : entry.reason === null ? "" : reasonText(t, entry.reason);
        return (
          <div key={entry.action} role="none">
            {lineAboveEntry(i, entry, separatorFirst) ?<div role="separator" data-testid={`edit-menu-line-${entry.action}`} className="my-1 h-px bg-line" /> : null}
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              data-edit-item=""
              aria-disabled={blocked || undefined}
              aria-description={blocked ? reason : undefined}
              data-testid={`edit-menu-${entry.action}`}
              data-tip={reason}
              data-align="start"
              data-side="bottom"
              onClick={() => {
                if (!blocked) onRun(entry.action);
              }}
              className={cx(
                "hc-tipbox relative flex h-[34px] w-full items-center gap-2.5 px-3 text-left [--hc-tip-max:260px]",
                "before:absolute before:top-0 before:bottom-0 before:left-0 before:hidden before:w-[3px] before:bg-primary before:content-['']",
                blocked
                  ? "cursor-not-allowed text-muted focus-visible:before:block focus-visible:outline-none"
                  : "cursor-pointer hover:bg-primary-soft hover:before:block focus-visible:bg-primary-soft focus-visible:before:block focus-visible:outline-none",
              )}
            >
              <span className={cx("text-[18px]", entry.destructive && !blocked ? "text-destructive" : "text-muted", blocked && "opacity-60")}>
                <Glyph name={ACTION_GLYPH[entry.action]} />
              </span>
              <span className={cx("flex-1", blocked && "opacity-60")}>{labelOf(t, entry.action, target)}</span>
            </button>
          </div>
        );
      })}
    </>
  );
}

export interface StepMenuProps extends EditEntriesProps {
  at: { x: number; y: number };
  name: string;
  /** Entries after the editing ones (the entry "Gruppieren"). */
  extra?: ReactNode;
  onClose: (focusBack: boolean) => void;
}

/** The menu of a step that has no menu of its own (an extrusion): the editing entries alone, opened where the pointer is. */
export function StepMenu({ at, name, entries, target, onRun, onClose, extra }: StepMenuProps) {
  const t = useT();
  return (
    <FloatingMenu anchor={at} label={t("steps.timeline.menuLabel", { name })} width={280} testId="step-menu" onClose={onClose}>
      <EditEntries
        entries={entries}
        target={target}
        onRun={(action) => {
          onClose(false);
          onRun(action);
        }}
      />
      {extra}
    </FloatingMenu>
  );
}

// ---- the name typed in a row ---------------------------------------------------------------------------------------------------------

export interface NameFieldProps {
  /** The current name: the field starts with it, selected. */
  initial: string;
  ariaLabel: string;
  testId: string;
  /** What is wrong with the text typed so far, in words (null: nothing). Called on every keystroke. */
  issue: (draft: string) => string | null;
  /** Takes the name. true: it was taken and the field closes; false: it stays open (the model was busy, the name was refused). focusBack as for onCancel. */
  onCommit: (draft: string, focusBack: boolean) => Promise<boolean>;
  /** The field closes without a change; focusBack: the focus goes back to where it was (Esc, Enter), not elsewhere (a click elsewhere). */
  onCancel: (focusBack: boolean) => void;
  className?: string;
}

/**
 * The field a step or body is renamed in. A problem shows on every keystroke, in words, in a box next to the field (never colour alone: the
 * field is marked invalid and the box has the message); Enter or leaving the field keeps a valid name, Esc drops the change. The box is drawn
 * over the page, so no scrolling list clips it and nothing moves.
 */
export function NameField({ initial, ariaLabel, testId, issue, onCommit, onCancel, className }: NameFieldProps) {
  const [draft, setDraft] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const messageId = useId();
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const problem = issue(draft);
  const keep = async (fromBlur: boolean) => {
    if (finished.current) return;
    if (problem) {
      if (fromBlur) {
        finished.current = true;
        onCancel(false);
      }
      return;
    }
    if (draft.trim() === initial) {
      finished.current = true;
      onCancel(!fromBlur);
      return;
    }
    finished.current = true;
    const taken = await onCommit(draft, !fromBlur);
    if (!taken) finished.current = false;
  };
  return (
    <span className={cx("relative flex min-w-0 flex-1", className)} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
      <input
        ref={input}
        type="text"
        value={draft}
        spellCheck={false}
        autoComplete="off"
        aria-label={ariaLabel}
        aria-invalid={problem !== null}
        aria-describedby={problem ? messageId : undefined}
        data-testid={testId}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            void keep(false);
          } else if (e.key === "Escape") {
            e.preventDefault();
            if (finished.current) return;
            finished.current = true;
            onCancel(true);
          }
        }}
        onBlur={() => void keep(true)}
        className={cx(
          "h-[22px] min-w-0 flex-1 rounded-[3px] border bg-surface px-[5px] text-[13px] font-medium text-fg outline-none",
          problem ? "border-destructive shadow-[inset_0_0_0_1px_var(--c-destructive)]" : "border-primary shadow-[inset_0_0_0_1px_var(--c-primary)]",
        )}
      />
      {problem ? <FieldMessage id={messageId} anchor={input} testId={`${testId}-message`} text={problem} /> : null}
    </span>
  );
}

/** The message of a field, drawn over the page under the field (above it when the window ends there). */
function FieldMessage({ id, anchor, testId, text }: { id: string; anchor: RefObject<HTMLElement | null>; testId: string; text: string }) {
  const host = useHostWindow();
  const box = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const field = anchor.current;
    const el = box.current;
    if (!field || !el) return;
    const rect = field.getBoundingClientRect();
    const height = el.offsetHeight;
    const below = rect.bottom + 4 + height + 8 <= host.innerHeight;
    const width = el.offsetWidth;
    setPlace({ left: Math.max(8, Math.min(rect.left, host.innerWidth - width - 8)), top: below ? rect.bottom + 4 : rect.top - 4 - height });
  }, [anchor, text, host]);
  return createPortal(
    <span
      ref={box}
      id={id}
      role="alert"
      data-testid={testId}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
      className="fixed z-[95] flex w-max max-w-[320px] items-start gap-1.5 rounded-ctl border border-destructive bg-surface px-2 py-1.5 text-[12.5px] leading-[18px] font-medium whitespace-normal text-destructive shadow-dialog"
    >
      <span className="mt-[2px] inline-flex text-sm">
        <Glyph name="warning" />
      </span>
      <span>{text}</span>
    </span>,
    host.document.body,
  );
}

/** The floating field of a step in the timeline (its buttons show no name): over the step, a few pixels above it. */
export function NamePopover({ anchorTestId, ...field }: NameFieldProps & { anchorTestId: string }) {
  // The step is on the page when its field opens; its place is read once.
  const [rect] = useState(() => document.querySelector(`[data-testid="${CSS.escape(anchorTestId)}"]`)?.getBoundingClientRect() ?? new DOMRect(8, window.innerHeight - 40, 28, 24));
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - 238));
  return createPortal(
    <div
      data-testid="timeline-rename-box"
      style={{ left, bottom: window.innerHeight - rect.top + 6 }}
      className="fixed z-[90] flex w-[230px] rounded-ctl border border-muted bg-surface p-1.5 shadow-dialog"
    >
      <NameField {...field} />
    </div>,
    document.body,
  );
}

// ---- the marks of a step that is not built ---------------------------------------------------------------------------------------------

/**
 * The sign of a step that is switched off (a circle with a slash) or lies behind the rollback marker (an arrow back to a bar). Drawn in the
 * text colour at full strength where it must be seen, so it never relies on colour: its shape says it, and so does the tooltip.
 */
export function StateMark({ kind, className }: { kind: "suppressed" | "rolledBack"; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cx("inline-block flex-none", className)} data-mark={kind}>
      {kind === "suppressed" ? (
        <>
          <circle cx="12" cy="12" r="8" />
          <path d="M6.5 17.5 17.5 6.5" />
        </>
      ) : (
        <>
          <path d="M19 5v14" />
          <path d="M15 12H5" />
          <path d="m9 8-4 4 4 4" />
        </>
      )}
    </svg>
  );
}
