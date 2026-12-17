// "Vorherige Ansicht" and "Nächste Ansicht": the fixed keys Alt + left and right arrow and the side buttons of the mouse (a button the user gave to the
// mouse view is left to it), and the two actions for the command search. The views themselves are kept by each 3D view (viewport/view-history.ts); the active one
// answers. A step of the timeline that has the focus keeps Alt + arrow for itself (it moves the step).
import { useEffect, useMemo, useRef } from "react";
import type { Translate } from "../../i18n/core.ts";
import { installNoBrowserHistory, mousePressOf } from "../../keys/mouse-input.ts";
import { keysBelongToTarget, menuIsOpen } from "../../ui/typing-target.ts";
import type { Viewport } from "../../viewport/index.ts";
import type { StatusMessage } from "./use-status-line.ts";

export interface ViewHistoryActions {
  previous: () => void;
  next: () => void;
}

export interface HistoryKeyInput {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

/** Which way a key press goes through the views, or null. AltGr + arrow (Ctrl and Alt together) is none. */
export const historyKey = (e: HistoryKeyInput): keyof ViewHistoryActions | null => (!e.altKey || e.ctrlKey || e.shiftKey || e.metaKey ? null : e.key === "ArrowLeft" ? "previous" : e.key === "ArrowRight" ? "next" : null);

const BACK = 3, FORWARD = 4;

export function useViewHistory(viewport: Viewport | null, t: Translate, show: (message: StatusMessage) => void): ViewHistoryActions {
  const latest = useRef({ viewport, t, show });
  useEffect(() => {
    latest.current = { viewport, t, show };
  });
  const actions = useMemo<ViewHistoryActions>(() => {
    const go = (way: keyof ViewHistoryActions) => () => {
      const { viewport: view, t: words, show: say } = latest.current;
      if (!view) return;
      if (!(way === "previous" ? view.previousView() : view.nextView())) say({ text: words(way === "previous" ? "main.mouse.previousNone" : "main.mouse.nextNone"), tone: "info" });
    };
    return { previous: go("previous"), next: go("next") };
  }, []);
  useEffect(() => {
    const blocked = () => (document.getElementById("root")?.hasAttribute("inert") ?? false) || menuIsOpen(document);
    const onKey = (event: KeyboardEvent) => {
      const way = historyKey(event);
      if (!way || event.defaultPrevented || blocked() || keysBelongToTarget(event.target)) return;
      if (event.target instanceof Element && event.target.closest("[aria-keyshortcuts~='Alt+ArrowLeft']")) return;
      event.preventDefault();
      if (!event.repeat) actions[way]();
    };
    const onDown = (event: PointerEvent) => {
      if ((event.button !== BACK && event.button !== FORWARD) || blocked() || mousePressOf(event) !== null) return;
      actions[event.button === BACK ? "previous" : "next"]();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    const off = installNoBrowserHistory(window);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
      off();
    };
  }, [actions]);
  return actions;
}
