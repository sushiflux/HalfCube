// The import dialog "Importieren": one dialog for STEP, IGES, 3MF, STL and OBJ files, in the size and build of "Exportieren". On the left the file, the target (the
// open document, or a new one) and the unit with the size; on the right the content of the file, the structure and the list of what the reading found. The
// file is read by the engine when the dialog opens, so everything shown is what the file holds; only "Importieren" takes it over, as one undo step in the open
// document or as a new document. Nothing is repaired or recognised. ImportView is the drawn part (props only, tested by static markup); ImportDialog holds the
// state; ImportHost is what the main window mounts once: it opens the dialog on the window event of materials/dialog-events.ts.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { refuse } from "../../commands/dialog-request.ts";
import { OPEN_IMPORT_EVENT, type OpenImportRequest } from "../../materials/dialog-events.ts";
import type { FileFlow, ImportSource } from "../../files/flow.ts";
import { detectImportKind, type ImportKind } from "../../files/import.ts";
import {
  MESH_UNIT_CHOICES,
  MM_PER_FILE_UNIT,
  buildImport,
  contentOf,
  defaultTarget,
  factorText,
  isMeshRead,
  joinedFaces,
  mismatchOf,
  readImport,
  readSizeMm,
  remarksIn,
  reportOf,
  sizeText,
  sizeWarning,
  suggestedMeshUnit,
  unitOfRead,
  type ImportRead,
  type ImportTarget,
  type MeshUnitChoice,
} from "../../files/import-model.ts";
import { problemFromImport, problemText, type FileProblem } from "../../files/problem.ts";
import { formatBytes } from "../../files/when.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { MessageKey } from "../../i18n/types.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { MAX_DOCUMENT_MESH_BYTES } from "../../model/meshes.ts";
import { tooManyMeshBytes } from "../../steps/meshImport/file.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { ErrorNotice } from "../../ui/ErrorNotice.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { ChoiceRow, SectionHead, choiceKeys } from "./ExportDialog.tsx";
import { useDocument } from "./hooks.ts";

const TARGETS: readonly ImportTarget[] = ["insert", "new"];
const LAYOUTS = ["keep", "one", "flat"] as const;
type Layout = (typeof LAYOUTS)[number];

/** What the dialog knows about the file: it is being read, was read, or cannot be read. */
export type ImportPhase = { kind: "reading" } | { kind: "ready"; file: ImportKind; read: ImportRead } | { kind: "failed"; file: ImportKind | null; problem: FileProblem };

export interface ImportDraft {
  target: ImportTarget;
  /** The unit the user chose for a file that names none; null: not chosen, the suggested one counts. */
  meshUnit: MeshUnitChoice | null;
}

export interface ImportActions {
  onOtherFile: () => void;
  onTarget: (target: ImportTarget) => void;
  onUnit: (unit: MeshUnitChoice) => void;
}

export interface ImportViewProps {
  source: ImportSource;
  phase: ImportPhase;
  draft: ImportDraft;
  /** A file is being chosen or the import runs: nothing can be changed. */
  busy: boolean;
  /** The import was refused after the button: its words (the problem of the file flow, or a text of the dialog). */
  failure: { headline: string; code: string; text: string } | null;
  actions: ImportActions;
}

const FORMAT_NAME: Record<ImportKind, string> = { step: "STEP", iges: "IGES", "3mf": "3MF", stl: "STL", obj: "OBJ" };

/** The unit in effect for an STL or OBJ file: the user's choice, else the suggestion for the size. */
function meshUnitOf(read: ImportRead, draft: ImportDraft): MeshUnitChoice {
  if (draft.meshUnit !== null) return draft.meshUnit;
  return read.kind === "stl" || read.kind === "obj" ? suggestedMeshUnit(read.facts.bbox) : "mm";
}

function Kv({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <>
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className="m-0 min-w-0 text-[13px] [overflow-wrap:anywhere]" data-testid={testId}>
        {children}
      </dd>
    </>
  );
}

