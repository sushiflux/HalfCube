// "3D drucken" as the main window hosts it: answers the window event of the button, its menu, the File menu entry and the command print.open
// (print-events.ts), shows the three short dialogs (which slicer the first time, no slicer found, bodies and quality) and the notice after
// sending or after a failure. Sending is the command print.run (commands/builtin-print.ts): the engine builds the 3MF, the desktop program
// writes it into its cache folder and starts the slicer. The page never names a program or a path.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { answerReading } from "../commands/dialog-request.ts";
import { suggestedFileName } from "../export/export-file.ts";
import { EXPORT_FORMATS, MESH_QUALITIES, type MeshQuality } from "../files/export-types.ts";
import { useI18n } from "../i18n/runtime.ts";
import type { Language, MessageKey } from "../i18n/types.ts";
import type { HalfCubeModelImpl } from "../model/halfcube-model.ts";
import { getDesktopBridge } from "../platform.ts";
import { settingsStore } from "../prefs/settings-runtime.ts";
import { failureOf as exportFailureOf, failureText as exportFailureText, type ExportFailure } from "../screens/main/export-model.ts";
import { useDocument, useModelView } from "../screens/main/hooks.ts";
import { Button, IconButton } from "../ui/Button.tsx";
import { Checkbox } from "../ui/Checkbox.tsx";
import { cx } from "../ui/cx.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { ErrorNotice } from "../ui/ErrorNotice.tsx";
import { Glyph } from "../ui/Glyph.tsx";
import { ScrollArea } from "../ui/ScrollArea.tsx";
import { Segmented } from "../ui/Segmented.tsx";
import { PRINT_EVENT, type PrintRequest } from "./print-events.ts";
import { defaultPrintBodies, hiddenLeftOut, printBodyRows, printFailureOf, printFailureText, sentNotice, type PrintFailure, type SentNotice } from "./print-model.ts";
import { chosenSlicer, printStateStore, usePrintState } from "./print-runtime.ts";
import type { SlicerId, SlicerInfo } from "./print-types.ts";

/** How long the notice after sending stays when nobody closes it. */
const SENT_NOTICE_MS = 15_000;

type DialogState =
  | null
  /** The first click: which slicer. `then`: send at once, or go on to "Körper und Qualität" (the File menu entry). */
  | { kind: "first"; pick: SlicerId; then: "send" | "options" }
  | { kind: "none" }
  | { kind: "options"; selected: ReadonlySet<string>; quality: MeshQuality };

type NoticeState =
  | null
  | { kind: "sent"; notice: SentNotice }
  | { kind: "printFailure"; failure: PrintFailure }
  | { kind: "exportFailure"; failure: ExportFailure }
  | { kind: "note"; text: string }
  | { kind: "saved"; text: string };

