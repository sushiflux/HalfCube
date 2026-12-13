// The list of broken references "Defekte Bezüge" (roadmap 3.2, Konzept E150, mockup 48 variant 1 "Liste im Dialog"): a button in the status bar, "N defekte Bezüge", shown only while
// a step has a lost or ambiguous reference, opens this dialog. One table of every such step of the document in timeline order (step with its symbol, what it refers to, what is
// wrong) and under it a fixed field with the engine's whole sentence for the chosen row (the same sentence the failure notice of the red step says); the field keeps room for five
// lines and the dialog never changes its size. A row has "Zeigen" (the dialog closes, the step is chosen in the timeline and flashes once) and "Neu wählen" (the dialog closes and the
// step opens in the state its own menu entry "Neu wählen" gives, steps/common/reference-problem.ts; a kind that cannot choose again in the view has "Schritt öffnen" instead). Both
// leave the control "Zurück zu Defekte Bezüge" over the view (ViewBack.tsx), which opens the list again with the same row; when that step is repaired by then, the row at its
// place is chosen. The program never suggests or preselects a replacement: the list says what is gone and the user points at what is meant. The list only reads: a repair is an
// undo step of the step's own dialog. BrokenReferencesView is the drawn part (props only, tested by static markup); BrokenReferencesDialog holds the choice; the host answers the
// window event (commands/builtin-broken-references.ts).
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { OPEN_BROKEN_REFERENCES_EVENT, type OpenBrokenReferencesRequest } from "../../commands/builtin-broken-references.ts";
import { answerReading } from "../../commands/dialog-request.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { glyphOfStep } from "../../steps/registry.ts";
import { Button } from "../../ui/Button.tsx";
import { CopyButton } from "../../ui/CopyButton.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import type { GlyphName } from "../../ui/glyph-data.ts";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { describeDocumentId } from "../sketch/describe.ts";
import { brokenReferences, indexOfRow, rowToChoose, type BrokenFollower, type BrokenReference } from "./broken-references-model.ts";
import { useDocument, useModelView, useOpenSketch } from "./hooks.ts";
import { failureWords } from "./step-failure-text.ts";
import { reasonText } from "./StepEdit.tsx";
import type { ShowPlace, ShowResult } from "./parameters-return.ts";
import type { BackStore } from "./view-back.ts";

/** The row the user came from: the step, the name the control shows and where the row stood in the list. */
export interface BrokenJump {
  featureId: string;
  label: string;
  index: number;
}

export type BrokenBackStore = BackStore<BrokenJump>;

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

/** The heading row of the table is sticky (28 px), as in the parameter table. */
const TH_BASE = "sticky top-0 z-10 h-7 border-b border-line bg-surface px-2 text-left text-[12px] font-medium text-muted";

const COLUMNS = (
  <colgroup>
    <col className="w-[34px]" />
    <col />
    <col className="w-[116px]" />
    <col className="w-[142px]" />
    <col className="w-[196px]" />
  </colgroup>
);

export interface BrokenRowWords {
  name: string;
  glyph: GlyphName;
  /** What it refers to ("Kante"). */
  kind: string;
  /** What is wrong ("Bezug verloren"). */
  state: string;
  /** The button that starts the repair: the step's own "Neu wählen", or "Schritt öffnen" for a kind that chooses in its dialog only. */
  repickOpens: boolean;
}

export interface BrokenReferencesViewProps {
  rows: readonly BrokenReference[];
  followers: readonly BrokenFollower[];
  /** The chosen row, or null for none (only when the list is empty). */
  chosen: string | null;
  /** The words of a row. */
  words: (row: BrokenReference) => BrokenRowWords;
  /** The whole sentence of the engine for a row, and the head over it ("Skizze2 · Bezug verloren"). */
  sentence: (row: BrokenReference) => { head: string; text: string };
  /** The name of a step, for the footnote. */
  nameOf: (featureId: string) => string;
  /** Why "Neu wählen" and "Schritt öffnen" wait now (a sketch is open), or null. They stay in the row and say it in their tooltip. */
  repickBlock: string | null;
  /** A refusal of the window (the step is gone), said in the field of the sentence in place of it; cleared by the next choice. */
  notice: string | null;
  onChoose: (featureId: string) => void;
  onShow: (row: BrokenReference) => void;
  onRepick: (row: BrokenReference) => void;
}