export function ImportView({ source, phase, draft, busy, failure, actions }: ImportViewProps) {
  const { t, language } = useI18n();
  const read = phase.kind === "ready" ? phase.read : null;
  const fileKind = phase.kind === "reading" ? null : phase.file;
  const unit = read ? meshUnitOf(read, draft) : "mm";
  const fallback = (n: number) => t("files.import.bodyName", { n });
  const mismatch = fileKind ? mismatchOf(source.displayName, fileKind) : null;
  const bodies = read ? contentOf(read, source.displayName, fallback) : [];
  const mesh = read ? isMeshRead(read) : false;
  const report = read
    ? reportOf(read, {
        fileName: source.displayName,
        meshUnit: unit,
        unitChosen: draft.meshUnit !== null,
        language,
        unitName: (u) => t(`steps.import.units.${u}` as MessageKey),
        fallback,
      })
    : [];
  const remarks = remarksIn(report);
  const size = read ? readSizeMm(read, unit) : null;
  const named = read ? unitOfRead(read) : null;
  const namedId = named?.id ?? null;
  const meshNoUnit = read !== null && (read.kind === "stl" || read.kind === "obj");
  const assemblies = read && (read.kind === "step" || read.kind === "iges") ? read.facts.assemblies : 0;
  const detail = !read
    ? ""
    : read.kind === "stl" || read.kind === "obj" || read.kind === "3mf"
      ? t("steps.import.triangles", { count: new Intl.NumberFormat(language).format(read.facts.triangleCount) })
      : (read.facts.schema ?? "");
  const bodyCount = bodies.length;

  const unitNote = (): string => {
    if (!read || size === null) return "";
    const warning = sizeWarning(size);
    const name = t(`steps.import.units.${unit}` as MessageKey);
    const why = meshNoUnit ? t(draft.meshUnit !== null ? "steps.import.unitChosenNote" : "steps.import.unitGuessNote", { unit: name }) : named === null ? t("steps.import.unitAssumedNote") : "";
    const unusual = warning === null ? "" : t(warning === "big" ? "steps.import.sizeBigNote" : "steps.import.sizeSmallNote");
    return [why, unusual].filter((x) => x !== "").join(" ");
  };
  const warnUnit = size !== null && sizeWarning(size) !== null;

  return (
    <div className="flex flex-col gap-3" data-testid="import-dialog">
      <div className="flex gap-[18px]">
        {/* Left: the file, the target, the unit and the size. */}
        <div className="flex w-[300px] flex-none flex-col">
          <SectionHead>{t("steps.import.fileHeading")}</SectionHead>
          <div className="mt-1.5 flex items-start gap-2.5 rounded-card border border-line p-2.5">
            <span aria-hidden="true" className="mt-0.5 flex text-[20px] text-muted">
              <Glyph name="fileImport" strokeWidth={1.6} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold [overflow-wrap:anywhere]" data-testid="import-file-name">
                {source.displayName}
              </span>
              <span className="block text-[11px] font-medium text-muted" data-testid="import-file-detail">
                {formatBytes(source.bytes.byteLength, language)}
                {detail !== "" ? ` · ${detail}` : ""}
              </span>
            </span>
            <Button variant="neutral" size="sm" disabled={busy} onClick={actions.onOtherFile} data-testid="import-other-file">
              {t("steps.import.otherFile")}
            </Button>
          </div>
          <dl className="mt-2 mb-0 grid grid-cols-[88px_1fr] items-center gap-x-3 gap-y-1 px-1">
            <Kv label={t("steps.import.format")} testId="import-format">
              {phase.kind === "reading" ? (
                <span className="text-muted">{t("steps.import.reading")}</span>
              ) : fileKind === null ? (
                <span className="inline-flex h-[18px] items-center rounded-ctl border border-destructive px-1.5 text-[11px] font-semibold text-destructive">{t("steps.import.notRecognised")}</span>
              ) : (
                <>
                  <span className="mono inline-flex h-[18px] items-center rounded-ctl border border-line bg-bg px-1.5 text-[11px] font-semibold">{FORMAT_NAME[fileKind]}</span>{" "}
                  <span className="text-[12px] text-muted">{t("steps.import.detected")}</span>
                </>
              )}
            </Kv>
          </dl>
          {/* The room of the extension note is kept from the start, so it moves nothing when it comes. */}
          <p data-testid="import-mismatch" className="mt-1 mb-0 min-h-[34px] px-1 text-[12px] text-warning">
            {mismatch ? t("steps.import.extensionMismatch", { extension: mismatch.extension, kind: t(`steps.import.kindNames.${mismatch.kind}` as MessageKey) }) : null}
          </p>

          <SectionHead>{t("steps.import.targetHeading")}</SectionHead>
          <div role="radiogroup" aria-label={t("steps.import.targetHeading")} className="mt-1.5">
            {TARGETS.map((target, index) => (
              <ChoiceRow
                key={target}
                active={draft.target === target}
                busy={busy}
                testId={`import-target-${target}`}
                onPick={() => actions.onTarget(target)}
                onKeyDown={(event) => choiceKeys(event, TARGETS, index, actions.onTarget, (next) => `import-target-${next}`)}
                hint={t(target === "insert" ? "steps.import.targetInsertHint" : "steps.import.targetNewHint")}
              >
                {t(target === "insert" ? "steps.import.targetInsert" : "steps.import.targetNew")}
              </ChoiceRow>
            ))}
          </div>

          <SectionHead className="mt-3">{t("steps.import.unitHeading")}</SectionHead>
          <div className="mt-1.5 min-h-[170px] px-1" data-testid="import-unit">
            {read === null || size === null ? (
              <p className="m-0 text-[12px] text-muted">{phase.kind === "reading" ? t("steps.import.reading") : t("steps.import.noUnit")}</p>
            ) : meshNoUnit ? (
              <>
                <div className="flex items-center gap-3">
                  <span className="w-[88px] flex-none text-[12px] text-muted">{t("steps.import.unitLabel")}</span>
                  <Segmented<MeshUnitChoice>
                    size="sm"
                    dense
                    label={t("steps.import.unitChoice")}
                    value={unit}
                    onChange={actions.onUnit}
                    options={MESH_UNIT_CHOICES.map((u) => ({ value: u, label: t(`steps.import.unitButtons.${u}` as MessageKey), tip: t(`steps.import.units.${u}` as MessageKey), testId: `import-unit-${u}` }))}
                  />
                </div>
                <dl className="mt-2 mb-0 grid grid-cols-[88px_1fr] gap-x-3 gap-y-1">
                  <Kv label={t("steps.import.size")} testId="import-size">
                    <span className="mono text-[12px]">{sizeText(size, language)} mm</span>
                  </Kv>
                </dl>
              </>
            ) : (
              <dl className="m-0 grid grid-cols-[88px_1fr] gap-x-3 gap-y-1.5">
                <Kv label={t("steps.import.unitInFile")} testId="import-unit-file">
                  {named === null ? (
                    <b className="font-semibold">{t("steps.import.unitMillimetres")}</b>
                  ) : (
                    <>
                      <b className="font-semibold">{named.id !== null ? t(`steps.import.unitShort.${named.id}` as MessageKey) : named.raw}</b>{" "}
                      <span className="text-[12px] text-muted">{t(named.id !== null ? "steps.import.unitFromFile" : "steps.import.unitUnknownToUs")}</span>
                    </>
                  )}
                </Kv>
                <Kv label={t("steps.import.unitInApp")} testId="import-unit-app">
                  <b className="font-semibold">{t("steps.import.unitMillimetres")}</b>{" "}
                  <span className="text-[12px] text-muted">
                    {namedId !== null && namedId !== "mm"
                      ? t("steps.import.factorTimes", { factor: factorText(MM_PER_FILE_UNIT[namedId], language) })
                      : t("steps.import.factorOne")}
                  </span>
                </Kv>
                <Kv label={t("steps.import.size")} testId="import-size">
                  <span className="mono text-[12px]">{sizeText(size, language)} mm</span>
                  {namedId !== null && namedId !== "mm" ? (
                    <span className="mono block text-[11px] text-muted">
                      {t("steps.import.sizeInFile", { size: sizeText(size.map((n) => n / MM_PER_FILE_UNIT[namedId]), language), unit: t(`steps.import.unitShort.${namedId}` as MessageKey) })}
                    </span>
                  ) : null}
                </Kv>
              </dl>
            )}
            <p data-testid="import-unit-note" className={cx("mt-1.5 mb-0 min-h-[68px] text-[12px]", warnUnit ? "text-warning" : "text-muted")}>
              {unitNote()}
            </p>
          </div>
        </div>

        {/* Right: the content, the structure and what the reading found. Its height is fixed, so a failure in place of the content moves nothing. */}
        <div className="flex min-h-[560px] min-w-0 flex-1 flex-col" data-testid="import-right">
          {phase.kind === "failed" ? (
            <ImportFailure problem={phase.problem} />
          ) : (
            <>
              <SectionHead right={<span className="text-[11px] font-medium text-muted">{read ? t(mesh ? (bodyCount === 1 ? "steps.import.countMeshBodiesOne" : "steps.import.countMeshBodies") : bodyCount === 1 ? "steps.import.countBodiesOne" : "steps.import.countBodies", { count: bodyCount }) : ""}</span>}>
                {t("steps.import.contentHeading")}
              </SectionHead>
              <ScrollArea className="mt-1.5 rounded-card border border-line" viewportClassName="h-[168px]" data-testid="import-content">
                {phase.kind === "reading" ? (
                  <p className="m-0 p-3 text-[12px] text-muted" role="status">
                    {t("steps.import.reading")}
                  </p>
                ) : (
                  bodies.map((body, index) => (
                    <div key={`${index}-${body.name}`} className="flex min-h-[30px] items-center gap-2 border-b border-line px-2.5 py-1 text-[13px] last:border-b-0" data-testid="import-body">
                      <span aria-hidden="true" className="flex text-[15px] text-muted">
                        <Glyph name={body.mesh ? "bodyMesh" : "body"} strokeWidth={1.8} />
                      </span>
                      {body.colour !== undefined ? (
                        <i aria-hidden="true" className="size-2.5 flex-none rounded-full border border-line-strong" style={{ background: body.colour }} />
                      ) : (
                        <i aria-hidden="true" className="size-2.5 flex-none rounded-full border border-dashed border-line-strong" />
                      )}
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                        {body.name}
                        {body.colour === undefined ? <span className="sr-only"> ({t("steps.import.noColour")})</span> : null}
                      </span>
                      {body.mesh ? <span className="flex-none rounded-[3px] border border-line-strong px-1.5 text-[11px] leading-4 font-semibold text-muted">{t("steps.import.meshTag")}</span> : null}
                      {body.faulty ? (
                        <span role="img" aria-label={t(body.mesh ? "steps.import.openTip" : "steps.import.faultyTip")} className="flex flex-none text-[15px] text-warning">
                          <Glyph name="warning" strokeWidth={1.8} />
                        </span>
                      ) : null}
                    </div>
                  ))
                )}
              </ScrollArea>

              <div className="mt-2 flex min-h-7 items-center gap-3" data-testid="import-layout">
                <span className="w-[88px] flex-none text-[12px] text-muted">{t("steps.import.layoutLabel")}</span>
                <Segmented<Layout>
                  size="sm"
                  dense
                  label={t("steps.import.layoutLabel")}
                  value="flat"
                  onChange={() => undefined}
                  options={LAYOUTS.map((layout) => ({
                    value: layout,
                    label: t(`steps.import.layout.${layout}` as MessageKey),
                    testId: `import-layout-${layout}`,
                    ...(layout === "flat" ? {} : { disabled: true, hint: t(mesh ? "steps.import.layoutMeshNote" : "steps.import.layoutLocked") }),
                  }))}
                />
              </div>
              <p data-testid="import-layout-note" className="mt-1 mb-0 min-h-[34px] text-[12px] text-muted">
                {read === null ? null : mesh ? t("steps.import.layoutMeshNote") : assemblies > 0 ? t("steps.import.layoutAssemblyNote", { count: assemblies }) : t("steps.import.layoutFlatNote")}
              </p>
              <div
                className="relative mt-1 min-h-[52px] bg-surface-2 py-2 pr-3 pl-3.5 text-[12px] before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']"
                data-testid="import-note"
              >
                {read === null ? null : mesh ? t("steps.import.noteMesh") : t("steps.import.noteCad")}
              </div>

              <SectionHead
                className="mt-2"
                right={
                  <span className="text-[11px] font-medium text-muted" data-testid="import-report-count">
                    {read === null ? "" : remarks === 0 ? t("steps.import.reportCountNone") : t(remarks === 1 ? "steps.import.reportCountOne" : "steps.import.reportCount", { count: remarks })}
                  </span>
                }
              >
                {t("steps.import.reportHeading")}
              </SectionHead>
              <ScrollArea className="mt-1.5 rounded-card border border-line" viewportClassName="h-[112px]" data-testid="import-report">
                {report.map((entry, index) => (
                  <div
                    key={`${index}-${entry.key}`}
                    data-testid="import-report-line"
                    data-tone={entry.tone}
                    className="flex items-start gap-2 border-b border-line px-2.5 py-1.5 text-[12px] last:border-b-0"
                  >
                    <span aria-hidden="true" className={cx("mt-px flex flex-none text-[14px]", entry.tone === "warn" ? "text-warning" : "text-muted")}>
                      <Glyph name={entry.tone === "warn" ? "warning" : "info"} strokeWidth={1.8} />
                    </span>
                    <span className="min-w-0 [overflow-wrap:anywhere]">{t(entry.key, entry.values)}</span>
                  </div>
                ))}
              </ScrollArea>
              <p className="mt-1.5 mb-0 min-h-[34px] text-[12px] text-muted" data-testid="import-report-foot">
                {read === null ? null : t(joinedFaces(read) ? "steps.import.reportJoined" : "steps.import.reportNothingChanged")}
              </p>
            </>
          )}
          {failure ? (
            <div className="mt-2" data-testid="import-failure">
              <ErrorNotice headline={failure.headline} code={failure.code} details={[{ kind: "text", text: failure.text }]} defaultOpen />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** The file cannot be read: the error as the program shows every failure, in the place of the content. */
function ImportFailure({ problem }: { problem: FileProblem }) {
  const { t, language } = useI18n();
  const text = useMemo(() => problemText(t, language, problem), [t, language, problem]);
  return (
    <>
      <SectionHead>{t("steps.import.errorHeading")}</SectionHead>
      <div className="mt-1.5" data-testid="import-error">
        <ErrorNotice headline={text.headline} code={text.code} details={text.details} defaultOpen />
      </div>
    </>
  );
}

export interface ImportDialogProps {
  open: boolean;
  onClose: () => void;
  model: HalfCubeModelImpl;
  flow: FileFlow | null;
  source: ImportSource;
  /** The question about unsaved changes was asked already, so "as a new document" does not ask again. */
  confirmed?: boolean;
  /** The target the dialog starts with; absent: the open document, or a new one when it is empty and never saved. */
  target?: ImportTarget | undefined;
  /** Chooses another file; null when the user cancelled. */
  pickAnother: () => Promise<ImportSource | null>;
}

export function ImportDialog({ open, onClose, model, flow, source: first, target, confirmed = false, pickAnother }: ImportDialogProps) {
  const { t, language } = useI18n();
  const doc = useDocument(model);
  const [source, setSource] = useState<ImportSource>(first);
  const [phase, setPhase] = useState<ImportPhase>({ kind: "reading" });
  const [draft, setDraft] = useState<ImportDraft>(() => ({ target: target ?? defaultTarget(doc, (flow?.getState().token ?? null) !== null), meshUnit: null }));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ headline: string; code: string; text: string } | null>(null);
  const release = useRef<(() => void) | null>(null);

  // The file is read once for each file chosen; the engine's copy is held while the dialog shows it and let go when the dialog ends or another file comes.
  useEffect(() => {
    let stale = false;
    release.current?.();
    release.current = null;
    void (async () => {
      const kind = detectImportKind(source.bytes);
      if (kind === null || kind === "hcube") {
        if (!stale) setPhase({ kind: "failed", file: null, problem: { code: "HC-FILE-009", name: source.displayName } });
        return;
      }
      try {
        const read = await readImport(model.meshes, kind, source.bytes);
        const hold = model.meshes.hold(read.facts.checksum);
        if (stale) {
          hold();
          return;
        }
        release.current = hold;
        setPhase({ kind: "ready", file: kind, read });
      } catch (error) {
        if (!stale) setPhase({ kind: "failed", file: kind, problem: problemFromImport(error, source.displayName) });
      }
    })();
    return () => {
      stale = true;
    };
  }, [source, model]);
  useEffect(
    () => () => {
      release.current?.();
      release.current = null;
    },
    [],
  );

  const ready = phase.kind === "ready" ? phase.read : null;

  const otherFile = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await pickAnother();
      if (next !== null) {
        setPhase({ kind: "reading" });
        setFailure(null);
        setSource(next);
        setDraft((d) => ({ ...d, meshUnit: null }));
      }
    } finally {
      setBusy(false);
    }
  }, [busy, pickAnother]);

  const run = useCallback(async () => {
    if (busy || ready === null) return;
    setBusy(true);
    setFailure(null);
    try {
      const labels = { bodyName: (n: number) => t("files.import.bodyName", { n }), colourName: (hex: string) => t("files.import.colourName", { hex }) };
      const choice = { meshUnit: meshUnitOf(ready, draft) };
      if (draft.target === "new") {
        if (flow === null) return;
        const outcome = await flow.importAsNew((empty) => buildImport(ready, source.displayName, source.bytes, empty, choice, labels), source.displayName, { confirmed });
        // A refusal was shown as a problem of its own, "cancelled" is the user keeping the open document: the dialog stays for another try.
        if (outcome === "done") onClose();
        return;
      }
      const store = model.document;
      const current = store.getSnapshot();
      const total = tooManyMeshBytes(model.meshes, current, ready.facts.checksum);
      if (total !== null) {
        setFailure({ headline: t("steps.import.errorHeading"), code: "HC-FILE-018", text: t("steps.import.tooMuch", { bytes: formatBytes(total, language), allowed: formatBytes(MAX_DOCUMENT_MESH_BYTES, language) }) });
        return;
      }
      // The ids of the new steps and bodies must not reach any id the store has handed out (a preview may hold some).
      const base = { ...current, nextId: Math.max(current.nextId, store.nextIdValue) };
      const imported = buildImport(ready, source.displayName, source.bytes, base, choice, labels);
      const refused = model.sync.refusalFor(imported.doc);
      if (refused) {
        setFailure({ headline: t("steps.import.errorHeading"), code: "HC-FILE-007", text: refused.message });
        return;
      }
      store.commit(imported.doc);
      onClose();
    } finally {
      setBusy(false);
    }
  }, [busy, ready, draft, flow, source, model, onClose, t, language, confirmed]);

  const actions: ImportActions = {
    onOtherFile: () => void otherFile(),
    onTarget: (next) => setDraft((d) => ({ ...d, target: next })),
    onUnit: (unit) => setDraft((d) => ({ ...d, meshUnit: unit })),
  };

  const foot =
    ready === null ? null : ready.kind === "3mf" ? t("steps.import.foot3mf") : ready.kind === "stl" || ready.kind === "obj" ? t("steps.import.footMesh") : t("steps.import.footCad");

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={t("steps.import.title")}
      showClose
      size="xl"
      footer={
        <>
          <p className="m-0 mr-auto min-w-0 self-center text-[12px] text-muted" data-testid="import-foot">
            {foot}
          </p>
          <Button variant="neutral" onClick={onClose} disabled={busy} data-testid="import-cancel">
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void run()} disabled={ready === null} loading={busy} data-testid="import-run">
            {t("steps.import.run")}
          </Button>
        </>
      }
    >
      <ImportView source={source} phase={phase} draft={draft} busy={busy} failure={failure} actions={actions} />
    </Dialog>
  );
}

