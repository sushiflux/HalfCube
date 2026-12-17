// The function commands of all step kinds as the main window uses them: it asks "is one running", "cancel it", "open this step for
// editing" and gets the overlay to draw, without knowing which kind runs. Each kind's UI module (steps/<kind>/ui.tsx) supplies one
// command; they are all run on every render, in the order of the kinds, so each keeps its hooks and its keys.
import { createElement, Fragment, useCallback, useEffect, useRef, type ReactNode } from "react";
import { StepStoreContext } from "./common/step-store.ts";
import { stepUis } from "./ui-registry.ts";
import type { StepCommandUi, StepDraft, StepUiContext } from "./ui-types.ts";

export interface StepCommands {
  /** Every command, sorted by step kind. */
  readonly list: readonly StepCommandUi[];
  /** The command that is running (as of the last render), or null. Only one runs at a time: it holds the model preview. */
  readonly active: StepCommandUi | null;
  /** The command of a kind (the one the toolbar button of that kind starts); throws for a kind without a UI module. */
  require: (type: string) => StepCommandUi;
  /** Whether a command is running, read now. */
  isRunning: () => boolean;
  /** A command is running that has to be confirmed or cancelled first (as of the last render); a command that only reads is none. */
  readonly holds: boolean;
  /** The same, read now. */
  isHolding: () => boolean;
  /** The clicks in the view are needed for something else: ends a command that only reads. False: a command is running that has to be confirmed or cancelled first. */
  giveWay: () => boolean;
  /** Ends the running command without a change. */
  cancelActive: () => void;
  /** Opens an existing step in the dialog of its kind; a step of a kind without a command is left alone. */
  edit: (featureId: string, type: string) => void;
  /** Whether the kind has a command that can start choosing a lost input again (as of this render): the menu entry "Neu wählen" is offered for no other kind. */
  canRepick: (type: string) => boolean;
  /** Opens an existing step in the dialog of its kind and starts choosing its lost input again at once; a kind that cannot is left alone. */
  repick: (featureId: string, type: string) => void;
  /** The kind of the command that is making a new step now on the user's own start, or null: the last command the user started, for the repeat key. */
  readonly creating: string | null;
  /** The step being made in a dialog, for the timeline. */
  readonly draft: StepDraft | null;
  /** The step whose dialog is open, for the tree and the timeline. */
  readonly editingId: string | null;
  /** The name of that step, for the status line. */
  readonly editingName: string | null;
  /** What the commands show over the 3D view. */
  readonly overlay: ReactNode;
}

/** The kind of the command that is making a new step on the user's own start, or null: a command started by a hand-off is not the one the user started. */
export function creatingKindOf(list: readonly Pick<StepCommandUi, "type" | "creating" | "handedOver">[]): string | null {
  return list.find((c) => c.creating && c.handedOver !== true)?.type ?? null;
}

type Running = Pick<StepCommandUi, "isActive" | "readsOnly" | "cancel">;

/** Whether a command is running that has to be confirmed or cancelled first. */
export const holdsWindow = (list: readonly Pick<Running, "isActive" | "readsOnly">[]): boolean => list.some((c) => c.isActive() && c.readsOnly !== true);

/** Two things must never take the same click: ends a running command that only reads; false (and nothing ended) when one runs that has input to lose. */
export function makeWay(list: readonly Running[]): boolean {
  if (holdsWindow(list)) return false;
  for (const c of list) if (c.isActive()) c.cancel();
  return true;
}

export function useStepCommands(context: StepUiContext): StepCommands {
  const list: StepCommandUi[] = [];
  for (const ui of stepUis()) {
    // The list of kinds is fixed when the program loads and sorted by type, so these hooks run in the same order on every render.
    list.push(ui.useCommand(context));
  }
  const latest = useRef(list);
  useEffect(() => {
    latest.current = list;
  });
  const isRunning = useCallback(() => latest.current.some((c) => c.isActive()), []);
  const isHolding = useCallback(() => holdsWindow(latest.current), []);
  const giveWay = useCallback(() => makeWay(latest.current), []);
  const cancelActive = useCallback(() => {
    for (const c of latest.current) c.cancel();
  }, []);
  const edit = useCallback((featureId: string, type: string) => {
    latest.current.find((c) => c.type === type)?.edit(featureId);
  }, []);
  const repick = useCallback((featureId: string, type: string) => {
    latest.current.find((c) => c.type === type)?.repick?.(featureId);
  }, []);
  return {
    list,
    active: list.find((c) => c.active) ?? null,
    require: (type) => {
      const found = list.find((c) => c.type === type);
      if (!found) throw new Error(`The step kind "${type}" has no function command (known: ${list.map((c) => c.type).join(", ") || "none"}).`);
      return found;
    },
    isRunning,
    holds: list.some((c) => c.active && c.readsOnly !== true),
    isHolding,
    giveWay,
    cancelActive,
    edit,
    canRepick: (type) => list.some((c) => c.type === type && c.repick !== undefined),
    repick,
    creating: creatingKindOf(list),
    draft: list.find((c) => c.draft !== null)?.draft ?? null,
    editingId: list.find((c) => c.editingId !== null)?.editingId ?? null,
    editingName: list.find((c) => c.editingName !== null)?.editingName ?? null,
    overlay: createElement(StepStoreContext, { value: context.model.document }, ...list.map((c) => createElement(Fragment, { key: c.type }, c.overlay))),
  };
}
