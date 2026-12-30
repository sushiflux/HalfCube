// The node "Zeichnungen" of the browser tree: the node with its plus, the drawings and under each its views. A click opens a drawing in the drawing workspace.
// It is renamed in its row and deleted with a question of our own, from the hover buttons, the context menu or the keys F2 and Delete. The decisions are in
// drawing/use-drawing-workspace.ts; this file only draws and forwards.
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { MAX_DRAWING_NAME_LENGTH } from "../../document/drawings.ts";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { FloatingMenu, MenuItem } from "../../ui/FloatingMenu.tsx";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { requestDrawingLogo } from "./drawing/output/logo-request.ts";
import { viewGlyph } from "./drawing/view-glyph.ts";
import type { DrawingsNodeProps } from "./drawing/drawings-node-props.ts";
import type { TreeRow } from "./tree-model.ts";

type RowKeyDown = (event: KeyboardEvent<HTMLDivElement>) => void;

const stop = (event: MouseEvent) => event.stopPropagation();

function Chevron({ row, onToggle }: { row: TreeRow; onToggle: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={row.expanded ? t("main.tree.collapse") : t("main.tree.expand")}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onDoubleClick={stop}
      className="inline-grid size-[18px] flex-none cursor-pointer place-items-center rounded-sm text-[14px] text-muted hover:text-fg"
    >
      <Glyph name={row.expanded ? "chevronDown" : "chevronRight"} />
    </button>
  );
}

export function DrawingsNodeRow({ row, node, onKeyDown }: { row: TreeRow; node: DrawingsNodeProps; onKeyDown: RowKeyDown }) {
  const t = useT();
  const count = row.count ?? 0;
  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={false}
      aria-expanded={row.expanded}
      aria-label={t("main.drawingWorkspace.tree.nodeLabel", { count })}
      tabIndex={-1}
      data-row-id={row.id}
      data-testid={`tree-row-${row.id}`}
      onClick={node.onToggle}
      onKeyDown={onKeyDown}
      style={{ paddingLeft: 10 + row.depth * 18 }}
      className="relative flex h-7 cursor-pointer items-center gap-1.5 bg-transparent pr-1.5 text-[13px] font-medium whitespace-nowrap hover:bg-surface-2"
    >
      <Chevron row={row} onToggle={node.onToggle} />
      <span className="text-[16px] text-muted">
        <Glyph name="folder" />
      </span>
      <span className="min-w-0 flex-1 overflow-hidden">
        {row.label}
        <small data-testid="drawings-count" className="ml-1.5 text-[11px] font-semibold text-muted">
          {count}
        </small>
      </span>
      <Tip label={t("main.drawingWorkspace.tree.add")} align="end" fixed>
        <button
          type="button"
          tabIndex={-1}
          aria-label={t("main.drawingWorkspace.tree.add")}
          data-testid="drawings-add"
          onClick={(e) => {
            e.stopPropagation();
            node.onAdd();
          }}
          className="inline-grid size-6 cursor-pointer place-items-center rounded-sm text-[18px] text-create hover:bg-surface-2"
        >
          <Glyph name="plus" />
        </button>
      </Tip>
    </div>
  );
}

