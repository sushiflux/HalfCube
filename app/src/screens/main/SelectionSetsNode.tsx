// The folder "Auswahlsätze" of the browser tree: the node with its plus and the list of the selection sets. The plus takes what
// is selected now and opens the name of the new set in a row of the folder; a click on a set selects its objects in the 3D view; a set is renamed in its row, replaced
// by the current selection and deleted from its hover buttons, its context menu or the keys F2 and Delete. A set that has lost objects says so with a warning sign and
// "3/4"; it is never changed by itself. The decisions are in selection-set-model.ts and use-selection-sets.tsx; this file only draws and forwards.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { selectionSetNameIssue, MAX_SELECTION_SET_NAME_LENGTH } from "../../document/selection-sets.ts";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { IconAlert } from "../../ui/icons.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { useHostWindow } from "../../ui/host-window.tsx";
import { countText } from "./selection-set-model.ts";
import type { SelectionSetsNodeProps } from "./selection-sets-node-props.ts";
import { selectionSetRowId, type TreeRow } from "./tree-model.ts";
import { usePopover } from "./ViewPopovers.tsx";
import { focusLater } from "../../ui/focus-later.ts";

type RowKeyDown = (event: KeyboardEvent<HTMLDivElement>) => void;

const stop = (event: MouseEvent) => event.stopPropagation();

/** Gives the focus back to the row of a set. */
const focusRowOf = (id: string): void => {
  focusLater(() => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(selectionSetRowId(id))}"]`));
};

// ---- the node --------------------------------------------------------------------------------------------------------------

