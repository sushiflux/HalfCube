// The connections in the browser: what the tree needs to rename and delete one in its row (F2, Delete), to put one back into its rest position, and its context
// menu (Umbenennen, Unterdrücken or Einschalten, Verknüpfen or Verknüpfung lösen, Löschen). The rows themselves are drawn by DocumentRow like every row of a
// component, with the symbol of the kind of the connection.
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { useHostWindow } from "../../ui/host-window.tsx";
import type { MenuAt, RowRenaming } from "./TreeDocumentRow.tsx";
import type { TreeRow } from "./tree-model.ts";
import { usePopover } from "./ViewPopovers.tsx";

export interface JointsNodeProps extends RowRenaming {
  /** The row whose name is being typed, or null. */
  renamingRowId: string | null;
  onStartRename: (row: TreeRow) => void;
  onAskDelete: (row: TreeRow) => void;
  /** The context menu of a connection row, open at a place of the window, or null. */
  menu: { row: TreeRow; at: MenuAt } | null;
  onMenu: (row: TreeRow, at: MenuAt) => void;
  onCloseMenu: () => void;
  /** Puts the connection back into its rest position. */
  onRest: (row: TreeRow) => void;
  /** Switches the connection off or on again. */
  onSuppress: (row: TreeRow, suppressed: boolean) => void;
  /** Opens the dialog in which the connection is made to follow another one; whether that is possible for this row. */
  onLink: (row: TreeRow) => void;
  canLink: (row: TreeRow) => boolean;
  onUnlink: (row: TreeRow) => void;
  /** The dialog of "Verknüpfen …" while it is open. */
  linkDialog?: ReactNode;
}

type MenuEntry = "rename" | "suppress" | "unsuppress" | "link" | "unlink" | "delete";

/** The context menu of a connection: rename, switch off or on, link or unlink, delete. */
export function JointContextMenu({ node }: { node: JointsNodeProps }) {
  const host = useHostWindow();
  const t = useT();
  const menu = node.menu!;
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const { box, place } = usePopover(node.onCloseMenu, () => ({ at: { x: menu.at.x, y: menu.at.y }, flipAbove: menu.at.y }));
  const row = menu.row;
  const entries: { id: MenuEntry; label: string; glyph: GlyphName; key: string; danger: boolean }[] = [
    { id: "rename", label: t("steps.joint.menuRename"), glyph: "pencil", key: "F2", danger: false },
    row.jointSuppressed
      ? { id: "unsuppress", label: t("steps.joint.motion.menuUnsuppress"), glyph: "eye", key: "", danger: false }
      : { id: "suppress", label: t("steps.joint.motion.menuSuppress"), glyph: "eyeOff", key: "", danger: false },
    ...(row.jointLinked
      ? [{ id: "unlink" as const, label: t("steps.joint.motion.menuUnlink"), glyph: "link" as const, key: "", danger: false }]
      : node.canLink(row)
        ? [{ id: "link" as const, label: t("steps.joint.motion.menuLink"), glyph: "link" as const, key: "", danger: false }]
        : []),
    { id: "delete", label: t("steps.joint.menuDelete"), glyph: "trash", key: t("main.views.keyDelete"), danger: true },
  ];
  useEffect(() => {
    if (place) items.current[0]?.focus();
  }, [place]);
  const run = (id: MenuEntry) => {
    node.onCloseMenu();
    if (id === "rename") node.onStartRename(row);
    else if (id === "suppress" || id === "unsuppress") node.onSuppress(row, id === "suppress");
    else if (id === "link") node.onLink(row);
    else if (id === "unlink") node.onUnlink(row);
    else node.onAskDelete(row);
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
      aria-label={t("steps.joint.menuLabel", { name: menu.row.label })}
      data-testid="joint-menu"
      onKeyDown={onKeyDown}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
      className="fixed z-50 w-[260px] rounded-ctl border border-line-strong bg-surface py-1 text-[13px] font-medium text-fg shadow-dialog"
    >
      {entries.map((e, index) => (
        <div key={e.id} role="none">
          {e.danger ? <div role="separator" className="my-1 h-px bg-line" /> : null}
          <button
            ref={(el) => {
              items.current[index] = el;
            }}
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-testid={`joint-menu-${e.id}`}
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
