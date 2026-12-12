// The keys of the tools of the body tab (key map, keys/): a key the key map gives a tool of the body tab starts that tool like a click on its button
// does (the same state, the same reason when it cannot be used, remembered for the repeat key like a click). The Extrude command has its own key
// handler (steps/extrude/use-extrude-key.ts: it starts with the selection and works from a sketch too); every other body tool comes through here.
// Only in the 3D view without an open sketch (the scope "body"), never while a field, a dialog or a menu has the keys.
import { useEffect, useRef } from "react";
import { EXTRUDE_COMMAND } from "../../keys/key-commands.ts";
import { keymap, type KeyResolver } from "../../keys/keymap-runtime.ts";
import type { KeyInput } from "../../keys/chord.ts";
import { keysBelongToTarget, menuIsOpen } from "../../ui/typing-target.ts";
import type { ToolView } from "./toolbar-types.ts";

export interface BodyToolKeyEvent extends KeyInput {
  repeat: boolean;
  isComposing?: boolean;
  defaultPrevented: boolean;
}

export interface BodyToolKeyFacts {
  /** A sketch is open: the body tab's keys rest (the sketch has its own). */
  inSketch: boolean;
  /** The key belongs to a text field, a select, a dialog or an open menu (ui/typing-target.ts). */
  keysBelongToTarget: boolean;
  /** A modal dialog covers the window. */
  inert: boolean;
  /** A menu or a list of choices is open. */
  menuOpen: boolean;
}

/** The id of the body tool a key press starts, or null (not a key of a body tool, the Extrude key, or the key is not ours now). */
export function bodyToolOfKey(event: BodyToolKeyEvent, facts: BodyToolKeyFacts, keys: KeyResolver = keymap): string | null {
  if (event.defaultPrevented || event.repeat || event.isComposing === true) return null;
  if (facts.inSketch || facts.inert || facts.keysBelongToTarget || facts.menuOpen) return null;
  const id = keys.commandOf(event, "body");
  if (id === null || id === EXTRUDE_COMMAND || !id.startsWith("body:")) return null;
  return id.slice("body:".length);
}

/** What happens with the tool's view: run it at the pointer, or say why it cannot be used. */
export type BodyToolKeyOutcome = { kind: "run" } | { kind: "refused"; reason: string } | { kind: "none" };

export function bodyToolOutcome(view: Pick<ToolView, "state"> | undefined, notYet: string): BodyToolKeyOutcome {
  if (!view) return { kind: "none" };
  if (view.state.unavailable !== undefined) return { kind: "refused", reason: view.state.unavailable };
  return view.state.run ? { kind: "run" } : { kind: "refused", reason: notYet };
}

export interface BodyToolKeysOptions {
  inSketch: boolean;
  /** The tools of the body tab as the toolbar draws them now (toolViews("body", …)): their state and the call that starts them. */
  views: () => readonly ToolView[];
  /** The text of a tool that is not built yet. */
  notYet: string;
  /** Says why a tool cannot be used (status line, warning). */
  refuse: (text: string) => void;
}

/** Wires the keys of the body tools to the window. */
export function useBodyToolKeys(options: BodyToolKeysOptions): void {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  useEffect(() => {
    let pointer: { x: number; y: number } | null = null;
    const onMove = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY };
    };
    const onKey = (event: KeyboardEvent) => {
      const now = latest.current;
      const tool = bodyToolOfKey(event, {
        inSketch: now.inSketch,
        keysBelongToTarget: keysBelongToTarget(event.target),
        inert: document.getElementById("root")?.hasAttribute("inert") ?? false,
        menuOpen: menuIsOpen(document),
      });
      if (tool === null) return;
      const view = now.views().find((v) => v.id === tool);
      const outcome = bodyToolOutcome(view, now.notYet);
      if (outcome.kind === "none") return;
      event.preventDefault();
      if (outcome.kind === "refused") {
        now.refuse(outcome.reason);
        return;
      }
      // A tool that opens a menu under its button opens it at the pointer (like from the command search).
      const at = pointer ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      view!.state.run?.(new DOMRect(at.x, at.y, 0, 0));
    };
    window.addEventListener("pointermove", onMove, { capture: true, passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onMove, { capture: true });
      window.removeEventListener("keydown", onKey);
    };
  }, []);
}