export function SelectionSetsNodeRow({ row, node, onKeyDown, onActivate }: { row: TreeRow; node: SelectionSetsNodeProps; onKeyDown: RowKeyDown; onActivate: () => void }) {
  const t = useT();
  const count = row.count ?? 0;
  const disabled = node.addReason !== null;
  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={false}
      aria-expanded={row.expanded}
      aria-label={t("main.sets.nodeLabel", { count })}
      tabIndex={-1}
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
        <Glyph name="selectionSet" />
      </span>
      <span className="min-w-0 flex-1 overflow-hidden">
        {row.label}
        <small data-testid="sets-count" className="ml-1.5 text-[11px] font-semibold text-muted">
          {count}
        </small>
      </span>
      <Tip label={disabled ? node.addReason! : t("main.sets.add")} align="end" className="[--hc-tip-max:230px]">
        <button
          type="button"
          tabIndex={-1}
          aria-label={t("main.sets.add")}
          aria-disabled={disabled}
          data-testid="sets-add"
          onClick={(e) => {
            e.stopPropagation();
            if (!disabled) node.onAdd();
          }}
          className={cx("inline-grid size-6 place-items-center rounded-sm text-[18px] text-create hover:bg-surface-2", disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer")}
        >
          <Glyph name="plus" />
        </button>
      </Tip>
    </div>
  );
}

// ---- one set -------------------------------------------------------------------------------------------------------------

export function SelectionSetRow({ row, node, tabbable, onKeyDown }: { row: TreeRow; node: SelectionSetsNodeProps; tabbable: boolean; onKeyDown: RowKeyDown }) {
  const t = useT();
  // The row of a set that is about to be made has no set yet: it is the name field.
  if (row.setId === undefined) {
    return (
      <div
        role="treeitem"
        aria-level={row.depth + 1}
        aria-selected={true}
        data-row-id={row.id}
        data-testid={`tree-row-${row.id}`}
        style={{ paddingLeft: 10 + row.depth * 18 }}
        className="relative flex h-7 items-center gap-1.5 bg-surface-2 pr-2 text-[13px] font-medium whitespace-nowrap shadow-[inset_0_0_0_1px_var(--c-line-strong)]"
      >
        <span aria-hidden="true" className="inline-block size-[18px]" />
        <span className="text-[16px] text-muted">
          <Glyph name="selectionSet" />
        </span>
        {node.open?.kind === "new" ? <SetNameField key="new" initial={node.open.name} label={t("main.sets.newLabel")} testId="set-new-name" keepWhenUnchanged onCommit={(name, focusRow) => node.onCommitNew(name, focusRow)} onCancel={() => node.onCloseOpen(false)} /> : null}
      </div>
    );
  }
  const set = node.sets.find((s) => s.id === row.setId);
  if (!set) return null;
  const info = node.info.get(set.id);
  const missing = info?.missing ?? 0;
  const selected = info?.selected ?? false;
  const renaming = node.open?.kind === "rename" && node.open.id === set.id;
  const menuOpen = node.menu?.id === set.id;
  const objects = t(set.members.length === 1 ? "main.sets.objectOne" : "main.sets.objectMany", { count: set.members.length });
  const label = missing === 0 ? t("main.sets.rowLabel", { name: set.name, objects }) : t("main.sets.rowLabelMissing", { name: set.name, have: set.members.length - missing, total: set.members.length, missing });
  const tip = renaming ? "" : t("main.sets.rowTip", { name: set.name });

  const handleKey: RowKeyDown = (event) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "F2") {
      event.preventDefault();
      node.onStartRename(set.id);
    } else if (event.key === "Delete") {
      event.preventDefault();
      node.onAskDelete(set.id);
    } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      node.onOpenMenu(set.id, rect.left + 60, rect.bottom);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      node.onSelect(set.id);
    } else {
      onKeyDown(event);
    }
  };

  const action = (name: string, glyph: GlyphName, testId: string, run: () => void, reason: string | null) => (
    <Tip label={reason ?? name} align="end" className="[--hc-tip-max:230px]">
      <button
        type="button"
        tabIndex={-1}
        aria-label={name}
        aria-disabled={reason !== null}
        data-testid={testId}
        onClick={(e) => {
          e.stopPropagation();
          if (reason === null) run();
        }}
        onDoubleClick={stop}
        className={cx("inline-grid size-6 place-items-center rounded-sm text-[16px] text-muted hover:text-fg", reason === null ? "cursor-pointer" : "cursor-not-allowed opacity-45")}
      >
        <Glyph name={glyph} />
      </button>
    </Tip>
  );

  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={selected}
      aria-label={label}
      tabIndex={tabbable ? 0 : -1}
      data-row-id={row.id}
      data-testid={`tree-row-${row.id}`}
      data-selected={selected ? "true" : "false"}
      data-missing={missing}
      data-tip={tip}
      data-align="start"
      data-side="bottom"
      onClick={() => {
        if (!renaming) node.onSelect(set.id);
      }}
      onDoubleClick={() => {
        if (!renaming) node.onStartRename(set.id);
      }}
      onKeyDown={handleKey}
      onContextMenu={(e) => {
        e.preventDefault();
        node.onOpenMenu(set.id, e.clientX, e.clientY);
      }}
      style={{ paddingLeft: 10 + row.depth * 18 }}
      className={cx(
        "hc-tipbox group relative flex h-7 cursor-pointer items-center gap-1.5 pr-2 text-[13px] font-medium whitespace-nowrap [--hc-tip-max:230px]",
        selected
          ? "bg-primary-soft before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']"
          : renaming || menuOpen
            ? "bg-surface-2 shadow-[inset_0_0_0_1px_var(--c-line-strong)]"
            : "hover:bg-surface-2",
      )}
    >
      <span aria-hidden="true" className="inline-block size-[18px]" />
      <span className={cx("text-[16px]", selected ? "text-primary" : "text-muted")}>
        <Glyph name="selectionSet" />
      </span>
      {renaming ? (
        <SetNameField key={set.id} initial={set.name} label={t("main.sets.renameLabel", { name: set.name })} testId="set-rename" onCommit={(name, focusRow) => node.onRename(set.id, name, focusRow)} onCancel={(focusRow) => node.onCloseOpen(focusRow)} />
      ) : (
        <span data-testid="set-name" className="min-w-0 flex-1 overflow-hidden">
          {set.name}
        </span>
      )}
      {renaming ? null : missing > 0 ? (
        <Tip label={t("main.sets.missingTip", { have: set.members.length - missing, total: set.members.length, missing })} align="end" className="shrink-0 [--hc-tip-max:260px]">
          <span data-testid="set-count" data-missing="true" className="mono inline-flex flex-none items-center gap-0.5 text-[11.5px] font-semibold text-warning">
            <span aria-hidden="true" className="text-[13px]">
              <Glyph name="warning" />
            </span>
            {countText(set, missing)}
          </span>
        </Tip>
      ) : (
        <span data-testid="set-count" data-missing="false" className="mono flex-none text-[11.5px] font-semibold text-muted">
          {set.members.length}
        </span>
      )}
      {renaming ? null : (
        <span className={cx("absolute top-px right-1 items-center rounded-[3px] bg-surface-2 pl-1.5 group-focus-visible:inline-flex group-hover:inline-flex", selected ? "inline-flex" : "hidden")}>
          {action(t("main.sets.replaceAction", { name: set.name }), "refresh", "set-action-replace", () => node.onAskReplace(set.id), node.replaceReason)}
          {action(t("main.sets.deleteAction", { name: set.name }), "trash", "set-action-delete", () => node.onAskDelete(set.id), node.deleteReason ?? null)}
        </span>
      )}
    </div>
  );
}

// ---- the name of a set -----------------------------------------------------------------------------------------------------

