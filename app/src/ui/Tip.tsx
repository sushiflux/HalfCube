import { useRef, type CSSProperties, type ReactNode } from "react";
import { cx } from "./cx.ts";
import { placeTip, type TipAlign, type TipSide } from "./tip-placement.ts";
import "./tip.css";

/**
 * Our own tooltip (never the browser's title attribute): a short text under the control, shown on hover and keyboard focus
 * after a short delay; a press with the pointer closes it until the pointer has left the control. It is drawn by CSS from `data-tip`, takes no layout space and wraps instead of being cut. The control
 * inside still carries its own aria-label; this is only the visible hint.
 *
 * `fixed` is for controls inside a scrolling or clipping area (the browser tree, the timeline) or close to a window edge: the
 * box is then placed against the window when the pointer or the focus arrives, so no ancestor clips it and it stays fully
 * inside the window (a long text wraps).
 */
export function Tip({
  label,
  children,
  align = "center",
  side = "bottom",
  className,
  fixed = false,
}: {
  label: string;
  children: ReactNode;
  align?: TipAlign;
  side?: TipSide;
  className?: string;
  fixed?: boolean;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const place = () => {
    const el = box.current;
    if (!fixed || !el) return;
    const placement = placeTip(el.getBoundingClientRect(), { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight }, align, side);
    el.style.setProperty("--hc-tip-left", `${placement.left}px`);
    el.style.setProperty("--hc-tip-top", `${placement.top}px`);
    el.style.setProperty("--hc-tip-tx", placement.shiftX);
    el.style.setProperty("--hc-tip-ty", placement.shiftY);
    el.style.setProperty("--hc-tip-max", `${placement.maxWidth}px`);
  };
  // A press with the pointer closes the tooltip (the box is dismissed) until the pointer leaves the control again. The mouse focus a
  // clicked button keeps never shows it (see tip.css: only a keyboard-style focus does).
  const dismiss = () => box.current?.setAttribute("data-dismissed", "");
  const restore = () => box.current?.removeAttribute("data-dismissed");
  const handlers: { onPointerEnter?: () => void; onFocus?: () => void; onPointerDownCapture: () => void; onPointerLeave: () => void } = {
    onPointerDownCapture: dismiss,
    onPointerLeave: restore,
    ...(fixed ? { onPointerEnter: place, onFocus: place } : {}),
  };
  // The fixed box starts at a harmless place until the first hover has measured it (it is invisible until then anyway).
  const initial: CSSProperties | undefined = fixed ? ({ "--hc-tip-left": "0px", "--hc-tip-top": "0px" } as CSSProperties) : undefined;
  return (
    <span ref={box} className={cx("hc-tip", className)} data-tip={label} data-align={align} data-side={side} data-fixed={fixed ? "" : undefined} style={initial} {...handlers}>
      {children}
    </span>
  );
}
