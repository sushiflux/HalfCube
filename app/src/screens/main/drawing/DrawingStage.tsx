// The drawing table of the drawing workspace: the white sheet on the calm ground of the theme, moved and zoomed with the wheel, the touchpad, the
// program's own navigation keys and the keyboard; above it what changed and how far the calculation is; at the bottom pan, zoom and "show all".
// Where nothing can be shown, a card says why and what to do. Everything floats over the table, so nothing jumps when a message appears.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ROOT_COMPONENT } from "../../../document/components.ts";
import { targetOfSheet } from "../../../document/drawings.ts";
import type { HalfCubeDocument } from "../../../document/types.ts";
import type { PdfInput } from "../../../drawing/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import type { BodyView } from "../../../model/editors.ts";
import { CLICK_SLOP_PX, mousePressOf, swallowNextMenu } from "../../../keys/mouse-input.ts";
import { Button } from "../../../ui/Button.tsx";
import { Checkbox } from "../../../ui/Checkbox.tsx";
import { CopyButton } from "../../../ui/CopyButton.tsx";
import { cx } from "../../../ui/cx.ts";
import { ErrorNotice } from "../../../ui/ErrorNotice.tsx";
import { Glyph, type GlyphName } from "../../../ui/Glyph.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import { isApplied, keysBelongToTarget } from "../../../ui/typing-target.ts";
import { classifyWheel, wheelDeltaInPixels, wheelZoomFactor, type NavigationPreset, type WheelZoomDirection } from "../../../viewport/navigation.ts";
import { dimensionCounts, drawingFailure, sheetNotices, viewTitle } from "./drawing-words.ts";
import { DraftChoiceBar } from "./edit/DraftChoiceBar.tsx";
import { SheetEditBar } from "./edit/SheetEditBar.tsx";
import { SheetErrorBoundary } from "./SheetErrorBoundary.tsx";
import { SheetEditLayer } from "./edit/SheetEditLayer.tsx";
import { SheetTextEditor } from "./edit/SheetTextEditor.tsx";
import { requestDrawingLogo } from "./output/logo-request.ts";
import { SectionToolLayer } from "./section/SectionToolLayer.tsx";
import { ByHandHint } from "./by-hand/ByHandHint.tsx";
import { ByHandLayer } from "./by-hand/ByHandLayer.tsx";
import type { ByHand } from "./by-hand/use-by-hand.ts";
import { SheetFields } from "./sheet-setup/SheetFields.tsx";
import { useToleranceScene } from "./tolerance/use-tolerance-scene.ts";
import { ViewToolLayer } from "./views/ViewToolLayer.tsx";
import { LeftOutRows } from "./parts/ListExtras.tsx";
import { PartsBar } from "./parts/PartsBar.tsx";
import { PartsLayer } from "./parts/PartsLayer.tsx";
import type { PartsEdit } from "./parts/use-parts.ts";
import { CalloutBar } from "./small/CalloutBar.tsx";
import { FaceLayer } from "./small/FaceLayer.tsx";
import { SmallLayer } from "./small/SmallLayer.tsx";
import type { SmallEdit } from "./small/use-small.ts";
import { SymbolCard } from "./symbols/SymbolCard.tsx";
import { SymbolsLayer } from "./symbols/SymbolsLayer.tsx";
import type { SymbolsEdit } from "./symbols/use-symbols.ts";
import { hiddenReason } from "./edit/lost-words.ts";
import type { DrawingEdit } from "./edit/use-drawing-edit.ts";
import { viewOnPaper } from "./edit/sheet-geometry.ts";
import { SheetSketchMode, type SheetSketchDesk } from "./sketch/SheetSketchMode.tsx";
import { onPaper, type OnPaper } from "../../../viewport/sketch/sheet-projector.ts";
import { loadSheetPens, type SheetPens } from "./sheet-pens.ts";
import { fitPlacement, panPlacement, zoomPlacement, type SheetPlacement, type Size } from "./sheet-view.ts";
import { SheetSvg, SHEET_COLOURS } from "./SheetSvg.tsx";
import type { DrawingController } from "./use-drawing-workspace.ts";

export interface DrawingStageProps {
  t: Translate;
  drawing: DrawingController;
  edit: DrawingEdit;
  parts: PartsEdit;
  small: SmallEdit;
  /** What is drawn by hand on the sheet. */
  byHand: ByHand;
  symbols: SymbolsEdit;
  /** The open sketch on a sheet; null while none is open. */
  sketch: SheetSketchDesk | null;
  /** The bodies of the model as it is shown, to name their edges and to find their faces. */
  bodies: readonly BodyView[];
  doc: HalfCubeDocument;
  /** The bytes of a picture of the document (the logo of the title block). */
  picture: (checksum: string) => Uint8Array | undefined;
  /** The filled picture of a view by its key; always the same function. */
  shade: PdfInput["shade"];
  inputDevice: NavigationPreset;
  wheelZoom: WheelZoomDirection;
  /** Back to modelling, from a sheet that cannot be shown. */
  onBack: () => void;
}

type NavMode = "pan" | "zoom" | null;

const KEY_PAN = 40;
const KEY_PAN_FAR = 160;
const KEY_ZOOM = 1.25;

const card = "pointer-events-auto w-[360px] max-w-[calc(100%-32px)] rounded-card border border-line-strong bg-surface p-4 text-fg shadow-dialog";
const chip = "pointer-events-auto rounded-ctl border border-muted bg-surface text-[12px] text-fg";
/** The room between the pages of a parts list on the table, in mm of paper. */
const PAGE_GAP = 12;

/** The font of the sheet, loaded once; `failed` until a later try succeeds. */
function useSheetPens(wanted: boolean): { pens: SheetPens | null; failed: string | null; retry: () => void } {
  const [pens, setPens] = useState<SheetPens | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!wanted || pens) return;
    let gone = false;
    loadSheetPens().then(
      (next) => {
        if (!gone) setPens(next);
      },
      (error: unknown) => {
        console.warn("The font of the sheet could not be loaded.", error);
        if (!gone) setFailed(error instanceof Error ? error.message : "The font of the sheet could not be loaded.");
      },
    );
    return () => {
      gone = true;
    };
  }, [wanted, pens, attempt]);
  return {
    pens,
    failed,
    retry: () => {
      setFailed(null);
      setAttempt((n) => n + 1);
    },
  };
}

