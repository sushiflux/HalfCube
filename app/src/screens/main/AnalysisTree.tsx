// The node "Analysen" of the browser tree: the node with its plus, one row per entry (kind symbol, name, what it points at, the eye), the
// inline rename and the context menu of an entry. Also the "Analyse" menu that creates an entry (opened from the toolbar button and from the
// plus on the node). The decisions are in use-analyses.tsx and analysis-model.ts; this file only draws and forwards.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { analysisOf } from "../../analyses/registry.ts";
import { analysisNameIssue, MAX_ANALYSIS_NAME_LENGTH } from "../../document/index.ts";
import type { Analysis } from "../../document/types.ts";
import { useT } from "../../i18n/runtime.ts";
import { lockedReason } from "../../platform-limits.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { IconAlert } from "../../ui/icons.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { AnalysesNodeProps } from "./analyses-node-props.ts";
import { RowEyeButton } from "./RowEye.tsx";
import type { TreeRow } from "./tree-model.ts";
import { usePopover } from "./ViewPopovers.tsx";
import { useHostWindow } from "../../ui/host-window.tsx";

type RowKeyDown = (event: KeyboardEvent<HTMLDivElement>) => void;
const stop = (event: MouseEvent) => event.stopPropagation();

// ---- the node ------------------------------------------------------------------------------------------------------------------

export function AnalysesNodeRow({ row, node, onKeyDown, onActivate }: { row: TreeRow; node: AnalysesNodeProps; onKeyDown: RowKeyDown; onActivate: () => void }) {
  const t = useT();
  const count = row.count ?? 0;
  const locked = lockedReason("bodyTool", "analysis") ?? node.addReason ?? undefined;
  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={false}
      aria-expanded={row.expanded}
      aria-label={t("main.analysis.nodeLabel", { count })}
      tabIndex={-1}
      data-row-id={row.id}
      data-testid={`tree-row-${row.id}`}
      onClick={onActivate}
      onKeyDown={onKeyDown}
      style={{ paddingLeft: 10 + row.depth * 18 }}
      className="relative flex h-7 cursor-pointer items-center gap-1.5 bg-transparent pr-2 text-[13px] font-medium whitespace-nowrap hover:bg-surface-2"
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
      <span className="text-[17px] text-muted">
        <Glyph name="fnAnalysis" />
      </span>
      <span className="min-w-0 flex-1 overflow-hidden">
        {row.label}
        <small data-testid="analyses-count" className="ml-1.5 text-[11px] font-semibold text-muted">
          {count}
        </small>
      </span>
      <Tip label={locked ?? t("main.analysis.add")} align="end" className="[--hc-tip-max:200px]">
        <button
          type="button"
          tabIndex={-1}
          aria-label={t("main.analysis.add")}
          aria-haspopup="menu"
          data-testid="analyses-add"
          disabled={locked !== undefined}
          onClick={(e) => {
            e.stopPropagation();
            node.onAdd(e.currentTarget.getBoundingClientRect());
          }}
          className="inline-grid size-6 cursor-pointer place-items-center rounded-sm text-[18px] text-create hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Glyph name="plus" />
        </button>
      </Tip>
    </div>
  );
}

// ---- one entry -----------------------------------------------------------------------------------------------------------------

