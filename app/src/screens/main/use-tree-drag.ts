// Dragging bodies and components to another component in the browser tree: press, move 4 px, then every row under the pointer stands for the component it
// belongs to. The chip at the pointer says what releasing would do or why it is not possible; Esc, a second button or losing the pointer ends the drag without
// a change. Near the upper and lower edge the list scrolls by itself.
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Dragged, DropCheck } from "./component-model.ts";
import type { ComponentsNodeProps } from "./components-node-props.ts";
import { windowOf } from "../../ui/host-window.tsx";
import type { TreeRow } from "./tree-model.ts";

/** How far the pointer moves before a press becomes a drag. */
const DRAG_START_PX = 4;
/** The strip at the upper and lower edge of the list that scrolls it, and how far per step of 16 ms. */
const SCROLL_EDGE_PX = 26;
const SCROLL_STEP_PX = 6;

export interface TreeDragState {
  what: Dragged;
  name: string;
  host: Window;
  x: number;
  y: number;
  /** The component under the pointer (null: none), and what dropping there would do. */
  target: string | null;
  check: DropCheck | null;
}

export interface TreeDrag {
  state: TreeDragState | null;
  /** A press on a row; it becomes a drag when the pointer moves. */
  onPointerDown: (event: ReactPointerEvent<HTMLElement>, row: TreeRow) => void;
}

/** `componentOfRow` names the component a row belongs to; `node` absent: nothing can be dragged. */
export function useTreeDrag(node: ComponentsNodeProps | undefined, componentOfRow: (rowId: string) => string | undefined): TreeDrag {
  const [state, setState] = useState<TreeDragState | null>(null);
  const latest = useRef({ node, componentOfRow });
  useEffect(() => {
    latest.current = { node, componentOfRow };
  });
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>, row: TreeRow) => {
    const start = latest.current.node;
    if (event.button !== 0 || !start || start.assembly === null) return;
    // The controls in the row (the chevron, the eye, a name field) keep their own press.
    if ((event.target as Element).closest("button,input")) return;
    const what = start.dragOf(row);
    if (!what) return;
    stop.current?.();
    const host = windowOf(event.currentTarget) ?? window;
    const list = event.currentTarget.closest("[role=tree]")?.parentElement ?? null;
    const pointer = event.pointerId;
    const from = { x: event.clientX, y: event.clientY };
    let at = from;
    let current: TreeDragState | null = null;
    let scrolling = 0;

    const look = (): void => {
      const under = host.document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>("[data-row-id]");
      const rowId = under && list?.contains(under) ? under.dataset["rowId"] : undefined;
      const target = rowId === undefined ? undefined : latest.current.componentOfRow(rowId);
      const now = latest.current.node;
      if (!now) return;
      current = { what, name: now.dragName(what), host, x: at.x, y: at.y, target: target ?? null, check: target === undefined ? null : now.checkDrop(what, target) };
      setState(current);
    };
    const end = (): void => {
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerup", onUp);
      host.removeEventListener("pointercancel", end);
      host.removeEventListener("blur", end);
      host.removeEventListener("keydown", onKey, true);
      host.clearInterval(scrolling);
      stop.current = null;
      setState(null);
    };
    const scroll = (): void => {
      if (!list || !current) return;
      const box = list.getBoundingClientRect();
      const step = at.y < box.top + SCROLL_EDGE_PX ? -SCROLL_STEP_PX : at.y > box.bottom - SCROLL_EDGE_PX ? SCROLL_STEP_PX : 0;
      if (step === 0 || at.x < box.left || at.x > box.right) return;
      const before = list.scrollTop;
      list.scrollTop += step;
      if (list.scrollTop !== before) look();
    };
    const onMove = (move: PointerEvent): void => {
      if (move.pointerId !== pointer) return;
      at = { x: move.clientX, y: move.clientY };
      if (current === null) {
        if (Math.hypot(at.x - from.x, at.y - from.y) < DRAG_START_PX) return;
        scrolling = host.setInterval(scroll, 16);
      }
      look();
    };
    const onUp = (up: PointerEvent): void => {
      if (up.pointerId !== pointer) return;
      const dropped = current;
      end();
      if (dropped === null) return;
      // The click the browser sends after the release belongs to the drag, not to the row under the pointer.
      const swallow = (click: MouseEvent): void => {
        click.stopPropagation();
        click.preventDefault();
      };
      host.addEventListener("click", swallow, { capture: true, once: true });
      host.setTimeout(() => host.removeEventListener("click", swallow, true), 0);
      if (dropped.target !== null) latest.current.node?.onDrop(dropped.what, dropped.target);
    };
    const onKey = (key: KeyboardEvent): void => {
      if (key.key !== "Escape" || current === null) return;
      key.preventDefault();
      key.stopPropagation();
      end();
    };
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerup", onUp);
    host.addEventListener("pointercancel", end);
    host.addEventListener("blur", end);
    host.addEventListener("keydown", onKey, true);
    stop.current = end;
  }, []);

  return { state, onPointerDown };
}