/**
 * The name of a set typed in its row. The rule is checked on every keystroke: a problem turns the field red and a message with the current state ("Zu lang: 84 von
 * höchstens 80 Zeichen.") appears over the list under the row, taking no room, so nothing moves. Enter and leaving the field keep a valid name, Esc drops the change; an
 * invalid name is never sent. A new set keeps the name offered when Enter is pressed on it unchanged; a rename to the same name just closes the field.
 */
function SetNameField({ initial, label, testId, keepWhenUnchanged = false, onCommit, onCancel }: { initial: string; label: string; testId: string; keepWhenUnchanged?: boolean; onCommit: (name: string, focusRow: boolean) => Promise<"done" | "busy" | "failed">; onCancel: (focusRow: boolean) => void }) {
  const t = useT();
  const host = useHostWindow();
  const [draft, setDraft] = useState(initial);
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

  const rule = selectionSetNameIssue(draft);
  const shown = touched && rule ? (rule === "empty" ? t("rules.required") : t("rules.tooLong", { current: draft.length, max: MAX_SELECTION_SET_NAME_LENGTH })) : null;

  const cancel = (focusRow: boolean) => {
    if (finished.current) return;
    finished.current = true;
    onCancel(focusRow);
  };
  const keep = async (fromBlur: boolean) => {
    if (finished.current) return;
    if (rule) {
      // Marks the problem (also for a name that was never touched); nothing is sent.
      setTouched(true);
      return;
    }
    if (!keepWhenUnchanged && draft.trim() === initial) return cancel(!fromBlur);
    finished.current = true;
    // A commit that ends in the field losing the focus does not take the focus back to the row.
    const outcome = await onCommit(draft, !fromBlur);
    // A busy model leaves the field open so the user can try again.
    if (outcome === "busy") finished.current = false;
  };

  return (
    <span className="relative flex min-w-0 flex-1" onClick={stop} onDoubleClick={stop} onContextMenu={stop}>
      <input
        ref={input}
        type="text"
        value={draft}
        spellCheck={false}
        autoComplete="off"
        aria-label={label}
        aria-invalid={shown !== null}
        aria-describedby={shown ? messageId : undefined}
        data-testid={testId}
        onChange={(event) => {
          setTouched(true);
          setDraft(event.currentTarget.value);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") {
            event.preventDefault();
            void keep(false);
          } else if (event.key === "Escape") {
            // The field owns this Esc: the isolation and the selection further out do not see it.
            event.preventDefault();
            cancel(true);
          }
        }}
        onBlur={() => {
          // Leaving the field keeps a valid name; one that breaks the rule is dropped, as it was never sent.
          if (rule) cancel(false);
          else void keep(true);
        }}
        className={cx(
          // The field draws its own frame, so the global focus ring would be a frame inside a frame.
          "h-[22px] min-w-0 flex-1 rounded-[3px] border bg-surface px-[5px] text-[13px] font-medium text-fg outline-none",
          shown ? "border-destructive shadow-[inset_0_0_0_1px_var(--c-destructive)]" : "border-primary shadow-[inset_0_0_0_1px_var(--c-primary)]",
        )}
      />
      {shown ? createPortal(<NameMessage id={messageId} anchor={input} testId={`${testId}-message`} text={shown} />, host.document.body) : null}
    </span>
  );
}

/** The rule's message, drawn over the page under the field so no scrolling list clips it and nothing moves. */
function NameMessage({ id, anchor, testId, text }: { id: string; anchor: React.RefObject<HTMLInputElement | null>; testId: string; text: string }) {
  const rect = anchor.current?.getBoundingClientRect();
  return (
    <span
      id={id}
      role="alert"
      data-testid={testId}
      style={{ left: Math.max(8, (rect?.left ?? 8) - 44), top: (rect?.bottom ?? 0) + 4 }}
      className="fixed z-[95] flex w-max max-w-[320px] items-start gap-1.5 rounded-ctl border border-destructive bg-surface px-2 py-1.5 text-[12.5px] leading-[18px] font-medium whitespace-normal text-destructive shadow-dialog"
    >
      <span className="mt-[2px] inline-flex text-sm">
        <IconAlert />
      </span>
      <span>{text}</span>
    </span>
  );
}

// ---- the menu of a set -------------------------------------------------------------------------------------------------------

type SetMenuAction = "select" | "isolate" | "hide" | "all" | "replace" | "rename" | "delete";
const menuGlyph: Record<SetMenuAction, GlyphName> = { select: "pointer", isolate: "isolate", hide: "eyeOff", all: "selectionSet", replace: "refresh", rename: "pencil", delete: "trash" };