export function DrawingRow({ row, node, onKeyDown }: { row: TreeRow; node: DrawingsNodeProps; onKeyDown: RowKeyDown }) {
  const t = useT();
  const drawing = node.drawings.find((d) => d.id === row.drawingId);
  if (!drawing) return null;
  const { id, name } = drawing;
  const current = node.current === id;
  const renaming = node.renaming === id;

  const handleKey: RowKeyDown = (event) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "F2") {
      event.preventDefault();
      node.onStartRename(id);
    } else if (event.key === "Delete") {
      event.preventDefault();
      // The timeline listens for Delete too; this one is the row's.
      event.stopPropagation();
      node.onAskDelete(id);
    } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      node.onOpenMenu(id, rect.left + 60, rect.bottom);
    } else if (event.key === "Enter") {
      event.preventDefault();
      node.onOpen(id);
    } else {
      onKeyDown(event);
    }
  };

  const action = (label: string, glyph: GlyphName, testId: string, run: () => void) => (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      data-testid={testId}
      onClick={(e) => {
        e.stopPropagation();
        run();
      }}
      onDoubleClick={stop}
      className="inline-grid size-6 cursor-pointer place-items-center rounded-sm text-[16px] text-muted hover:text-fg"
    >
      <Glyph name={glyph} />
    </button>
  );

  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={current}
      aria-current={current ? "true" : undefined}
      aria-expanded={row.hasChildren ? row.expanded : undefined}
      aria-label={name}
      tabIndex={-1}
      data-row-id={row.id}
      data-testid={`tree-row-${row.id}`}
      data-current={current ? "true" : "false"}
      onClick={() => {
        if (!renaming) node.onOpen(id);
      }}
      onKeyDown={handleKey}
      onContextMenu={(e) => {
        e.preventDefault();
        node.onOpenMenu(id, e.clientX, e.clientY);
      }}
      style={{ paddingLeft: 10 + row.depth * 18 }}
      className={cx(
        "group relative flex h-7 cursor-pointer items-center gap-1.5 pr-2 text-[13px] whitespace-nowrap",
        current ? "font-semibold before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']" : "font-medium",
        renaming ? "bg-surface-2" : "hover:bg-surface-2",
      )}
    >
      {row.hasChildren ? <Chevron row={row} onToggle={() => node.onToggleDrawing(id)} /> : <span aria-hidden="true" className="inline-block size-[18px] flex-none" />}
      <span aria-hidden="true" className={cx("flex text-[16px]", current ? "text-primary" : "text-muted")}>
        <Glyph name="workspaceDrawing" />
      </span>
      {renaming ? (
        <NameField key={id} node={node} id={id} name={name} />
      ) : (
        <Tip label={t("main.drawingWorkspace.tree.rowTip", { name })} align="start" className="min-w-0 flex-1" fixed>
          <span className="min-w-0 flex-1 truncate" data-testid="drawing-name">
            {name}
          </span>
        </Tip>
      )}
      {renaming ? null : (
        <span className="absolute top-px right-1 hidden items-center rounded-[3px] bg-surface-2 pl-1.5 group-focus-visible:inline-flex group-hover:inline-flex">
          {action(t("main.drawingWorkspace.tree.renameAction", { name }), "pencil", "drawing-action-rename", () => node.onStartRename(id))}
          {action(t("main.drawingWorkspace.tree.deleteAction", { name }), "trash", "drawing-action-delete", () => node.onAskDelete(id))}
        </span>
      )}
    </div>
  );
}

/** One view of a drawing: a click opens the sheet and chooses the view; the eye takes it off the sheet and puts it back, Delete or its menu removes it. */
export function DrawingViewRow({ row, node, onKeyDown }: { row: TreeRow; node: DrawingsNodeProps; onKeyDown: RowKeyDown }) {
  const t = useT();
  const id = row.drawingId!;
  const view = row.viewId!;
  const off = row.viewOff === true;
  const chosen = node.selectedView === view;
  const eye = t(off ? "main.drawingEdit.tree.show" : "main.drawingEdit.tree.hide", { name: row.label });
  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={chosen}
      tabIndex={-1}
      data-row-id={row.id}
      data-testid={`tree-row-${row.id}`}
      data-off={off ? "true" : undefined}
      onClick={() => node.onOpen(id, view)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter") {
          event.preventDefault();
          node.onOpen(id, view);
        } else if (event.key === "Delete") {
          event.preventDefault();
          // The timeline listens for Delete too; this one is the row's.
          event.stopPropagation();
          node.onRemoveView(id, view);
        } else if ((event.key === "v" || event.key === "V") && !event.ctrlKey && !event.metaKey && !event.altKey) {
          event.preventDefault();
          event.stopPropagation();
          node.onToggleView(id, view);
        } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          node.onOpenMenu(id, rect.left + 60, rect.bottom, view);
        } else onKeyDown(event);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        node.onOpenMenu(id, e.clientX, e.clientY, view);
      }}
      style={{ paddingLeft: 10 + row.depth * 18 }}
      className={cx("relative flex min-h-7 cursor-pointer items-center gap-1.5 py-0.5 pr-1.5 text-[13px] font-medium whitespace-nowrap hover:bg-surface-2", chosen && "outline-2 -outline-offset-2 outline-primary")}
    >
      <span aria-hidden="true" className="inline-block size-[18px] flex-none" />
      <span aria-hidden="true" className={cx("flex text-[16px] text-muted", off && "opacity-45")}>
        <Glyph name={viewGlyph(row.viewKind!)} />
      </span>
      {/* Our own words: a long one takes a second line instead of being cut. */}
      <span className={cx("min-w-0 flex-1 leading-4 whitespace-normal [overflow-wrap:anywhere]", off && "text-muted")}>{row.label}</span>
      <Tip label={eye} align="end" fixed>
        <button
          type="button"
          tabIndex={-1}
          aria-label={eye}
          aria-pressed={!off}
          data-testid={`drawing-view-eye-${view}`}
          onClick={(e) => {
            e.stopPropagation();
            node.onToggleView(id, view);
          }}
          onDoubleClick={stop}
          className={cx("inline-grid size-6 flex-none cursor-pointer place-items-center rounded-sm text-[16px] hover:bg-surface-2 hover:text-fg", off ? "text-muted opacity-70" : "text-muted")}
        >
          <Glyph name={off ? "eyeOff" : "eye"} />
        </button>
      </Tip>
    </div>
  );
}

