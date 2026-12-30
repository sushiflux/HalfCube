// The button "Ausgeben" at the right end of the tool row of the drawing workspace, with its window. It calculates the sheets the window asks for and also hosts
// the logo window of a drawing (logo-request.ts).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Drawing, HalfCubeDocument } from "../../../../document/types.ts";
import { DrawingUnavailable } from "../../../../drawing/service.ts";
import type { ShadePicture } from "../../../../drawing/types.ts";
import { useT } from "../../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { releaseFocusOnPress } from "../../../../ui/pointer-focus.ts";
import { Tip } from "../../../../ui/Tip.tsx";
import { drawingFailure } from "../drawing-words.ts";
import { sheetTitle } from "../sheets/sheet-title.ts";
import type { DrawingController } from "../use-drawing-workspace.ts";
import { LogoDialog } from "./LogoDialog.tsx";
import { clearLogoRequest, logoRequest, subscribeLogoRequest } from "./logo-request.ts";
import { OutputDialog, type AllSheets } from "./OutputDialog.tsx";
import type { OutputSheet } from "./output-model.ts";
import { missingReason, pdfBlocked, sheetBlocked, type PdfNote } from "./pdf-export.ts";

export interface OutputButtonProps {
  model: HalfCubeModelImpl;
  drawing: DrawingController;
  doc: HalfCubeDocument;
  /** The bytes of a picture of the document (the logo of the title block). */
  picture: (checksum: string) => Uint8Array | undefined;
  /** The view chosen on the sheet: the outline starts with it. */
  selectedView?: string | null;
}

/** The document and the model the pages show. */
interface Source {
  readonly doc: HalfCubeDocument;
  readonly revision: number;
}

const sourceOf = (model: HalfCubeModelImpl): Source => ({ doc: model.document.getSnapshot(), revision: model.getModelView().revision });
const sameSource = (a: Source, b: Source): boolean => a.doc === b.doc && a.revision === b.revision;

