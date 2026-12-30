// The window "Ausgeben": on the left what comes out, on the right the preview, the choices of that format and what has to be said; below it saving or printing.
// One file has its own save dialog, several go into one folder; long work shows how far it is and can be stopped.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { dxfOfView } from "../../../../drawing/dxf/view.ts";
import { PdfError, type SheetPdf } from "../../../../drawing/pdf/write.ts";
import { PngFailed } from "../../../../drawing/png/job.ts";
import type { PngDpi } from "../../../../drawing/png/raster.ts";
import { SvgTooLarge } from "../../../../drawing/svg/write.ts";
import { percentOf, planReduction, reduceSheet } from "../../../../drawing/reduce.ts";
import { TILE_PAPERS, type TilePaper } from "../../../../drawing/tiles.ts";
import { MAX_PRINT_BYTES, MAX_PRINT_PAGES, type ExportError } from "../../../../files/export-types.ts";
import { sanitizeFileName } from "../../../../export/export-file.ts";
import { useI18n } from "../../../../i18n/runtime.ts";
import { lockedReason } from "../../../../platform-limits.ts";
import { getDesktopBridge } from "../../../../platform.ts";
import { Button } from "../../../../ui/Button.tsx";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { useConfirm } from "../../../../ui/Confirm.tsx";
import { cx } from "../../../../ui/cx.ts";
import { Dialog } from "../../../../ui/Dialog.tsx";
import { ErrorNotice } from "../../../../ui/ErrorNotice.tsx";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { ScrollArea } from "../../../../ui/ScrollArea.tsx";
import { Segmented } from "../../../../ui/Segmented.tsx";
import { viewTitle } from "../drawing-words.ts";
import { pdfFileName, pdfNotes, type PdfNote } from "./pdf-export.ts";
import {
  canTile,
  fitsOn,
  hasShading,
  outlineStrokes,
  outputFileName,
  OUTPUT_FORMATS,
  pagesOf,
  pictureCount,
  pngPicks,
  PRINT_WAYS,
  SEPARATE_FILES,
  shadeOf,
  tileCountAtMost,
  usableDpi,
  usableLayout,
  type OutputFormat,
  type OutputPage,
  type OutputSheet,
  type PrintLayout,
  type PrintWay,
} from "./output-model.ts";
import { saveSeveral, type FileFailure } from "./save-several.ts";
import { breathe, makeDxf, makePdf, makePng, makeSvg, printPages, Stopped, stopIf, type Picture } from "./output-write.ts";
import { OutlinePreview, SheetPreview } from "./OutputPreview.tsx";

/** The sheets of a drawing calculated for the output; `missing` are those that could not be. */
export interface AllSheets {
  readonly sheets: readonly OutputSheet[] | null;
  readonly missing: readonly PdfNote[];
  readonly broken?: string | undefined;
}

export interface OutputDialogProps {
  drawingName: string;
  /** The title the first sheet shows: a PDF file is named after it in its properties. */
  title: string;
  /** How many sheets the drawing has, and which one was shown when the window was opened. */
  sheetCount: number;
  sheetId: string;
  /** The shown sheet as the screen has it; null while it is calculated or could not be. */
  current: OutputSheet | null;
  /** Why the shown sheet is not there. */
  currentProblem?: string | undefined;
  /** All sheets, once asked for. */
  all?: AllSheets | undefined;
  /** Asks for all sheets to be calculated. */
  needAll: () => void;
  calculating?: { readonly done: number; readonly total: number } | undefined;
  /** The view chosen on the sheet: the outline starts with it. */
  selectedView: string | null;
  picture: Picture;
  /** A file is written: what happens to the drawing from now on is not about it any more. */
  onSaved: () => void;
  onClose: () => void;
}

type Failure = { headline: string; code: string; detail: string; asPdf?: boolean };

type Stage =
  | { kind: "check" }
  /** `done` of `total` is what the bar shows; `page` is given when that counts parts of pages, such as the strips of a picture. The words count pages only. */
  | { kind: "working"; done: number; total: number; page?: { done: number; total: number } }
  /** A dialog of the system is open. */
  | { kind: "asking"; what?: "print" | "folder" }
  | { kind: "saved"; name: string; path: string; saved: number; count: number; remarks: string[]; pdf: boolean; openFailed: string | null }
  | { kind: "printed"; remarks: string[] }
  | { kind: "stopped" }
  /** Several files, and not all of them are saved. */
  | { kind: "partly"; saved: number; count: number; folder: string; failed: readonly FileFailure[]; stopped: boolean; remarks: string[] }
  | { kind: "failed"; failure: Failure };

const SAVE_CODES: Record<ExportError["code"], "full" | "forbidden" | "path" | "busy" | "other"> = {
  "HC-EXPORT-001": "full",
  "HC-EXPORT-002": "forbidden",
  "HC-EXPORT-003": "path",
  "HC-EXPORT-004": "busy",
  "HC-EXPORT-005": "other",
  "HC-EXPORT-006": "other",
  "HC-EXPORT-007": "other",
};

class DxfRefused extends Error {
  readonly reason: "tooLarge" | "notReady" | "broken";
  constructor(reason: string) {
    super(reason);
    this.name = "DxfRefused";
    this.reason = reason === "tooLarge" || reason === "notReady" ? reason : "broken";
  }
}

