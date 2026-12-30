// Tolerance frames, datum letters and surface signs on the screen: choosing a line for a new one, filling it, moving it, hanging it on another line. A frame and a surface
// sign come onto the sheet only when the user has said what they say; nothing is filled in for them. Each release, key press or field is one command and one undo step.
import { useCallback, useMemo, useRef, useState } from "react";
import { calloutPieces, calloutSpotOf, pointAt, shareAt } from "../../../../drawing/callouts.ts";
import type { FlatPoint } from "../../../../drawing/curves.ts";
import { frameOf } from "../../../../drawing/frames.ts";
import { buildScene } from "../../../../drawing/scene.ts";
import { normalAt } from "../../../../drawing/symbols/sheet.ts";
import type { ToleranceSign } from "../../../../drawing/symbols/glyphs.ts";
import { takesDimensions } from "../../../../drawing/view-basis.ts";
import type { SceneBox, SheetScene } from "../../../../drawing/types.ts";
import type { DrawingCalloutSpot, DrawingSurfaceSymbol, DrawingSymbol } from "../../../../engine/generated/protocol.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import type { StatusMessage } from "../../use-status-line.ts";
import { arrowWay, edgesOfScene, type PaperEdge } from "../edit/sheet-geometry.ts";
import type { DrawingEdit } from "../edit/use-drawing-edit.ts";
import type { SheetHold } from "../edit/use-sheet-holder.ts";
import { logSheetError } from "../SheetErrorBoundary.tsx";
import { runDrawing } from "../sheets/run-drawing.ts";
import type { DrawingController } from "../use-drawing-workspace.ts";

export type SymbolKind = DrawingSymbol["kind"];
export type SymbolPart = "body" | "end";

/** What the fields of the card change. */
export interface SymbolFields {
  sign?: ToleranceSign;
  value?: number;
  round?: boolean;
  datums?: string[];
  letter?: string;
  axis?: boolean;
  process?: DrawingSurfaceSymbol["process"];
  parameter?: "Ra" | "Rz";
  text?: string;
  older?: boolean;
}

/** A frame or surface sign that has its line and is not yet on the sheet. */
export interface SymbolDraft extends SymbolFields {
  readonly kind: "frame" | "surface";
  readonly view: string;
  readonly spot: DrawingCalloutSpot;
  readonly share: number;
  readonly to: FlatPoint;
  /** The point on the line and the room beside it where the sign will come, in mm of paper. */
  readonly touch: FlatPoint;
}

export const draftBox = (draft: SymbolDraft): SceneBox => ({ x: draft.touch.x + draft.to.x - (draft.to.x >= 0 ? 0 : 20), y: draft.touch.y + draft.to.y - 3.5, width: 20, height: 7 });

/** How much of its line the end of a symbol moves by one key press. */
const SHARE_STEP = 0.01;

export interface SymbolsEdit {
  readonly symbols: readonly DrawingSymbol[];
  readonly chosen: string | null;
  readonly choose: (id: string | null) => void;
  /** What waits for its line: a new symbol of this kind, or the chosen one that is hung on another. */
  readonly attaching: SymbolKind | "reattach" | null;
  readonly start: (kind: SymbolKind) => void;
  readonly reattach: (id: string) => void;
  /** The lines that can be picked. */
  readonly edges: readonly PaperEdge[];
  readonly place: (edge: PaperEdge, at: FlatPoint | null) => void;
  readonly draft: SymbolDraft | null;
  /** Fills the draft or changes the chosen symbol. */
  readonly set: (fields: SymbolFields) => void;
  readonly confirm: () => void;
  readonly preview: SheetScene | null;
  readonly dragging: boolean;
  readonly drag: (id: string, part: SymbolPart, delta: FlatPoint, pointer: FlatPoint) => void;
  readonly endDrag: () => void;
  readonly abortDrag: () => void;
  readonly nudge: (part: SymbolPart, key: string, far: boolean) => boolean;
  readonly remove: () => boolean;
  readonly cancel: (keepSelection?: boolean) => boolean;
}

export interface SymbolsOptions {
  t: Translate;
  model: HalfCubeModelImpl;
  drawing: DrawingController;
  edit: DrawingEdit;
  hold: SheetHold;
  show: (message: StatusMessage) => void;
}

interface Work {
  key: string;
  chosen: string | null;
  attaching: SymbolKind | "reattach" | null;
  draft: SymbolDraft | null;
  drag: { id: string; symbol: DrawingSymbol } | null;
}

const fresh = (key: string): Work => ({ key, chosen: null, attaching: null, draft: null, drag: null });

/** A draft that says all its kind needs. */
const complete = (draft: SymbolDraft): boolean =>
  draft.kind === "frame" ? draft.sign !== undefined && draft.value !== undefined : draft.text !== undefined || (draft.parameter !== undefined && draft.value !== undefined);

