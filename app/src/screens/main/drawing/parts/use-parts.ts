// The parts list and its numbers on the sheet: what is chosen, the number that is dragged, and the commands about rows. Only the dragged number moves; nothing
// else is placed anew.
import { useCallback, useMemo, useRef, useState } from "react";
import type { DrawingBalloon } from "../../../../document/types.ts";
import { placeAt } from "../../../../drawing/balloons.ts";
import { frameOf } from "../../../../drawing/frames.ts";
import { buildScene } from "../../../../drawing/scene.ts";
import type { ListRow } from "../../../../drawing/parts.ts";
import type { FlatPoint, SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import type { StatusMessage } from "../../use-status-line.ts";
import type { DrawingEdit } from "../edit/use-drawing-edit.ts";
import type { SheetHold } from "../edit/use-sheet-holder.ts";
import { arrowWay } from "../edit/sheet-geometry.ts";
import { logSheetError } from "../SheetErrorBoundary.tsx";
import { runDrawing } from "../sheets/run-drawing.ts";
import type { DrawingController } from "../use-drawing-workspace.ts";

export type PartsSelection = { readonly kind: "row"; readonly key: string } | { readonly kind: "balloon"; readonly id: string };

export interface PartsEdit {
  readonly selection: PartsSelection | null;
  readonly select: (selection: PartsSelection | null) => void;
  /** The rows of the parts list as they are now; empty when the shown sheet needs none. */
  readonly rows: readonly ListRow[];
  /** The first page with the dragged number where the pointer has it; null: nothing is dragged. */
  readonly preview: SheetScene | null;
  readonly dragging: boolean;
  readonly dragBalloon: (id: string, delta: FlatPoint) => void;
  readonly endDrag: () => void;
  readonly abortDrag: () => void;
  /** An arrow key on the chosen number. */
  readonly nudge: (key: string, far: boolean) => boolean;
  /** The Delete key on the chosen thing. */
  readonly remove: () => boolean;
  /** Escape or a right click. */
  readonly cancel: (keepSelection?: boolean) => boolean;
  readonly acceptRows: (keys?: readonly string[]) => void;
  readonly rename: (part: string, name: string | null) => void;
  readonly leaveOut: (part: string, off: boolean) => void;
  readonly addNumbers: () => void;
  /** Makes the sheet of one part of the list; the list stays shown. */
  readonly addSheet: (part: string) => void;
}

export interface PartsOptions {
  t: Translate;
  model: HalfCubeModelImpl;
  drawing: DrawingController;
  edit: DrawingEdit;
  hold: SheetHold;
  show: (message: StatusMessage) => void;
}

interface Drag {
  readonly id: string;
  readonly place: DrawingBalloon["place"];
}

const NO_ROWS: readonly ListRow[] = [];

export function useParts({ t, model, drawing: controller, edit, hold, show }: PartsOptions): PartsEdit {
  const { drawing, sheet, state } = controller;
  const rows = state.input?.parts?.rows ?? NO_ROWS;
  const key = `${drawing?.id ?? ""}:${sheet?.id ?? ""}`;
  const [work, setWork] = useState<{ key: string; selection: PartsSelection | null; drag: Drag | null }>({ key, selection: null, drag: null });
  const current = work.key === key ? work : { key, selection: null, drag: null };
  // What is chosen on the sheet is one thing: choosing a dimension or opening a tool lets go of a number or a row.
  const other = !hold.held || edit.selection !== null || edit.tool !== null || edit.text !== null;
  if (other && current.selection) setWork({ key, selection: null, drag: null });
  const selection = useMemo((): PartsSelection | null => {
    const s = current.selection;
    if (!s || other) return null;
    if (s.kind === "row") return rows.some((r) => r.key === s.key) ? s : null;
    return sheet?.balloons?.some((b) => b.id === s.id) ? s : null;
  }, [current.selection, other, rows, sheet]);

  const run = useCallback(
    (id: string, params: Record<string, unknown>) => (drawing ? runDrawing({ t, model, show }, id, { id: drawing.id, ...params }) : Promise.resolve(null)),
    [t, model, show, drawing],
  );

  const making = useRef(false);
  const select = useCallback(
    (next: PartsSelection | null) => {
      if (next) {
        edit.select(null);
        edit.editText(null);
        hold.take();
      }
      setWork({ key, selection: next, drag: null });
    },
    [edit, hold, key],
  );

  // A number that is gone (undone) is not dragged any more.
  const drag = current.drag && sheet?.balloons?.some((b) => b.id === current.drag!.id) ? current.drag : null;
  const preview = useMemo((): SheetScene | null => {
    const { input, scene } = state;
    if (!drag || !input || !scene || !input.sheet.balloons) return null;
    const balloons = input.sheet.balloons.map((b) => (b.id === drag.id ? { ...b, place: drag.place } : b));
    try {
      return buildScene({ ...input, sheet: { ...input.sheet, balloons } });
    } catch (error) {
      logSheetError(error);
      return null;
    }
  }, [drag, state]);

  /** The place for a number moved by this much from where the sheet has it now. */
  const movedPlace = useCallback(
    (id: string, delta: FlatPoint): DrawingBalloon["place"] | null => {
      const { input, scene } = state;
      const balloon = sheet?.balloons?.find((b) => b.id === id);
      const circle = scene?.balloons?.get(id);
      if (!balloon || !circle || !input || !scene) return null;
      const box = frameOf(input, scene, balloon.view)?.papers.lines;
      return box ? placeAt(box, { x: circle.centre.x + delta.x, y: circle.centre.y + delta.y }) : null;
    },
    [state, sheet],
  );

  const move = useCallback((id: string, place: DrawingBalloon["place"]) => run("drawing.balloon.move", { balloon: id, place }), [run]);

  const dragBalloon = useCallback(
    (id: string, delta: FlatPoint) => {
      const place = movedPlace(id, delta);
      if (!place) return;
      edit.select(null);
      hold.take();
      setWork({ key, selection: { kind: "balloon", id }, drag: { id, place } });
    },
    [movedPlace, edit, hold, key],
  );
  const endDrag = useCallback(() => {
    if (!drag) return;
    void move(drag.id, drag.place).then(() => setWork((now) => ({ ...now, drag: null })));
  }, [drag, move]);
  const abortDrag = useCallback(() => setWork((now) => ({ ...now, drag: null })), []);

  const nudge = useCallback(
    (pressed: string, far: boolean): boolean => {
      const way = arrowWay(pressed);
      if (!way || selection?.kind !== "balloon") return false;
      const by = far ? 10 : 1;
      const place = movedPlace(selection.id, { x: way.x * by, y: way.y * by });
      if (place) void move(selection.id, place);
      return true;
    },
    [selection, movedPlace, move],
  );

  const leaveOut = useCallback(
    (part: string, off: boolean) => {
      if (off) select(null);
      void run("drawing.parts.edit", { part, off });
    },
    [run, select],
  );

  const remove = useCallback((): boolean => {
    if (selection?.kind === "balloon") {
      void run("drawing.balloon.delete", { balloon: selection.id });
      select(null);
      return true;
    }
    if (selection?.kind === "row") {
      const row = rows.find((r) => r.key === selection.key);
      if (row?.part !== undefined && row.state !== "lost") leaveOut(row.part, true);
      return true;
    }
    return false;
  }, [selection, run, select, rows, leaveOut]);

  const cancel = useCallback(
    (keepSelection?: boolean): boolean => {
      if (drag) abortDrag();
      else if (selection && !keepSelection) select(null);
      else return false;
      return true;
    },
    [drag, selection, abortDrag, select],
  );

  return {
    selection,
    select,
    rows,
    preview,
    dragging: drag !== null,
    dragBalloon,
    endDrag,
    abortDrag,
    nudge,
    remove,
    cancel,
    acceptRows: useCallback((keys?: readonly string[]) => void run("drawing.parts.accept", keys ? { rows: [...keys] } : {}), [run]),
    rename: useCallback((part: string, name: string | null) => void run("drawing.parts.edit", { part, name }), [run]),
    leaveOut,
    addNumbers: useCallback(() => {
      if (!sheet) return;
      void run("drawing.balloon.add", { sheet: sheet.id }).then((result) => {
        // A part that is seen nowhere on this sheet gets no number: say so instead of doing nothing.
        const unplaced = result?.["unplaced"];
        if (Array.isArray(unplaced) && unplaced.length > 0) show({ text: t("main.drawingWorkspace.parts.noNumbers"), tone: "warning" });
      });
    }, [run, sheet, show, t]),
    addSheet: useCallback(
      (part: string) => {
        const row = rows.find((r) => r.part === part), body = row?.bodies[0];
        if (!body || making.current) return;
        // The new sheet is measured first: a second click must not make it twice.
        making.current = true;
        void run("drawing.sheet.add", { body })
          .then((result) => {
            if (result) show({ text: t("main.drawingWorkspace.parts.sheetMade", { name: row.name }), tone: "info" });
          })
          .finally(() => {
            making.current = false;
          });
      },
      [rows, run, show, t],
    ),
  };
}