export function AnalysisRow({ row, node, tabbable, onKeyDown, onToggleEye }: { row: TreeRow; node: AnalysesNodeProps; tabbable: boolean; onKeyDown: RowKeyDown; onToggleEye: () => void }) {
  const t = useT();
  const entry = node.entries.find((a) => a.id === row.analysisId);
  if (!entry) return null;
  const selected = node.selectedId === entry.id;
  const renaming = node.renamingId === entry.id;
  const status = node.statuses.get(entry.id);
  const problem = status?.state === "failed";

  const handleKey: RowKeyDown = (event) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "F2") {
      event.preventDefault();
      node.onStartRename(entry.id);
    } else if (event.key === "Delete") {
      event.preventDefault();
      node.onAskDelete(entry.id);
    } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      node.onOpenMenu(entry.id, rect.left + 60, rect.bottom);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      node.onSelect(entry.id);
    } else onKeyDown(event);
  };

  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={selected}
      aria-label={t("main.analysis.rowLabel", { name: entry.name, kind: t(`main.analysis.kind.${entry.kind}`), detail: row.detail ?? "" })}
      tabIndex={tabbable ? 0 : -1}
      data-row-id={row.id}
      data-testid={`tree-row-${row.id}`}
      data-visible={entry.visible ? "true" : "false"}
      data-kind={entry.kind}
      data-state={status?.state}
      aria-keyshortcuts="V"
      onClick={() => {
        if (!renaming) node.onSelect(entry.id);
      }}
      onDoubleClick={() => {
        if (!renaming) node.onStartRename(entry.id);
      }}
      onKeyDown={handleKey}
      onContextMenu={(e) => {
        e.preventDefault();
        node.onSelect(entry.id);
        node.onOpenMenu(entry.id, e.clientX, e.clientY);
      }}
      style={{ paddingLeft: 10 + row.depth * 18 }}
      className={cx(
        "group relative flex h-7 cursor-pointer items-center gap-1.5 pr-2 text-[13px] font-medium whitespace-nowrap",
        selected ? "bg-primary-soft before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']" : "hover:bg-surface-2",
      )}
    >
      <span aria-hidden="true" className="inline-block size-[18px]" />
      <span className={cx("text-[17px]", selected ? "text-fg" : "text-muted")}>
        <Glyph name={analysisOf(entry.kind).glyph} />
      </span>
      {renaming ? (
        <RenameField key={entry.id} node={node} id={entry.id} name={entry.name} />
      ) : (
        // The name and what it points at share the room the trailing controls leave: when they do not fit, the target is cut with an ellipsis first (its shrink factor
        // is far the larger one), then the name; neither runs under the eye or the scrollbar.
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5" data-testid="analysis-row-label">
          <span className={cx("min-w-0 shrink truncate", !entry.visible && "text-muted")}>{entry.name}</span>
          {row.detail ? <small data-testid="analysis-row-detail" className="min-w-0 shrink-[1000] truncate text-[11px] font-medium text-muted">{row.detail}</small> : null}
        </span>
      )}
      {problem ? (
        <span role="img" aria-label={t("main.analysis.rowProblem")} className="text-[15px]">
          <Glyph name="warning" />
        </span>
      ) : null}
      {renaming ? null : <RowEyeButton row={row} onToggle={onToggleEye} />}
    </div>
  );
}

/** The name typed in the row: checked on every keystroke, Enter or leaving the field keeps a valid name, Esc drops the change. */
function RenameField({ node, id, name }: { node: AnalysesNodeProps; id: string; name: string }) {
  const t = useT();
  const [draft, setDraft] = useState(name);
  const [touched, setTouched] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const messageId = useId();
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const issue = analysisNameIssue(draft);
  const shown = touched && issue ? (issue === "empty" ? t("rules.required") : t("rules.tooLong", { current: draft.length, max: MAX_ANALYSIS_NAME_LENGTH })) : null;
  const cancel = (focusRow: boolean) => {
    if (finished.current) return;
    finished.current = true;
    node.onCloseRename(focusRow);
  };
  const keep = async (fromBlur: boolean) => {
    if (finished.current) return;
    if (issue) {
      setTouched(true);
      return;
    }
    if (draft.trim() === name) return cancel(!fromBlur);
    finished.current = true;
    const outcome = await node.onRename(id, draft, !fromBlur);
    if (outcome !== "done") finished.current = false;
  };
  return (
    <span className="relative flex min-w-0 flex-1" onClick={stop} onDoubleClick={stop}>
      <input
        ref={input}
        type="text"
        value={draft}
        spellCheck={false}
        autoComplete="off"
        aria-label={t("main.analysis.renameLabel", { name })}
        aria-invalid={shown !== null}
        aria-describedby={shown ? messageId : undefined}
        data-testid="analysis-rename"
        onChange={(e) => {
          setTouched(true);
          setDraft(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void keep(false);
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            cancel(true);
          }
        }}
        onBlur={() => {
          if (issue) cancel(false);
          else void keep(true);
        }}
        className={cx(
          "h-[22px] min-w-0 flex-1 rounded-[3px] border bg-surface px-[5px] text-[13px] font-medium text-fg outline-none",
          shown ? "border-destructive shadow-[inset_0_0_0_1px_var(--c-destructive)]" : "border-primary shadow-[inset_0_0_0_1px_var(--c-primary)]",
        )}
      />
      {shown ? (
        <span id={messageId} role="alert" data-testid="analysis-rename-message" className="absolute top-full right-0 left-[-44px] z-30 mt-1 flex items-start gap-1.5 rounded-ctl border border-destructive bg-surface px-2 py-1.5 text-[12.5px] leading-[18px] font-medium whitespace-normal text-destructive shadow-dialog">
          <span className="mt-[2px] inline-flex text-sm">
            <IconAlert />
          </span>
          <span>{shown}</span>
        </span>
      ) : null}
    </span>
  );
}

