// The node "Ansichten" of the browser tree: the node with its plus, the row
// of the ten digit keys, and the list of the saved views. A click on a free key saves the camera there, a click on a used key or on a
// view jumps to it; a view is renamed in its row, updated, put on another key and deleted from its hover buttons, its context menu or
// the keys F2 and Delete. The decisions are in view-list-model.ts and use-named-views.tsx; this file only draws and forwards.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { type ViewKey } from "../../document/views.ts";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { IconAlert } from "../../ui/icons.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { TreeRow } from "./tree-model.ts";
import { keySlots, nameRuleIssue, STRIP_KEYS, usedKeyCount } from "./view-list-model.ts";
import type { ViewsNodeProps } from "./views-node-props.ts";

type RowKeyDown = (event: KeyboardEvent<HTMLDivElement>) => void;

const stop = (event: MouseEvent) => event.stopPropagation();

// ---- the node --------------------------------------------------------------------------------------------------------------

export function ViewsNodeRow({ row, node, tabbable, onKeyDown, onActivate }: { row: TreeRow; node: ViewsNodeProps; tabbable: boolean; onKeyDown: RowKeyDown; onActivate: () => void }) {
  const t = useT();
  const count = row.count ?? 0;
  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={false}
      aria-expanded={row.expanded}
      aria-label={t("main.views.nodeLabel", { count })}
      tabIndex={tabbable ? 0 : -1}
      data-row-id={row.id}
      data-testid={`tree-row-${row.id}`}
      onClick={onActivate}
      onKeyDown={onKeyDown}
      style={{ paddingLeft: 10 + row.depth * 18 }}
      className="relative flex h-7 cursor-pointer items-center gap-1.5 bg-transparent pr-1.5 text-[13px] font-medium whitespace-nowrap hover:bg-surface-2"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={row.expanded ? t("main.tree.collapse") : t("main.tree.expand")}
        onClick={(e) => {
          e.stopPropagation();
          onActivate();
        }}
        className="inline-grid size-[18px] cursor-pointer place-items-center rounded-sm text-[14px] text-muted hover:text-fg"
      >
        <Glyph name={row.expanded ? "chevronDown" : "chevronRight"} />
      </button>
      <span className="text-[16px] text-muted">
        <Glyph name="folder" />
      </span>
      <span className="min-w-0 flex-1 overflow-hidden">
        {row.label}
        <small data-testid="views-count" className="ml-1.5 text-[11px] font-semibold text-muted">
          {count}
        </small>
      </span>
      <Tip label={node.hasCamera ? t("main.views.add") : t("main.views.noCamera")} align="end" className="[--hc-tip-max:200px]">
        <button
          type="button"
          tabIndex={-1}
          aria-label={t("main.views.add")}
          aria-disabled={!node.hasCamera}
          data-testid="views-add"
          onClick={(e) => {
            e.stopPropagation();
            if (node.hasCamera) node.onAdd();
          }}
          className={cx("inline-grid size-6 place-items-center rounded-sm text-[18px] text-create hover:bg-surface-2", node.hasCamera ? "cursor-pointer" : "cursor-not-allowed opacity-45")}
        >
          <Glyph name="plus" />
        </button>
      </Tip>
    </div>
  );
}

// ---- the row of the ten digit keys -----------------------------------------------------------------------------------------

const HINT_DELAY_MS = 450;