export function useSymbols({ t, model, drawing: controller, edit, hold, show }: SymbolsOptions): SymbolsEdit {
  const { drawing, sheet, state } = controller;
  const key = `${drawing?.id ?? ""}:${sheet?.id ?? ""}`;
  const [work, setWork] = useState<Work>(() => fresh(key));
  const current = work.key === key ? work : fresh(key);
  const patch = useCallback((change: Partial<Work>) => setWork((now) => ({ ...(now.key === key ? now : fresh(key)), ...change })), [key]);

  const symbols = useMemo(() => sheet?.symbols ?? [], [sheet]);
  const other = !hold.held || edit.selection !== null || edit.tool !== null || edit.text !== null;
  if (other && (current.chosen !== null || current.attaching !== null || current.draft !== null)) patch({ chosen: null, attaching: null, draft: null, drag: null });
  const chosen = !other && symbols.some((s) => s.id === current.chosen) ? current.chosen : null;
  const attaching = !other && !sheet?.list ? current.attaching : null;
  const draft = !other ? current.draft : null;

  const run = useCallback(
    (command: string, params: Record<string, unknown>) => (drawing ? runDrawing({ t, model, show }, command, { id: drawing.id, ...params }) : Promise.resolve(null)),
    [t, model, show, drawing],
  );

  /** Lets go of what the other tools of the sheet hold. */
  const takeOver = useCallback(() => {
    if (edit.tool !== null) edit.endTools();
    edit.editText(null);
    edit.select(null);
    controller.closeMenu();
    hold.take();
  }, [edit, controller, hold]);

  const choose = useCallback(
    (id: string | null) => {
      if (id !== null) takeOver();
      patch({ chosen: id, attaching: null, draft: null, drag: null });
    },
    [takeOver, patch],
  );
  const start = useCallback(
    (kind: SymbolKind) => {
      takeOver();
      patch({ chosen: null, attaching: kind, draft: null, drag: null });
    },
    [takeOver, patch],
  );
  const reattach = useCallback(
    (id: string) => {
      takeOver();
      patch({ chosen: id, attaching: "reattach", draft: null, drag: null });
    },
    [takeOver, patch],
  );

  const edges = useMemo(() => {
    if (attaching === null || !state.scene || !sheet) return [];
    const usable = new Set(sheet.views.filter((v) => takesDimensions(v, sheet.views)).map((v) => v.id));
    // A sign stays in its view when it is hung on another line.
    const own = attaching === "reattach" ? symbols.find((s) => s.id === current.chosen)?.view : undefined;
    return edgesOfScene(state.scene).filter((e) => usable.has(e.view) && (own === undefined || e.view === own));
  }, [attaching, state.scene, sheet, symbols, current.chosen]);

  /** The view a line belongs to and its pieces on the paper of the sheet as it is calculated. */
  const piecesOf = useCallback(
    (at: Pick<DrawingSymbol, "view" | "spot">) => {
      const { input, scene } = state;
      const view = input?.sheet.views.find((v) => v.id === at.view);
      if (!input || !scene || !view) return null;
      const frame = frameOf(input, scene, view.id);
      if (!frame?.lines) return null;
      const pieces = calloutPieces(at.spot, view, frame.lines, frame.papers.lines, input.answers.bodies);
      return pieces.length ? { pieces, paper: frame.papers.lines } : null;
    },
    [state],
  );

  const place = useCallback(
    (edge: PaperEdge, at: FlatPoint | null) => {
      const { input } = state;
      if (!input || attaching === null) return;
      const spot = calloutSpotOf(edge.entry, edge.name, edge.cut ? "cut" : edge.outline ? "outline" : "sharp", input.answers.bodies);
      const found = spot ? piecesOf({ view: edge.view, spot }) : null;
      if (!spot || !found) return;
      const share = Math.round((at ? shareAt(found.pieces, at) : 0.5) * 10_000) / 10_000;
      if (attaching === "reattach") {
        const own = current.chosen;
        void run("drawing.symbol.set", { symbol: own, spot, share }).then((result) => result && patch({ attaching: null }));
        return;
      }
      // Away from the middle of the view, so that the sign stands outside it.
      const touch = pointAt(found.pieces, share);
      const out = { x: touch.x >= found.paper.x + found.paper.width / 2 ? 1 : -1, y: touch.y >= found.paper.y + found.paper.height / 2 ? 1 : -1 };
      if (attaching === "datum") {
        const n = normalAt(found.pieces, touch, out);
        const to = { x: Math.round(n.x * 8 * 100) / 100, y: Math.round(n.y * 8 * 100) / 100 };
        void run("drawing.symbol.add", { view: edge.view, spot, share, to, kind: "datum" }).then((result) => {
          const made = result?.["symbol"] as DrawingSymbol | undefined;
          if (made) patch({ attaching: null, chosen: made.id });
        });
        return;
      }
      const to = { x: 9 * out.x, y: 9 * out.y };
      patch({ attaching: null, chosen: null, draft: { kind: attaching, view: edge.view, spot, share, to, touch, ...(attaching === "surface" ? { process: "any" as const, parameter: "Ra" as const } : {}) } });
    },
    [state, attaching, piecesOf, run, patch, current.chosen],
  );

  /** A draft is being put on the sheet; it must not come there twice. */
  const adding = useRef(false);
  const set = useCallback(
    (fields: SymbolFields) => {
      if (draft) {
        const next: SymbolDraft = { ...draft, ...fields };
        // A text takes the place of the parameter and its value, and the other way round.
        if (fields.text !== undefined) {
          delete next.parameter;
          delete next.value;
        } else if (fields.parameter !== undefined) delete next.text;
        patch({ draft: next });
        if (!complete(next) || adding.current) return;
        adding.current = true;
        const { touch: _touch, datums, ...said } = next;
        void run("drawing.symbol.add", { ...said, ...(datums?.length ? { datums } : {}) }).then((result) => {
          adding.current = false;
          const made = result?.["symbol"] as DrawingSymbol | undefined;
          if (made) patch({ draft: null, chosen: made.id });
        });
      } else if (chosen !== null) void run("drawing.symbol.set", { symbol: chosen, ...fields });
    },
    [draft, chosen, run, patch],
  );

  const confirm = useCallback(() => {
    if (chosen !== null) void run("drawing.symbol.confirm", { symbol: chosen });
  }, [chosen, run]);

  // A symbol that is gone (undone) is not dragged any more.
  const drag = current.drag && symbols.some((s) => s.id === current.drag!.id) ? current.drag : null;
  const preview = useMemo((): SheetScene | null => {
    const { input } = state;
    if (!drag || !input) return null;
    try {
      return buildScene({ ...input, sheet: { ...input.sheet, symbols: (input.sheet.symbols ?? []).map((s) => (s.id === drag.id ? drag.symbol : s)) } });
    } catch (error) {
      logSheetError(error);
      return null;
    }
  }, [drag, state]);

  const dragSymbol = useCallback(
    (id: string, part: SymbolPart, delta: FlatPoint, pointer: FlatPoint) => {
      const symbol = symbols.find((s) => s.id === id);
      if (!symbol) return;
      let next: DrawingSymbol = symbol;
      if (part === "body") next = { ...symbol, to: { x: symbol.to.x + delta.x, y: symbol.to.y + delta.y } };
      else {
        // The end stays on its line: only where along it changes.
        const found = piecesOf(symbol);
        if (!found) return;
        next = { ...symbol, share: shareAt(found.pieces, pointer) };
      }
      edit.select(null);
      hold.take();
      patch({ chosen: id, attaching: null, draft: null, drag: { id, symbol: next } });
    },
    [symbols, piecesOf, edit, hold, patch],
  );
  const endDrag = useCallback(() => {
    if (!drag) return;
    const { id, symbol } = drag;
    void run("drawing.symbol.set", { symbol: id, to: { x: symbol.to.x, y: symbol.to.y }, share: symbol.share }).then(() => patch({ drag: null }));
  }, [drag, run, patch]);
  const abortDrag = useCallback(() => patch({ drag: null }), [patch]);

  const nudge = useCallback(
    (part: SymbolPart, pressed: string, far: boolean): boolean => {
      const way = arrowWay(pressed);
      const symbol = symbols.find((s) => s.id === chosen);
      if (!way || !symbol) return false;
      if (part === "body") {
        const by = far ? 10 : 1;
        void run("drawing.symbol.set", { symbol: symbol.id, to: { x: symbol.to.x + way.x * by, y: symbol.to.y + way.y * by } });
      } else {
        const share = Math.min(1, Math.max(0, symbol.share + (way.x + way.y) * SHARE_STEP * (far ? 10 : 1)));
        void run("drawing.symbol.set", { symbol: symbol.id, share: Math.round(share * 10_000) / 10_000 });
      }
      return true;
    },
    [symbols, chosen, run],
  );

  const remove = useCallback((): boolean => {
    if (chosen === null) return false;
    void run("drawing.symbol.delete", { symbol: chosen });
    patch({ chosen: null, attaching: null });
    return true;
  }, [chosen, run, patch]);

  const cancel = useCallback(
    (keepSelection?: boolean): boolean => {
      if (drag) abortDrag();
      else if (attaching !== null) patch({ attaching: null });
      else if (draft) patch({ draft: null });
      else if (chosen !== null && !keepSelection) patch({ chosen: null });
      else return false;
      return true;
    },
    [drag, attaching, draft, chosen, abortDrag, patch],
  );

  return {
    symbols,
    chosen,
    choose,
    attaching,
    start,
    reattach,
    edges,
    place,
    draft,
    set,
    confirm,
    preview,
    dragging: drag !== null,
    drag: dragSymbol,
    endDrag,
    abortDrag,
    nudge,
    remove,
    cancel,
  };
}