/** The name typed in the row: Enter or leaving the field keeps it, Esc puts the old one back; an empty name is not kept. */
function NameField({ node, id, name }: { node: DrawingsNodeProps; id: string; name: string }) {
  const t = useT();
  const [draft, setDraft] = useState(name);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    el.select();
    el.scrollIntoView({ block: "nearest" });
  }, []);

  const empty = draft.trim() === "";
  const cancel = (focusRow: boolean) => {
    if (done.current) return;
    done.current = true;
    node.onCancelRename(id, focusRow);
  };
  const keep = (focusRow: boolean) => {
    if (done.current) return;
    if (empty || draft.trim() === name) return cancel(focusRow);
    done.current = true;
    node.onRename(id, draft, focusRow);
  };

  return (
    <span className="flex min-w-0 flex-1" onClick={stop} onDoubleClick={stop}>
      <input
        ref={input}
        type="text"
        value={draft}
        maxLength={MAX_DRAWING_NAME_LENGTH}
        spellCheck={false}
        autoComplete="off"
        aria-label={t("main.drawingWorkspace.tree.renameLabel", { name })}
        aria-invalid={empty}
        data-testid="drawing-rename"
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            keep(true);
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            cancel(true);
          }
        }}
        onBlur={() => keep(false)}
        className={cx(
          // The field draws its own frame, so the global focus ring would be a frame inside a frame.
          "h-[22px] min-w-0 flex-1 rounded-[3px] border bg-surface px-[5px] text-[13px] font-medium text-fg outline-none",
          empty ? "border-destructive shadow-[inset_0_0_0_1px_var(--c-destructive)]" : "border-primary shadow-[inset_0_0_0_1px_var(--c-primary)]",
        )}
      />
    </span>
  );
}

/** The context menu of one drawing. */
export function DrawingMenuOfRow({ node }: { node: DrawingsNodeProps }) {
  const t = useT();
  const menu = node.menu!;
  const take = (run: (id: string) => void) => () => {
    node.onCloseMenu();
    run(menu.id);
  };
  if (menu.view !== undefined) {
    const view = menu.view;
    return (
      <FloatingMenu anchor={{ x: menu.x, y: menu.y }} label={t("main.drawingWorkspace.tree.menu")} width={200} testId="drawing-view-menu" onClose={() => node.onCloseMenu()}>
        <MenuItem label={t("main.drawingWorkspace.tree.delete")} icon={<Glyph name="trash" />} testId="drawing-view-menu-delete" onSelect={take((id) => node.onRemoveView(id, view))} />
      </FloatingMenu>
    );
  }
  return (
    <FloatingMenu anchor={{ x: menu.x, y: menu.y }} label={t("main.drawingWorkspace.tree.menu")} width={200} testId="drawing-menu" onClose={() => node.onCloseMenu()}>
      <MenuItem label={t("main.drawingWorkspace.tree.open")} icon={<Glyph name="workspaceDrawing" />} testId="drawing-menu-open" onSelect={take(node.onOpen)} />
      <MenuItem label={t("main.drawingWorkspace.tree.rename")} icon={<Glyph name="pencil" />} testId="drawing-menu-rename" onSelect={take(node.onStartRename)} />
      <MenuItem
        label={t("main.drawingOutput.menu.logo")}
        icon={<Glyph name="pencil" />}
        testId="drawing-menu-logo"
        onSelect={take((id) => {
          // The window of the logo stands in the drawing workspace: the drawing opens first.
          node.onOpen(id);
          requestDrawingLogo(id);
        })}
      />
      <MenuItem label={t("main.drawingWorkspace.tree.delete")} icon={<Glyph name="trash" />} testId="drawing-menu-delete" onSelect={take(node.onAskDelete)} />
    </FloatingMenu>
  );
}
