// The export dialog "Exportieren": one dialog for every format. Two columns: on the left the list of formats (3MF, STL, OBJ, STEP, IGES, DXF and
// the bill of materials as CSV), on the right the choice of bodies and components (a component's box chooses all its bodies), or for DXF the
// choice of the sketch in the same row style as the formats; under them the options of the chosen format (mesh quality, CSV separator, or a line
// on what the file holds) and the file name the system's save dialog starts with. "Exportieren…" builds the file through the command export.run, which hands it to the
// desktop program; the program shows the save dialog and writes. The dialog never knows a path. A failure stays in the dialog as an error notice
// with its code, details and "Erneut versuchen". ExportView is the drawn part (props only, tested by static markup); ExportDialog holds the
// state; ExportHost is what the main window mounts once: it opens the dialog on the window event of materials/dialog-events.ts.
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { answerReading } from "../../commands/dialog-request.ts";
import { OPEN_EXPORT_EVENT, type OpenExportRequest } from "../../materials/dialog-events.ts";
import { CSV_SEPARATORS, type CsvSeparator } from "../../export/csv-text.ts";
import { exportableSketches, type ExportSketch } from "../../export/engine-export.ts";
import { suggestedFileName } from "../../export/export-file.ts";
import { EXPORT_FORMAT_IDS, MESH_QUALITIES, type ExportFormatId, type MeshQuality } from "../../files/export-types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { MessageKey } from "../../i18n/types.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { Button } from "../../ui/Button.tsx";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { ErrorNotice } from "../../ui/ErrorNotice.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { setHelpDialogOpen } from "../../help/dialog-open.ts";
import {
  canExport,
  chooseAll,
  chooseNone,
  componentState,
  exportRows,
  extensionOf,
  failureOf,
  failureText,
  initialDraft,
  isMeshFormat,
  isSketchFormat,
  runParams,
  toggleBody,
  toggleComponent,
  withoutMissing,
  withSketch,
  type CheckState,
  type ExportComponentRow,
  type ExportDraft,
  type ExportFailure,
  type ExportFailureText,
  type ExportPreset,
} from "./export-model.ts";
import { readLastExportFormat, rememberExportFormat } from "./export-last-format.ts";
import { useDocument, useModelView } from "./hooks.ts";

export interface ExportActions {
  onFormat: (format: ExportFormatId) => void;
  onBody: (id: string) => void;
  onComponent: (row: ExportComponentRow) => void;
  onAll: () => void;
  onNone: () => void;
  onSeparator: (separator: CsvSeparator) => void;
  onBom: (on: boolean) => void;
  onQuality: (quality: MeshQuality) => void;
  onSketch: (id: string) => void;
  onRetry: () => void;
  /** Takes the failure notice away. */
  onDismiss: () => void;
}

export interface ExportViewProps {
  rows: readonly ExportComponentRow[];
  /** The sketches a DXF file can hold (solved in the model), in timeline order. */
  sketches: readonly ExportSketch[];
  draft: ExportDraft;
  /** The file name the save dialog starts with. */
  fileName: string;
  /** The save dialog is open: nothing can be changed. */
  busy: boolean;
  /** The name of the file written last, or null. */
  savedName: string | null;
  /** How many mesh bodies the last STEP or IGES file left out. */
  savedSkipped?: number;
  failure: ExportFailureText | null;
  actions: ExportActions;
}

/** A section heading in the style of the dialog: a thin line above, a tinted bar with the accent line on its left edge, an optional action at the right. */
export function SectionHead({ children, right, className }: { children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div
      className={cx(
        "relative flex min-h-[26px] items-center justify-between border-t border-line bg-surface-2 py-0.5 pr-2 pl-3.5 text-xs font-semibold text-fg",
        "before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']",
        className,
      )}
    >
      {children}
      {right}
    </div>
  );
}

/** One row of a single choice (a format, a sketch): the radio dot, the label, a line under it; the active row tinted with the accent line on its left edge. */
export function ChoiceRow({
  active,
  busy,
  testId,
  onPick,
  onKeyDown,
  children,
  hint,
}: {
  active: boolean;
  busy: boolean;
  testId: string;
  onPick: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  children: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div
      role="radio"
      tabIndex={active ? 0 : -1}
      aria-checked={active}
      data-testid={testId}
      onClick={() => !busy && onPick()}
      onKeyDown={(event) => !busy && onKeyDown(event)}
      className={cx(
        "relative flex cursor-pointer items-start gap-2.5 py-2 pr-2.5 pl-3.5 text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
        "before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']",
        active ? "bg-primary-soft font-semibold before:block" : "font-medium before:hidden hover:bg-surface-2",
      )}
    >
      <span aria-hidden="true" className={cx("mt-0.5 grid size-4 flex-none place-items-center rounded-full border-[1.5px]", active ? "border-primary" : "border-line-strong")}>
        {active ? <span className="size-2 rounded-full bg-primary" /> : null}
      </span>
      <span className="min-w-0">
        <span className="[overflow-wrap:anywhere]">{children}</span>
        {hint ? <span className="mt-0.5 block text-[11px] font-medium text-muted">{hint}</span> : null}
      </span>
    </div>
  );
}