export function ViewKeyStrip({ node }: { node: ViewsNodeProps }) {
  const t = useT();
  const slots = keySlots(node.views, node.current);
  const caps = useRef<(HTMLButtonElement | null)[]>([]);
  // The key that carries the one tab stop of the strip (the arrows move it).
  const [tabStop, setStop] = useState(0);
  // The tooltip is one element under the caps, not one per cap: it stays inside the tree whatever key it is about.
  const [hint, setHint] = useState<ViewKey | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const arm = (key: ViewKey) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setHint(key), HINT_DELAY_MS);
  };
  const disarm = () => {
    window.clearTimeout(timer.current);
    setHint(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = caps.current.findIndex((el) => el === document.activeElement);
    if (at < 0) return;
    let next = at;
    if (event.key === "ArrowLeft") next = Math.max(0, at - 1);
    else if (event.key === "ArrowRight") next = Math.min(STRIP_KEYS.length - 1, at + 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = STRIP_KEYS.length - 1;
    else return;
    event.preventDefault();
    setStop(next);
    caps.current[next]?.focus();
  };

  const hintSlot = hint === null ? null : slots.find((s) => s.key === hint);
  const hintText = !hintSlot
    ? ""
    : !node.hasCamera
      ? t("main.views.noCamera")
      : hintSlot.view
        ? t("main.views.keyTakenTip", { name: hintSlot.view.name })
        : t("main.views.keyFreeTip", { key: hintSlot.key, name: t("main.views.defaultName", { key: hintSlot.key }) });

  return (
    <div role="group" aria-label={t("main.views.stripLabel")} data-testid="view-strip" className="py-1 pr-2.5 pl-7" onKeyDown={onKeyDown}>
      <div className="relative">
        <div className="grid grid-cols-10 gap-[2px]">
          {slots.map((slot, index) => (
            <button
              key={slot.key}
              ref={(el) => {
                caps.current[index] = el;
              }}
              type="button"
              tabIndex={index === tabStop ? 0 : -1}
              aria-label={slot.view ? t("main.views.keyTaken", { key: slot.key, name: slot.view.name }) : t("main.views.keyFree", { key: slot.key })}
              aria-disabled={!node.hasCamera}
              aria-current={slot.current ? "true" : undefined}
              data-testid={`view-key-${slot.key}`}
              data-taken={slot.view ? "true" : "false"}
              onClick={(e) => {
                if (node.hasCamera) node.onKeyCap(slot.key, e.ctrlKey);
              }}
              onPointerEnter={() => arm(slot.key)}
              onPointerLeave={disarm}
              onFocus={() => {
                setStop(index);
                arm(slot.key);
              }}
              onBlur={disarm}
              className={cx(
                "mono h-6 min-w-0 rounded-[3px] border p-0 text-[11.5px] font-semibold",
                node.hasCamera ? "cursor-pointer" : "cursor-not-allowed opacity-45",
                slot.current
                  ? "border-primary bg-primary text-on-primary"
                  : slot.view
                    ? "border-primary bg-primary-soft text-fg"
                    : "border-line-strong bg-surface text-muted hover:border-dashed hover:border-primary hover:text-fg",
              )}
            >
              {slot.key}
            </button>
          ))}
        </div>
        {hintText ? (
          <div role="tooltip" data-testid="view-strip-tip" className="pointer-events-none absolute top-full right-0 left-0 z-30 mt-1.5 rounded-[4px] border border-line-strong bg-surface px-[9px] py-[5px] text-[12px] leading-[1.35] font-medium whitespace-normal text-fg shadow-[0_4px_14px_rgb(0_0_0/0.16)]">
            {hintText}
          </div>
        ) : null}
      </div>
      {/* Two lines are reserved for the caption, so the list under it never moves when the count changes. */}
      <div data-testid="view-strip-caption" className="mt-1.5 min-h-[30px] text-[11.5px] leading-[15px] whitespace-normal text-muted">
        {t("main.views.stripCaption", { used: usedKeyCount(node.views) })}
      </div>
    </div>
  );
}

// ---- one saved view --------------------------------------------------------------------------------------------------------

export function ViewRow({ row, node, tabbable, onKeyDown, onActivate }: { row: TreeRow; node: ViewsNodeProps; tabbable: boolean; onKeyDown: RowKeyDown; onActivate: () => void }) {
  const t = useT();
  const view = node.views.find((v) => v.id === row.viewId);
  if (!view) return null;
  const current = node.current.has(view.id);
  const renaming = node.open?.id === view.id && node.open.kind === "rename";
  const picking = node.open?.id === view.id && node.open.kind === "key";
  const tip = renaming ? "" : view.key === null ? t("main.views.rowTip", { name: view.name }) : t("main.views.rowTipKey", { name: view.name, key: view.key });

  const handleKey: RowKeyDown = (event) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "F2") {
      event.preventDefault();
      node.onStartRename(view.id);
    } else if (event.key === "Delete") {
      event.preventDefault();
      node.onAskDelete(view.id);
    } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      node.onOpenMenu(view.id, rect.left + 60, rect.bottom);
    } else {
      onKeyDown(event);
    }
  };

  const action = (label: string, glyph: "pencil" | "refresh" | "trash", testId: string, run: () => void, enabled = true) => (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      aria-disabled={!enabled}
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation();
        if (enabled) run();
      }}
      onDoubleClick={stop}
      className={cx("inline-grid size-6 place-items-center rounded-sm text-[16px] text-muted hover:text-fg", enabled ? "cursor-pointer" : "cursor-not-allowed opacity-45")}
    >
      <Glyph name={glyph} />
    </button>
  );

  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={false}
      aria-current={current ? "true" : undefined}
      aria-label={view.key === null ? view.name : t("main.views.rowKey", { name: view.name, key: view.key })}
      tabIndex={tabbable ? 0 : -1}
      data-row-id={row.id}
      data-testid={`tree-row-${row.id}`}
      data-current={current ? "true" : "false"}
      data-key={view.key ?? ""}
      data-tip={tip}
      data-align="start"
      data-side="bottom"
      onClick={() => {
        if (!renaming) onActivate();
      }}
      onDoubleClick={() => {
        if (!renaming) node.onStartRename(view.id);
      }}
      onKeyDown={handleKey}
      onContextMenu={(e) => {
        e.preventDefault();
        node.onOpenMenu(view.id, e.clientX, e.clientY);
      }}
      style={{ paddingLeft: 10 + row.depth * 18 }}
      className={cx(
        "hc-tipbox group relative flex h-7 cursor-pointer items-center gap-1.5 pr-2 text-[13px] font-medium whitespace-nowrap [--hc-tip-max:200px]",
        current
          ? "bg-primary-soft before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']"
          : picking || renaming
            ? "bg-surface-2 shadow-[inset_0_0_0_1px_var(--c-line-strong)]"
            : "hover:bg-surface-2",
      )}
    >
      <span aria-hidden="true" className="inline-block size-[18px]" />
      <span className={cx("text-[16px]", current ? "text-primary" : "text-muted")}>
        <Glyph name="camera" />
      </span>
      {renaming ? <RenameField key={view.id} node={node} id={view.id} name={view.name} /> : <span className="min-w-0 flex-1 overflow-hidden">{view.name}</span>}
      {renaming ? null : (
        <span className="absolute top-px right-1 hidden items-center rounded-[3px] bg-surface-2 pl-1.5 group-focus-visible:inline-flex group-hover:inline-flex">
          {action(t("main.views.renameAction", { name: view.name }), "pencil", "view-action-rename", () => node.onStartRename(view.id))}
          {action(t("main.views.updateAction", { name: view.name }), "refresh", "view-action-update", () => node.onUpdate(view.id), node.hasCamera)}
          {action(t("main.views.deleteAction", { name: view.name }), "trash", "view-action-delete", () => node.onAskDelete(view.id))}
        </span>
      )}
    </div>
  );
}

