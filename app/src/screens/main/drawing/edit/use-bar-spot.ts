// A bar over the sheet that measures itself and stays where it is while something in it is typed or dragged, however the sheet changes under it.
import { useCallback, useState, type FocusEvent } from "react";
import type { SheetPlacement, Size } from "../sheet-view.ts";
import type { BarSpot } from "./bar-place.ts";

/** What takes typed text: while one of these has the focus, the bar stays. */
const isTyping = (target: EventTarget | null): boolean => target instanceof HTMLInputElement && target.type !== "checkbox" && target.type !== "range";

export interface BarHandle {
  readonly ref: (element: HTMLDivElement | null) => (() => void) | undefined;
  readonly bar: Size;
  /** Puts the bar at the wanted spot, or leaves it at its last one while it is in use. `of`: the chosen thing; another one has a place of its own. */
  readonly spot: (wanted: BarSpot, of: string, place: SheetPlacement, size: Size) => BarSpot;
  readonly events: { readonly onFocus: (e: FocusEvent) => void; readonly onBlur: () => void; readonly onPointerDownCapture: () => void };
}

export function useBarSpot(height: number): BarHandle {
  const [bar, setBar] = useState<Size>({ width: 0, height });
  const [typing, setTyping] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [kept, setKept] = useState<{ readonly key: string; readonly spot: BarSpot } | null>(null);
  // Measured whenever the bar comes, whatever brought it: a new choice, or the end of a tool or a drag that had hidden it.
  const ref = useCallback((element: HTMLDivElement | null) => {
    if (!element) return undefined;
    const measure = () => {
      const next = { width: element.offsetWidth, height: element.offsetHeight };
      setBar((now) => (now.width === next.width && now.height === next.height ? now : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      setTyping(false);
      setPressed(false);
    };
  }, []);
  const spot = (wanted: BarSpot, of: string, place: SheetPlacement, size: Size): BarSpot => {
    // Moving or zooming the sheet and another width of the bar place it anew.
    const key = `${of} ${place.k} ${place.x} ${place.y} ${size.width} ${size.height} ${bar.width}`;
    if (kept?.key === key && (typing || pressed)) return kept.spot;
    if (kept?.key !== key || kept.spot.left !== wanted.left || kept.spot.top !== wanted.top) setKept({ key, spot: wanted });
    return wanted;
  };
  return {
    ref,
    bar,
    spot,
    events: {
      onFocus: (e) => setTyping(isTyping(e.target)),
      onBlur: () => setTyping(false),
      onPointerDownCapture: () => {
        setPressed(true);
        const end = () => {
          setPressed(false);
          window.removeEventListener("pointerup", end, true);
          window.removeEventListener("pointercancel", end, true);
        };
        window.addEventListener("pointerup", end, true);
        window.addEventListener("pointercancel", end, true);
      },
    },
  };
}