/** Arrow keys move through a list of single choices (wrapping), Enter and Space take the focused one. */
export function choiceKeys<T extends string>(event: KeyboardEvent<HTMLDivElement>, ids: readonly T[], index: number, pick: (id: T) => void, testId: (id: T) => string): void {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    pick(ids[index]!);
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const next = ids[(index + (event.key === "ArrowDown" ? 1 : -1) + ids.length) % ids.length]!;
    pick(next);
    event.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-testid="${testId(next)}"]`)?.focus();
  }
}

/** A checkbox that can also stand for "some": the box shows a dash and a screen reader hears "mixed". */
function StateCheckbox({ state, label, onChange, testId }: { state: CheckState; label: ReactNode; onChange: () => void; testId: string }) {
  return (
    <label className="relative inline-flex min-w-0 cursor-pointer items-center gap-2.5 text-[13px] font-semibold text-fg select-none">
      <input
        type="checkbox"
        data-testid={testId}
        checked={state === "on"}
        aria-checked={state === "mixed" ? "mixed" : state === "on"}
        onChange={onChange}
        className="peer absolute top-1/2 left-0 m-0 size-[18px] -translate-y-1/2 cursor-pointer appearance-none opacity-0"
      />
      <span
        className={cx(
          "grid size-[18px] flex-none place-items-center rounded-ctl border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary",
          state === "off" ? "border-line-strong bg-surface" : "border-primary bg-primary",
        )}
      >
        {state === "on" ? <Glyph name="check" size={14} className="text-on-primary" /> : state === "mixed" ? <span className="h-[2px] w-2 bg-on-primary" /> : null}
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
    </label>
  );
}

export function ExportView({ rows, sketches, draft, fileName, busy, savedName, savedSkipped = 0, failure, actions }: ExportViewProps) {
  const { t } = useI18n();
  const total = rows.reduce((n, c) => n + c.bodies.length, 0);
  const chosen = rows.reduce((n, c) => n + c.bodies.filter((b) => draft.selected.has(b.id)).length, 0);
  const none = chosen === 0;
  const formatName = t(`steps.export.formats.${draft.format}.name` as MessageKey);
  const sketchFormat = isSketchFormat(draft.format);
  const sketchIds = sketches.map((s) => s.id);
  const savedText =
    savedName === null
      ? ""
      : savedSkipped > 0
        ? t(savedSkipped === 1 ? "steps.export.savedSkippedOne" : "steps.export.savedSkipped", { name: savedName, count: savedSkipped })
        : t("steps.export.saved", { name: savedName });

  return (
    <div className="flex flex-col gap-3" data-testid="export-dialog">
      <div className="flex gap-[18px]">
        <div className="flex w-[300px] flex-none flex-col">
          <SectionHead>{t("steps.export.formatHeading")}</SectionHead>
          <div role="radiogroup" aria-label={t("steps.export.formatHeading")} className="mt-1.5">
            {EXPORT_FORMAT_IDS.map((id, index) => (
              <ChoiceRow
                key={id}
                active={draft.format === id}
                busy={busy}
                testId={`export-format-${id}`}
                onPick={() => actions.onFormat(id)}
                onKeyDown={(event) => choiceKeys(event, EXPORT_FORMAT_IDS, index, actions.onFormat, (next) => `export-format-${next}`)}
                hint={t(`steps.export.formats.${id}.description` as MessageKey)}
              >
                {t(`steps.export.formats.${id}.name` as MessageKey)}{" "}
                <span className="mono ml-1 inline-flex h-[18px] items-center rounded-ctl border border-line bg-bg px-1.5 text-[11px] font-semibold">{extensionOf(id)}</span>
              </ChoiceRow>
            ))}
          </div>
        </div>

        {/* The right column holds the list (bodies, or sketches for DXF) and under it the options, the suggested name and the status line, so the long format list on
            the left does not push them out of the dialog. */}
        <div className="flex min-w-0 flex-1 flex-col">
          {sketchFormat ? (
            <>
              <SectionHead>{t("steps.export.sketchHeading")}</SectionHead>
              <ScrollArea className="mt-1.5" viewportClassName="max-h-[300px] min-h-[160px]">
                <div role="radiogroup" aria-label={t("steps.export.sketchHeading")}>
                  {sketches.map((sketch, index) => (
                    <ChoiceRow
                      key={sketch.id}
                      active={draft.sketch === sketch.id}
                      busy={busy}
                      testId={`export-sketch-${sketch.id}`}
                      onPick={() => actions.onSketch(sketch.id)}
                      onKeyDown={(event) => choiceKeys(event, sketchIds, index, actions.onSketch, (next) => `export-sketch-${next}`)}
                    >
                      {sketch.name}
                    </ChoiceRow>
                  ))}
                </div>
              </ScrollArea>
              <p
                data-testid="export-count"
                role={sketches.length === 0 ? "alert" : undefined}
                className={cx("mt-1.5 min-h-5 text-xs", sketches.length === 0 ? "text-destructive" : "text-muted")}
              >
                {sketches.length === 0 ? t("steps.export.noSketches") : null}
              </p>
            </>
          ) : (
            <>
              <SectionHead
                right={
                  <span className="flex gap-2">
                    <Button variant="quiet" size="sm" className="h-5 px-1 text-[12px] font-semibold text-primary" disabled={busy} onClick={actions.onAll} data-testid="export-all">
                      {t("steps.export.all")}
                    </Button>
                    <Button
                      variant="quiet"
                      size="sm"
                      className="h-5 px-1 text-[12px] font-semibold text-primary"
                      disabled={busy}
                      onClick={actions.onNone}
                      data-testid="export-none"
                    >
                      {t("steps.export.none")}
                    </Button>
                  </span>
                }
              >
                {t("steps.export.bodiesHeading")}
              </SectionHead>
              <ScrollArea className="mt-1.5" viewportClassName="max-h-[300px] min-h-[160px]">
                {rows.map((component) => {
                  const n = component.within.filter((id) => draft.selected.has(id)).length;
                  // Deep nesting keeps room for the names: the rows move in for the first levels only.
                  const indent = Math.min(component.level, 8) * 16;
                  return (
                    <div key={component.id} className="mb-1.5" style={{ paddingLeft: indent }} data-level={component.level} data-testid={`export-component-row-${component.id}`}>
                      <div className="flex min-h-[30px] items-center gap-1.5 px-1">
                        <span aria-hidden="true" className="flex text-[15px] text-muted">
                          <Glyph name="component" strokeWidth={1.8} />
                        </span>
                        <StateCheckbox
                          state={componentState(component, draft.selected)}
                          label={component.name}
                          onChange={() => !busy && actions.onComponent(component)}
                          testId={`export-component-${component.id}`}
                        />
                        <span className="ml-auto flex-none text-xs font-medium text-muted">
                          {t("steps.export.componentCount", {
                            selected: n,
                            total: component.within.length,
                          })}
                        </span>
                      </div>
                      {component.bodies.map((body) => (
                        <div key={body.id} className="flex min-h-[30px] items-center py-1 pr-1 pl-[34px]">
                          <Checkbox
                            tone="text"
                            checked={draft.selected.has(body.id)}
                            disabled={busy}
                            data-testid={`export-body-${body.id}`}
                            onChange={() => actions.onBody(body.id)}
                            label={
                              <>
                                {body.name}
                                {body.hidden ? (
                                  <span className="ml-2 rounded-[3px] border border-line-strong px-1.5 text-[11px] leading-4 font-semibold text-muted">
                                    {t("steps.export.hidden")}
                                  </span>
                                ) : null}
                              </>
                            }
                          />
                        </div>
                      ))}
                    </div>
                  );
                })}
              </ScrollArea>
              <p data-testid="export-count" role={none ? "alert" : undefined} className={cx("mt-1.5 min-h-5 text-xs", none ? "text-destructive" : "text-muted")}>
                {total === 0 ? t("steps.export.noBodies") : none ? t("steps.export.noneSelected") : t("steps.export.selected", { selected: chosen, total })}
              </p>
            </>
          )}

          <div className="mt-1.5 flex flex-col gap-3">
            <SectionHead>{t("steps.export.optionsHeading", { format: formatName })}</SectionHead>
            <div className="flex min-h-[64px] flex-col gap-2.5" data-testid="export-options">
              {draft.format === "bom-csv" ? (
                <>
                  <div className="flex items-center gap-3">
                    <span className="w-[100px] flex-none text-xs font-medium text-muted">{t("steps.export.csv.separator")}</span>
                    <Segmented<CsvSeparator>
                      size="sm"
                      label={t("steps.export.csv.separatorAria")}
                      value={draft.separator}
                      onChange={actions.onSeparator}
                      options={CSV_SEPARATORS.map((value) => ({
                        value,
                        label: t(`steps.export.csv.${value}` as MessageKey),
                        testId: `export-separator-${value}`,
                        disabled: busy,
                      }))}
                    />
                  </div>
                  <Checkbox checked={draft.bom} disabled={busy} onChange={actions.onBom} label={t("steps.export.csv.bom")} data-testid="export-bom" />
                </>
              ) : isMeshFormat(draft.format) ? (
                <>
                  <div className="flex items-center gap-3">
                    <span className="w-[100px] flex-none text-xs font-medium text-muted">{t("steps.export.mesh.quality")}</span>
                    <Segmented<MeshQuality>
                      size="sm"
                      label={t("steps.export.mesh.qualityAria")}
                      value={draft.quality}
                      onChange={actions.onQuality}
                      options={MESH_QUALITIES.map((value) => ({
                        value,
                        label: t(`steps.export.mesh.${value}` as MessageKey),
                        testId: `export-quality-${value}`,
                        disabled: busy,
                      }))}
                    />
                  </div>
                  <p className="text-xs text-muted" data-testid="export-quality-hint">
                    {t(`steps.export.mesh.${draft.quality}Hint` as MessageKey)} {t("steps.export.mesh.unit")}
                  </p>
                </>
              ) : (
                <p className="text-xs text-muted" data-testid="export-note">
                  {t(draft.format === "dxf" ? "steps.export.dxf.note" : draft.format === "iges" ? "steps.export.cad.noteIges" : "steps.export.cad.note")}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs text-muted">
              <span>{t("steps.export.suggestedName")}</span>
              <span className="mono text-xs text-fg" data-testid="export-name">
                {fileName}
              </span>
            </div>
            {/* The line for "waiting" and "saved" keeps its room from the start (every text it can show takes room as an invisible copy), so the buttons under the dialog never
          move; a failure is rare and lies over the lower part of the dialog (below), like the notice of the management dialog. */}
            <div data-testid="export-status">
              <div className="grid text-xs">
                <p aria-hidden="true" className="invisible col-start-1 row-start-1">
                  {t("steps.export.waiting")}
                </p>
                <p aria-hidden="true" className="invisible col-start-1 row-start-1">
                  {t("steps.export.saved", { name: fileName })}
                </p>
                {savedSkipped > 0 ? (
                  <p aria-hidden="true" className="invisible col-start-1 row-start-1">
                    {savedText}
                  </p>
                ) : null}
                {busy ? (
                  <p role="status" data-testid="export-waiting" className="col-start-1 row-start-1 text-muted">
                    {t("steps.export.waiting")}
                  </p>
                ) : savedName !== null ? (
                  <p role="status" data-testid="export-saved" className="col-start-1 row-start-1 font-medium text-fg">
                    {savedText}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
          {/* Sticky, without a height of its own: the notice stands at the lower edge of what the dialog shows, also when the dialog scrolls, and moves nothing. */}
          {failure ? (
            <div className="sticky bottom-0 z-20 mt-auto h-0">
              <div className="absolute inset-x-0 bottom-0">
                <ErrorNotice
                  data-testid="export-failure"
                  headline={failure.headline}
                  code={failure.code}
                  details={failure.details}
                  close={{ label: t("common.closeNotice", { name: failure.headline }), onClick: actions.onDismiss, testId: "export-failure-close" }}
                  actions={
                    <Button variant="neutral" onClick={actions.onRetry} data-testid="export-retry">
                      {t("common.retry")}
                    </Button>
                  }
                />
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

interface ExportDialogProps {
  open: boolean;
  onClose: () => void;
  model: HalfCubeModelImpl;
  preset: ExportPreset;
}

export function ExportDialog({ open, onClose, model, preset }: ExportDialogProps) {
  const { t, language } = useI18n();
  const doc = useDocument(model);
  const view = useModelView(model);
  const rows = useMemo(() => exportRows(doc, view), [doc, view]);
  const sketches = useMemo(() => exportableSketches(doc, view), [doc, view]);
  // The dialog starts with the format of the last successful export (unless the opening request names one, or the document cannot write it).
  const [state, setState] = useState<ExportDraft>(() => initialDraft(rows, language, preset, sketches, readLastExportFormat()));
  // A body that went away while the dialog is open is not exported any more; a sketch that failed or went is replaced by the first one.
  const draft = useMemo(() => withSketch(withoutMissing(state, rows), sketches), [state, rows, sketches]);
  const [busy, setBusy] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [savedSkipped, setSavedSkipped] = useState(0);
  const [failure, setFailure] = useState<ExportFailure | null>(null);

  // A DXF file is named after its sketch, every other format after the kind of content.
  const sketchName = isSketchFormat(draft.format) ? sketches.find((s) => s.id === draft.sketch)?.name : undefined;
  const fileName = useMemo(
    () => suggestedFileName(doc, sketchName ?? t(`steps.export.formats.${draft.format}.fileKind` as MessageKey), extensionOf(draft.format)),
    [doc, draft.format, sketchName, t],
  );
  const failureView = useMemo(() => (failure ? failureText(t, language, failure) : null), [failure, t, language]);

  const change = useCallback((next: (d: ExportDraft) => ExportDraft) => {
    setState((d) => next(d));
    setSavedName(null);
    setFailure(null);
  }, []);

  const run = useCallback(async () => {
    if (busy || !canExport(draft, rows)) return;
    setBusy(true);
    setFailure(null);
    setSavedName(null);
    try {
      const answer = await model.commands.run("export.run", runParams(draft, rows, fileName));
      if (answer.ok) {
        const result = answer.result as {
          saved?: boolean;
          name?: string;
          skipped?: unknown;
        };
        if (result.saved === true && typeof result.name === "string") {
          // Only a file that was really written counts: a cancelled save dialog or a failure leaves the remembered format as it was.
          rememberExportFormat(draft.format);
          setSavedName(result.name);
          setSavedSkipped(Array.isArray(result.skipped) ? result.skipped.length : 0);
        }
      } else {
        setFailure(failureOf(answer.error));
      }
    } finally {
      setBusy(false);
    }
  }, [busy, draft, rows, fileName, model]);

  const actions: ExportActions = {
    onFormat: (format) => change((d) => ({ ...d, format })),
    onBody: (id) => change((d) => toggleBody(d, id)),
    onComponent: (row) => change((d) => toggleComponent(d, row)),
    onAll: () => change((d) => chooseAll(d, rows)),
    onNone: () => change((d) => chooseNone(d)),
    onSeparator: (separator) => change((d) => ({ ...d, separator })),
    onBom: (bom) => change((d) => ({ ...d, bom })),
    onQuality: (quality) => change((d) => ({ ...d, quality })),
    onSketch: (sketch) => change((d) => ({ ...d, sketch })),
    onRetry: () => void run(),
    onDismiss: () => setFailure(null),
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={t("steps.export.title")}
      showClose
      closeTestId="export-close"
      size="xl"
      footer={
        <>
          <Button variant="neutral" onClick={onClose} disabled={busy} data-testid="export-cancel">
            {savedName !== null ? t("common.close") : t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void run()} disabled={!canExport(draft, rows)} loading={busy} data-testid="export-run">
            {t("steps.export.run")}
          </Button>
        </>
      }
    >
      <ExportView
        rows={rows}
        sketches={sketches}
        draft={draft}
        fileName={fileName}
        busy={busy}
        savedName={savedName}
        savedSkipped={savedSkipped}
        failure={failureView}
        actions={actions}
      />
    </Dialog>
  );
}

/** The dialog as the main window hosts it: opened by the window event of materials/dialog-events.ts (the File menu entry and the command export.open). */
export function ExportHost({ model }: { model: HalfCubeModelImpl }) {
  const [open, setOpen] = useState(false);
  // Every opening starts a fresh dialog (the key), so nothing of an earlier choice stays.
  const [session, setSession] = useState(0);
  const [preset, setPreset] = useState<ExportPreset>({});
  useEffect(() => {
    setHelpDialogOpen("exporting", open);
    return () => setHelpDialogOpen("exporting", false);
  }, [open]);
  useEffect(() => {
    const onOpen = (event: Event) => {
      const request = (event as CustomEvent<OpenExportRequest>).detail;
      // A dialog or a function (an extrusion) that holds the preview owns the document until it is confirmed or cancelled.
      if (!answerReading(request, model.commands.workspace)) return;
      setPreset({ format: request.format, bodies: request.bodies });
      setSession((n) => n + 1);
      setOpen(true);
    };
    window.addEventListener(OPEN_EXPORT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EXPORT_EVENT, onOpen);
  }, [model]);
  const close = useCallback(() => setOpen(false), []);
  // Nothing is mounted (and the dialog follows no document changes) until the first opening.
  return session === 0 ? null : <ExportDialog key={session} open={open} onClose={close} model={model} preset={preset} />;
}
