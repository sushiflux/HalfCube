// The node "Leuchten" of the browser tree: one row per lamp with the eye that switches it. A click chooses it in the list of lights, a double-click opens the render
// workspace with it. It is renamed in its row and taken away from its hover buttons, its context menu or the keys F2 and Delete. The row of a lamp that has lost its
// place carries a warning sign. The decisions are in render/lights/use-lamps-node.ts; this file only draws and forwards.
import type { KeyboardEvent, MouseEvent } from "react";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { FloatingMenu, MenuItem } from "../../ui/FloatingMenu.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { LampsNodeProps } from "./lamps-node-props.ts";
import { LightName } from "./render/lights/LightName.tsx";
import { KIND_GLYPH } from "./render/lights/light-model.ts";
import type { TreeRow } from "./tree-model.ts";

type RowKeyDown = (event: KeyboardEvent<HTMLDivElement>) => void;
const stop = (event: MouseEvent): void => event.stopPropagation();

export function LampsNodeRow({ row, onKeyDown, onActivate }: { row: TreeRow; onKeyDown: RowKeyDown; onActivate: () => void }) {
  const t = useT();
  const count = row.count ?? 0;
  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={false}
      aria-expanded={row.expanded}
      aria-label={t("main.lights.nodeLabel", { count })}
      tabIndex={-1}
      data-row-id={row.id}
      data-testid={`tree-row-${row.id}`}
      onClick={onActivate}
      onKeyDown={onKeyDown}
      style={{ paddingLeft: 10 + row.depth * 18 }}
      className="relative flex h-7 cursor-pointer items-center gap-1.5 bg-transparent pr-1.5 text-[13px] font-medium whitespace-nowrap hover:bg-surface-2"
    >
      <span aria-hidden="true" className="inline-grid size-[18px] place-items-center text-[14px] text-muted">
        <Glyph name={row.expanded ? "chevronDown" : "chevronRight"} />
      </span>
      <span aria-hidden="true" className="flex text-[16px] text-muted">
        <Glyph name="folder" />
      </span>
      <span className="min-w-0 flex-1 truncate">
        {row.label}
        <small data-testid="lamps-count" className="ml-1.5 text-[11px] font-semibold text-muted">
          {count}
        </small>
      </span>
    </div>
  );
}