const sameScenes = (a: readonly OutputPage[], b: readonly OutputPage[]): boolean => a.length === b.length && a.every((page, i) => page.scene === b[i]!.scene);
const pageButton = "inline-grid size-8 cursor-pointer place-items-center rounded-ctl border border-line-strong text-[15px] hover:bg-surface-2 disabled:cursor-default disabled:opacity-45 disabled:hover:bg-transparent";
const NO_PAGES: readonly OutputPage[] = [];

/** The list of what can come out. A choice that is not possible says why in place of its description. */
function Formats({ value, blocked, disabled, onChange }: { value: OutputFormat; blocked: Partial<Record<OutputFormat, string>>; disabled: boolean; onChange: (format: OutputFormat) => void }) {
  const { t } = useI18n();
  const buttons = useRef<Partial<Record<OutputFormat, HTMLButtonElement | null>>>({});
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0 || disabled) return;
    event.preventDefault();
    const open = OUTPUT_FORMATS.filter((f) => !blocked[f]);
    const next = open[(open.indexOf(value) + step + open.length) % open.length];
    if (!next) return;
    onChange(next);
    buttons.current[next]?.focus();
  };
  return (
    <div role="tablist" aria-orientation="vertical" aria-label={t("main.drawingOutput.window.formats")} onKeyDown={onKeyDown} className="flex flex-col divide-y divide-line border-r border-line">
      {OUTPUT_FORMATS.map((format) => {
        const why = blocked[format];
        const active = format === value;
        return (
          <button
            key={format}
            ref={(el) => {
              buttons.current[format] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            aria-disabled={why !== undefined || disabled || undefined}
            tabIndex={active ? 0 : -1}
            data-testid={`output-format-${format}`}
            onClick={() => {
              if (why === undefined && !disabled) onChange(format);
            }}
            className={cx(
              "relative flex min-h-12 flex-col items-start px-3 py-2 text-left outline-offset-[-3px]",
              active ? "bg-primary-soft" : why === undefined && !disabled ? "cursor-pointer hover:bg-surface-2" : "",
              why !== undefined && "cursor-not-allowed",
            )}
          >
            {active ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
            <span className={cx("text-[13.5px] font-semibold", why !== undefined && "text-muted")}>{t(`main.drawingOutput.window.${format}`)}</span>
            <span className="text-[12px] leading-snug text-muted">{why ?? t(`main.drawingOutput.window.${format}Text`)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function OutputDialog({ drawingName, title, sheetCount, sheetId, current, currentProblem, all, needAll, calculating, selectedView, picture, onSaved, onClose }: OutputDialogProps) {
  const { t, language, decimalComma } = useI18n();
  const w = "main.drawingOutput.window";
  const [format, setFormat] = useState<OutputFormat>("pdf");
  // PDF and printer take all sheets in one go; the other formats make a file of each, so they start with the shown sheet.
  const [every, setEvery] = useState<Partial<Record<OutputFormat, boolean>>>({ pdf: true, print: true });
  const [plain, setPlain] = useState(false);
  const [wantedDpi, setDpi] = useState<PngDpi>(300);
  const [layout, setLayout] = useState<PrintLayout>({ way: "real", paper: "A4" });
  const [outlineView, setOutlineView] = useState(selectedView);
  const [hidden, setHidden] = useState(false);
  const [smooth, setSmooth] = useState(false);
  const [stage, setStage] = useState<Stage>({ kind: "check" });
  const [turned, setTurned] = useState(0);
  const confirm = useConfirm();
  const running = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      running.current?.abort();
    };
  }, []);

  const several = sheetCount > 1;
  const scopeAll = several && every[format] === true && format !== "outline";
  const shownSheet = current ?? all?.sheets?.find((s) => s.sheet.id === sheetId) ?? null;
  const wantsAll = several && (scopeAll || (!current && format !== "outline"));
  useEffect(() => {
    if (wantsAll && !all) needAll();
  }, [wantsAll, all, needAll]);

  const allSheets = all?.sheets ?? null;
  const sheets = useMemo(() => (scopeAll ? allSheets : shownSheet ? [shownSheet] : null), [scopeAll, allSheets, shownSheet]);
  const pages = useMemo(() => (sheets ? pagesOf(sheets) : NO_PAGES), [sheets]);
  const broken = pages.length > 0 ? undefined : (scopeAll || !current ? all?.broken : undefined) ?? (scopeAll ? undefined : currentProblem);
  const shade = useMemo(() => shadeOf(pages), [pages]);
  const ready = pages.length > 0;

  // The outline is one view of the shown sheet.
  const views = shownSheet?.sheet.views.filter((v) => !v.off) ?? [];
  const view = views.find((v) => v.id === outlineView) ?? views.find((v) => v.kind === "front") ?? views[0];
  const outlineOff = lockedReason("file", "drawingDxf") ?? (shownSheet && (shownSheet.sheet.list || views.length === 0) ? t("main.drawingOutput.dxf.noView") : !current ? (currentProblem ?? t("main.drawingOutput.blocked.calculating")) : undefined);
  const blocked: Partial<Record<OutputFormat, string>> = {
    ...(lockedReason("file", "drawingDxf") ? { dxf: lockedReason("file", "drawingDxf")! } : {}),
    ...(outlineOff !== undefined ? { outline: outlineOff } : {}),
    ...(getDesktopBridge()?.exporter?.printSheets ? {} : { print: t(`${w}.noPrint`) }),
  };
  const off = blocked[format];

  // One view of the shown sheet; the compiler keeps these between renders.
  const outlined = format === "outline" && current && view ? { input: current.input, scene: current.scenes[0]!, view: view.id } : null;
  const outline = outlined ? dxfOfView(outlined.input, outlined.scene, outlined.view, { hidden, tangent: smooth }) : null;
  const strokes = outlined ? outlineStrokes(outlined.scene, outlined.view, { hidden, smooth }) : [];

  const picks = useMemo(() => pngPicks(pages), [pages]);
  const dpi = usableDpi(picks, wantedDpi);
  const { way, paper: smallPaper } = usableLayout(pages, layout);

  const count = pages.length;
  const at = Math.min(turned, Math.max(0, count - 1));
  const shown = pages[at];

  // What has to be said before the sheet is handed on, each sheet once.
  const notes = useMemo(() => {
    if (format === "outline") return [];
    const seen = new Set<string>();
    const own = pages.flatMap(({ scene, sheet, number }) => {
      if (seen.has(sheet.id)) return [];
      seen.add(sheet.id);
      const name = (id: string) => {
        const v = sheet.views.find((x) => x.id === id);
        return v ? viewTitle(t, v) : id;
      };
      return pdfNotes(t, scene, name).map((note) => (several ? { ...note, id: `${sheet.id}:${note.id}`, text: t("main.drawingOutput.all.sheet", { number, text: note.text }) } : note));
    });
    const missing = scopeAll ? (all?.missing ?? []) : [];
    const gone = format === "dxf" && pictureCount(pages) > 0 ? [{ id: "pictures", tone: "remark" as const, text: t(`${w}.picturesGone`) }] : [];
    const lines = format === "dxf" && hasShading(pages) ? [{ id: "shading", tone: "remark" as const, text: t(`${w}.shadingGone`) }] : [];
    return [...missing, ...gone, ...lines, ...own];
  }, [format, pages, several, scopeAll, all, t]);

  const busy = stage.kind === "working" || stage.kind === "asking";
  // The drawing changed while its file was written: that file would be old before it is there.
  const now = useRef(pages);
  useEffect(() => {
    now.current = pages;
    if (pages.length === 0) running.current?.abort();
  }, [pages]);
  // The buttons change with the stage; the keyboard goes on with the main one.
  useEffect(() => {
    if (stage.kind === "saved" || stage.kind === "failed" || stage.kind === "partly" || stage.kind === "printed") primary.current?.focus();
  }, [stage.kind]);
  useEffect(() => {
    if (ready) primary.current?.focus();
  }, [ready]);

  /** A choice was changed: what was said about the last file is not about this one. */
  const change = (apply: () => void) => {
    if (busy) return;
    apply();
    setStage({ kind: "check" });
  };

  const failed = (headline: string, code: string, detail: string, asPdf?: boolean) => setStage({ kind: "failed", failure: { headline, code, detail, ...(asPdf ? { asPdf } : {}) } });

  /** Why a file could not be made. */
  const notMade = (error: unknown): Omit<FileFailure, "name"> => {
    const e = "main.drawingOutput.errors";
    const code = error instanceof PdfError || error instanceof PngFailed ? error.code : error instanceof SvgTooLarge ? "tooLarge" : error instanceof DxfRefused ? error.reason : null;
    return {
      reason: t(code === "pending" || code === "notReady" ? `${e}.pending` : code === "badScene" || code === "broken" ? `${e}.badScene` : code === "tooLarge" || code === "refused" ? `${e}.tooLarge` : `${e}.write`),
      code: `HC-DRAWING-${format === "outline" ? "DXF" : format.toUpperCase()}`,
      detail: error instanceof Error ? error.message : String(error),
    };
  };
  /** Why it could not be written to its place. */
  const notWritten = (error: ExportError): Omit<FileFailure, "name"> => ({
    reason: t(`main.drawingOutput.errors.save.${SAVE_CODES[error.code]}`),
    code: error.code,
    detail: [error.path, error.systemCode, error.systemText].filter(Boolean).join("\n"),
  });
  const failure = (error: unknown) => {
    const { reason, code, detail } = notMade(error);
    failed(reason, code, detail);
  };
  const saveError = (error: ExportError) => {
    const { reason, code, detail } = notWritten(error);
    failed(reason, code, detail);
  };

  const madeRemarks = (signs: Iterable<string>, pictures: boolean, from: readonly OutputPage[], dxf?: { pictures: number }): string[] => {
    const out: string[] = [];
    const all = [...new Set(signs)];
    if (all.length > 0) out.push(t("main.drawingOutput.saved.missingSigns", { signs: all.join(" ") }));
    if (pictures) out.push(t("main.drawingOutput.saved.missingPictures"));
    if (dxf?.pictures) out.push(dxf.pictures === 1 ? t("main.drawingOutput.saved.picturesLeftOutOne") : t("main.drawingOutput.saved.picturesLeftOutMany", { count: dxf.pictures }));
    if (dxf && hasShading(from)) out.push(t("main.drawingOutput.saved.shadingLeftOut"));
    if (!sameScenes(from, now.current)) out.push(t("main.drawingOutput.saved.outdated"));
    return out;
  };

  /** Hands a finished PDF to the save dialog; true: it is saved. */
  const savePdf = async (made: SheetPdf, from: readonly OutputPage[], then?: "show"): Promise<void> => {
    const bridge = getDesktopBridge()?.pdf;
    if (!bridge) return failed(t("main.drawingOutput.errors.noProgram"), "HC-DRAWING-PDF", "no desktop bridge");
    setStage({ kind: "asking" });
    const result = await bridge.save({ bytes: made.bytes, suggestedName: pdfFileName(drawingName), labels: { title: t(`${w}.title`), filterName: "PDF" } });
    if (!alive.current) return;
    if (result.kind === "cancelled") return setStage({ kind: "check" });
    if (result.kind !== "saved") return saveError(result.error);
    onSaved();
    let openFailed: string | null = null;
    if (then === "show") {
      const answer = await bridge.show("file");
      if (!answer.ok) openFailed = t("main.drawingOutput.saved.openFailed", { message: answer.message });
    }
    setStage({ kind: "saved", name: result.displayName, path: result.displayPath, saved: 1, count: 1, remarks: madeRemarks(made.missingSigns, made.missingPictures.length > 0, from), pdf: true, openFailed });
  };

  const author = sheets?.[0]?.sheet.title.name;

  /** What a page printed smaller than it is says about itself. */
  const reducedNote = (percent: number): string => t(`${w}.reducedNote`, { percent });

  /** DXF, SVG and PNG: one file for each page. One of them has a save dialog, several go into one folder. */
  const saveFiles = async (from: readonly OutputPage[], signal: AbortSignal) => {
    const bridge = getDesktopBridge()?.exporter;
    if (!bridge) return failed(t("main.drawingOutput.errors.noProgram"), "HC-EXPORT-006", "no desktop bridge");
    const extension = format === "svg" ? "svg" : format === "png" ? "png" : "dxf";
    const signs = new Set<string>();
    let noPicture = false;
    const dxf = format === "dxf" ? { pictures: 0 } : undefined;
    const make = async (i: number): Promise<Uint8Array> => {
      const page = from[i]!;
      if (alive.current) setStage({ kind: "working", done: i, total: from.length });
      await breathe();
      stopIf(signal);
      if (dxf) {
        const made = makeDxf(page, plain);
        if (!made.ok) throw new DxfRefused(made.reason);
        made.missingSigns.forEach((s) => signs.add(s));
        dxf.pictures += made.picturesLeftOut;
        return made.bytes;
      }
      const made = format === "svg" ? await makeSvg(page.scene, picture, shadeOf([page])) : await makePng(page.scene, picture, shadeOf([page]), dpi!, signal, (done, total) => alive.current && setStage({ kind: "working", done: i * total + done, total: from.length * total, page: { done: i, total: from.length } }));
      made.missingSigns.forEach((s) => signs.add(s));
      noPicture ||= made.missingPictures.length > 0;
      return made.bytes;
    };
    const names = from.map((page) => outputFileName(drawingName, extension, page, from.length > 1, t(`${w}.sheetWord`)));

    if (from.length === 1) {
      const bytes = await make(0);
      stopIf(signal);
      setStage({ kind: "asking" });
      const result = await bridge.save({ format: extension, bytes, suggestedName: names[0]!, labels: { title: t(`${w}.title`), filterName: extension.toUpperCase() } });
      if (!alive.current) return;
      if (result.kind === "cancelled") return setStage({ kind: "check" });
      if (result.kind !== "saved") return saveError(result.error);
      onSaved();
      return setStage({ kind: "saved", name: result.displayName, path: result.displayPath, saved: 1, count: 1, remarks: madeRemarks(signs, noPicture, from, dxf), pdf: false, openFailed: null });
    }

    const { chooseFolder, savePart } = bridge;
    if (!chooseFolder || !savePart) return failed(t("main.drawingOutput.errors.noProgram"), "HC-EXPORT-006", "no folder dialog");
    setStage({ kind: "asking", what: "folder" });
    const outcome = await saveSeveral({
      bridge: { chooseFolder, savePart },
      format: extension,
      names,
      title: t(`${w}.folderTitle`),
      agree: (existing, folder) =>
        confirm({
          title: existing.length === 1 ? t(`${w}.replaceTitleOne`) : t(`${w}.replaceTitleMany`),
          message: <Existing text={existing.length === 1 ? t(`${w}.replaceOne`, { folder }) : t(`${w}.replaceMany`, { folder, count: existing.length })} names={existing} />,
          confirmLabel: t(`${w}.replace`),
          tone: "destructive",
        }),
      make,
      words: { made: notMade, written: notWritten, appeared: (path) => ({ reason: t("main.drawingOutput.errors.save.appeared"), code: "HC-EXPORT-005", detail: path }) },
      onSaved,
      signal,
    });
    if (!alive.current) return;
    if (outcome.kind === "cancelled") return setStage({ kind: "check" });
    if (outcome.kind === "refused") return saveError(outcome.error);
    const { saved, folder } = outcome;
    const remarks = saved > 0 ? madeRemarks(signs, noPicture, from, dxf) : [];
    if (saved === from.length) return setStage({ kind: "saved", name: "", path: folder, saved, count: saved, remarks, pdf: false, openFailed: null });
    setStage({ kind: "partly", saved, count: from.length, folder, failed: outcome.failed, stopped: outcome.stopped, remarks });
  };

  const saveOutline = async () => {
    const bridge = getDesktopBridge()?.exporter;
    if (!outline?.ok || !view) return;
    if (!bridge) return failed(t("main.drawingOutput.errors.noProgram"), "HC-EXPORT-006", "no desktop bridge");
    setStage({ kind: "asking" });
    const result = await bridge.save({ format: "dxf", bytes: outline.bytes, suggestedName: `${sanitizeFileName(`${drawingName} ${viewTitle(t, view)}`)}.dxf`, labels: { title: t(`${w}.title`), filterName: "DXF" } });
    if (!alive.current) return;
    if (result.kind === "cancelled") return setStage({ kind: "check" });
    if (result.kind !== "saved") return saveError(result.error);
    onSaved();
    setStage({ kind: "saved", name: result.displayName, path: result.displayPath, saved: 1, count: 1, remarks: [], pdf: false, openFailed: null });
  };

  const print = async (from: readonly OutputPage[], signal: AbortSignal) => {
    const bridge = getDesktopBridge()?.exporter;
    if (!bridge?.printSheets) return failed(t(`${w}.noPrint`), "HC-DRAWING-PRINT", "no desktop bridge", true);
    const scenes = printPages(from, { way, paper: smallPaper }, reducedNote);
    if (scenes.length > MAX_PRINT_PAGES) return failed(t("main.drawingOutput.errors.printTooLarge"), "HC-DRAWING-PRINT", `${scenes.length} pages`, true);
    const files: Uint8Array[] = [];
    const signs = new Set<string>();
    let bytes = 0, noPicture = false;
    for (const [i, scene] of scenes.entries()) {
      stopIf(signal);
      setStage({ kind: "working", done: i, total: scenes.length });
      await breathe();
      const made = await makeSvg(scene, picture, shadeOf(from));
      files.push(made.bytes);
      made.missingSigns.forEach((s) => signs.add(s));
      noPicture ||= made.missingPictures.length > 0;
      if ((bytes += made.bytes.length) > MAX_PRINT_BYTES) return failed(t("main.drawingOutput.errors.printTooLarge"), "HC-DRAWING-PRINT", `over ${MAX_PRINT_BYTES} bytes`, true);
    }
    stopIf(signal);
    setStage({ kind: "asking", what: "print" });
    const result = await bridge.printSheets({ pages: files, title: drawingName });
    if (!alive.current) return;
    if (result.kind === "cancelled") return setStage({ kind: "check" });
    if (result.kind === "printed") {
      onSaved();
      return setStage({ kind: "printed", remarks: madeRemarks(signs, noPicture, from) });
    }
    const headline = result.reason === "busy" ? "printBusy" : result.reason === "background" ? "printBackground" : "printFailed";
    failed(t(`main.drawingOutput.errors.${headline}`), "HC-DRAWING-PRINT", result.message, true);
  };

  const run = async (kind: "go" | "asPdf") => {
    const from = pages;
    if (from.length === 0 || busy) return;
    const control = new AbortController();
    running.current = control;
    try {
      if (kind === "asPdf" || format === "pdf") {
        setStage({ kind: "working", done: 0, total: 0 });
        const scenes = kind === "asPdf" ? printPages(from, { way, paper: smallPaper }, reducedNote) : from.map((p) => p.scene);
        const made = await makePdf({ scenes, title, author, picture, shade: shadeOf(from), language }, control.signal);
        if (alive.current) await savePdf(made, from, kind === "asPdf" ? "show" : undefined);
      } else if (format === "outline") await saveOutline();
      else if (format === "print") await print(from, control.signal);
      else await saveFiles(from, control.signal);
    } catch (error) {
      if (!alive.current) return;
      if (error instanceof Stopped || (error instanceof PngFailed && error.code === "cancelled")) setStage({ kind: "stopped" });
      else failure(error);
    } finally {
      if (running.current === control) running.current = null;
    }
  };

  const show = async (target: "file" | "folder") => {
    const answer = await getDesktopBridge()?.pdf?.show(target).catch((error: unknown) => ({ ok: false as const, message: String(error) }));
    if (!alive.current || !answer) return;
    setStage((s) => (s.kind === "saved" ? { ...s, openFailed: answer.ok ? null : t("main.drawingOutput.saved.openFailed", { message: answer.message }) } : s));
  };

  const canGo = ready && off === undefined && (format !== "outline" || outline?.ok === true) && (format !== "png" || dpi !== null);
  const done = stage.kind === "saved" || stage.kind === "printed";
  const footer = done ? (
    <>
      {stage.kind === "saved" && stage.pdf ? (
        <>
          <Button onClick={() => void show("file")} data-testid="output-open">
            {t("main.drawingOutput.saved.open")}
          </Button>
          <Button onClick={() => void show("folder")} data-testid="output-folder">
            {t("main.drawingOutput.saved.folder")}
          </Button>
        </>
      ) : null}
      <Button ref={primary} variant="primary" onClick={onClose} data-testid="output-done">
        {t("main.drawingOutput.saved.done")}
      </Button>
    </>
  ) : (
    <>
      <Button
        onClick={() => {
          if (stage.kind === "working") running.current?.abort();
          else onClose();
        }}
        disabled={stage.kind === "asking"}
        data-testid="output-cancel"
      >
        {stage.kind === "working" ? t(`${w}.stop`) : t("common.cancel")}
      </Button>
      {stage.kind === "failed" && stage.failure.asPdf ? (
        <Button onClick={() => void run("asPdf")} data-testid="output-as-pdf">
          {t(`${w}.asPdf`)}
        </Button>
      ) : null}
      <Button ref={primary} variant="primary" loading={busy} disabled={!canGo} onClick={() => void run("go")} data-testid="output-save">
        {t(stage.kind === "failed" || (stage.kind === "partly" && stage.failed.length > 0) ? `${w}.again` : format === "print" ? `${w}.printNow` : `${w}.save`)}
      </Button>
    </>
  );

  // ------------------------------------------------------------------------------------------------ the choices of the format

  const number = (value: number) => (decimalComma ? String(Math.round(value * 10) / 10).replace(".", ",") : String(Math.round(value * 10) / 10));
  const paperName = (page: OutputPage) => t(page.sheet.landscape ? "main.drawingWorkspace.paper.landscape" : "main.drawingWorkspace.paper.portrait", { paper: page.sheet.paper });
  let options: ReactNode = null;
  let info: string[] = [];
  const many = SEPARATE_FILES.has(format) && count > 1 ? [t(`${w}.manyFiles`, { count })] : [];
  if (ready && off === undefined) {
    if (format === "pdf") info = [count === 1 ? t(`${w}.pdfInfoOne`) : t(`${w}.pdfInfoMany`, { count })];
    if (format === "dxf") {
      options = <Checkbox tone="text" data-testid="output-plain" checked={plain} disabled={busy} onChange={(v) => change(() => setPlain(v))} label={t(`${w}.plain`)} />;
      info = [t(plain ? `${w}.plainInfo` : `${w}.dxfInfo`), ...many];
    }
    if (format === "svg" && shown) info = [t(`${w}.svgInfo`, { w: number(shown.scene.width), h: number(shown.scene.height) }), ...many];
    if (format === "png") {
      options = (
        <Segmented
          label={t(`${w}.resolution`)}
          value={String(dpi ?? "")}
          onChange={(v) => change(() => setDpi(Number(v) as PngDpi))}
          options={picks.map((p) => ({ value: String(p.dpi), label: `${p.dpi} dpi`, testId: `output-dpi-${p.dpi}`, disabled: p.refused, ...(p.refused ? { hint: t(`${w}.pngRefused`, { dpi: p.dpi }) } : {}) }))}
        />
      );
      const size = picks.find((p) => p.dpi === dpi)?.sizes[at];
      info = [
        ...(size ? [t(`${w}.pngInfo`, { w: size.width, h: size.height })] : [t(`${w}.pngNone`)]),
        ...picks.filter((p) => p.refused && dpi !== null).map((p) => t(`${w}.pngRefused`, { dpi: p.dpi })),
        ...many,
      ];
    }
    if (format === "print" && shown) {
      const papers = Object.keys(TILE_PAPERS) as TilePaper[];
      const larger = papers.filter((paper) => canTile(pages, paper));
      const fits = (paper: string) => t(`${w}.tilesFit`, { paper });
      options = (
        <>
          <Segmented<PrintWay>
            label={t(`${w}.layout`)}
            value={way}
            onChange={(v) => change(() => setLayout({ way: v, paper: smallPaper }))}
            options={PRINT_WAYS.map((value) => ({ value, label: t(`${w}.${value}`), testId: `output-layout-${value}`, disabled: value !== "real" && larger.length === 0, ...(value !== "real" && larger.length === 0 ? { hint: fits(papers[0]!) } : {}) }))}
          />
          <Segmented<TilePaper>
            label={t(`${w}.paper`)}
            value={smallPaper}
            onChange={(v) => change(() => setLayout({ way, paper: v }))}
            options={papers.map((paper) => ({ value: paper, label: paper, testId: `output-paper-${paper}`, disabled: way === "real" || !larger.includes(paper), ...(larger.includes(paper) ? {} : { hint: fits(paper) }) }))}
          />
        </>
      );
      const small = fitsOn(shown.scene, smallPaper);
      info = [
        way === "real"
          ? t(`${w}.realInfo`, { paper: paperName(shown) })
          : way === "tiled"
            ? t(`${w}.tilesInfo`, { paper: smallPaper, count: tileCountAtMost(pages, smallPaper) })
            : small
              ? fits(smallPaper)
              : t(`${w}.reducedInfo`, { paper: smallPaper, percent: percentOf(planReduction(shown.scene.width, shown.scene.height, smallPaper)) }),
        ...(larger.length === 0 ? [fits(papers[0]!)] : []),
      ];
    }
  }
  if (format === "outline" && off === undefined && view) {
    options = (
      <div className="flex min-w-0 flex-col gap-2">
        <Segmented label={t("main.drawingOutput.dxf.view")} value={view.id} onChange={(id) => change(() => setOutlineView(id))} options={views.map((v) => ({ value: v.id, label: viewTitle(t, v), testId: `output-view-${v.id}` }))} />
        <div className="flex flex-wrap gap-x-5 gap-y-1.5">
          <Checkbox tone="text" data-testid="output-hidden" checked={hidden} disabled={busy} onChange={(v) => change(() => setHidden(v))} label={t("main.drawingOutput.dxf.hidden")} />
          <Checkbox tone="text" data-testid="output-smooth" checked={smooth} disabled={busy} onChange={(v) => change(() => setSmooth(v))} label={t("main.drawingOutput.dxf.smooth")} />
        </div>
      </div>
    );
    if (outline?.ok) info = [`${t("main.drawingOutput.dxf.unit")} · ${t("main.drawingOutput.dxf.size", { w: number(outline.width), h: number(outline.height) })}`];
  }

  const outlineRemarks: PdfNote[] = [];
  if (format === "outline" && outline) {
    const say = (id: string, text: string) => outlineRemarks.push({ id, tone: "important", text });
    if (!outline.ok) say("refused", t(`main.drawingOutput.dxf.${outline.reason}`));
    else {
      if (outline.doubtful) say("doubtful", t("main.drawingOutput.dxf.doubtful"));
      if (outline.leftOut.length > 0) say("leftOut", t("main.drawingOutput.dxf.leftOut", { names: outline.leftOut.join(", ") }));
      if (outline.openEnds > 0) say("open", outline.openEnds === 1 ? t("main.drawingOutput.dxf.openEndsOne") : t("main.drawingOutput.dxf.openEndsMany", { count: outline.openEnds }));
      if (outline.tangentLeftOut > 0) say("tangent", outline.tangentLeftOut === 1 ? t("main.drawingOutput.dxf.tangentLeftOutOne") : t("main.drawingOutput.dxf.tangentLeftOutMany", { count: outline.tangentLeftOut }));
    }
  }
  const listed = format === "outline" ? outlineRemarks : notes;

  const tiles = useMemo(() => (format === "print" && way === "tiled" && shown ? { paper: smallPaper, measure: shown.input.measure } : undefined), [format, way, smallPaper, shown]);
  // Reduced, the preview is the page as it is printed.
  const previewed = useMemo(() => {
    if (!shown) return null;
    if (format !== "print" || way !== "reduced" || fitsOn(shown.scene, smallPaper)) return shown.scene;
    return reduceSheet(shown.scene, smallPaper, (percent) => t("main.drawingOutput.window.reducedNote", { percent }), shown.input.measure);
  }, [format, way, smallPaper, shown, t]);

  let preview: ReactNode;
  if (format === "outline" && current && strokes.length > 0) preview = <OutlinePreview strokes={strokes} label={t(`${w}.preview`)} />;
  else if (format !== "outline" && shown && previewed) preview = <SheetPreview scene={previewed} sheet={shown.sheet} picture={picture} shade={shade} label={t(`${w}.preview`)} tiles={tiles} />;
  else {
    preview = (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded-ctl bg-bg text-[13px]" role="status" data-testid="output-calculating">
        {broken || off ? (
          <span className="max-w-[420px] text-center text-destructive select-text">{broken ?? off}</span>
        ) : (
          <>
            <span>{t("main.drawingOutput.all.calculating", { done: Math.min((calculating?.done ?? 0) + 1, calculating?.total ?? 1), total: calculating?.total ?? 1 })}</span>
            <Progress done={calculating?.done ?? 0} total={calculating?.total ?? 1} label={t("main.drawingWorkspace.progress.label")} />
          </>
        )}
      </div>
    );
  }

  return (
    <Dialog
      open
      onClose={() => {
        if (stage.kind !== "asking") onClose();
      }}
      title={t(`${w}.title`)}
      showClose
      closeTestId="output-close"
      initialFocus={primary}
      size="xl"
      closeOnBackdrop={!busy}
      footer={footer}
    >
      {/* One height for every format, so nothing moves when another one is chosen. */}
      <div className="grid h-[min(500px,calc(66vh-24px))] grid-cols-[232px_minmax(0,1fr)] gap-4" data-testid="output-dialog" data-stage={stage.kind} data-format={format}>
        <ScrollArea viewportClassName="max-h-[min(500px,calc(66vh-24px))]">
          <Formats value={format} blocked={blocked} disabled={busy} onChange={(next) => change(() => setFormat(next))} />
        </ScrollArea>
        <div className="flex min-h-0 min-w-0 flex-col gap-2">
          <div className="min-h-[150px] flex-1">{preview}</div>
          <div className="flex min-h-9 flex-wrap items-center gap-x-5 gap-y-2">
            {several && format !== "outline" ? (
              <Checkbox tone="text" data-testid="output-all" checked={scopeAll} disabled={busy} onChange={(v) => change(() => setEvery((e) => ({ ...e, [format]: v })))} label={t(`${w}.allSheets`, { count: sheetCount })} />
            ) : null}
            {options}
            {format !== "outline" && count > 1 ? (
              <span className="ml-auto flex flex-none items-center gap-1 text-[13px]">
                <button type="button" aria-label={t("main.drawingOutput.all.previous")} data-testid="output-previous" disabled={at === 0} onClick={() => setTurned(at - 1)} className={pageButton}>
                  <Glyph name="chevronRight" className="rotate-180" />
                </button>
                <span className="min-w-[92px] text-center tabular-nums" role="status">
                  {t("main.drawingOutput.all.page", { page: at + 1, count })}
                </span>
                <button type="button" aria-label={t("main.drawingOutput.all.next")} data-testid="output-next" disabled={at === count - 1} onClick={() => setTurned(at + 1)} className={pageButton}>
                  <Glyph name="chevronRight" />
                </button>
              </span>
            ) : null}
          </div>
          {/* What is said about the choice and what happens to the file, in a box of a fixed height. */}
          <ScrollArea className="h-[124px] flex-none" viewportClassName="h-[124px]">
            <div className="flex flex-col gap-1.5 pr-2 text-[13px] leading-snug [overflow-wrap:anywhere] select-text" data-testid="output-messages">
              <div role="status" data-testid="output-status">
                {stage.kind === "working" ? (
                  <span className="flex flex-col gap-1.5">
                    <span className="text-muted">{((pages) => (pages.total > 1 ? t(`${w}.writingPage`, { done: Math.min(pages.done + 1, pages.total), total: pages.total }) : t(`${w}.writing`)))(stage.page ?? stage)}</span>
                    <Progress done={stage.done} total={stage.total} label={t(`${w}.writing`)} />
                  </span>
                ) : null}
                {stage.kind === "asking" ? <span className="text-muted">{t(stage.what === "print" ? `${w}.askingPrint` : stage.what === "folder" ? `${w}.askingFolder` : `${w}.asking`)}</span> : null}
                {stage.kind === "stopped" ? <span className="text-muted">{t(`${w}.stopped`)}</span> : null}
                {stage.kind === "partly" && (stage.saved > 0 || stage.failed.length === 0) ? (
                  <Said
                    text={t(stage.stopped ? `${w}.stoppedMany` : `${w}.savedMany`, { saved: stage.saved, count: stage.count })}
                    {...(stage.saved > 0 ? { under: stage.folder } : {})}
                    remarks={stage.remarks}
                  />
                ) : null}
                {stage.kind === "printed" ? <Said text={t(`${w}.printed`)} remarks={stage.remarks} /> : null}
                {stage.kind === "saved" ? (
                  <Said text={stage.count > 1 ? t(`${w}.savedMany`, { saved: stage.saved, count: stage.count }) : t("main.drawingOutput.saved.text", { name: stage.name })} under={stage.path} remarks={stage.remarks} problem={stage.openFailed} />
                ) : null}
              </div>
              {stage.kind === "failed" ? <ErrorNotice headline={stage.failure.headline} code={stage.failure.code} details={[{ kind: "code", text: stage.failure.detail }]} data-testid="output-failure" /> : null}
              {stage.kind === "partly" && stage.failed.length > 0 ? (
                <ErrorNotice
                  defaultOpen
                  headline={stage.failed.length === 1 ? t(`${w}.notSavedOne`) : t(`${w}.notSavedMany`, { count: stage.failed.length })}
                  code={stage.failed[0]!.code}
                  details={stage.failed.flatMap((f) => [{ kind: "text" as const, text: `${f.name}: ${f.reason}` }, { kind: "code" as const, text: [f.code, f.detail].filter(Boolean).join("\n") }])}
                  data-testid="output-failure"
                />
              ) : null}
              {listed.length > 0 ? (
                <ul className="m-0 flex list-none flex-col gap-1 p-0" data-testid="output-notes">
                  {listed.map((note) => (
                    <li key={note.id} data-tone={note.tone} className={cx("flex items-start gap-2", note.tone === "important" ? "font-semibold text-fg" : "text-muted")}>
                      <span aria-hidden="true" className={cx("mt-px flex flex-none text-[16px]", note.tone === "important" ? "text-warning" : "text-muted")}>
                        <Glyph name={note.tone === "important" ? "warning" : "info"} />
                      </span>
                      <span>{note.text}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {info.map((line) => (
                <p key={line} className="m-0 text-muted" data-testid="output-info">
                  {line}
                </p>
              ))}
            </div>
          </ScrollArea>
        </div>
      </div>
    </Dialog>
  );
}

function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  return (
    <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total || undefined} aria-valuenow={total ? done : undefined} className="block h-1 w-[260px] overflow-hidden rounded-full bg-surface-2">
      <span className={cx("block h-full rounded-full bg-primary", total === 0 && "w-1/3 animate-pulse")} style={total > 0 ? { width: `${(done / total) * 100}%` } : undefined} />
    </span>
  );
}

function Said({ text, under, remarks, problem }: { text: string; under?: string; remarks: readonly string[]; problem?: string | null }) {
  return (
    <span data-testid="output-saved">
      <span className="mr-1.5 inline-flex align-text-bottom text-[16px] text-primary" aria-hidden="true">
        <Glyph name="check" />
      </span>
      <b>{text}</b> {under ? <span className="text-muted">{under}</span> : null}
      {remarks.map((remark) => (
        <span key={remark} className="block font-semibold text-warning">
          {remark}
        </span>
      ))}
      {problem ? <span className="block text-destructive">{problem}</span> : null}
    </span>
  );
}

/** The files that would be replaced, all of them by name. */
function Existing({ text, names }: { text: string; names: readonly string[] }) {
  return (
    <div className="flex flex-col gap-2 [overflow-wrap:anywhere]">
      <p className="m-0">{text}</p>
      <ScrollArea viewportClassName="max-h-[180px]">
        <ul className="m-0 flex list-disc flex-col gap-0.5 pl-5" data-testid="output-existing">
          {names.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      </ScrollArea>
    </div>
  );
}