/** The pictures of the sheet as addresses the page can show. */
class PictureAddresses {
  private readonly made = new Map<string, string>();

  of(checksum: string, bytes: () => Uint8Array | undefined): string | undefined {
    const known = this.made.get(checksum);
    if (known) return known;
    const read = bytes();
    if (!read) return undefined;
    const url = URL.createObjectURL(new Blob([read.slice()]));
    this.made.set(checksum, url);
    return url;
  }

  release(): void {
    for (const url of this.made.values()) URL.revokeObjectURL(url);
    this.made.clear();
  }
}

/** Keeps the addresses of the pictures while the sheet is shown and lets go of them when it is left. */
function usePictures(picture: DrawingStageProps["picture"]): (checksum: string) => string | undefined {
  const [addresses] = useState(() => new PictureAddresses());
  useEffect(() => () => addresses.release(), [addresses]);
  return useCallback((checksum: string) => addresses.of(checksum, () => picture(checksum)), [addresses, picture]);
}

function Spinner() {
  return <span aria-hidden="true" className="size-4 flex-none animate-[hc-spin_0.9s_linear_infinite] rounded-full border-2 border-line-strong border-t-primary" />;
}

/** "Blatt 3" above a page, where several lie side by side. */
function PageNumber({ text }: { text: string }) {
  return <span className="pointer-events-none absolute bottom-full left-0 mb-1 text-[12px] whitespace-nowrap text-muted">{text}</span>;
}

/** The sheet with everything around it. An error while drawing it stays here: the rest of the program and the unsaved work are not touched by it. */
export function DrawingStage(props: DrawingStageProps) {
  const { t, drawing: controller, edit, onBack } = props;
  return (
    <SheetErrorBoundary
      drawing={controller.shownId}
      scene={controller.state.scene}
      fallback={(error, again) => {
        const failed = drawingFailure(t, { code: "internal", cause: `${error.name}: ${error.message}` })!;
        return (
          <div data-testid="drawing-stage" data-phase="failed" className="absolute inset-0 flex items-center justify-center bg-viewport px-4">
            <ErrorNotice
              headline={failed.headline}
              code={failed.code}
              details={failed.details}
              tone={failed.tone}
              data-testid="drawing-failure"
              className="w-[420px] max-w-full shadow-dialog"
              defaultOpen
              actions={
                <>
                  <Button
                    size="sm"
                    data-testid="drawing-crash-retry"
                    onClick={() => {
                      // What was chosen or half typed may be what cannot be drawn.
                      edit.editText(null);
                      edit.select(null);
                      controller.retry();
                      again();
                    }}
                  >
                    {t("main.drawingWorkspace.problem.retry")}
                  </Button>
                  <Button size="sm" data-testid="drawing-crash-back" onClick={onBack}>
                    {t("main.drawingEdit.back")}
                  </Button>
                </>
              }
            />
          </div>
        );
      }}
    >
      <Sheet {...props} />
    </SheetErrorBoundary>
  );
}