// ---- the inline rename ----------------------------------------------------------------------------------------------------

/**
 * The name of a view typed in its row. The rule is checked on every keystroke: a problem turns the field red and a message with the
 * current state ("Zu lang: 84 von höchstens 80 Zeichen.") appears over the list under the row, taking no room, so nothing moves.
 * Enter and leaving the field keep a valid name, Esc drops the change; an invalid name is never sent.
 */
function RenameField({ node, id, name }: { node: ViewsNodeProps; id: string; name: string }) {
  const t = useT();
  const [draft, setDraft] = useState(name);
  const [touched, setTouched] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const messageId = useId();

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    el.select();
    el.scrollIntoView({ block: "nearest" });
  }, []);

  const issue = nameRuleIssue(draft);
  const shown = touched && issue ? t(issue.key, issue.params) : null;

  const cancel = (focusRow: boolean) => {
    if (finished.current) return;
    finished.current = true;
    node.onCloseOpen(focusRow);
  };
  const keep = async (fromBlur: boolean) => {
    if (finished.current) return;
    if (issue) {
      // Marks the problem (also for a name that was never touched); nothing is sent.
      setTouched(true);
      return;
    }
    if (draft.trim() === name) return cancel(!fromBlur);
    finished.current = true;
    // A rename that ends in the field losing the focus does not take the focus back to the row.
    const outcome = await node.onRename(id, draft, !fromBlur);
    // A busy model leaves the field open so the user can try again.
    if (outcome === "busy") finished.current = false;
  };

  return (
    <span className="relative flex min-w-0 flex-1" onClick={stop} onDoubleClick={stop}>
      <input
        ref={input}
        type="text"
        value={draft}
        spellCheck={false}
        autoComplete="off"
        aria-label={t("main.views.renameLabel", { name })}
        aria-invalid={shown !== null}
        aria-describedby={shown ? messageId : undefined}
        data-testid="view-rename"
        onChange={(event) => {
          setTouched(true);
          setDraft(event.currentTarget.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void keep(false);
          } else if (event.key === "Escape") {
            // The field owns this Esc: a command that listens for Esc further out does not see it.
            event.preventDefault();
            event.stopPropagation();
            cancel(true);
          }
        }}
        onBlur={() => {
          // Leaving the field keeps a valid name; one that breaks the rule is dropped, as it was never sent.
          if (issue) cancel(false);
          else void keep(true);
        }}
        className={cx(
          // The field draws its own frame, so the global focus ring would be a frame inside a frame.
          "h-[22px] min-w-0 flex-1 rounded-[3px] border bg-surface px-[5px] text-[13px] font-medium text-fg outline-none",
          shown ? "border-destructive shadow-[inset_0_0_0_1px_var(--c-destructive)]" : "border-primary shadow-[inset_0_0_0_1px_var(--c-primary)]",
        )}
      />
      {shown ? (
        <span
          id={messageId}
          role="alert"
          data-testid="view-rename-message"
          className="absolute top-full right-0 left-[-44px] z-30 mt-1 flex items-start gap-1.5 rounded-ctl border border-destructive bg-surface px-2 py-1.5 text-[12.5px] leading-[18px] font-medium whitespace-normal text-destructive shadow-dialog"
        >
          <span className="mt-[2px] inline-flex text-sm">
            <IconAlert />
          </span>
          <span>{shown}</span>
        </span>
      ) : null}
    </span>
  );
}