/** The text of the footnote: the steps that build only on a broken step, and the note that the engine names the first finding of each step. Both always stand (one slot). */
export function FootnoteText({ followers, nameOf }: { followers: readonly BrokenFollower[]; nameOf: (id: string) => string }): ReactNode {
  const { t } = useI18n();
  let text = "";
  if (followers.length === 1) {
    const [f] = followers;
    text = t("main.brokenReferences.followersOne", { step: nameOf(f!.featureId), cause: nameOf(f!.cause) });
  } else if (followers.length > 1) {
    text = t("main.brokenReferences.followers", { count: followers.length, steps: followers.map((f) => `„${nameOf(f.featureId)}“`).join(", ") });
  }
  return (
    <>
      {text ? `${text} ` : ""}
      {t("main.brokenReferences.firstFinding")}
    </>
  );
}

export function BrokenReferencesView({ rows, followers, chosen, words, sentence, nameOf, repickBlock, notice, onChoose, onShow, onRepick }: BrokenReferencesViewProps) {
  const { t } = useI18n();
  const none = rows.length === 0;
  const row = rows.find((r) => r.featureId === chosen) ?? null;
  const said = row ? sentence(row) : null;
  const move = (event: KeyboardEvent, index: number) => {
    const next = event.key === "ArrowDown" ? index + 1 : event.key === "ArrowUp" ? index - 1 : event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : null;
    if (next === null || next < 0 || next >= rows.length) return;
    event.preventDefault();
    const id = rows[next]!.featureId;
    onChoose(id);
    document.querySelector<HTMLElement>(`[data-testid="broken-row-${id}"]`)?.focus();
  };
  return (
    <div data-testid="broken-dialog" data-count={rows.length}>
      <p className="mb-2 text-[12.5px] leading-[1.4] text-muted" data-testid="broken-never">
        {t("main.brokenReferences.never")}
      </p>
      {/* The table has a fixed height, so the dialog keeps its size whatever the number of rows; the heading row stays while the rows scroll. */}
      {none ? (
        <div className="grid h-[clamp(132px,calc(60vh-284px),204px)] place-content-center rounded-ctl border border-line px-5 text-center" data-testid="broken-empty" role="status">
          <b className="mb-1 block text-sm font-semibold">{t("main.brokenReferences.allGood")}</b>
          <span className="text-[12.5px] text-muted">{t("main.brokenReferences.allGoodSub")}</span>
        </div>
      ) : (
        <ScrollArea className="h-[clamp(132px,calc(60vh-284px),204px)] border border-line" viewportClassName="select-text">
          <table className="w-full table-fixed border-collapse text-[13px]" aria-label={t("main.brokenReferences.tableLabel")} data-testid="broken-table">
            {COLUMNS}
            <thead>
              <tr>
                <th scope="col" className={TH_BASE} aria-hidden="true" />
                <th scope="col" className={TH_BASE}>
                  {t("main.brokenReferences.colStep")}
                </th>
                <th scope="col" className={TH_BASE}>
                  {t("main.brokenReferences.colReference")}
                </th>
                <th scope="col" className={TH_BASE}>
                  {t("main.brokenReferences.colState")}
                </th>
                <th scope="col" className={TH_BASE}>
                  <span className="sr-only">{t("main.brokenReferences.colActions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, index) => {
                const w = words(r);
                const selected = r.featureId === chosen;
                return (
                  <tr
                    key={r.featureId}
                    data-testid={`broken-row-${r.featureId}`}
                    data-selected={selected || undefined}
                    data-state={r.state}
                    data-kind={r.kind}
                    tabIndex={0}
                    aria-label={t("main.brokenReferences.rowLabel", { name: w.name, reference: w.kind, state: w.state })}
                    aria-current={selected || undefined}
                    onClick={() => onChoose(r.featureId)}
                    onKeyDown={(event) => event.target === event.currentTarget && move(event, index)}
                    className={cx("h-10 scroll-mt-7 cursor-default border-b border-line last:border-b-0 hover:bg-surface-2", selected && "bg-primary-soft hover:bg-primary-soft", FOCUS)}
                  >
                    <td className={cx("p-0 text-center text-[16px] text-muted", selected && "shadow-[inset_3px_0_0_var(--c-primary)]")}>
                      <Glyph name={w.glyph} />
                    </td>
                    <td className="px-2 py-1 font-semibold [overflow-wrap:anywhere]" data-testid={`broken-name-${r.featureId}`}>
                      {w.name}
                    </td>
                    <td className="px-2 py-1 text-muted [overflow-wrap:anywhere]">{w.kind}</td>
                    <td className="px-2 py-1">
                      <span className="inline-flex items-center gap-[5px] text-[12.5px] font-semibold text-error" data-testid={`broken-state-${r.featureId}`}>
                        <span className="text-[14px]" aria-hidden="true">
                          <Glyph name={r.state === "ambiguous" ? "warning" : "linkOff"} />
                        </span>
                        {w.state}
                      </span>
                    </td>
                    <td className="px-2 py-1">
                      <div className="flex justify-end gap-1.5">
                        <Tip label={t("main.brokenReferences.showTip")} fixed side="top" align="end">
                          <Button size="sm" onClick={() => onShow(r)} data-testid={`broken-show-${r.featureId}`}>
                            {t("main.brokenReferences.show")}
                          </Button>
                        </Tip>
                        <Tip label={repickBlock ?? (w.repickOpens ? t("main.brokenReferences.openTip") : t("featureDialog.repickTip"))} fixed side="top" align="end">
                          <Button
                            size="sm"
                            variant={w.repickOpens ? "neutral" : "primary"}
                            aria-disabled={repickBlock !== null || undefined}
                            onClick={repickBlock === null ? () => onRepick(r) : undefined}
                            className={cx(repickBlock !== null && "cursor-default opacity-45")}
                            data-testid={`broken-repick-${r.featureId}`}
                          >
                            {w.repickOpens ? t("main.brokenReferences.open") : t("featureDialog.repick")}
                          </Button>
                        </Tip>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollArea>
      )}
      {/* The fixed field with the whole sentence, and the footnote: their room stays when the list is empty, so the dialog keeps its size. */}
      <div className={cx(none && "invisible")} aria-hidden={none || undefined}>
        <div
          className={cx("mt-2 h-[132px] rounded-ctl border px-3 py-2 text-[13px] leading-[1.45]", notice ? "border-destructive bg-destructive/10" : "border-line bg-surface-2")}
          data-testid="broken-sentence"
          data-kind={notice ? "notice" : "sentence"}
          role={notice ? "alert" : "status"}
          aria-live="polite"
        >
          <div className="flex h-full items-start gap-2">
            <ScrollArea className="h-full min-w-0 flex-1" viewportClassName="select-text">
              {notice ? (
                <div data-testid="broken-sentence-text">{notice}</div>
              ) : (
                <>
                  <div className="text-[12px] font-semibold text-muted" data-testid="broken-sentence-head">
                    {said ? said.head : ""}
                  </div>
                  <div data-testid="broken-sentence-text">{said ? said.text : t("main.brokenReferences.sentenceNone")}</div>
                </>
              )}
            </ScrollArea>
            {said && !notice ? <CopyButton getText={() => `${said.head}\n${said.text}`} size="sm" label={t("common.copy")} /> : null}
          </div>
        </div>
        <ScrollArea className="mt-2 h-[68px] text-[12px] leading-[1.35] text-muted" viewportClassName="select-text">
          <div data-testid="broken-footnote">
            <FootnoteText followers={followers} nameOf={nameOf} />
          </div>
        </ScrollArea>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The dialog with its state

export interface BrokenReferencesDialogProps {
  open: boolean;
  onClose: () => void;
  doc: HalfCubeDocument;
  /** The step states of the last rebuild; the list is read from them. */
  steps: readonly StepStatus[];
  /** A sketch is open: "Neu wählen" waits until it is finished (the same rule as the entry of the step's menu). */
  sketchOpen: boolean;
  /** Whether the kind of step can choose its lost input again in the view; a kind that cannot has "Schritt öffnen". A sketch always can (its plane). */
  canRepick: (type: string) => boolean;
  /** The step to choose when the dialog opens (the way back) and the place it had; consumed once per opening. */
  select: { step: string; index: number } | null;
  /** Shows the step in the window; says why not when it cannot. */
  onShow: (featureId: string) => Promise<ShowResult>;
  /** Starts choosing the step's reference again; returns why it cannot start now, or null when it started. */
  onRepick: (featureId: string) => string | null;
}

/** The flash of a step in the timeline after "Zeigen": an inner ring of the primary colour that fades out. Nothing moves; skipped when the system asks for less motion. */
export function flashStep(featureId: string): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const el = document.querySelector<HTMLElement>(`[data-testid="timeline-step-${featureId}"]`);
  el?.animate([{ boxShadow: "inset 0 0 0 3px var(--c-primary)" }, { boxShadow: "inset 0 0 0 0 transparent" }], { duration: 900, easing: "ease-out" });
}

export function BrokenReferencesDialog({ open, onClose, doc, steps, sketchOpen, canRepick, select, onShow, onRepick }: BrokenReferencesDialogProps) {
  const { t, language } = useI18n();
  const found = useMemo(() => brokenReferences(steps), [steps]);
  const [choice, setChoice] = useState<{ wanted: string | null; place: number }>({ wanted: null, place: 0 });
  const [notice, setNotice] = useState<string | null>(null);
  // Each opening starts from the row the way back names (or the first one): adjusted while rendering, not in an effect, so no frame shows the old choice.
  const [opening, setOpening] = useState<{ open: boolean; select: BrokenReferencesDialogProps["select"] }>({ open: false, select: null });
  if (opening.open !== open || opening.select !== select) {
    setOpening({ open, select });
    if (open) {
      setChoice({ wanted: select?.step ?? null, place: select?.index ?? 0 });
      setNotice(null);
    }
  }
  // The place of the chosen row is kept with the choice: when that step is repaired by the time the list opens again, the row at its place is chosen.
  const chosen = rowToChoose(found.rows, choice.wanted, choice.place);

  const nameOf = useCallback((id: string) => describeDocumentId(t, doc, id, language === "de"), [t, doc, language]);
  const format = useMemo(() => ({ settings: doc.settings, decimalComma: language === "de" }), [doc.settings, language]);
  const words = useCallback(
    (r: BrokenReference): BrokenRowWords => {
      const feature = doc.timeline.find((f) => f.id === r.featureId);
      return {
        name: feature?.name ?? r.featureId,
        glyph: feature ? glyphOfStep(feature) : "linkOff",
        kind: t(`main.brokenReferences.kind.${r.kind}`),
        state: t(`main.brokenReferences.state.${r.state}`),
        repickOpens: feature !== undefined && feature.type !== "sketch" && !canRepick(feature.type),
      };
    },
    [doc, t, canRepick],
  );
  const sentence = useCallback(
    (r: BrokenReference) => ({
      head: t("main.brokenReferences.sentenceHead", { name: nameOf(r.featureId), state: t(`main.brokenReferences.state.${r.state}`) }),
      // The engine's own sentence of the step's problem (the one the failure notice of the red step says), never shortened.
      text: failureWords(t, { featureId: r.featureId, problem: r.problem, cause: r.featureId, causeProblem: r.problem }, nameOf, format).reason,
    }),
    [t, nameOf, format],
  );

  const choose = (id: string) => {
    setChoice({ wanted: id, place: indexOfRow(found.rows, id) });
    setNotice(null);
  };
  const show = (r: BrokenReference) => {
    choose(r.featureId);
    void onShow(r.featureId).then((answer) => {
      if (!answer.ok) setNotice(answer.reason);
    });
  };
  const repick = (r: BrokenReference) => {
    choose(r.featureId);
    const reason = onRepick(r.featureId);
    if (reason !== null) setNotice(reason);
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={found.rows.length === 0 ? t("main.brokenReferences.title") : t("main.brokenReferences.titleCount", { count: found.rows.length })}
      showClose
      size="lg"
      footer={
        <Button onClick={onClose} className="min-w-24" data-testid="broken-close">
          {t("main.brokenReferences.close")}
        </Button>
      }
    >
      <BrokenReferencesView
        rows={found.rows}
        followers={found.followers}
        chosen={chosen}
        words={words}
        sentence={sentence}
        nameOf={nameOf}
        repickBlock={sketchOpen ? reasonText(t, "SketchOpen") : null}
        notice={notice}
        onChoose={choose}
        onShow={show}
        onRepick={repick}
      />
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// The window's side: opening, the way back

export interface BrokenReferencesHostProps {
  model: HalfCubeModelImpl;
  /** The way back after "Zeigen" and "Neu wählen" (BrokenReferencesBack.tsx); cleared whenever the list opens. */
  back: BrokenBackStore;
  /** The back control of the parameter dialog stands at the same place over the view: only one of the two is there at a time. */
  parametersBack: Pick<BackStore<unknown>, "get" | "subscribe">;
  canRepick: (type: string) => boolean;
  /** Shows the step in the window: the same as a click on its field in the parameter dialog (the step is chosen in the timeline and the tree). */
  onShowPlace: (place: ShowPlace) => Promise<ShowResult>;
  /** Starts choosing the step's reference again (the entry "Neu wählen" of its menu); returns why it cannot start now, or null. */
  onRepick: (featureId: string) => string | null;
}

/** The list as the main window hosts it: opened by the status bar button and the command brokenReferences.open through the window event. */
export function BrokenReferencesHost({ model, back, parametersBack, canRepick, onShowPlace, onRepick }: BrokenReferencesHostProps) {
  const [open, setOpen] = useState(false);
  const [select, setSelect] = useState<{ step: string; index: number } | null>(null);
  const doc = useDocument(model);
  const view = useModelView(model);
  const sketch = useOpenSketch(model.commands.workspace);
  const latest = useRef({ doc, view });
  useEffect(() => {
    latest.current = { doc, view };
  });
  useEffect(() => {
    const onOpen = (event: Event) => {
      const request = (event as CustomEvent<OpenBrokenReferencesRequest>).detail;
      // A dialog or a function (an extrusion) that holds the preview owns the model until it is confirmed or cancelled; the list would show the preview.
      if (answerReading(request, model.commands.workspace)) {
        setSelect(request.select !== undefined ? { step: request.select, index: request.index ?? 0 } : null);
        back.set(null);
        setOpen(true);
      }
    };
    window.addEventListener(OPEN_BROKEN_REFERENCES_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_BROKEN_REFERENCES_EVENT, onOpen);
  }, [model, back]);
  // The two back controls stand at the same place: when the parameter dialog sends the user somewhere, this one goes.
  useEffect(() => parametersBack.subscribe(() => parametersBack.get() !== null && back.set(null)), [parametersBack, back]);
  const close = useCallback(() => setOpen(false), []);
  const jumpOf = useCallback((featureId: string): BrokenJump => {
    const { doc: now, view: seen } = latest.current;
    return { featureId, label: now.timeline.find((f) => f.id === featureId)?.name ?? featureId, index: indexOfRow(brokenReferences(seen.steps).rows, featureId) };
  }, []);
  const show = useCallback(
    async (featureId: string): Promise<ShowResult> => {
      const jump = jumpOf(featureId);
      const result = await onShowPlace({ kind: "field", step: featureId });
      if (result.ok) {
        back.set(jump);
        setOpen(false);
        // The timeline scrolls to the step first (the window does that on the next frame); then it flashes once.
        requestAnimationFrame(() => requestAnimationFrame(() => flashStep(featureId)));
      }
      return result;
    },
    [onShowPlace, back, jumpOf],
  );
  const repick = useCallback(
    (featureId: string): string | null => {
      const jump = jumpOf(featureId);
      const reason = onRepick(featureId);
      if (reason === null) {
        back.set(jump);
        setOpen(false);
      }
      return reason;
    },
    [onRepick, back, jumpOf],
  );
  return <BrokenReferencesDialog open={open} onClose={close} doc={doc} steps={view.steps} sketchOpen={sketch !== null} canRepick={canRepick} select={select} onShow={show} onRepick={repick} />;
}