// ---- the context menu of an entry ------------------------------------------------------------------------------------------------

export function AnalysisContextMenu({ node, entry }: { node: AnalysesNodeProps; entry: Analysis }) {
  const host = useHostWindow();
  const t = useT();
  const menu = node.menu!;
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const { box, place } = usePopover(node.onCloseMenu, () => ({ at: { x: menu.x, y: menu.y }, flipAbove: menu.y }));
  const entries = [
    { id: "toggle", label: entry.visible ? t("main.analysis.menu.hide") : t("main.analysis.menu.show"), glyph: (entry.visible ? "eyeOff" : "eye") as GlyphName, key: "V", danger: false, sep: false },
    { id: "rename", label: t("main.analysis.menu.rename"), glyph: "pencil" as GlyphName, key: "F2", danger: false, sep: true },
    { id: "delete", label: t("main.analysis.menu.delete"), glyph: "trash" as GlyphName, key: t("main.views.keyDelete"), danger: true, sep: true },
  ];
  useEffect(() => {
    if (place) items.current[0]?.focus();
  }, [place]);
  const run = (id: string) => {
    node.onCloseMenu();
    if (id === "toggle") node.onSetVisible(entry.id, !entry.visible);
    else if (id === "rename") node.onStartRename(entry.id);
    else node.onAskDelete(entry.id);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = items.current.findIndex((el) => el === host.document.activeElement);
    const focusAt = (i: number) => items.current[(i + entries.length) % entries.length]?.focus();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusAt(at + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusAt(at - 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      node.onCloseMenu();
    } else if (event.key === "Tab") node.onCloseMenu();
  };
  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label={t("main.analysis.menu.label", { name: entry.name })}
      data-testid="analysis-menu"
      onKeyDown={onKeyDown}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
      className="fixed z-50 w-[260px] rounded-ctl border border-line-strong bg-surface py-1 text-[13px] font-medium text-fg shadow-dialog"
    >
      {entries.map((e, index) => (
        <div key={e.id} role="none">
          {e.sep ? <div role="separator" className="my-1 h-px bg-line" /> : null}
          <button
            ref={(el) => {
              items.current[index] = el;
            }}
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-testid={`analysis-menu-${e.id}`}
            onClick={() => run(e.id)}
            className={cx("relative flex h-[34px] w-full cursor-pointer items-center gap-2.5 px-3 text-left hover:bg-primary-soft focus-visible:bg-primary-soft focus-visible:outline-none", e.danger && "text-destructive")}
          >
            <span className={cx("text-[18px]", e.danger ? "text-destructive" : "text-muted")}>
              <Glyph name={e.glyph} />
            </span>
            <span className="flex-1">{e.label}</span>
            <span className="mono text-xs font-medium text-muted">{e.key}</span>
          </button>
        </div>
      ))}
    </div>,
    host.document.body,
  );
}
