// The context menu of a sketch in the browser tree and the timeline: "Skizzenebene neu wählen" and, below it, the entries that edit the step
// (rename, suppress, roll back, delete: StepEdit.tsx). While a sketch is open (or a step
// is running) the entry stays in place and stays reachable, but does nothing; its reason is its own tooltip (never the browser's).
// Drawn at a fixed place of the window (not inside the tree's scrolling area, which would clip it); closes on a press outside, on Esc and
// when anything scrolls.
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { nextMenuIndex } from "../../ui/menu-keys.ts";
import { usePopover } from "./ViewPopovers.tsx";
import { useHostWindow } from "../../ui/host-window.tsx";

export interface SketchPlaneMenuProps {
  /** Window coordinates of the right-click (or under the focused row for the menu key). */
  at: { x: number; y: number };
  sketchName: string;
  /** Why the entry cannot be used now (null: it can). */
  blockedReason: string | null;
  onChoose: () => void;
  /** More entries below the first (the editing entries of the step), already separated from it. */
  extra?: ReactNode;
  /** The menu wants to close; true when the focus goes back to where it came from (Esc, Tab, an entry taken). */
  onClose: (focusBack: boolean) => void;
}

export function SketchPlaneMenu({ at, sketchName, blockedReason, onChoose, extra, onClose }: SketchPlaneMenuProps) {
  const host = useHostWindow();
  const t = useT();
  const item = useRef<HTMLButtonElement>(null);
  const { box, place } = usePopover(() => onClose(false), () => ({ at, flipAbove: at.y }));
  // The entry takes the focus once the menu is placed and visible, also when it is off: Esc and the tooltip need it there.
  useEffect(() => {
    if (place) item.current?.focus();
  }, [place]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      // The menu owns this Esc: a command that listens for Esc further out does not see it.
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    } else if (event.key === "Tab") {
      event.preventDefault();
      onClose(true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      // The arrows move through the entries (there is only the first one when nothing else is offered).
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]"));
      const next = nextMenuIndex(event.key, items.indexOf(host.document.activeElement as HTMLElement), items.length);
      if (next !== null) items[next]?.focus();
    }
  };

  const blocked = blockedReason !== null;
  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label={t("main.sketchPlane.menuLabel", { name: sketchName })}
      data-testid="sketch-plane-menu"
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
      className="fixed z-50 w-[280px] rounded-ctl border border-muted bg-surface py-1 text-[13px] font-medium text-fg shadow-dialog"
    >
      <button
        ref={item}
        type="button"
        role="menuitem"
        tabIndex={-1}
        aria-disabled={blocked || undefined}
        aria-description={blockedReason ?? undefined}
        data-testid="sketch-plane-menu-repick"
        data-tip={blockedReason ?? ""}
        data-align="start"
        data-side="bottom"
        onClick={() => {
          if (blocked) return;
          onClose(false);
          onChoose();
        }}
        className={cx(
          "hc-tipbox relative flex h-[34px] w-full items-center gap-2.5 px-3 text-left [--hc-tip-max:260px]",
          "before:absolute before:top-0 before:bottom-0 before:left-0 before:hidden before:w-[3px] before:bg-primary before:content-['']",
          blocked
            ? "cursor-not-allowed text-muted focus-visible:before:block focus-visible:outline-none"
            : "cursor-pointer hover:bg-primary-soft hover:before:block focus-visible:bg-primary-soft focus-visible:before:block focus-visible:outline-none",
        )}
      >
        <span className={cx("text-[18px] text-muted", blocked && "opacity-60")}>
          <Glyph name="plane" />
        </span>
        <span className={cx("flex-1", blocked && "opacity-60")}>{t("main.sketchPlane.repickMenu")}</span>
      </button>
      {extra}
    </div>,
    host.document.body,
  );
}