/** One row of a single choice: the radio dot, the name and a line under it; the chosen row tinted with the accent line on its left edge (the rows of the export dialog). */
function SlicerRow({ slicer, active, onPick, onKeyDown, tag }: { slicer: SlicerInfo; active: boolean; onPick: () => void; onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void; tag?: ReactNode }) {
  return (
    <div
      role="radio"
      tabIndex={active ? 0 : -1}
      aria-checked={active}
      data-testid={`print-slicer-${slicer.id}`}
      onClick={onPick}
      onKeyDown={onKeyDown}
      className={cx(
        "relative flex cursor-pointer items-start gap-2.5 py-2 pr-2.5 pl-3.5 text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
        "before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']",
        active ? "bg-primary-soft font-semibold before:block" : "font-medium before:hidden hover:bg-surface-2",
      )}
    >
      <span aria-hidden="true" className={cx("mt-0.5 grid size-4 flex-none place-items-center rounded-full border-[1.5px]", active ? "border-primary" : "border-line-strong")}>
        {active ? <span className="size-2 rounded-full bg-primary" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="[overflow-wrap:anywhere]">{slicer.name}</span>
          {tag}
        </span>
        <span className="mono mt-0.5 block text-[11.5px] font-medium [overflow-wrap:anywhere] text-muted">{slicer.path}</span>
      </span>
    </div>
  );
}

/** The list of programs as a radio group: arrows move (wrapping), Enter and Space take the focused one. */
export function SlicerList({ slicers, value, onChange, label, lastUsed }: { slicers: readonly SlicerInfo[]; value: SlicerId | null; onChange: (id: SlicerId) => void; label: string; lastUsed?: SlicerId | null }) {
  const { t } = useI18n();
  const keys = (event: KeyboardEvent<HTMLDivElement>, index: number) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onChange(slicers[index]!.id);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = slicers[(index + (event.key === "ArrowDown" ? 1 : -1) + slicers.length) % slicers.length]!;
      onChange(next.id);
      event.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-testid="print-slicer-${next.id}"]`)?.focus();
    }
  };
  return (
    <div role="radiogroup" aria-label={label} className="rounded-card border border-line">
      {slicers.map((slicer, index) => (
        <SlicerRow
          key={slicer.id}
          slicer={slicer}
          active={value === slicer.id}
          onPick={() => onChange(slicer.id)}
          onKeyDown={(event) => keys(event, index)}
          tag={
            lastUsed === slicer.id ? <span className="rounded-[3px] border border-line-strong px-1.5 text-[11px] leading-4 font-semibold text-muted">{t("steps.print.lastUsed")}</span> : undefined
          }
        />
      ))}
    </div>
  );
}

export interface PrintHostProps {
  model: HalfCubeModelImpl;
  /** The name of the open document (the file in the cache folder is named after it). */
  documentName: string;
  /** Opens the settings dialog on the page "Drucken". */
  onSettings: () => void;
}

export function PrintHost({ model, documentName, onSettings }: PrintHostProps) {
  const { t, language } = useI18n();
  const doc = useDocument(model);
  const view = useModelView(model);
  const state = usePrintState();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const rows = useMemo(() => printBodyRows(doc, view), [doc, view]);
  const bridge = getDesktopBridge()?.print;

  // The notice after sending goes by itself after a while; a failure stays until it is closed.
  useEffect(() => {
    if (notice?.kind !== "sent" && notice?.kind !== "saved") return;
    const timer = window.setTimeout(() => setNotice(null), SENT_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const send = useCallback(
    async (options: { slicer?: SlicerId; bodies?: readonly string[]; quality?: MeshQuality } = {}) => {
      if (busyRef.current) {
        setNotice({ kind: "note", text: t("steps.print.note.busy") });
        return;
      }
      busyRef.current = true;
      setBusy(true);
      setNotice(null);
      const snapshot = model.document.getSnapshot();
      const shown = model.getModelView();
      const bodies = options.bodies ? [...options.bodies] : defaultPrintBodies(snapshot, shown);
      const quality = options.quality ?? settingsStore.getState().printQuality;
      try {
        const answer = await model.commands.run("print.run", { bodies, quality, documentName, ...(options.slicer !== undefined ? { slicer: options.slicer } : {}) });
        if (!answer.ok) {
          setNotice({ kind: "printFailure", failure: printFailureOf(answer.error) });
          return;
        }
        const result = answer.result as { sent: boolean; reason?: "choose" | "none"; slicer?: SlicerId; slicerName?: string; fileName?: string; bodies?: string[] };
        const fresh = await printStateStore.refresh();
        if (!result.sent) {
          const slicers = fresh?.slicers ?? [];
          setDialog(result.reason === "none" || slicers.length === 0 ? { kind: "none" } : { kind: "first", pick: slicers[0]!.id, then: "send" });
          return;
        }
        const total = printBodyRows(snapshot, shown).length;
        const taken = result.bodies ?? bodies;
        setNotice({
          kind: "sent",
          notice: sentNotice(t, {
            fileName: result.fileName ?? "",
            slicer: result.slicer ?? "custom",
            slicerName: result.slicerName ?? "",
            chosen: taken.length,
            total,
            quality,
            hidden: hiddenLeftOut(snapshot, shown, taken),
          }),
        });
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [model, documentName, t],
  );

  /** Asks the main process what is known (the first time it looks for the slicers) and opens what the first click needs, or answers that it can go on. */
  const ready = useCallback(
    async (then: "send" | "options"): Promise<boolean> => {
      const fresh = await printStateStore.refresh();
      if (!fresh) return false;
      if (fresh.chosen !== null) return true;
      setDialog(fresh.slicers.length === 0 ? { kind: "none" } : { kind: "first", pick: fresh.slicers[0]!.id, then });
      return false;
    },
    [],
  );

  const openOptions = useCallback(() => {
    const snapshot = model.document.getSnapshot();
    setDialog({ kind: "options", selected: new Set(defaultPrintBodies(snapshot, model.getModelView())), quality: settingsStore.getState().printQuality });
  }, [model]);

  const pick = useCallback(async () => {
    if (!bridge) return;
    const answer = await bridge.pickProgram({ title: t("steps.print.pickTitle"), filterName: t("steps.print.pickFilter") });
    printStateStore.set(answer.state);
    if (answer.kind === "refused") setNotice({ kind: "note", text: t("steps.print.note.notProgram", { path: answer.path }) });
    if (answer.kind !== "picked") return;
    setDialog(null);
    await send();
  }, [bridge, send, t]);

  // The requests of the button, its menu, the File menu and the command print.open.
  const handlers = useRef({ send, ready, openOptions, pick, onSettings });
  useEffect(() => {
    handlers.current = { send, ready, openOptions, pick, onSettings };
  });
  useEffect(() => {
    const onRequest = (event: Event) => {
      const request = (event as CustomEvent<PrintRequest>).detail;
      // A dialog or a function that holds the preview owns the document until it is confirmed or cancelled (the file would show the preview).
      if (request.action !== "settings" && !answerReading(request, model.commands.workspace)) return;
      request.handled = true;
      const h = handlers.current;
      switch (request.action) {
        case "quick":
          void h.ready("send").then((go) => (go ? h.send() : undefined));
          break;
        case "dialog":
          void h.ready("options").then((go) => (go ? h.openOptions() : undefined));
          break;
        case "open":
          void h.send({ slicer: request.slicer });
          break;
        case "pick":
          void h.pick();
          break;
        case "settings":
          h.onSettings();
          break;
      }
    };
    window.addEventListener(PRINT_EVENT, onRequest);
    return () => window.removeEventListener(PRINT_EVENT, onRequest);
  }, [model]);

  const saveCopy = async () => {
    setDialog(null);
    const snapshot = model.document.getSnapshot();
    const bodies = defaultPrintBodies(snapshot, model.getModelView());
    const fileName = suggestedFileName(snapshot, t("steps.export.formats.3mf.fileKind"), EXPORT_FORMATS["3mf"].extension);
    const answer = await model.commands.run("export.run", { format: "3mf", bodies, quality: settingsStore.getState().printQuality, fileName });
    if (!answer.ok) setNotice({ kind: "exportFailure", failure: exportFailureOf(answer.error) });
    else if ((answer.result as { saved?: boolean; name?: string }).saved) setNotice({ kind: "saved", text: t("steps.export.saved", { name: (answer.result as { name?: string }).name ?? fileName }) });
  };

  const chosen = chosenSlicer(state);

  return (
    <>
      {dialog?.kind === "first" ? (
        <Dialog
          open
          onClose={() => setDialog(null)}
          title={t("steps.print.first.title")}
          size="md"
          footer={
            <>
              <Button variant="neutral" onClick={() => setDialog(null)} data-testid="print-first-cancel">
                {t("common.cancel")}
              </Button>
              <Button
                variant="primary"
                data-testid="print-first-open"
                onClick={() => {
                  const next = dialog;
                  void (async () => {
                    if (!bridge) return;
                    printStateStore.set(await bridge.choose(next.pick));
                    if (next.then === "options") openOptions();
                    else {
                      setDialog(null);
                      await send();
                    }
                  })();
                }}
              >
                {t("steps.print.first.open", { slicer: state?.slicers.find((s) => s.id === dialog.pick)?.name ?? "" })}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-2.5" data-testid="print-first-dialog">
            <p className="text-[13px] leading-normal text-fg">{t("steps.print.first.intro")}</p>
            <SlicerList slicers={state?.slicers ?? []} value={dialog.pick} onChange={(id) => setDialog({ ...dialog, pick: id })} label={t("steps.print.settings.slicerAria")} />
            <Button variant="quiet" size="sm" className="self-start px-1 font-semibold text-primary" onClick={() => void pick()} data-testid="print-first-other">
              {t("steps.print.first.other")}
            </Button>
            <p className="text-xs text-muted">{t("steps.print.first.hint")}</p>
          </div>
        </Dialog>
      ) : null}

      {dialog?.kind === "none" ? (
        <Dialog
          open
          onClose={() => setDialog(null)}
          title={t("steps.print.none.title")}
          size="md"
          footer={
            <>
              <Button variant="neutral" onClick={() => setDialog(null)} data-testid="print-none-cancel">
                {t("common.cancel")}
              </Button>
              <Button variant="neutral" onClick={() => void saveCopy()} data-testid="print-none-save">
                {t("steps.print.none.save")}
              </Button>
              <Button variant="primary" onClick={() => void pick()} data-testid="print-none-pick">
                {t("steps.print.none.pick")}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-2.5" data-testid="print-none-dialog">
            <p className="rounded-ctl border border-warning/60 bg-warning/10 px-3 py-2 text-[13px] font-semibold text-fg" role="status">
              {state?.detection === false ? t("steps.print.none.notLooked") : t("steps.print.none.found")}
            </p>
            <p className="text-[13px] leading-normal text-fg">{t("steps.print.none.text")}</p>
          </div>
        </Dialog>
      ) : null}

      {dialog?.kind === "options" ? (
        <OptionsDialog
          rows={rows}
          selected={dialog.selected}
          quality={dialog.quality}
          slicer={chosen}
          onChange={(selected, quality) => setDialog({ kind: "options", selected, quality })}
          onClose={() => setDialog(null)}
          onSettings={() => {
            setDialog(null);
            onSettings();
          }}
          onOpen={() => {
            const ids = rows.filter((r) => dialog.selected.has(r.id)).map((r) => r.id);
            setDialog(null);
            void send({ bodies: ids, quality: dialog.quality });
          }}
          busy={busy}
        />
      ) : null}

      {notice ? (
        <div className="pointer-events-none fixed right-3 bottom-9 z-[60] flex w-[min(560px,calc(100vw-24px))] flex-col gap-2" data-testid="print-notices">
          <div className="pointer-events-auto">
            {notice.kind === "sent" ? (
              <SentCard
                notice={notice.notice}
                onOptions={() => {
                  setNotice(null);
                  openOptions();
                }}
                onShow={() => void bridge?.reveal({ target: "file", fileName: notice.notice.fileName }).then((r) => (r.ok ? undefined : setNotice({ kind: "note", text: t("steps.print.note.revealFailed", { message: r.message }) })))}
                onClose={() => setNotice(null)}
              />
            ) : notice.kind === "note" || notice.kind === "saved" ? (
              <div role="status" data-testid="print-note" className="flex items-start gap-3 rounded-card border border-line-strong bg-surface px-3 py-2.5 text-[13px] text-fg shadow-card">
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{notice.text}</span>
                <Button size="sm" variant="quiet" onClick={() => setNotice(null)} data-testid="print-note-close">
                  {t("steps.print.sent.close")}
                </Button>
              </div>
            ) : (
              <FailureCard
                notice={notice}
                language={language}
                onShow={
                  notice.kind === "printFailure" && notice.failure.filePath
                    ? () => {
                        const name = notice.failure.filePath?.split(/[\\/]/).pop() ?? "";
                        void bridge?.reveal({ target: "file", fileName: name });
                      }
                    : undefined
                }
                onOther={
                  notice.kind === "printFailure" && notice.failure.code === "HC-PRINT-006"
                    ? () => {
                        setNotice(null);
                        onSettings();
                      }
                    : undefined
                }
                onClose={() => setNotice(null)}
              />
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}

function SentCard({ notice, onOptions, onShow, onClose }: { notice: SentNotice; onOptions: () => void; onShow: () => void; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-live="polite" data-testid="print-sent" className="relative overflow-hidden rounded-card border border-line-strong bg-surface py-2.5 pr-3 pl-[15px] text-fg shadow-card">
      <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-create" />
      <div className="flex items-start gap-2">
        <span className="mt-px flex text-[18px] text-create">
          <Glyph name="check" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold [overflow-wrap:anywhere]" data-testid="print-sent-headline">
            {notice.headline}
          </p>
          {notice.lines.map((line, i) => (
            <p key={i} className="mt-0.5 text-[12.5px] leading-snug text-muted [overflow-wrap:anywhere]" data-testid="print-sent-line">
              {line}
            </p>
          ))}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap justify-end gap-1.5">
        <Button size="sm" onClick={onOptions} data-testid="print-sent-options">
          {t("steps.print.sent.options")}
        </Button>
        <Button size="sm" onClick={onShow} data-testid="print-sent-show">
          {t("steps.print.sent.show")}
        </Button>
        <Button size="sm" variant="quiet" onClick={onClose} data-testid="print-sent-close">
          {t("steps.print.sent.close")}
        </Button>
      </div>
    </div>
  );
}

function FailureCard({
  notice,
  language,
  onShow,
  onOther,
  onClose,
}: {
  notice: { kind: "printFailure"; failure: PrintFailure } | { kind: "exportFailure"; failure: ExportFailure };
  language: Language;
  onShow?: (() => void) | undefined;
  onOther?: (() => void) | undefined;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const text = notice.kind === "printFailure" ? printFailureText(t, language, notice.failure) : exportFailureText(t, language, notice.failure);
  return (
    <div className="flex items-start gap-2 rounded-card border border-line bg-surface p-2 shadow-card" data-testid="print-failure">
      <ErrorNotice
        className="min-w-0 flex-1"
        headline={text.headline}
        code={text.code}
        details={text.details}
        actions={
          <>
            {onShow ? (
              <Button size="sm" onClick={onShow} data-testid="print-failure-show">
                {t("steps.print.error.showFile")}
              </Button>
            ) : null}
            {onOther ? (
              <Button size="sm" onClick={onOther} data-testid="print-failure-other">
                {t("steps.print.error.otherSlicer")}
              </Button>
            ) : null}
          </>
        }
      />
      <IconButton label={t("common.close")} onClick={onClose} className="flex-none" data-testid="print-failure-close">
        <Glyph name="close" strokeWidth={1.6} />
      </IconButton>
    </div>
  );
}

function OptionsDialog({
  rows,
  selected,
  quality,
  slicer,
  onChange,
  onClose,
  onSettings,
  onOpen,
  busy,
}: {
  rows: ReturnType<typeof printBodyRows>;
  selected: ReadonlySet<string>;
  quality: MeshQuality;
  slicer: SlicerInfo | null;
  onChange: (selected: ReadonlySet<string>, quality: MeshQuality) => void;
  onClose: () => void;
  onSettings: () => void;
  onOpen: () => void;
  busy: boolean;
}) {
  const { t } = useI18n();
  const chosen = rows.filter((r) => selected.has(r.id)).length;
  const none = chosen === 0;
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next, quality);
  };
  const slicerName = slicer?.name ?? "";
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("steps.print.options.title")}
      showClose
      size="md"
      footer={
        <>
          <Button variant="neutral" onClick={onClose} data-testid="print-options-cancel">
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={onOpen} disabled={none || busy} data-testid="print-options-open">
            {t("steps.print.options.open", { slicer: slicerName })}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2.5" data-testid="print-options-dialog">
        <p className="flex flex-wrap items-center gap-1 text-xs text-muted">
          <span>{t("steps.print.options.intro", { slicer: slicerName })}</span>
          <Button variant="quiet" size="sm" className="h-5 px-1 text-[12px] font-semibold text-primary" onClick={onSettings} data-testid="print-options-change">
            {t("steps.print.options.change")}
          </Button>
        </p>
        <div className="flex items-center justify-between border-t border-line pt-1.5">
          <span className="text-xs font-semibold text-fg">{t("steps.print.options.bodies")}</span>
          <span className="flex gap-2">
            <Button variant="quiet" size="sm" className="h-5 px-1 text-[12px] font-semibold text-primary" onClick={() => onChange(new Set(rows.map((r) => r.id)), quality)} data-testid="print-options-all">
              {t("steps.print.options.all")}
            </Button>
            <Button variant="quiet" size="sm" className="h-5 px-1 text-[12px] font-semibold text-primary" onClick={() => onChange(new Set(), quality)} data-testid="print-options-none">
              {t("steps.print.options.none")}
            </Button>
          </span>
        </div>
        <ScrollArea viewportClassName="h-[180px]">
          {rows.map((row) => (
            <div key={row.id} className="flex min-h-[30px] items-center gap-2 py-1 pr-1 pl-1">
              <Checkbox tone="text" checked={selected.has(row.id)} onChange={() => toggle(row.id)} label={row.name} data-testid={`print-body-${row.id}`} />
              <span className="ml-auto flex flex-none items-center gap-1.5 text-xs text-muted">
                {row.colour ? (
                  <span aria-hidden="true" className="inline-block size-3 rounded-full border border-line-strong" style={{ background: row.colour }} />
                ) : (
                  <>
                    <span aria-hidden="true" className="inline-block size-3 rounded-full border border-dashed border-line-strong" />
                    {t("steps.print.options.noColour")}
                  </>
                )}
                {row.hidden ? <span className="rounded-[3px] border border-line-strong px-1.5 text-[11px] leading-4 font-semibold">{t("steps.print.options.hidden")}</span> : null}
              </span>
            </div>
          ))}
        </ScrollArea>
        <p data-testid="print-options-count" role={none ? "alert" : undefined} className={cx("min-h-5 text-xs", none ? "text-destructive" : "text-muted")}>
          {none ? t("steps.print.options.noneSelected") : t("steps.print.options.selected", { selected: chosen, total: rows.length })}
        </p>
        <div className="flex items-center gap-3 border-t border-line pt-2">
          <span className="w-[100px] flex-none text-xs font-medium text-muted">{t("steps.print.options.quality")}</span>
          <Segmented<MeshQuality>
            size="sm"
            label={t("steps.export.mesh.qualityAria")}
            value={quality}
            onChange={(q) => onChange(selected, q)}
            options={MESH_QUALITIES.map((value) => ({ value, label: t(`steps.export.mesh.${value}` as MessageKey), testId: `print-quality-${value}` }))}
          />
        </div>
        <p className="text-xs text-muted">{t(`steps.export.mesh.${quality}Hint` as MessageKey)}</p>
        <p className="rounded-ctl bg-surface-2 px-3 py-2 text-xs text-fg" data-testid="print-options-colours">
          {t("steps.print.options.colours")}
          {slicer?.id === "bambu" ? ` ${t("steps.print.sent.bambu")}` : ""}
        </p>
      </div>
    </Dialog>
  );
}
