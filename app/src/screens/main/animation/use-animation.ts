// The animation workspace wired to the window: the controller lives as long as the window, gets the document and the view after every change of them (also after
// the view got other bodies), and the keys of the animation: play and pause (P, set on the keys page), Left and Right for the chosen bar or else the play head,
// Delete for the chosen bar. Esc is part of the window's Esc order (MainWindow), digits keep jumping to saved views and Space does nothing here.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { animationTargetOf, type AnimationState } from "../../../animation/index.ts";
import { keymap } from "../../../keys/keymap-runtime.ts";
import { keysBelongToTarget, menuIsOpen } from "../../../ui/typing-target.ts";
import { linkSession } from "../../../model/engine-link.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import type { EngineSession } from "../../../engine/session.ts";
import type { DocumentView } from "../../../viewport/document-view.ts";
import { AnimationController, type AnimationContext, type AnimationWindowState } from "./controller.ts";
import { GRID_MS } from "./timeline-model.ts";

export function useAnimationController(model: Pick<HalfCubeModelImpl, "commands">): AnimationController {
  const [controller] = useState(() => new AnimationController(model.commands));
  useEffect(() => () => controller.release(), [controller]);
  return controller;
}

export const useAnimationState = (controller: AnimationController): AnimationWindowState => useSyncExternalStore(controller.subscribe, controller.get);
export const usePlayerState = (controller: AnimationController): AnimationState => useSyncExternalStore(controller.player.subscribe, controller.player.get);

export interface AnimationContextInput extends Pick<AnimationContext, "doc" | "frames" | "boxOf" | "animating" | "baseName"> {
  viewport: DocumentView | null;
  session: EngineSession | null;
  model: Pick<HalfCubeModelImpl, "analysis">;
  /** Another value whenever the view was given other bodies or other places: the player draws again after it. */
  redrawn: unknown;
}

/** Call after the effects that give the view its places and bodies, so the player draws on top of them. */
export function useAnimationContext(controller: AnimationController, { doc, frames, boxOf, animating, baseName, viewport, session, model, redrawn }: AnimationContextInput): void {
  const target = useMemo(() => (viewport ? animationTargetOf(viewport) : null), [viewport]);
  const link = useMemo(() => {
    const requests = model.analysis?.requests;
    if (!session || !requests) return null;
    const engine = linkSession(session);
    return { ...requests, onReady: (listener: () => void) => engine.onReady(listener) };
  }, [model, session]);
  useEffect(() => {
    controller.setContext({ doc, frames, boxOf, animating, baseName, target, link });
    // `redrawn` changes with what the view was given, which the context itself does not hold.
  }, [controller, doc, frames, boxOf, animating, baseName, target, link, redrawn]);
}

export interface AnimationKeysOptions {
  animating: boolean;
  /** Nudges or deletes the chosen bar; the timeline does it, with its status lines. */
  onNudge: (move: string, by: number) => void;
  onDelete: (move: string) => void;
}

/** The keys that act on the timeline while the focus is on the page, the view or the timeline itself. */
export function useAnimationKeys(controller: AnimationController, options: AnimationKeysOptions): void {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { animating, onNudge, onDelete } = latest.current;
      if (!animating || event.defaultPrevented || event.isComposing) return;
      if (keysBelongToTarget(event.target) || menuIsOpen(document) || (document.getElementById("root")?.hasAttribute("inert") ?? false)) return;
      if (keymap.commandOf(event, "animation") === "animation:play") {
        if (event.repeat) return;
        event.preventDefault();
        controller.toggle();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // Arrows and Delete belong to whatever has the focus elsewhere (the tree, a slider, the navigation bar).
      const target = event.target instanceof Element ? event.target : null;
      const ours = !target || target === document.body || target.tagName === "CANVAS" || target.closest("[data-testid=animation-timeline]") !== null;
      if (!ours || target?.closest("[role=slider],[role=checkbox],input")) return;
      const selected = controller.get().selected;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const by = (event.key === "ArrowLeft" ? -1 : 1) * GRID_MS;
        const focused = target?.closest("[data-move]")?.getAttribute("data-move") ?? selected;
        if (focused) onNudge(focused, by);
        else controller.step(by);
      } else if (event.key === "Delete" && !event.repeat) {
        const focused = target?.closest("[data-move]")?.getAttribute("data-move") ?? selected;
        if (!focused) return;
        event.preventDefault();
        onDelete(focused);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [controller]);
}