/**
 * The dialog as the main window hosts it: opened by the window event of materials/dialog-events.ts (the File menu entry, the command import.open, a file
 * dropped on the window and the open dialog of the start page). A dialog, a sketch or a running change in the way refuses the request with its reason.
 */
export function ImportHost({ model, flow, pickAnother }: { model: HalfCubeModelImpl; flow: FileFlow | null; pickAnother: () => Promise<ImportSource | null> }) {
  const [open, setOpen] = useState(false);
  // Every opening starts a fresh dialog (the key), so nothing of an earlier choice stays.
  const [session, setSession] = useState(0);
  const [request, setRequest] = useState<{ source: ImportSource; target: ImportTarget | undefined; confirmed: boolean } | null>(null);
  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<OpenImportRequest>).detail;
      const { workspace } = model.commands;
      // The new steps are one commit of the open document: no dialog, sketch or running change may be going on in it.
      const block = workspace.claimBlock;
      if (block !== null) {
        refuse(detail, block);
        return;
      }
      detail.handled = true;
      setRequest({ source: detail.source, target: detail.target, confirmed: detail.confirmed === true });
      setSession((n) => n + 1);
      setOpen(true);
    };
    window.addEventListener(OPEN_IMPORT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_IMPORT_EVENT, onOpen);
  }, [model]);
  const close = useCallback(() => setOpen(false), []);
  return session === 0 || request === null ? null : <ImportDialog key={session} open={open} onClose={close} model={model} flow={flow} source={request.source} target={request.target} confirmed={request.confirmed} pickAnother={pickAnother} />;
}

