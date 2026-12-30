// The small things on a sheet: a note with a line (attaching it, moving its words and its end, changing its text) and the thickness of a face written with one click.
// Each release, key press or click is one command and so one undo step.
import { useCallback, useMemo, useState } from "react";
import type { DrawingCallout } from "../../../../document/types.ts";
import { calloutPieces, calloutSpotOf, shareAt } from "../../../../drawing/callouts.ts";
import { frameOf } from "../../../../drawing/frames.ts";
import { buildScene } from "../../../../drawing/scene.ts";
import type { FlatPoint, SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { BodyView } from "../../../../model/editors.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import type { StatusMessage } from "../../use-status-line.ts";
import type { DrawingEdit } from "../edit/use-drawing-edit.ts";
import type { SheetHold } from "../edit/use-sheet-holder.ts";
import { arrowWay, edgesOfScene, viewOnPaper, type PaperEdge } from "../edit/sheet-geometry.ts";
import { logSheetError } from "../SheetErrorBoundary.tsx";
import { runDrawing } from "../sheets/run-drawing.ts";
import type { DrawingController } from "../use-drawing-workspace.ts";
import { faceUnder, type FaceUnder } from "./face-pick.ts";

/** Where the words of a new note stand, from the end of its line, in mm of paper. */
const FIRST_WAY = { x: 9, y: -9 };
/** How much of its line the end of a note moves by one key press. */
const SHARE_STEP = 0.01;

export type CalloutPart = "words" | "end";

export interface SmallEdit {
  /** The chosen note with a line. */
  readonly chosen: string | null;
  readonly choose: (id: string | null) => void;
  readonly callouts: readonly DrawingCallout[];
  /** The text of the note that waits for its line; null: none waits. */
  readonly attaching: string | null;
  readonly attach: (text: string) => void;
  /** The lines a waiting note can be attached to. */
  readonly edges: readonly PaperEdge[];
  readonly place: (edge: PaperEdge, at: FlatPoint | null) => void;
  readonly preview: SheetScene | null;
  readonly dragging: boolean;
  readonly drag: (id: string, part: CalloutPart, delta: FlatPoint, pointer: FlatPoint) => void;
  readonly endDrag: () => void;
  readonly abortDrag: () => void;
  readonly nudge: (part: CalloutPart, key: string, far: boolean) => boolean;
  readonly setText: (id: string, text: string) => void;
  readonly remove: () => boolean;
  readonly cancel: (keepSelection?: boolean) => boolean;
  /** Writes the thickness of the flat face seen at this place of the paper. */
  readonly thickness: (view: string, at: FlatPoint) => void;
  readonly thicknessOf: (view: string, face: FaceUnder, spot: { u: number; v: number }) => void;
}

export interface SmallOptions {
  t: Translate;
  model: HalfCubeModelImpl;
  drawing: DrawingController;
  edit: DrawingEdit;
  hold: SheetHold;
  bodies: readonly BodyView[];
  show: (message: StatusMessage) => void;
}

interface Work {
  key: string;
  chosen: string | null;
  attaching: string | null;
  drag: { id: string; callout: DrawingCallout } | null;
}

export function useSmall({ t, model, drawing: controller, edit, hold, bodies, show }: SmallOptions): SmallEdit {
  const { drawing, sheet, state } = controller;
  const key = `${drawing?.id ?? ""}:${sheet?.id ?? ""}`;
  const fresh: Work = { key, chosen: null, attaching: null, drag: null };
  const [work, setWork] = useState<Work>(fresh);
  const current = work.key === key ? work : fresh;
  const patch = useCallback((change: Partial<Work>) => setWork((now) => ({ ...(now.key === key ? now : { key, chosen: null, attaching: null, drag: null }), ...change })), [key]);

  const callouts = useMemo(() => sheet?.callouts ?? [], [sheet]);
  const other = !hold.held || edit.selection !== null || edit.tool !== null || edit.text !== null;
  if (other && current.chosen !== null) patch({ chosen: null, drag: null });
  const chosen = !other && callouts.some((c) => c.id === current.chosen) ? current.chosen : null;
  const attaching = hold.held && edit.tool === null && edit.text === null ? current.attaching : null;

  const run = useCallback(
    (id: string, params: Record<string, unknown>) => (drawing ? runDrawing({ t, model, show }, id, { id: drawing.id, ...params }) : Promise.resolve(null)),
    [t, model, show, drawing],
  );

  const choose = useCallback(
    (id: string | null) => {
      if (id !== null) {
        edit.select(null);
        edit.editText(null);
        hold.take();
      }
      patch({ chosen: id, attaching: null, drag: null });
    },
    [edit, hold, patch],
  );

  const attach = useCallback(
    (text: string) => {
      edit.select(null);
      hold.take();
      patch({ attaching: text, chosen: null });
    },
    [edit, hold, patch],
  );

  const edges = useMemo(() => (attaching !== null && state.scene ? edgesOfScene(state.scene) : []), [attaching, state.scene]);

  /** The pieces of the line a note points at, on the paper of the sheet as it is calculated. */
  const piecesOf = useCallback(
    (callout: Pick<DrawingCallout, "view" | "spot">) => {
      const { input, scene } = state;
      const view = input?.sheet.views.find((v) => v.id === callout.view);
      if (!input || !scene || !view) return null;
      const frame = frameOf(input, scene, view.id);
      return frame?.lines ? calloutPieces(callout.spot, view, frame.lines, frame.papers.lines, input.answers.bodies) : null;
    },
    [state],
  );

  const place = useCallback(
    (edge: PaperEdge, at: FlatPoint | null) => {
      const { input } = state;
      if (!input || attaching === null) return;
      const spot = calloutSpotOf(edge.entry, edge.name, edge.cut ? "cut" : edge.outline ? "outline" : "sharp", input.answers.bodies);
      if (!spot) return;
      const pieces = piecesOf({ view: edge.view, spot });
      const share = at && pieces && pieces.length > 0 ? shareAt(pieces, at) : 0.5;
      void run("drawing.callout.add", { view: edge.view, spot, share, text: attaching, to: FIRST_WAY }).then((result) => {
        const made = result?.["callout"] as DrawingCallout | undefined;
        if (made) patch({ attaching: null, chosen: made.id });
      });
    },
    [state, attaching, piecesOf, run, patch],
  );

  // A note that is gone (undone) is not dragged any more.
  const drag = current.drag && callouts.some((c) => c.id === current.drag!.id) ? current.drag : null;
  const preview = useMemo((): SheetScene | null => {
    const { input } = state;
    if (!drag || !input) return null;
    try {
      return buildScene({ ...input, sheet: { ...input.sheet, callouts: (input.sheet.callouts ?? []).map((c) => (c.id === drag.id ? drag.callout : c)) } });
    } catch (error) {
      logSheetError(error);
      return null;
    }
  }, [drag, state]);

  const dragNote = useCallback(
    (id: string, part: CalloutPart, delta: FlatPoint, pointer: FlatPoint) => {
      const callout = callouts.find((c) => c.id === id);
      if (!callout) return;
      let next = callout;
      if (part === "words") next = { ...callout, to: { x: callout.to.x + delta.x, y: callout.to.y + delta.y } };
      else {
        // The end stays on its line: only where along it changes.
        const pieces = piecesOf(callout);
        if (!pieces || pieces.length === 0) return;
        next = { ...callout, share: shareAt(pieces, pointer) };
      }
      edit.select(null);
      hold.take();
      patch({ chosen: id, drag: { id, callout: next } });
    },
    [callouts, piecesOf, edit, hold, patch],
  );

  const endDrag = useCallback(() => {
    if (!drag) return;
    const { id, callout } = drag;
    void run("drawing.callout.edit", { callout: id, to: { x: callout.to.x, y: callout.to.y }, share: callout.share }).then(() => patch({ drag: null }));
  }, [drag, run, patch]);
  const abortDrag = useCallback(() => patch({ drag: null }), [patch]);

  const nudge = useCallback(
    (part: CalloutPart, pressed: string, far: boolean): boolean => {
      const way = arrowWay(pressed);
      const callout = callouts.find((c) => c.id === chosen);
      if (!way || !callout) return false;
      if (part === "words") {
        const by = far ? 10 : 1;
        void run("drawing.callout.edit", { callout: callout.id, to: { x: callout.to.x + way.x * by, y: callout.to.y + way.y * by } });
      } else {
        const share = Math.min(1, Math.max(0, callout.share + (way.x + way.y) * SHARE_STEP * (far ? 10 : 1)));
        void run("drawing.callout.edit", { callout: callout.id, share: Math.round(share * 10_000) / 10_000 });
      }
      return true;
    },
    [callouts, chosen, run],
  );

  const remove = useCallback((): boolean => {
    if (chosen === null) return false;
    void run("drawing.callout.delete", { callout: chosen });
    patch({ chosen: null });
    return true;
  }, [chosen, run, patch]);

  const cancel = useCallback(
    (keepSelection?: boolean): boolean => {
      if (drag) abortDrag();
      else if (attaching !== null) patch({ attaching: null });
      else if (chosen !== null && !keepSelection) patch({ chosen: null });
      else return false;
      return true;
    },
    [drag, attaching, chosen, abortDrag, patch],
  );

  const thicknessOf = useCallback(
    (view: string, face: FaceUnder, spot: { u: number; v: number }) => {
      void run("drawing.dimension.thickness", { view, at: face.at, face: face.face, spot: { u: spot.u, v: spot.v } }).then((result) => {
        const made = result?.["dimension"] as { id: string } | undefined;
        if (made) edit.select({ kind: "dimension", id: made.id });
      });
    },
    [run, edit],
  );

  const thickness = useCallback(
    (viewId: string, at: FlatPoint) => {
      const { input, scene } = state;
      const view = input?.sheet.views.find((v) => v.id === viewId);
      const paper = input && scene ? viewOnPaper(scene, input, viewId) : null;
      // In a shortened view a place of the paper does not name one place of the part.
      if (!input || !view || !paper || view.shorten) return;
      // The view lies on the paper without turning or shearing, so its two axes give the way back.
      const o = paper.at(0, 0), u = paper.at(1, 0), v = paper.at(0, 1);
      const spot = { u: (at.x - o.x) / (u.x - o.x), v: (at.y - o.y) / (v.y - o.y) };
      const face = faceUnder(view, input.answers.bodies, bodies, spot);
      if (face) thicknessOf(viewId, face, spot);
    },
    [state, bodies, thicknessOf],
  );

  return {
    chosen,
    choose,
    callouts,
    attaching,
    attach,
    edges,
    place,
    preview,
    dragging: drag !== null,
    drag: dragNote,
    endDrag,
    abortDrag,
    nudge,
    setText: useCallback((id: string, text: string) => void run("drawing.callout.edit", { callout: id, text }), [run]),
    remove,
    cancel,
    thickness,
    thicknessOf,
  };
}
