// What is drawn on the sheet by hand: the tool that is on, what has been clicked for it so far and the line, picture or centre line that is chosen. Every release, key
// press or click that changes the drawing is one command and so one undo step.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DrawingAnchor } from "../../../../document/types.ts";
import type { FlatPoint } from "../../../../drawing/curves.ts";
import type { NoSketchReason } from "../../../../drawing/types.ts";
import type { ViewPoint } from "../../../../drawing/viewspace.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import { commandErrorWords } from "../../../../commands/common.ts";
import type { Drawing } from "../../../../document/types.ts";
import { keysBelongToTarget } from "../../../../ui/typing-target.ts";
import type { StatusMessage } from "../../use-status-line.ts";
import type { DrawingEdit } from "../edit/use-drawing-edit.ts";
import type { SheetHold } from "../edit/use-sheet-holder.ts";
import { isCoordinateTool, useCoordinateTools, type CoordinateTools } from "../coordinates/index.ts";
import { sheetRunner, type SheetRun } from "../sheet-setup/sheet-run.ts";
import type { DrawingController } from "../use-drawing-workspace.ts";

export const HAND_TOOLS = ["line", "rectangle", "circle", "centre", "pitch", "chain", "baseline", "ordinate", "mark", "sketch"] as const;
export type HandTool = (typeof HAND_TOOLS)[number];
export interface HandChoice {
  readonly kind: "shape" | "picture" | "centre" | "holeTable" | "revisionMark" | "sketch";
  readonly id: string;
  /** Of a table of holes: the number of the chosen row. */
  readonly row?: number;
}
/** A point that was clicked for the tool: a corner or the middle of a circle for dimensions, an edge for a centre line, the first click of a shape. */
export interface HandPoint extends FlatPoint {
  readonly key: string;
  readonly view?: string;
  readonly anchor?: DrawingAnchor;
  /** Of a corner or middle of a view: where it is in the model, in the coordinates of that view. */
  readonly at?: ViewPoint;
}

/** The most points of one chain. */
export const MOST_CHAIN_POINTS = 100;

export interface RefusedView {
  readonly view: string;
  readonly reason: NoSketchReason;
}

export interface ByHand {
  /** False on the sheet of the parts list and while there is no sheet: nothing can be drawn. */
  readonly ready: boolean;
  readonly tool: HandTool | null;
  /** The same tool again, or null, ends it. */
  readonly toggleTool: (tool: HandTool | null) => void;
  readonly menuOpen: boolean;
  readonly toggleMenu: () => void;
  readonly closeMenu: () => void;
  readonly choice: HandChoice | null;
  readonly choose: (choice: HandChoice | null) => void;
  readonly points: readonly HandPoint[];
  readonly setPoints: (points: readonly HandPoint[]) => void;
  /** Begins a sketch on a view, or with null on the paper. The window goes into the sketch. */
  readonly startSketch: (view: string | null) => void;
  /** Opens a finished sketch again. */
  readonly editSketch: (id: string) => void;
  /** Of the tool for a sketch: the view under the pointer that cannot carry one, and why. */
  readonly refused: RefusedView | null;
  readonly setRefused: (refused: RefusedView | null) => void;
  /** The window for a picture is open. */
  readonly picking: boolean;
  readonly setPicking: (open: boolean) => void;
  /** Commands about the shown sheet, for windows that say a refusal themselves; null while there is no sheet. */
  readonly sheetRun: SheetRun | null;
  /** A refusal is said on the status line. */
  readonly run: (command: string, params: Record<string, unknown>) => Promise<boolean>;
  /** Puts a picture that was taken over in the middle of the sheet and chooses it; the answer says why not. */
  readonly addPicture: (checksum: string, made: string | null) => Promise<string | null>;
  /** Drops what is not confirmed yet, then the tool, then the choice; `keepSelection` (right click): only the first. True when there was something. */
  readonly cancel: (keepSelection?: boolean) => boolean;
  /** Deletes the chosen thing, or the chosen row of a table; true when there was one. `keepFocus`: from its card, which goes away with it. */
  readonly remove: (keepFocus?: boolean) => boolean;
  /** What the tools that count from an origin, the pitch circle and the sign at a changed place hold. */
  readonly coordinates: CoordinateTools;
  /** "Fertig": takes what was picked; the focus stays on the sheet. */
  readonly finish: () => void;
  /** The drawing of the shown sheet. */
  readonly drawing: Drawing | undefined;
  /** The notice about a damaged template was closed. */
  readonly templateNoticeClosed: boolean;
  readonly closeTemplateNotice: () => void;
}

