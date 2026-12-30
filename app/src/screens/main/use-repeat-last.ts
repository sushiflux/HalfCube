// "Letzte Aktion wiederholen" wired to the window: the Space bar starts the command the user started last, again and fresh. One last command
// per context (the part, an open sketch); the rules (what counts, when the key does nothing, where the focus must be) are in
// repeat-last-model.ts. This file remembers what the user started, reads the window's state when the key arrives, starts the command like its
// button does and says so in the status line.
import { useEffect, useMemo, useRef } from "react";
import type { Translate } from "../../i18n/core.ts";
import { descriptorOf } from "../../steps/registry.ts";
import { menuIsOpen } from "../../ui/typing-target.ts";
import type { SketchSession } from "../sketch/session.ts";
import type { ToolId } from "../sketch/tool.ts";
import { repeatableToolIds } from "../sketch/tools.ts";
import { decideRepeat, focusZoneOf, isRepeatKey, peekOf, sketchIsBusy, type RepeatDecision, type RepeatMemory, type RepeatPeek, type RepeatTarget } from "./repeat-last-model.ts";
import type { ToolbarWiring } from "./toolbar-types.ts";
import { toolViews } from "./toolbar-registry.ts";
import type { StatusMessage } from "./use-status-line.ts";

export interface RepeatLastOptions {
  memory: RepeatMemory;
  /** A sketch is open (its tools are the context); the session may come a moment later than the sketch. */
  inSketch: boolean;
  /** The session of the open sketch, or null. */
  session: SketchSession | null;
  /** The toolbar's wiring: what the tools of the body tab look like and can do now. */
  wiring: ToolbarWiring;
  t: Translate;
  /** Something of the part is under way: a function dialog, the choice of a sketch plane, the pick of an analysis target, a toolbar menu. */
  partBusy: boolean;
  /** The window is in a workspace without a repeat key (the animation): Space does nothing. */
  closed?: boolean | undefined;
  /** The tools the open sketch has; absent: all. */
  offers?: ((id: ToolId) => boolean) | undefined;
  /** The open sketch is being finished. */
  finishing: boolean;
  /** The kind of the command that is making a new step now (null: none): the last command of the part, when its kind is repeatable. */
  creating: string | null;
  show: (message: StatusMessage) => void;
}

/** The repeat key's decision for the ring menu's centre: what it would do now (peek) and doing it (run), both through the same code as the Space bar. */
export interface RepeatControl {
  peek: () => RepeatPeek;
  /** Starts the last command again like the Space bar. Returns whether it started. */
  run: () => boolean;
}

export function useRepeatLast(options: RepeatLastOptions): RepeatControl {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  // A new step started by whatever means (the toolbar, the key E): the kind is the last command of the part. The toolbar's own tools are
  // remembered when they are clicked (toolbar-registry.ts), the sketch tools when they are chosen (sketch/session.ts).
  const { memory, creating } = options;
  useEffect(() => {
    if (creating !== null && descriptorOf(creating)?.toolbar?.repeatable === true) memory.note("part", creating);
  }, [memory, creating]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const facts = {
        zone: focusZoneOf(event.target, document),
        inert: document.getElementById("root")?.hasAttribute("inert") ?? false,
        menuOpen: menuIsOpen(document),
      };
      if (!isRepeatKey(event, facts)) return;
      const o = latest.current;
      if (o.closed) return;
      if (o.inSketch ? repeatInSketch(o) : repeatInPart(o)) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return useMemo<RepeatControl>(
    () => ({
      peek: () => (latest.current.closed ? { ready: false, label: null, why: "nothing" } : latest.current.inSketch ? peekInSketch(latest.current) : peekInPart(latest.current)),
      run: () => (latest.current.closed ? false : latest.current.inSketch ? repeatInSketch(latest.current) : repeatInPart(latest.current)),
    }),
    [],
  );
}

const said = (o: RepeatLastOptions, name: string): void => o.show({ text: o.t("main.repeat.done", { name }), tone: "info" });

/** What the repeat key decides in the part now, with the tool views it decided on. */
function planPart(o: RepeatLastOptions): { decision: RepeatDecision; views: ReturnType<typeof toolViews>; lastLabel: string | null } {
  const views = toolViews("body", { ...o.wiring, t: o.t });
  const targets = views
    .filter((view) => view.repeatable)
    .map((view): RepeatTarget => ({ id: view.id, label: view.label, unavailable: view.state.unavailable ?? (view.state.run ? null : o.t("main.toolbar.notYet")) }));
  const last = o.memory.recall("part");
  return { decision: decideRepeat(last, o.partBusy, targets), views, lastLabel: targets.find((target) => target.id === last)?.label ?? null };
}

const peekInPart = (o: RepeatLastOptions): RepeatPeek => {
  const { decision, lastLabel } = planPart(o);
  return peekOf(decision, lastLabel);
};

/** The last command of the part, started like its toolbar button does. Returns whether it started. */
function repeatInPart(o: RepeatLastOptions): boolean {
  const { decision, views } = planPart(o);
  if (decision.kind !== "start") return false;
  // Said first: a command that starts and then refuses (a face that is not flat) has its own line, which must not be covered by this one. A tool that
  // is refused (a dialog that could not open) answers false and says why itself, in the same turn, so its line replaces this one before it is drawn.
  said(o, decision.target.label);
  views.find((view) => view.id === decision.target.id)?.state.run?.(new DOMRect());
  return true;
}

/** What the repeat key decides in the open sketch now. */
function planSketch(o: RepeatLastOptions, session: SketchSession): { decision: RepeatDecision; lastLabel: string | null } {
  const state = session.getState();
  const targets = repeatableToolIds.filter((id) => o.offers?.(id) !== false).map((id): RepeatTarget => ({ id, label: o.t(`sketch.tools.${id}`), unavailable: null }));
  const last = o.memory.recall("sketch");
  return { decision: decideRepeat(last, sketchIsBusy(state, o.finishing), targets, state.tool), lastLabel: targets.find((target) => target.id === last)?.label ?? null };
}

const peekInSketch = (o: RepeatLastOptions): RepeatPeek => {
  if (!o.session) return { ready: false, label: null, why: "nothing" };
  const { decision, lastLabel } = planSketch(o, o.session);
  return peekOf(decision, lastLabel);
};

/** The last tool of the open sketch, chosen again: a tool of its own, nothing carried over. Returns whether it started. */
function repeatInSketch(o: RepeatLastOptions): boolean {
  const session = o.session;
  if (!session) return false;
  const { decision } = planSketch(o, session);
  if (decision.kind !== "start") return false;
  const id = repeatableToolIds.find((candidate) => candidate === decision.target.id);
  if (id === undefined) return false;
  said(o, decision.target.label);
  session.setTool(id);
  return true;
}