export function OutputButton({ model, drawing: controller, doc, picture, selectedView = null }: OutputButtonProps) {
  const t = useT();
  const { state, drawing, sheet, creating } = controller;
  const several = (drawing?.sheets.length ?? 0) > 1;
  // With several sheets each is calculated for the file itself, so the state of the shown one does not matter.
  const off = several && !creating && !state.making && state.drawing === drawing!.id ? undefined : pdfBlocked(t, { drawingId: drawing?.id ?? null, creating, state });
  const [open, setOpen] = useState<{ drawing: string; sheet: string; from?: Source | undefined; all?: AllSheets | undefined; saved?: true } | null>(null);
  const wanted = useSyncExternalStore(subscribeLogoRequest, logoRequest);
  /** Which calculation of all sheets is the current one; an older one says nothing any more. */
  const turn = useRef(0);

  // The window is about one drawing and the sheet that was shown when it was opened.
  const ready = open !== null && drawing?.id === open.drawing && sheet?.id === open.sheet;
  if (open !== null && !ready) setOpen(null);

  const close = () => {
    turn.current++;
    if (open?.all && open.all.sheets === null && !open.all.broken) controller.cancel();
    setOpen(null);
  };

  const collect = useCallback(async () => {
    const service = model.drawings;
    const id = drawing?.id;
    if (!service || !id) return;
    const mine = ++turn.current;
    setOpen((now) => now && { ...now, from: undefined, all: { sheets: null, missing: [] } });
    let from = sourceOf(model);
    const done = (all: AllSheets) => {
      if (mine === turn.current) setOpen((now) => now && { ...now, from, all });
    };
    /** Every sheet of the drawing with what its pages were made of, one after the other; a sheet that cannot be calculated is named. */
    const collectAll = (own: Drawing) =>
      service.making(async (signal, progress) => {
        const sheets: OutputSheet[] = [];
        const missing: PdfNote[] = [];
        // One picture for a view that looks the same on several sheets.
        const shades = new Map<string, ShadePicture>();
        for (const [i, of] of own.sheets.entries()) {
          progress(i, own.sheets.length);
          try {
            const { input, pages } = await service.sheetAhead(own, of, signal, shades);
            sheets.push({ sheet: of, number: i + 1, input, scenes: pages, shades });
          } catch (error) {
            if (signal.aborted || !(error instanceof DrawingUnavailable) || error.problem.code === "cancelled" || !sameSource(from, sourceOf(model))) throw error;
            const name = sheetTitle(t, model.document.getSnapshot(), own, of);
            missing.push({ id: `missing:${of.id}`, tone: "important", text: t("main.drawingOutput.all.missing", { number: i + 1, name, reason: missingReason(t, error.problem) }) });
          }
        }
        progress(own.sheets.length, own.sheets.length);
        return { sheets, missing };
      });
    try {
      let made: { sheets: OutputSheet[]; missing: PdfNote[] } | null = null;
      while (made === null) {
        from = sourceOf(model);
        const own = from.doc.drawings?.find((d) => d.id === id);
        if (!own) return done({ sheets: [], missing: [], broken: t("main.drawingOutput.all.failed") });
        try {
          made = await collectAll(own);
        } catch (error) {
          // Changed meanwhile: from the beginning. Anything else is a reason to stop.
          if (mine !== turn.current || sameSource(from, sourceOf(model)) || (error instanceof DrawingUnavailable && error.problem.code === "cancelled")) throw error;
        }
        if (mine !== turn.current) return;
        if (!sameSource(from, sourceOf(model))) made = null;
      }
      done({ sheets: made.sheets, missing: made.missing, ...(made.sheets.length === 0 ? { broken: t("main.drawingOutput.all.nothing") } : {}) });
    } catch (error) {
      if (mine !== turn.current) return;
      const problem = error instanceof DrawingUnavailable ? error.problem : null;
      if (problem?.code === "cancelled") return setOpen(null);
      console.warn(error);
      done({ sheets: null, missing: [], broken: (problem && drawingFailure(t, problem)?.headline) || t("main.drawingOutput.all.failed") });
    }
  }, [model, drawing?.id, t]);

  const needAll = useCallback(() => void collect(), [collect]);

  // The document can change behind the window: a command that was still on its way, an undo. Sheets of the state before are never saved, they are calculated again.
  const from = open?.from, following = open !== null && open.saved !== true;
  useEffect(() => {
    if (!following || !from) return;
    let on = true;
    const look = () => {
      if (!on || sameSource(from, sourceOf(model))) return;
      on = false;
      void collect();
    };
    const offs = [model.document.subscribe(look), model.subscribeModel(look)];
    // What changed before this was listening.
    queueMicrotask(look);
    return () => {
      on = false;
      for (const stop of offs) stop();
    };
  }, [following, from, model, collect]);

  // The shown sheet as the screen has it.
  const problem = open && state.drawing === open.drawing ? sheetBlocked(t, state) : undefined;
  const fine = open !== null && problem === undefined && state.drawing === open.drawing && state.sheet === open.sheet;
  const { input, scene, pages } = state;
  const current = useMemo<OutputSheet | null>(() => {
    if (!fine || !sheet || !input || !scene || !drawing) return null;
    const scenes = [scene, ...(pages?.slice(1) ?? [])];
    return { sheet, number: drawing.sheets.findIndex((s) => s.id === sheet.id) + 1, input, scenes, shades: model.drawings?.shadesOf(scenes) };
  }, [fine, sheet, input, scene, pages, drawing, model]);

  // The title as the first sheet shows it: an own one, else the one that follows the part.
  const title = !drawing ? "" : several ? (drawing.sheets[0]!.title.title ?? drawing.name) : (sheet?.title.title ?? state.input?.defaults.title ?? drawing.name);
  const onSaved = useCallback(() => setOpen((now) => now && (now.saved ? now : { ...now, saved: true })), []);

  return (
    <>
      <Tip label={off ?? t("main.drawingOutput.window.tip")} align="end" fixed>
        <button
          type="button"
          aria-disabled={off !== undefined || undefined}
          data-testid="output-button"
          onMouseDown={releaseFocusOnPress}
          onClick={() => {
            if (off !== undefined || !drawing || !sheet) return;
            setOpen({ drawing: drawing.id, sheet: sheet.id });
          }}
          className={cx(
            "flex h-10 cursor-pointer items-center gap-2 rounded-ctl bg-primary pr-4 pl-3 text-[14px] font-semibold whitespace-nowrap text-on-primary",
            off === undefined ? "hover:brightness-95 dark:hover:brightness-110" : "cursor-not-allowed!",
          )}
        >
          <span className={cx("flex items-center gap-2", off !== undefined && "opacity-[0.62]")}>
            <span aria-hidden="true" className="flex text-[20px]">
              <Glyph name="fileExport" />
            </span>
            {t("main.drawingOutput.window.button")}
          </span>
        </button>
      </Tip>
      {ready && open && drawing ? (
        <OutputDialog
          key={drawing.id}
          drawingName={drawing.name}
          title={title}
          sheetCount={drawing.sheets.length}
          sheetId={open.sheet}
          current={current}
          currentProblem={state.phase === "failed" ? problem : undefined}
          all={open.all}
          needAll={needAll}
          calculating={state.making}
          selectedView={selectedView}
          picture={picture}
          onSaved={onSaved}
          onClose={close}
        />
      ) : null}
      {wanted !== null && doc.drawings?.some((d) => d.id === wanted) ? <LogoDialog key={wanted} model={model} doc={doc} drawingId={wanted} sheetId={drawing?.id === wanted ? sheet?.id : undefined} picture={picture} onClose={clearLogoRequest} /> : null}
    </>
  );
}