function Sheet({ t, drawing: controller, edit, parts, small, byHand, symbols, sketch, bodies: modelBodies, doc, picture, shade, inputDevice, wheelZoom }: DrawingStageProps) {
  const { state, drawing, sheet, shownId, creating, failure } = controller;
  const shown = drawing !== undefined && state.drawing === drawing.id;
  // While a sheet is made, the one of another part that is still open does not stand in for it.
  const scene = shown && !creating ? state.scene : null;
  const { pens, failed: fontFailed, retry: retryFont } = useSheetPens(true);
  const sheetPicture = usePictures(picture);

  // ---------------------------------------------------------------------------------------------- where the paper lies
  const root = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => setSize((now) => (now.width === element.clientWidth && now.height === element.clientHeight ? now : { width: element.clientWidth, height: element.clientHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // A parts list takes several pages when it is long: they lie side by side.
  const pages = scene && state.pages && state.pages.length > 1 ? state.pages : null;
  const offsets = useMemo(() => (pages ?? []).map((_, i) => pages!.slice(0, i).reduce((x, page) => x + page.width + PAGE_GAP, 0)), [pages]);
  const paperWidth = pages ? offsets.at(-1)! + pages.at(-1)!.width : (scene?.width ?? 0);
  const paperHeight = scene?.height ?? 0;
  const key = `${shownId ?? ""}:${paperWidth}x${paperHeight}`;
  const [zoomed, setZoomed] = useState<{ key: string; place: SheetPlacement } | null>(null);
  const paper = useMemo(() => ({ width: paperWidth, height: paperHeight }), [paperWidth, paperHeight]);
  const usable = paperWidth > 0 && size.width > 0;
  const fit = usable ? fitPlacement(size, paper) : null;
  const place = zoomed?.key === key ? zoomed.place : fit;

  const move = useCallback(
    (change: (now: SheetPlacement, table: Size, paper: Size) => SheetPlacement | null) => {
      if (!usable) return;
      setZoomed((now) => {
        const next = change(now?.key === key ? now.place : fitPlacement(size, paper), size, paper);
        return next ? { key, place: next } : null;
      });
    },
    [usable, key, size, paper],
  );
  const zoomBy = useCallback((factor: number, at?: { x: number; y: number }) => move((now, room, sheetSize) => zoomPlacement(now, factor, at ?? { x: room.width / 2, y: room.height / 2 }, room, sheetSize)), [move]);
  const panBy = useCallback((dx: number, dy: number) => move((now, room, sheetSize) => panPlacement(now, dx, dy, room, sheetSize)), [move]);
  const fitAll = () => setZoomed(null);
  const moveTo = useCallback((to: SheetPlacement | null) => setZoomed(to ? { key, place: to } : null), [key]);

  // ---------------------------------------------------------------------------------------------- the open sketch
  const open = sketch?.at && drawing?.id === sketch.at.drawing && sheet?.id === sketch.at.sheet ? sketch.at : null;
  const sketching = open !== null;
  // Where its origin lies: the lower left corner of the paper, or where its view has it. While the view is being drawn anew it stays where it was.
  const [origin, setOrigin] = useState<{ readonly of: string; readonly at: OnPaper } | null>(null);
  const originNow = ((): OnPaper | null => {
    if (!open || !scene) return null;
    if (open.view === undefined) return onPaper(paper);
    const lies = state.input ? viewOnPaper(scene, state.input, open.view) : null;
    return lies ? { ...lies.at(0, 0), factor: lies.factor } : null;
  })();
  if (open && originNow && (origin?.of !== open.id || origin.at.x !== originNow.x || origin.at.y !== originNow.y || origin.at.factor !== originNow.factor)) setOrigin({ of: open.id, at: originNow });
  const sketchAt = open && origin?.of === open.id ? origin.at : null;

  // Wheel and touchpad like in the 3D view; a sheet has nothing to turn, so what would orbit there moves it.
  useEffect(() => {
    const element = table.current;
    if (!element) return;
    const onWheel = (e: WheelEvent) => {
      // The palette of a sketch scrolls by itself.
      if (e.target instanceof Element && e.target.closest('[data-testid="sketch-column"]')) return;
      e.preventDefault();
      const action = classifyWheel(inputDevice, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });
      const height = element.clientHeight;
      const dx = wheelDeltaInPixels(e.deltaX, e.deltaMode, height);
      const dy = wheelDeltaInPixels(e.deltaY, e.deltaMode, height);
      if (action !== "zoom") return panBy(-dx, -dy);
      const rect = element.getBoundingClientRect();
      const distance = wheelZoomFactor(Math.abs(dy) >= Math.abs(dx) ? dy : dx, e.ctrlKey, wheelZoom);
      zoomBy(1 / distance, { x: e.clientX - rect.left, y: e.clientY - rect.top });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [inputDevice, wheelZoom, panBy, zoomBy]);

  // The navigation keys of the mouse (keys/mouse-binding.ts) move the sheet; with "Verschieben" or "Zoom" on, the left button does too.
  const [mode, setMode] = useState<NavMode>(null);
  const drag = useRef<{ pointer: number; button: number; action: "pan" | "zoom"; x: number; y: number; from: { x: number; y: number }; moving: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.focus({ preventScroll: true });
    const press = mousePressOf(event.nativeEvent);
    const action = press && press.action !== "ring" ? "pan" : event.button === 0 ? mode : null;
    bare.current = event.button === 0 && !action ? { pointer: event.pointerId, x: event.clientX, y: event.clientY } : null;
    if (!action) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const deferred = press?.deferred === true && mode === null;
    drag.current = { pointer: event.pointerId, button: event.button, action, x: event.clientX, y: event.clientY, from: { x: event.clientX - rect.left, y: event.clientY - rect.top }, moving: !deferred };
    if (!deferred) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    }
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    if (!d.moving) {
      if (Math.hypot(event.clientX - d.x, event.clientY - d.y) <= CLICK_SLOP_PX) return;
      d.moving = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    }
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    d.x = event.clientX;
    d.y = event.clientY;
    if (d.action === "zoom") zoomBy(Math.exp(-dy * 0.006), d.from);
    else panBy(dx, dy);
  };
  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    const at = bare.current;
    bare.current = null;
    if (at && at.pointer === event.pointerId && event.type === "pointerup" && Math.hypot(event.clientX - at.x, event.clientY - at.y) <= CLICK_SLOP_PX && !edit.tool && !sketching) letGo();
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (d.moving && d.button === 2) swallowNextMenu();
  };

  /** Lets go of everything that is chosen on the sheet. */
  const letGo = () => {
    edit.select(null);
    parts.select(null);
    if (small.chosen !== null) small.choose(null);
    if (byHand.choice) byHand.choose(null);
    if (symbols.chosen !== null || symbols.draft) symbols.choose(null);
  };

  // Escape and Delete belong to the sheet while the focus is on it or nowhere. Escape is taken before the 3D view's own listener.
  const latest = useRef({ edit, parts, small, symbols, mode, sketching });
  useEffect(() => {
    latest.current = { edit, parts, small, symbols, mode, sketching };
  });
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      // The keys belong to an open sketch.
      if (latest.current.sketching || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const escape = event.key === "Escape";
      if (!escape && event.key !== "Delete" && event.key !== "Backspace") return;
      // With a dialog on top and the focus on nothing in it, Delete or Esc would reach the sheet behind the dialog.
      if (document.getElementById("root")?.hasAttribute("inert")) return;
      const target = event.target as Element;
      // A field of a bar keeps the focus after Enter: once it shows what is applied, Esc lets go of the chosen thing like anywhere on the sheet.
      const spare = escape && isApplied(target);
      if ((keysBelongToTarget(target) && !spare) || (target !== document.body && !root.current?.contains(target))) return;
      // A panel open in the bar closes first, and "Verschieben" or "Zoom" ends first.
      if (escape && (latest.current.mode !== null || target.closest('[data-testid="sheet-bar"]')?.querySelector('[aria-expanded="true"]'))) return;
      const { parts, small, symbols, edit } = latest.current;
      if (!(escape ? parts.cancel() || small.cancel() || symbols.cancel() || edit.cancel() : parts.remove() || small.remove() || symbols.remove() || edit.remove())) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  /** A press on the bare table: released without moving it lets go of the chosen thing. */
  const bare = useRef<{ pointer: number; x: number; y: number } | null>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // With an open sketch the arrows move its pointer, and what is typed into the palette is not for the sheet.
    if (sketching && (event.target !== event.currentTarget || event.key.startsWith("Arrow"))) return;
    const step = event.shiftKey ? KEY_PAN_FAR : KEY_PAN;
    const run: (() => void) | null =
      event.key === "ArrowLeft" ? () => panBy(step, 0)
      : event.key === "ArrowRight" ? () => panBy(-step, 0)
      : event.key === "ArrowUp" ? () => panBy(0, step)
      : event.key === "ArrowDown" ? () => panBy(0, -step)
      : event.key === "+" || event.key === "=" ? () => zoomBy(KEY_ZOOM)
      : event.key === "-" ? () => zoomBy(1 / KEY_ZOOM)
      : event.key === "0" || event.key === "Home" ? fitAll
      : event.key === "Escape" && mode !== null ? () => setMode(null)
      : null;
    if (!run) return;
    event.preventDefault();
    event.stopPropagation();
    run();
  };

  // ---------------------------------------------------------------------------------------------- what the sheet says about itself
  const viewName = useCallback(
    (id: string) => {
      const view = sheet?.views.find((v) => v.id === id);
      return view ? viewTitle(t, view, scene) : id;
    },
    [sheet, scene, t],
  );
  const notices = useMemo(() => (scene ? sheetNotices(t, scene, viewName) : []), [t, scene, viewName]);
  /** The parts of the list whose sheet can be made right at the notice: a handful; for more there is the plus beside the tabs. */
  const sheetless = useMemo(() => {
    const found = scene?.warnings.flatMap((w) => (w.kind === "partsWithoutSheet" ? w.parts : [])) ?? [];
    return found.length <= 4 ? found : [];
  }, [scene]);
  const errors = notices.filter((n) => n.tone === "error");
  const counts = useMemo(() => (scene ? dimensionCounts(scene) : { changed: 0, lost: 0, hidden: 0 }), [scene]);
  // Errors open the list by themselves; remarks wait behind their button.
  const [listChoice, setListChoice] = useState<{ key: string; open: boolean } | null>(null);
  const listKey = `${shownId ?? ""}:${errors.map((n) => n.id).join(",")}`;
  const listOpen = notices.length > 0 && (listChoice?.key === listKey ? listChoice.open : errors.length > 0);

  // The sheet as it is drawn: with the preview of a drag or of a dimension that is being placed.
  const tolerance = useToleranceScene(state.input);
  const drawn = scene ? (parts.preview ?? small.preview ?? symbols.preview ?? tolerance.scene ?? edit.scene ?? scene) : null;
  const accent = useMemo(() => {
    const keys = new Set<string>();
    const chosen = edit.selection;
    if (edit.placing) keys.add("dimension:draft");
    if (chosen?.kind === "dimension") keys.add(`dimension:${chosen.id}`);
    else if (chosen?.kind === "grain") keys.add(`grain:${chosen.view}`);
    else if (chosen?.kind === "sight") keys.add(`sight:${chosen.view}:${chosen.entry}:${chosen.name}`);
    else if (chosen?.kind === "cutLine" || chosen?.kind === "detailCircle") keys.add(`${chosen.kind}:${chosen.id}`);
    else if (chosen?.kind === "view") keys.add(`facing:${chosen.id}`);
    else if (chosen?.kind === "hatch") keys.add(`hatch:${chosen.view}:${chosen.entry}`);
    if (byHand.choice?.kind === "sketch") keys.add(`sheetSketch:${byHand.choice.id}`);
    if (symbols.chosen !== null) keys.add(`symbol:${symbols.chosen}`);
    if (edit.section.tool === "step" && edit.section.scene) for (const id of edit.section.pale) keys.add(`cutLine:${id}`);
    return keys;
  }, [edit.selection, edit.placing, edit.section, symbols.chosen, byHand.choice]);
  // What the preview of a section shows pale lies over what the calculation left behind.
  const { pale } = edit.section, { pale: paleViews } = edit.views;
  const stale = useMemo(() => (pale.size + paleViews.size === 0 ? state.stale : new Set([...state.stale, ...pale, ...paleViews])), [state.stale, pale, paleViews]);

  const viewOfDimension = useMemo(() => new Map((sheet?.dimensions ?? []).map((d) => [d.id, d.view])), [sheet]);
  const dimensionNote = useCallback(
    (id: string) => {
      const value = scene?.dimensions.get(id);
      if (!value) return undefined;
      if (value.state === "lost") {
        // A dimension whose place the view does not show has lost no edge.
        const own = sheet?.dimensions.find((d) => d.id === id);
        const hidden = own && state.input && scene ? hiddenReason(state.input, scene, own) === "notShown" : false;
        return t(hidden ? "main.drawingEdit.bar.notShownNote" : "main.drawingWorkspace.note.lost", { value: value.text });
      }
      if (value.state !== "changed") return undefined;
      return t("main.drawingWorkspace.note.changed", { value: value.text, was: value.was ?? "–" });
    },
    [t, scene, sheet, state.input],
  );

  const format = sheet ? t(sheet.landscape ? "main.drawingWorkspace.paper.landscape" : "main.drawingWorkspace.paper.portrait", { paper: sheet.paper }) : "";
  const label = sketching ? t("main.drawingSheetSketch.table") : scene ? t("main.drawingWorkspace.sheet.label", { format, scale: `${scene.scale.paper}:${scene.scale.model}` }) : t("main.drawingWorkspace.sheet.table");

  const problem = shown && state.problem ? drawingFailure(t, state.problem) : null;
  // Something long with a count of its own: the set of sheets of an assembly, a parts list, the sheets for a PDF.
  const making = shown || creating ? state.making : undefined;
  const busy = creating || making !== undefined || (shown && (state.phase === "waiting" || state.phase === "calculating"));
  const phaseText =
    creating && making && making.total > 1 ? t("main.drawingWorkspace.parts.making")
    : creating ? t("main.drawingWorkspace.progress.creating")
    : !making && state.phase === "waiting" ? t("main.drawingWorkspace.progress.waiting")
    : t("main.drawingWorkspace.progress.calculating");
  const progress = making ?? (shown && !creating ? state.progress : null);

  // ---------------------------------------------------------------------------------------------- the card in the middle
  const bodies = doc.components.some((c) => c.bodies.length > 0);
  const make = (
    <Button variant="create" size="sm" loading={creating} data-testid="drawing-make" onClick={() => controller.create(controller.part)}>
      {t("main.drawingWorkspace.empty.make")}
    </Button>
  );
  const target = drawing && (sheet ? targetOfSheet(drawing, sheet) : drawing.target);
  let middle: ReactNode = null;
  if (failure) {
    middle = (
      <ErrorNotice
        headline={failure.headline}
        code={failure.code}
        details={failure.details}
        tone={failure.tone}
        data-testid="drawing-failure"
        className="pointer-events-auto w-[420px] max-w-[calc(100%-32px)] shadow-dialog"
        defaultOpen
        actions={
          <Button size="sm" loading={creating} onClick={() => controller.create(controller.part)}>
            {t("main.drawingWorkspace.problem.retry")}
          </Button>
        }
      />
    );
  } else if (!drawing) {
    if (!creating) {
      const gone = shownId !== null;
      const nothing = !gone && !bodies;
      middle = (
        <div className={card} data-testid="drawing-empty" data-reason={gone ? "gone" : nothing ? "noBodies" : "none"}>
          <b className="text-[14px]">{t(gone ? "main.drawingWorkspace.empty.goneTitle" : nothing ? "main.drawingWorkspace.empty.noBodiesTitle" : "main.drawingWorkspace.empty.noneTitle")}</b>
          <p className="mt-1.5 mb-0 text-[13px] text-muted">{t(gone ? "main.drawingWorkspace.empty.goneText" : nothing ? "main.drawingWorkspace.empty.noBodiesText" : "main.drawingWorkspace.empty.noneText")}</p>
          {nothing || !bodies ? null : <div className="mt-3 flex justify-end">{make}</div>}
        </div>
      );
    }
  } else if (shown && target?.kind === "component" && target.component !== ROOT_COMPONENT && !doc.components.some((c) => c.id === target.component)) {
    middle = (
      <div className={card} data-testid="drawing-empty" data-reason="part">
        <b className="text-[14px]">{t("main.drawingWorkspace.empty.partTitle")}</b>
        <p className="mt-1.5 mb-0 text-[13px] text-muted">{t("main.drawingWorkspace.empty.partText")}</p>
      </div>
    );
  } else if (shown && state.problem?.code === "nothing_shown") {
    const gone = target?.kind === "body" && !doc.components.some((c) => c.bodies.some((b) => b.id === target.body));
    middle = (
      <div className={card} data-testid="drawing-empty" data-reason={gone ? "part" : "noBodies"}>
        <b className="text-[14px]">{t(gone ? "main.drawingWorkspace.empty.partTitle" : "main.drawingWorkspace.empty.noBodiesTitle")}</b>
        <p className="mt-1.5 mb-0 text-[13px] text-muted">{t(gone ? "main.drawingWorkspace.empty.partText" : "main.drawingWorkspace.empty.noBodiesText")}</p>
      </div>
    );
  }
  // A problem of the calculation: with a sheet behind it, it stands at the upper edge and the sheet stays; without one, in the middle.
  const problemNotice = problem ? (
    <ErrorNotice
      headline={problem.headline}
      code={problem.code}
      details={problem.details}
      tone={problem.tone}
      data-testid="drawing-problem"
      className="pointer-events-auto w-[420px] max-w-full shadow-dialog"
      defaultOpen
      actions={
        <Button size="sm" onClick={controller.retry}>
          {t("main.drawingWorkspace.problem.retry")}
        </Button>
      }
    />
  ) : null;
  const fontNotice = fontFailed && !pens ? (
    <ErrorNotice
      headline={t("main.drawingWorkspace.problem.font.headline")}
      code={`HC-DRAWING-${"font".toUpperCase()}`}
      details={[{ kind: "text", text: t("main.drawingWorkspace.problem.font.text") }, { kind: "code", text: fontFailed }]}
      className="pointer-events-auto w-[420px] max-w-full shadow-dialog"
      actions={
        <Button size="sm" onClick={retryFont}>
          {t("main.drawingWorkspace.problem.retry")}
        </Button>
      }
    />
  ) : null;

  const navButton = (value: "pan" | "zoom", glyph: GlyphName) => (
    <Tip label={t(`main.nav.${value}`)} side="top">
      <button
        type="button"
        aria-label={t(`main.nav.${value}`)}
        aria-pressed={mode === value}
        data-testid={`sheet-nav-${value}`}
        onClick={() => setMode(mode === value ? null : value)}
        className={cx("relative inline-grid size-9 cursor-pointer place-items-center overflow-hidden rounded-ctl text-[18px]", mode === value ? "bg-primary-soft text-primary" : "text-muted hover:bg-surface-2 hover:text-fg")}
      >
        <Glyph name={glyph} />
        {mode === value ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-0.5 bg-primary" /> : null}
      </button>
    </Tip>
  );

  const partChanged = counts.changed > 0 || counts.lost > 0, badge = partChanged || counts.hidden > 0;
  // The rows of the parts list that are not as they were accepted; said and accepted on the list itself.
  const rowCounts = useMemo(() => {
    const found = { changed: 0, fresh: 0, lost: 0 };
    if (!sheet?.list) return found;
    for (const row of parts.rows) {
      if (row.off) continue;
      if (row.state === "changed") found.changed++;
      else if (row.state === "new") found.fresh++;
      else if (row.state === "lost") found.lost++;
    }
    return found;
  }, [sheet, parts.rows]);
  const rowBadge = rowCounts.changed + rowCounts.fresh + rowCounts.lost > 0;
  const notNumbered = scene?.warnings.some((w) => w.kind === "notNumbered") === true;
  /** The page a chosen row stands on. */
  const chosenRow = parts.selection?.kind === "row" ? parts.selection.key : null;
  const rowPage = chosenRow !== null && pages ? Math.max(0, pages.findIndex((page) => page.rows?.has(chosenRow))) : 0;
  const firstPage = state.input?.pages?.first ?? (drawing && sheet ? drawing.sheets.indexOf(sheet) + 1 : 1);

  return (
    <div ref={root} data-testid="drawing-stage" data-hint="drawingSheet" data-phase={shown ? state.phase : "none"} className="absolute inset-0 overflow-hidden bg-viewport">
      <div
        ref={table}
        role="group"
        aria-label={label}
        tabIndex={0}
        data-testid="drawing-table"
        data-sketching={sketching ? "" : undefined}
        data-fitted={zoomed?.key === key ? "false" : "true"}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        // A right click drops what is not confirmed yet, like Escape.
        onContextMenu={(e) => {
          e.preventDefault();
          if (sketching) return;
          if (!parts.cancel(true) && !small.cancel(true) && !symbols.cancel(true) && !byHand.cancel(true)) edit.cancel(true);
        }}
        className={cx(
          "absolute inset-0 touch-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
          dragging && mode !== "zoom" ? "cursor-grabbing" : mode === "pan" ? "cursor-grab" : mode === "zoom" ? "cursor-zoom-in" : edit.tool && !sketching ? "cursor-crosshair" : "cursor-default",
        )}
      >
        {drawn && pens && place ? (
          <div
            data-testid="drawing-paper"
            className="absolute shadow-[0_1px_3px_rgb(0_0_0/0.18),0_6px_24px_rgb(0_0_0/0.12)]"
            // The paper is white in every theme, like the print.
            style={{ left: place.x, top: place.y, width: drawn.width * place.k, height: drawn.height * place.k, background: "#ffffff" }}
          >
            {pages ? <PageNumber text={t("main.drawingWorkspace.sheets.page", { number: firstPage })} /> : null}
            <SheetSvg
              scene={drawn}
              pens={pens}
              width={drawn.width * place.k}
              height={drawn.height * place.k}
              accent={accent}
              stale={stale}
              viewOfDimension={viewOfDimension}
              dimensionNote={dimensionNote}
              picture={sheetPicture}
              shade={shade}
              openSketch={open?.id}
              label={label}
            />
            {edit.ready && !sketching && sheet && state.input ? (
              <>
                {edit.tool === "dim" && edit.picked.size === 0 && !edit.placing && mode === null ? (
                  <FaceLayer t={t} small={small} scene={drawn} sheet={sheet} input={state.input} bodies={modelBodies} k={place.k} viewName={viewName} />
                ) : null}
                <SheetEditLayer
                  t={t}
                  edit={edit}
                  scene={tolerance.scene ?? edit.scene ?? scene!}
                  k={place.k}
                  off={mode !== null}
                  input={state.input}
                  pick={{ shown: state.input.answers.bodies, bodies: modelBodies }}
                  viewName={viewName}
                  dimensions={sheet.dimensions}
                  onLogo={() => {
                    if (drawing) requestDrawingLogo(drawing.id);
                  }}
                />
                <PartsLayer t={t} parts={parts} scene={drawn} k={place.k} off={mode !== null || edit.tool !== null || small.attaching !== null} />
                <SmallLayer t={t} small={small} scene={drawn} k={place.k} off={mode !== null || edit.tool !== null} viewName={viewName} />
                {edit.section.tool ? <SectionToolLayer key={edit.section.tool} t={t} section={edit.section} scene={drawn} pens={pens} k={place.k} off={mode !== null} /> : null}
                <ViewToolLayer key={`view ${edit.views.tool ?? ""}`} t={t} views={edit.views} scene={drawn} k={place.k} off={mode !== null} />
                {drawing && byHand.sheetRun ? <SheetFields drawing={drawing} sheet={sheet} scene={drawn} k={place.k} off={mode !== null || edit.tool !== null || byHand.tool !== null} run={byHand.sheetRun} /> : null}
                <ByHandLayer byHand={byHand} scene={drawn} sheet={sheet} input={state.input} bodies={modelBodies} pens={pens} k={place.k} off={mode !== null || edit.tool !== null || small.attaching !== null} viewName={viewName} />
                <SymbolsLayer t={t} symbols={symbols} scene={drawn} k={place.k} off={mode !== null || edit.tool !== null || small.attaching !== null || byHand.tool !== null} viewName={viewName} format={state.input.format} />
              </>
            ) : null}
          </div>
        ) : null}
        {pages && pens && place
          ? pages.slice(1).map((page, i) => (
              <div
                key={i}
                data-testid="drawing-page"
                className="absolute shadow-[0_1px_3px_rgb(0_0_0/0.18),0_6px_24px_rgb(0_0_0/0.12)]"
                style={{ left: place.x + offsets[i + 1]! * place.k, top: place.y, width: page.width * place.k, height: page.height * place.k, background: "#ffffff" }}
              >
                <PageNumber text={t("main.drawingWorkspace.sheets.page", { number: firstPage + i + 1 })} />
                <SheetSvg
                  scene={page}
                  pens={pens}
                  width={page.width * place.k}
                  height={page.height * place.k}
                  stale={state.stale}
                  viewOfDimension={viewOfDimension}
                  dimensionNote={dimensionNote}
                  picture={sheetPicture}
                  shade={shade}
                  label={t("main.drawingWorkspace.sheets.page", { number: firstPage + i + 1 })}
                />
                <PartsLayer t={t} parts={parts} scene={page} k={place.k} off={mode !== null} />
              </div>
            ))
          : null}
        {open && sketch && sketchAt && place && pens ? <SheetSketchMode key={open.id} t={t} desk={sketch} place={place} size={size} paper={paper} at={sketchAt} moveTo={moveTo} panBy={panBy} navigating={mode !== null} /> : null}
      </div>

      {/* The messages at the upper edge lie over the table. */}
      <div className="pointer-events-none absolute inset-x-3 top-2 flex items-start justify-between gap-3" style={sketching ? { top: 88, right: 260 } : undefined}>
        <div className="flex min-w-0 flex-col items-start gap-2">
          {!sketching && (badge || rowBadge || notNumbered || notices.length > 0) ? (
            <div className={cx(chip, "flex min-h-[30px] flex-wrap items-center gap-x-3 gap-y-1 py-1 pr-2 pl-3", (badge || rowBadge || errors.length > 0) && "border-l-[3px] border-l-warning")} data-testid="drawing-badge" role="status">
              {partChanged ? (
                <>
                  <b>{t("main.drawingWorkspace.badge.changed")}</b>
                  {counts.changed > 0 ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden="true" className="size-2 border" style={{ background: SHEET_COLOURS.changedFill, borderColor: SHEET_COLOURS.changed }} />
                      {counts.changed === 1 ? t("main.drawingWorkspace.badge.newOne") : t("main.drawingWorkspace.badge.newMany", { count: counts.changed })}
                    </span>
                  ) : null}
                  {counts.lost > 0 ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden="true" className="size-2 border border-dashed" style={{ background: SHEET_COLOURS.lostFill, borderColor: SHEET_COLOURS.lost }} />
                      {t("main.drawingWorkspace.badge.lost", { count: counts.lost })}
                    </span>
                  ) : null}
                  {counts.changed > 0 ? (
                    <button type="button" data-testid="drawing-confirm" onClick={controller.confirmValues} className="cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline">
                      {t("main.drawingWorkspace.badge.confirm")}
                    </button>
                  ) : null}
                </>
              ) : null}
              {counts.hidden > 0 ? (
                <span data-testid="drawing-badge-hidden" className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="size-2 flex-none border border-dashed" style={{ background: SHEET_COLOURS.lostFill, borderColor: SHEET_COLOURS.lost }} />
                  {counts.hidden === 1 ? t("main.drawingWorkspace.badge.hiddenOne") : t("main.drawingWorkspace.badge.hiddenMany", { count: counts.hidden })}
                </span>
              ) : null}
              {rowBadge ? (
                <>
                  {rowCounts.changed > 0 ? <b>{rowCounts.changed === 1 ? t("main.drawingWorkspace.parts.changedOne") : t("main.drawingWorkspace.parts.changedMany", { count: rowCounts.changed })}</b> : null}
                  {rowCounts.fresh > 0 ? <b>{rowCounts.fresh === 1 ? t("main.drawingWorkspace.parts.newOne") : t("main.drawingWorkspace.parts.newMany", { count: rowCounts.fresh })}</b> : null}
                  {rowCounts.lost > 0 ? <b>{t("main.drawingWorkspace.parts.lost", { count: rowCounts.lost })}</b> : null}
                  <button type="button" data-testid="drawing-confirm-rows" onClick={() => parts.acceptRows()} className="cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline">
                    {t("main.drawingWorkspace.parts.accept")}
                  </button>
                </>
              ) : null}
              {notNumbered && sheet && !sheet.list ? (
                <button type="button" data-testid="drawing-add-numbers" onClick={parts.addNumbers} className="cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline">
                  {t("main.drawingWorkspace.parts.addNumbers")}
                </button>
              ) : null}
              {notices.length > 0 ? (
                <button
                  type="button"
                  aria-expanded={listOpen}
                  data-testid="drawing-notices-toggle"
                  onClick={() => setListChoice({ key: listKey, open: !listOpen })}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 font-semibold hover:bg-surface-2"
                >
                  {notices.length === 1 ? t("main.drawingWorkspace.badge.noticeOne") : t("main.drawingWorkspace.badge.noticeMany", { count: notices.length })}
                  <Glyph name={listOpen ? "chevronUp" : "chevronDown"} />
                </button>
              ) : null}
            </div>
          ) : null}
          {listOpen && !sketching ? (
            <div className={cx(chip, "w-[420px] max-w-full p-3")} data-testid="drawing-notices" role="region" aria-label={t("main.drawingWorkspace.badge.noticesTitle")}>
              <ul className="m-0 flex max-h-[min(40vh,260px)] list-none flex-col gap-2 overflow-y-auto p-0">
                {notices.map((notice) => (
                  <li key={notice.id} data-tone={notice.tone} className="flex items-start gap-2 leading-[1.4] select-text">
                    <span aria-hidden="true" className={cx("mt-px flex-none text-[14px]", notice.tone === "error" ? "text-destructive" : "text-warning")}>
                      <Glyph name="warning" />
                    </span>
                    {notice.id === "partsWithoutSheet" && sheetless.length > 0 ? (
                      <span className="min-w-0">
                        {notice.text}
                        <span className="mt-0.5 flex flex-wrap gap-x-3">
                          {sheetless.map(({ part, number }) => (
                            <button key={part} type="button" data-testid="drawing-add-part-sheet" onClick={() => parts.addSheet(part)} className="cursor-pointer rounded-sm font-semibold text-primary select-none hover:underline">
                              {sheetless.length === 1 ? t("main.drawingWorkspace.parts.addSheet") : t("main.drawingWorkspace.parts.addSheetFor", { number })}
                            </button>
                          ))}
                        </span>
                      </span>
                    ) : notice.id === "notShaded:tooLong" || notice.id === "notShaded:failed" ? (
                      // What was given up can be asked for again; too many faces stay too many.
                      <span className="min-w-0">
                        {notice.text}{" "}
                        <button type="button" data-testid="drawing-shade-retry" onClick={controller.retry} className="cursor-pointer rounded-sm font-semibold text-primary select-none hover:underline">
                          {t("main.drawingWorkspace.problem.retry")}
                        </button>
                      </span>
                    ) : (
                      notice.text
                    )}
                  </li>
                ))}
              </ul>
              {errors.length > 0 ? (
                <div className="mt-2 flex justify-end">
                  <CopyButton size="sm" getText={() => ["HC-DRAWING-SHEET", ...notices.map((n) => n.text)].join("\n")} />
                </div>
              ) : null}
            </div>
          ) : null}
          {sheet?.list && scene ? <LeftOutRows t={t} parts={parts} className={cx(chip, "flex min-h-[30px] max-w-[560px] flex-wrap items-center gap-x-3 gap-y-1 py-1 pr-2 pl-3")} /> : null}
          {controller.remarks.length > 0 ? (
            <div className={cx(chip, "flex w-[420px] max-w-full items-start gap-2 border-l-[3px] border-l-warning py-1.5 pr-2 pl-3")} data-testid="drawing-remarks" role="status">
              <div className="flex min-w-0 flex-1 flex-col gap-1 leading-[1.4] select-text">
                {controller.remarks.map((text) => (
                  <span key={text}>{text}</span>
                ))}
              </div>
              <button type="button" data-testid="drawing-remarks-close" onClick={controller.closeRemarks} className="flex-none cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline">
                {t("main.drawingOutput.saved.done")}
              </button>
            </div>
          ) : null}
          {scene ? problemNotice : null}
          {fontNotice}
          {small.attaching !== null ? (
            <div className={cx(chip, "flex min-h-[30px] items-center gap-3 border-l-[3px] border-l-primary py-1 pr-3 pl-3")} data-testid="drawing-hint" role="status">
              <b className="font-semibold">{t("main.drawingWorkspace.small.calloutHint")}</b>
              <span className="text-muted">{t("main.drawingEdit.hint.escape")}</span>
            </div>
          ) : null}
          <ByHandHint byHand={byHand} className={chip} />
          {symbols.attaching !== null ? (
            <div className={cx(chip, "flex min-h-[30px] items-center gap-3 border-l-[3px] border-l-primary py-1 pr-3 pl-3")} data-testid="drawing-hint" role="status">
              <b className="font-semibold">{t(`main.drawingSymbols.pick.${symbols.attaching}`)}</b>
              <span className="text-muted">{t("main.drawingEdit.hint.escape")}</span>
            </div>
          ) : null}
          {edit.hint ? (
            <div className={cx(chip, "flex min-h-[30px] items-center gap-3 border-l-[3px] border-l-primary py-1 pr-3 pl-3")} data-testid="drawing-hint" role="status">
              <b className="font-semibold">{edit.hint}</b>
              {edit.section.bendChoice !== null ? (
                <Checkbox tone="text" data-testid="drawing-bend" checked={edit.section.bendChoice} onChange={edit.section.chooseBend} label={t("main.drawingEdit.section.bend")} className="pointer-events-auto" />
              ) : null}
              {edit.draftChoice ? <DraftChoiceBar t={t} choice={edit.draftChoice} onChoose={edit.chooseDraft} /> : null}
              {edit.views.waiting ? <Spinner /> : null}
              {edit.finish ? (
                <button type="button" data-testid="drawing-finish-line" onClick={edit.finish} className="pointer-events-auto cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline">
                  {t(edit.views.canFinish ? "main.drawingEdit.views.done" : "main.drawingEdit.section.done")}
                </button>
              ) : null}
              <span className="text-muted">{t("main.drawingEdit.hint.escape")}</span>
            </div>
          ) : null}
        </div>
        {busy ? (
          <div className={cx(chip, "flex w-[300px] flex-none flex-col gap-1.5 px-3 py-2")} data-testid="drawing-progress" role="status">
            <div className="flex items-center gap-2">
              <Spinner />
              <span className="min-w-0 flex-1">{phaseText}</span>
              {creating && !making ? null : (
                <button type="button" data-testid="drawing-cancel" onClick={controller.cancel} className="cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline">
                  {t("main.drawingWorkspace.progress.cancel")}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div
                role="progressbar"
                aria-label={t("main.drawingWorkspace.progress.label")}
                aria-valuemin={0}
                aria-valuemax={progress?.total}
                aria-valuenow={progress?.done}
                className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2"
              >
                <div className="h-full rounded-full bg-primary" style={{ width: progress && progress.total > 0 ? `${(progress.done / progress.total) * 100}%` : "0%" }} />
              </div>
              <span className="min-w-[46px] text-right text-muted tabular-nums">{progress && progress.total > 0 ? t("main.drawingWorkspace.progress.part", { done: progress.done, total: progress.total }) : ""}</span>
            </div>
          </div>
        ) : null}
      </div>

      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 px-4">
        {middle}
        {!scene && !middle ? problemNotice : null}
      </div>

      {edit.ready && !sketching && sheet && state.input && place && pens ? (
        <>
          <SheetEditBar onPreview={tolerance.preview} t={t} edit={edit} sheet={sheet} input={state.input} place={place} size={size} />
          {edit.text ? (
            <SheetTextEditor key={JSON.stringify(edit.text)} t={t} edit={edit} editing={edit.text} sheet={sheet} input={state.input} place={place} size={size} onAttach={small.attach} run={byHand.sheetRun ?? undefined} />
          ) : null}
          <PartsBar t={t} parts={parts} scene={pages ? pages[rowPage]! : (drawn ?? scene!)} format={state.input.format} place={pages ? { ...place, x: place.x + offsets[rowPage]! * place.k } : place} size={size} />
          <CalloutBar t={t} small={small} scene={drawn ?? scene!} place={place} size={size} />
          {drawing ? <SymbolCard t={t} symbols={symbols} scene={drawn ?? scene!} drawing={drawing} place={place} size={size} format={state.input.format} /> : null}
        </>
      ) : null}

      <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
        <div className="pointer-events-auto flex items-center gap-0.5 rounded-ctl border border-line bg-surface p-[3px]" data-testid="sheet-navbar">
          {navButton("pan", "pan")}
          {navButton("zoom", "zoom")}
          <Tip label={t("main.nav.fit")} side="top">
            <button type="button" aria-label={t("main.nav.fit")} data-testid="sheet-nav-fit" onClick={fitAll} className="relative inline-grid size-9 cursor-pointer place-items-center overflow-hidden rounded-ctl text-[18px] text-muted hover:bg-surface-2 hover:text-fg">
              <Glyph name="fit" />
            </button>
          </Tip>
        </div>
      </div>
    </div>
  );
}