export function LampRow({ row, node, onKeyDown, onActivate }: { row: TreeRow; node: LampsNodeProps; onKeyDown: RowKeyDown; onActivate: () => void }) {
  const t = useT();
  const lamp = node.lamps.find((l) => l.id === row.lampId);
  if (!lamp) return null;
  const { id, name } = lamp, current = node.current === id, renaming = node.renaming === id, note = lamp.missing ?? lamp.locked;

  const handleKey: RowKeyDown = (event) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "F2") node.onStartRename(id);
    else if (event.key === "Delete") node.onDelete(id);
    else if (event.key === "Enter") node.onOpen(id);
    else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      const rect = event.currentTarget.getBoundingClientRect();
      node.onOpenMenu(id, rect.left + 60, rect.bottom);
    } else return onKeyDown(event);
    event.preventDefault();
    // The timeline listens for Delete too; this one is the row's.
    event.stopPropagation();
  };
  const action = (label: string, glyph: "pencil" | "trash", testId: string, run: () => void) => (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      data-testid={testId}
      onClick={(event) => {
        event.stopPropagation();
        run();
      }}
      onDoubleClick={stop}
      className="inline-grid size-6 cursor-pointer place-items-center rounded-sm text-[16px] text-muted hover:text-fg"
    >
      <Glyph name={glyph} />
    </button>
  );
  const eye = lamp.on ? t("main.lights.turnOff", { name }) : t("main.lights.turnOn", { name });
  return (
    <div
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={current}
      aria-label={note ? `${name}. ${note}` : name}
      tabIndex={-1}
      data-row-id={row.id}
      data-testid={`tree-row-${row.id}`}
      data-tip={renaming ? "" : (note ?? "")}
      data-align="start"
      data-side="bottom"
      onClick={() => {
        if (!renaming) onActivate();
      }}
      onDoubleClick={() => {
        if (!renaming) node.onOpen(id);
      }}
      onKeyDown={handleKey}
      onContextMenu={(event) => {
        event.preventDefault();
        node.onOpenMenu(id, event.clientX, event.clientY);
      }}
      style={{ paddingLeft: 10 + row.depth * 18 }}
      className={cx(
        "hc-tipbox group relative flex h-7 cursor-pointer items-center gap-1.5 pr-1 text-[13px] whitespace-nowrap [--hc-tip-max:240px]",
        current ? "font-semibold before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']" : "font-medium",
        renaming ? "bg-surface-2" : "hover:bg-surface-2",
      )}
    >
      <span aria-hidden="true" className="inline-block size-[18px]" />
      <span aria-hidden="true" className={cx("flex text-[16px]", current ? "text-primary" : "text-muted")}>
        <Glyph name={KIND_GLYPH[lamp.kind]} />
      </span>
      {renaming ? (
        <LightName name={name} onKeep={(next) => node.onRename(id, next)} onCancel={() => node.onCancelRename(id)} />
      ) : (
        <span data-testid="lamp-name" className={cx("min-w-0 flex-1 truncate", (!lamp.on || lamp.quiet || lamp.missing !== null) && "text-muted")}>
          {name}
        </span>
      )}
      {note && !renaming ? (
        <span aria-hidden="true" data-testid={lamp.missing ? "lamp-row-missing" : "lamp-row-locked"} className={cx("flex flex-none text-[16px]", lamp.missing ? "text-warning" : "text-muted")}>
          <Glyph name={lamp.missing ? "warning" : "lock"} />
        </span>
      ) : null}
      {renaming || lamp.locked !== null ? null : (
        <span className="hidden flex-none items-center group-focus-visible:inline-flex group-hover:inline-flex">
          {action(t("main.lights.renameAction", { name }), "pencil", "lamp-action-rename", () => node.onStartRename(id))}
          {action(t("main.lights.deleteAction", { name }), "trash", "lamp-action-delete", () => node.onDelete(id))}
        </span>
      )}
      <Tip label={lamp.locked ? "" : eye} align="end" fixed>
        <button
          type="button"
          tabIndex={-1}
          aria-label={eye}
          aria-disabled={lamp.locked !== null || undefined}
          data-testid={`tree-eye-${row.id}`}
          data-shown={lamp.on}
          onClick={(event) => {
            event.stopPropagation();
            node.onSwitch(id, !lamp.on);
          }}
          onDoubleClick={stop}
          className={cx("inline-grid size-[22px] flex-none place-items-center rounded-sm text-[15px]", lamp.locked !== null ? "cursor-default text-muted opacity-55" : "cursor-pointer hover:text-fg", lamp.on ? "text-muted" : "text-fg")}
        >
          <Glyph name={lamp.on ? "eye" : "eyeOff"} />
        </button>
      </Tip>
    </div>
  );
}

/** The context menu of one lamp. */
export function LampMenu({ node }: { node: LampsNodeProps }) {
  const t = useT();
  const menu = node.menu!, on = node.lamps.find((l) => l.id === menu.id)?.on ?? true;
  const take = (run: (id: string) => void) => () => {
    node.onCloseMenu();
    run(menu.id);
  };
  const { name } = node.lamps.find((l) => l.id === menu.id)!;
  return (
    <FloatingMenu anchor={{ x: menu.x, y: menu.y }} label={t("main.lights.menu")} width={220} testId="lamp-menu" onClose={() => node.onCloseMenu()}>
      <MenuItem label={t(on ? "main.lights.turnOff" : "main.lights.turnOn", { name })} icon={<Glyph name={on ? "eyeOff" : "eye"} />} testId="lamp-menu-switch" onSelect={take((id) => node.onSwitch(id, !on))} />
      <MenuItem label={t("main.lights.rename")} icon={<Glyph name="pencil" />} testId="lamp-menu-rename" onSelect={take(node.onStartRename)} />
      <MenuItem label={t("main.lights.remove")} icon={<Glyph name="trash" />} testId="lamp-menu-delete" onSelect={take(node.onDelete)} />
    </FloatingMenu>
  );
}
