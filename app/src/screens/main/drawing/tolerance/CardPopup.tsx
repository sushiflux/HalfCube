// A panel that hangs under a button of the card: the further details of a dimension and the list of classes. It is drawn into the page's body so nothing clips it,
// takes its place like a menu (ui/menu-placement.ts), and Esc or a press outside closes it. It is a dialog for the keyboard: its keys are its own.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cx } from "../../../../ui/cx.ts";
import { placeFloatingMenu, type MenuPlace } from "../../../../ui/menu-placement.ts";
import { ScrollArea } from "../../../../ui/ScrollArea.tsx";

export function CardPopup({ anchor, width, label, testId, onClose, children }: { anchor: RefObject<HTMLElement | null>; width: number; label: string; testId: string; onClose: (focusBack: boolean) => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<MenuPlace | null>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useLayoutEffect(() => {
    const el = box.current, button = anchor.current;
    if (!el || !button) return;
    const r = button.getBoundingClientRect();
    setPlace(placeFloatingMenu({ left: r.left, top: r.top, bottom: r.bottom }, { width: el.offsetWidth, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }));
  }, [anchor]);

  // The focus goes to what is chosen, else to the first thing that takes it.
  useEffect(() => {
    if (!place) return;
    const el = box.current;
    (el?.querySelector<HTMLElement>("[aria-pressed=true]") ?? el?.querySelector<HTMLElement>("[aria-checked=true]") ?? el?.querySelector<HTMLElement>("input,button"))?.focus({ preventScroll: true });
  }, [place]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (box.current?.contains(target) || anchor.current?.contains(target)) return;
      // A field that is left keeps its value, so it is left while it is still there; a right click drops it, like Esc.
      const field = document.activeElement;
      if (event.button !== 2 && field instanceof HTMLInputElement && box.current?.contains(field)) field.blur();
      close.current(false);
    };
    const resized = () => close.current(false);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", resized);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", resized);
    };
  }, [anchor]);

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={label}
      data-testid={testId}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        close.current(true);
      }}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, width, visibility: place ? "visible" : "hidden" }}
      className={cx("fixed z-[110] overflow-hidden rounded-card border border-line-strong bg-surface text-[13px] text-fg shadow-dialog")}
    >
      <ScrollArea edgeCues {...(place?.maxHeight !== undefined ? { style: { maxHeight: Math.max(0, place.maxHeight - 2) } } : {})}>
        {children}
      </ScrollArea>
    </div>,
    document.body,
  );
}