export function SetContextMenu({ node, setId }: { node: SelectionSetsNodeProps; setId: string }) {
  const host = useHostWindow();
  const t = useT();
  const set = node.sets.find((s) => s.id === setId);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const menu = node.menu;
  const { box, place } = usePopover(node.onCloseMenu, () => ({ at: { x: menu?.x ?? 0, y: menu?.y ?? 0 }, flipAbove: menu?.y ?? 0 }));
  const canHide = node.canHide(setId);
  const entries: { action: SetMenuAction; label: string; enabled: boolean; reason: string; separatorAbove?: boolean; danger?: boolean; shortcut?: string }[] = [
    { action: "select", label: t("main.sets.menuSelect"), enabled: true, reason: "" },
    { action: "isolate", label: t("main.sets.menuIsolate"), enabled: true, reason: "" },
    { action: "hide", label: t("main.sets.menuHide"), enabled: canHide, reason: t("main.sets.menuHideNone") },
    { action: "all", label: t("main.sets.menuAll"), enabled: false, reason: t("main.sets.menuAllTip") },
    { action: "replace", label: t("main.sets.menuReplace"), enabled: node.replaceReason === null, reason: node.replaceReason ?? "", separatorAbove: true },
    { action: "rename", label: t("main.sets.menuRename"), enabled: true, reason: "", shortcut: t("main.sets.keyF2") },
    { action: "delete", label: t("main.sets.menuDelete"), enabled: true, reason: "", danger: true, shortcut: t("main.sets.keyDelete") },
  ];
  const firstEnabled = entries.findIndex((e) => e.enabled);
  useEffect(() => {
    if (place) items.current[firstEnabled]?.focus();
  }, [place, firstEnabled]);
  if (!set || !menu) return null;

  const run = (action: SetMenuAction) => {
    node.onCloseMenu();
    switch (action) {
      case "select":
        node.onSelect(set.id);
        focusRowOf(set.id);
        break;
      case "isolate":
        node.onIsolate(set.id);
        break;
      case "hide":
        node.onHide(set.id);
        break;
      case "all":
        break;
      case "replace":
        node.onAskReplace(set.id);
        break;
      case "rename":
        node.onStartRename(set.id);
        break;
      case "delete":
        node.onAskDelete(set.id);
        break;
    }
  };

  const enabledIndexes = entries.flatMap((e, i) => (e.enabled ? [i] : []));
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = items.current.findIndex((el) => el === host.document.activeElement);
    const pos = enabledIndexes.indexOf(at);
    const focusAt = (i: number | undefined) => {
      if (i !== undefined) items.current[i]?.focus();
    };
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusAt(enabledIndexes[(pos + 1) % enabledIndexes.length]);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusAt(enabledIndexes[(pos - 1 + enabledIndexes.length) % enabledIndexes.length]);
        break;
      case "Home":
        event.preventDefault();
        focusAt(enabledIndexes[0]);
        break;
      case "End":
        event.preventDefault();
        focusAt(enabledIndexes[enabledIndexes.length - 1]);
        break;
      case "Escape":
        // The menu owns this Esc: the isolation and the selection further out do not see it.
        event.preventDefault();
        event.stopPropagation();
        node.onCloseMenu();
        focusRowOf(set.id);
        break;
      case "Tab":
        node.onCloseMenu();
        break;
    }
  };

  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label={t("main.sets.menuLabel", { name: set.name })}
      data-testid="set-menu"
      onKeyDown={onKeyDown}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
      className="fixed z-50 w-[290px] rounded-ctl border border-muted bg-surface py-1 text-[13px] font-medium text-fg shadow-dialog"
    >
      {entries.map((entry, index) => (
        <div key={entry.action} role="none">
          {entry.separatorAbove ? <div role="separator" className="my-1 h-px bg-line" /> : null}
          <button
            ref={(el) => {
              items.current[index] = el;
            }}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={!entry.enabled}
            data-testid={`set-menu-${entry.action}`}
            data-tip={entry.enabled ? "" : entry.reason}
            data-align="start"
            data-side="bottom"
            onClick={() => entry.enabled && run(entry.action)}
            className={cx(
              "hc-tipbox relative flex h-[34px] w-full items-center gap-2.5 px-3 text-left [--hc-tip-max:260px]",
              "before:absolute before:top-0 before:bottom-0 before:left-0 before:hidden before:w-[3px] before:bg-primary before:content-['']",
              entry.enabled
                ? "cursor-pointer hover:bg-primary-soft hover:before:block focus-visible:bg-primary-soft focus-visible:before:block focus-visible:outline-none"
                : "cursor-not-allowed text-muted opacity-60",
              entry.danger && entry.enabled && "text-destructive",
            )}
          >
            <span className={cx("text-[18px]", entry.danger && entry.enabled ? "text-destructive" : "text-muted")}>
              <Glyph name={menuGlyph[entry.action]} />
            </span>
            <span className="flex-1">{entry.label}</span>
            {entry.shortcut ? <span className="mono text-[11.5px] text-muted">{entry.shortcut}</span> : null}
          </button>
        </div>
      ))}
    </div>,
    host.document.body,
  );
}