export interface ByHandOptions {
  t: Translate;
  model: HalfCubeModelImpl;
  drawing: DrawingController;
  edit: DrawingEdit;
  hold: SheetHold;
  /** A sketch on the sheet is open: until it is finished, the sheet and its keys are the sketch's. */
  sketching: boolean;
  show: (message: StatusMessage) => void;
}

interface Work {
  key: string;
  tool: HandTool | null;
  choice: HandChoice | null;
  points: readonly HandPoint[];
  picking: boolean;
  menuOpen: boolean;
  refused: RefusedView | null;
}

const fresh = (key: string): Work => ({ key, tool: null, choice: null, points: [], picking: false, menuOpen: false, refused: null });

/** The sheet takes the keys: a button that had the focus may be gone, and the shortcuts of the window such as undo go on from here. */
const focusSheet = (): void => document.querySelector<HTMLElement>('[data-testid="drawing-table"]')?.focus({ preventScroll: true });

export function useByHand({ t, model, drawing: controller, edit, hold, sketching, show }: ByHandOptions): ByHand {
  const { drawing, sheet } = controller;
  const key = `${drawing?.id ?? ""}:${sheet?.id ?? ""}`;
  const [work, setWork] = useState<Work>(() => fresh(key));
  const now = work.key === key ? work : fresh(key);
  const patch = useCallback((change: Partial<Work>) => setWork((old) => ({ ...(old.key === key ? old : fresh(key)), ...change })), [key]);
  const ready = sheet !== undefined && !sheet.list;

  // Another tool of the sheet or a chosen thing of another kind ends what is done by hand.
  const other = sketching || !hold.held || edit.tool !== null || edit.text !== null || edit.selection !== null;
  if (other && (now.tool !== null || now.choice !== null || now.menuOpen)) patch({ tool: null, choice: null, points: [], menuOpen: false });
  const tool = ready && !other ? now.tool : null;
  const lists = { shape: sheet?.shapes, picture: sheet?.pictures, centre: sheet?.centres, holeTable: sheet?.holeTables, revisionMark: sheet?.revisionMarks, sketch: sheet?.sketches };
  const there = now.choice && lists[now.choice.kind]?.some((x) => x.id === now.choice!.id);
  const choice = !other && there ? now.choice : null;

  const sheetRun = useMemo(() => (drawing && sheet ? sheetRunner(model, t, drawing.id, sheet.id) : null), [model, t, drawing, sheet]);
  const run = useCallback(
    async (command: string, params: Record<string, unknown>) => {
      if (!sheetRun) return false;
      const why = await sheetRun(command, params);
      if (why) show({ text: why, tone: "warning" });
      return !why;
    },
    [sheetRun, show],
  );

  /** Lets go of what the other tools of the sheet hold. */
  const takeOver = useCallback(() => {
    if (edit.tool !== null) edit.endTools();
    edit.editText(null);
    edit.select(null);
    controller.closeMenu();
    hold.take();
  }, [edit, controller, hold]);

  const toggleTool = useCallback(
    (next: HandTool | null) => {
      takeOver();
      patch({ tool: next === now.tool ? null : next, choice: null, points: [], menuOpen: false });
    },
    [takeOver, patch, now.tool],
  );
  const choose = useCallback(
    (next: HandChoice | null) => {
      if (next) takeOver();
      patch({ choice: next, tool: null, points: [] });
    },
    [takeOver, patch],
  );

  const coordinates = useCoordinateTools({
    t,
    model,
    drawing: controller,
    sheetKey: key,
    tool: isCoordinateTool(tool) ? tool : null,
    show,
    done: (mark) => {
      patch({ tool: null, points: [], choice: mark ? { kind: "revisionMark", id: mark } : null });
      focusSheet();
    },
  });
  // A double click asks twice; the second one comes while the first is being answered.
  const opening = useRef(false);
  const openSketch = useCallback(
    async (command: string, params: Record<string, unknown>) => {
      if (opening.current) return;
      opening.current = true;
      if (await run(command, params)) patch({ tool: null, choice: null, refused: null });
      opening.current = false;
    },
    [run, patch],
  );

  const [templateNoticeClosed, setTemplateNoticeClosed] = useState(false);

  const addPicture = useCallback(
    async (checksum: string, made: string | null): Promise<string | null> => {
      if (!drawing || !sheet) return null;
      const answer = await model.commands.run("drawing.picture.add", { id: drawing.id, sheet: sheet.id, picture: checksum, ...(made ? { made } : {}) }, { source: "ui" });
      if (!answer.ok) return commandErrorWords(t, answer.error) ?? t("main.drawingSheetSetup.picture.failed");
      const added = (answer.result as { picture?: { id?: string } } | undefined)?.picture?.id;
      takeOver();
      patch({ picking: false, tool: null, points: [], choice: added ? { kind: "picture", id: added } : null });
      return null;
    },
    [model, t, drawing, sheet, takeOver, patch],
  );

  const cancel = useCallback(
    (keepSelection?: boolean): boolean => {
      if (tool && now.points.length > 0) patch({ points: [] });
      else if (tool && coordinates.picked) coordinates.reset();
      else if (keepSelection) return false;
      else if (tool) patch({ tool: null });
      else if (choice) patch({ choice: null });
      else return false;
      return true;
    },
    [tool, choice, now.points.length, patch, coordinates],
  );
  const remove = useCallback(
    (keepFocus?: boolean): boolean => {
      if (!choice) return false;
      if (keepFocus) focusSheet();
      if (choice.kind === "holeTable" && choice.row !== undefined && !keepFocus) {
        // The key takes what is chosen, the row; the bin of the card says that it takes the table.
        patch({ choice: { kind: "holeTable", id: choice.id } });
        void run("drawing.holeTable.removeRow", { table: choice.id, number: choice.row });
        return true;
      }
      patch({ choice: null });
      const name = choice.kind === "holeTable" ? "table" : choice.kind === "revisionMark" ? "mark" : choice.kind;
      void run(`drawing.${choice.kind}.delete`, { [name]: choice.id });
      return true;
    },
    [choice, run, patch],
  );

  // Escape and Delete, while the sheet is shown and the focus is on it or nowhere.
  const latest = useRef({ cancel, remove, coordinates, sketching });
  useEffect(() => {
    latest.current = { cancel, remove, coordinates, sketching };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (latest.current.sketching || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const escape = event.key === "Escape", enter = event.key === "Enter";
      if (!escape && !enter && event.key !== "Delete" && event.key !== "Backspace") return;
      const stage = document.querySelector('[data-testid="drawing-stage"]');
      const target = event.target as Element;
      if (!stage || document.getElementById("root")?.hasAttribute("inert") || keysBelongToTarget(target) || (target !== document.body && !stage.contains(target))) return;
      // Enter is "Fertig" once there is something to take; on a button it presses that button.
      if (enter) {
        if (!latest.current.coordinates.canFinish || target.closest("button")) return;
        latest.current.coordinates.finish();
      } else if (!(escape ? latest.current.cancel() : latest.current.remove())) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return {
    ready,
    tool,
    toggleTool,
    menuOpen: ready && now.menuOpen,
    toggleMenu: () => {
      // A chosen thing or another tool would close the menu at once.
      if (!now.menuOpen) takeOver();
      patch({ menuOpen: !now.menuOpen });
    },
    closeMenu: () => patch({ menuOpen: false }),
    choice,
    choose,
    points: tool ? now.points : [],
    setPoints: (points) => patch({ points }),
    startSketch: (view) => void openSketch("drawing.sketch.create", { sheet: sheet?.id, ...(view === null ? {} : { view }) }),
    editSketch: (id) => void openSketch("drawing.sketch.edit", { sketch: id }),
    refused: tool === "sketch" ? now.refused : null,
    setRefused: (refused) => {
      if (refused?.view !== now.refused?.view) patch({ refused });
    },
    picking: ready && now.picking,
    setPicking: (picking) => patch({ picking, menuOpen: false }),
    sheetRun,
    run,
    addPicture,
    cancel,
    remove,
    coordinates,
    finish: coordinates.finish,
    drawing,
    templateNoticeClosed,
    closeTemplateNotice: () => setTemplateNoticeClosed(true),
  };
}
