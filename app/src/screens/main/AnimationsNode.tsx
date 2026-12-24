// The node "Animationen" of the browser tree: the node with its plus and the list of the animations. A click shows an animation, a double-click opens it in the
// animation workspace. It is renamed in its row, copied and deleted from its hover buttons, its context menu or the keys F2 and Delete. The row of an animation
// with a movement that lost what it moves carries a warning sign. The decisions are in animation/use-animations-node.tsx; this file only draws and forwards.
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { MAX_ANIMATION_NAME_CHARS } from "../../document/animations.ts";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { FloatingMenu, MenuItem } from "../../ui/FloatingMenu.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { AnimationsNodeProps } from "./animations-node-props.ts";
import type { TreeRow } from "./tree-model.ts";

type RowKeyDown = (event: KeyboardEvent<HTMLDivElement>) => void;

const stop = (event: MouseEvent) => event.stopPropagation();

export function AnimationsNodeRow({ row, node, onKeyDown, onActivate }: { row: TreeRow; node: AnimationsNodeProps; onKeyDown: RowKeyDown; onActivate: () => void }) {
  const t = useT();
  const count = row.count ?? 0;
  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={false}
      aria-expanded={row.expanded}
      aria-label={t("main.animationTools.tree.nodeLabel", { count })}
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
        <Glyph name="folder" />
      </span>
      <span className="min-w-0 flex-1 overflow-hidden">
        {row.label}
        <small data-testid="animations-count" className="ml-1.5 text-[11px] font-semibold text-muted">
          {count}
        </small>
      </span>
      <Tip label={t("main.animationTools.tree.add")} align="end" className="[--hc-tip-max:200px]">
        <button
          type="button"
          tabIndex={-1}
          aria-label={t("main.animationTools.tree.add")}
          data-testid="animations-add"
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

export function AnimationRow({ row, node, onKeyDown, onActivate }: { row: TreeRow; node: AnimationsNodeProps; onKeyDown: RowKeyDown; onActivate: () => void }) {
  const t = useT();
  const animation = node.animations.find((a) => a.id === row.animationId);
  if (!animation) return null;
  const { id, name } = animation;
  const current = node.current === id;
  const renaming = node.renaming === id;
  const lost = row.lost === true;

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

  const action = (label: string, glyph: "pencil" | "partCopy" | "trash", testId: string, run: () => void) => (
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
      aria-label={lost ? `${name}. ${t("main.animationTools.tree.lost")}` : name}
      tabIndex={-1}
      data-row-id={row.id}
      data-testid={`tree-row-${row.id}`}
      data-current={current ? "true" : "false"}
      data-tip={renaming ? "" : lost ? t("main.animationTools.tree.lost") : t("main.animationTools.tree.rowTip", { name })}
      data-align="start"
      data-side="bottom"
      onClick={() => {
        if (!renaming) onActivate();
      }}
      onDoubleClick={() => {
        if (!renaming) node.onOpen(id);
      }}
      onKeyDown={handleKey}
      onContextMenu={(e) => {
        e.preventDefault();
        node.onOpenMenu(id, e.clientX, e.clientY);
      }}
      style={{ paddingLeft: 10 + row.depth * 18 }}
      className={cx(
        "hc-tipbox group relative flex h-7 cursor-pointer items-center gap-1.5 pr-2 text-[13px] whitespace-nowrap [--hc-tip-max:220px]",
        current ? "font-semibold before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']" : "font-medium",
        renaming ? "bg-surface-2" : "hover:bg-surface-2",
      )}
    >
      <span aria-hidden="true" className="inline-block size-[18px]" />
      <span aria-hidden="true" className={cx("flex text-[16px]", current ? "text-primary" : "text-muted")}>
        <Glyph name="workspaceAnimation" />
      </span>
      {renaming ? (
        <NameField key={id} node={node} id={id} name={name} />
      ) : (
        <span className="min-w-0 flex-1 truncate" data-testid="animation-name">
          {name}
        </span>
      )}
      {lost && !renaming ? (
        <span aria-hidden="true" data-testid="animation-row-lost" className="flex flex-none text-[16px] text-warning">
          <Glyph name="warning" />
        </span>
      ) : null}
      {renaming ? null : (
        <span className="absolute top-px right-1 hidden items-center rounded-[3px] bg-surface-2 pl-1.5 group-focus-visible:inline-flex group-hover:inline-flex">
          {action(t("main.animationTools.tree.renameAction", { name }), "pencil", "animation-action-rename", () => node.onStartRename(id))}
          {action(t("main.animationTools.tree.duplicateAction", { name }), "partCopy", "animation-action-duplicate", () => node.onDuplicate(id))}
          {action(t("main.animationTools.tree.deleteAction", { name }), "trash", "animation-action-delete", () => node.onAskDelete(id))}
        </span>
      )}
    </div>
  );
}

/** The name typed in the row: Enter or leaving the field keeps it, Esc puts the old one back; an empty name is not kept. */
function NameField({ node, id, name }: { node: AnimationsNodeProps; id: string; name: string }) {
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
        maxLength={MAX_ANIMATION_NAME_CHARS}
        spellCheck={false}
        autoComplete="off"
        aria-label={t("main.animationTools.tree.renameLabel", { name })}
        aria-invalid={empty}
        data-testid="animation-rename"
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

/** The context menu of one animation. */
export function AnimationMenu({ node }: { node: AnimationsNodeProps }) {
  const t = useT();
  const menu = node.menu!;
  const take = (run: (id: string) => void) => () => {
    node.onCloseMenu();
    run(menu.id);
  };
  return (
    <FloatingMenu anchor={{ x: menu.x, y: menu.y }} label={t("main.animationTools.tree.menu")} width={200} testId="animation-menu" onClose={() => node.onCloseMenu()}>
      <MenuItem label={t("main.animationTools.tree.rename")} icon={<Glyph name="pencil" />} testId="animation-menu-rename" onSelect={take(node.onStartRename)} />
      <MenuItem label={t("main.animationTools.tree.duplicate")} icon={<Glyph name="partCopy" />} testId="animation-menu-duplicate" onSelect={take(node.onDuplicate)} />
      <MenuItem label={t("main.animationTools.tree.delete")} icon={<Glyph name="trash" />} testId="animation-menu-delete" onSelect={take(node.onAskDelete)} />
    </FloatingMenu>
  );
}
