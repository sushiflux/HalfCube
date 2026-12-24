// The small windows of a part that comes from a file, at the top left of the 3D view like "Neue Komponente": what a newer state of the file changes, shown while the
// view already shows it ("Übernehmen" or "Lassen"), one list after another when all are fetched, the summary after that, why a file is not to be had, and what a
// double-click on such a part says. They only draw and call back; use-linked-parts.tsx runs the commands. Esc closes, and leaves everything as it was.
import { createContext, useContext, useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import type { TakeOverReport } from "../../files/link-types.ts";
import type { PartFile } from "../../files/link-watch.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { Button } from "../../ui/Button.tsx";
import { useCopy } from "../../ui/clipboard.ts";
import { CornerTabFrame, CornerTabHeader } from "../../ui/CornerTabFrame.tsx";
import { cx } from "../../ui/cx.ts";
import { ErrorNotice } from "../../ui/ErrorNotice.tsx";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { LinkedFileLine } from "./LinkedFileLine.tsx";
import { doubtRows, jointsLost, LINK_ERROR_CODE, openingFocus, reportRows, windowTitle, windowWarning, type DoubtRow, type LinkFailure, type ReportRow, type SummaryRow } from "./linked-part-model.ts";

/** Where the windows stand: at the top left of the view, under the line that says what is active. */
const PLACE = "absolute top-[calc(var(--view-top,0px)+var(--badge-clear,2.5rem))] left-3.5 z-[5] flex max-h-[calc(100%-var(--view-top,0px)-var(--badge-clear,2.5rem)-1rem)] flex-col";

interface FrameProps {
  title: string;
  glyph: GlyphName;
  testId: string;
  onClose: () => void;
  children: ReactNode;
  /** The buttons; the last one is the one Enter means and gets the focus when the window opens. */
  buttons: ReactNode;
  /** For longer button labels side by side. */
  wide?: boolean;
}

/**
 * What stands in the window, one object for each thing it says (use-linked-parts.tsx). It takes the focus once: not again when the same is drawn anew, as
 * after a look into another workspace.
 */
export const WindowIdentity = createContext<object | null>(null);
const focusGiven = new WeakSet<object>();

/** Typing and keys in a window never reach the shortcuts of the program behind it; F1 does, the manual is opened from anywhere. */
function keepKeys(e: ReactKeyboardEvent, onClose: () => void): void {
  if (e.key === "F1") return;
  e.stopPropagation();
  if (e.key === "Escape") {
    e.preventDefault();
    onClose();
  }
}

/** A key held down acts once: its repeats do nothing until it is let go, also where the focus went in the meantime. */
function swallowRepeats(key: string): void {
  const down = (e: KeyboardEvent): void => {
    if (e.key !== key || !e.repeat) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const off = (): void => {
    window.removeEventListener("keydown", down, true);
    window.removeEventListener("keyup", up, true);
    window.removeEventListener("blur", off);
  };
  const up = (e: KeyboardEvent): void => {
    if (e.key === key) off();
  };
  window.addEventListener("keydown", down, true);
  window.addEventListener("keyup", up, true);
  window.addEventListener("blur", off);
}

function LinkedWindow({ title, glyph, testId, onClose, children, buttons, wide }: FrameProps) {
  const { t } = useI18n();
  const footer = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const identity = useContext(WindowIdentity);
  // Once when the window appears (or says something else), never for what changes in it in the background.
  useEffect(() => {
    if (identity !== null) {
      if (focusGiven.has(identity)) return;
      focusGiven.add(identity);
    }
    const list = footer.current?.querySelectorAll<HTMLButtonElement>("button");
    const close = frame.current?.querySelector<HTMLButtonElement>(`[data-testid="${testId}-close"]`) ?? null;
    openingFocus(document.activeElement, list?.[list.length - 1], close)?.focus();
  }, [testId, identity]);
  return (
    <div ref={frame} data-linked-window="" className={cx(PLACE, wide ? "w-[360px]" : "w-[336px]")}>
      <CornerTabFrame
        role="dialog"
        aria-label={title}
        data-overlay=""
        data-testid={testId}
        className="flex min-h-0 flex-col"
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            if (e.repeat) e.preventDefault();
            else swallowRepeats("Enter");
          }
          keepKeys(e, onClose);
        }}
      >
        <CornerTabHeader action={{ kind: "close", label: t("steps.component.closeWindow", { name: title }), onClick: onClose, testId: `${testId}-close` }} contentClassName="gap-2 px-3.5">
          <span aria-hidden="true" className="flex flex-none text-[18px]">
            <Glyph name={glyph} />
          </span>
          <h2 className="min-w-0 py-2 text-[14px] leading-[1.35] font-semibold [overflow-wrap:anywhere]">{title}</h2>
        </CornerTabHeader>
        <ScrollArea className="min-h-0" viewportClassName="max-h-[min(66vh,440px)]" data-testid="linked-list" edgeCues>
          <div className="flex flex-col px-3.5 pt-3 text-[13px] leading-[1.45]">{children}</div>
        </ScrollArea>
        <div ref={footer} className="flex flex-none flex-wrap justify-end gap-2 px-3.5 pt-3.5 pb-3.5">
          {buttons}
        </div>
      </CornerTabFrame>
    </div>
  );
}

const TONE: Record<ReportRow["tone"], string> = { plain: "text-muted", good: "text-muted", warn: "text-warning" };

function Rows({ rows }: { rows: readonly ReportRow[] }) {
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {rows.map((row) => (
        <li key={row.key} data-testid={`linked-row-${row.key}`} data-tone={row.tone} className={cx("flex items-start gap-2 py-1.5", row.key === "holds" && rows.length > 1 && "border-t border-line pt-2.5")}>
          <span aria-hidden="true" className={cx("mt-[1px] flex flex-none text-[16px]", TONE[row.tone])}>
            <Glyph name={row.glyph} />
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <b className="block font-semibold">{row.title}</b>
            {row.sub ? <small className="block text-[12px] text-muted">{row.sub}</small> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What keeps its target although that may be another thing now: said quietly, apart from what is lost. */
function Doubts({ rows }: { rows: readonly DoubtRow[] }) {
  const { t } = useI18n();
  const heading = useId();
  return (
    <section aria-labelledby={heading} data-testid="take-over-doubts" className="mt-2 border-t border-line pt-2.5">
      <div className="flex items-start gap-2">
        <span aria-hidden="true" className="mt-[1px] flex flex-none text-[16px] text-muted">
          <Glyph name="info" />
        </span>
        <div className="min-w-0">
          <h3 id={heading} className="m-0 text-[13px] font-semibold">
            {t("main.linkedPart.checkHeading")}
          </h3>
          <p className="m-0 text-[12px] text-muted">{t("main.linkedPart.checkHint")}</p>
        </div>
      </div>
      <ul className="m-0 flex list-none flex-col p-0 pl-6">
        {rows.map((row) => (
          <li key={row.key} data-testid={`linked-doubt-${row.key}`} className="pt-1.5 [overflow-wrap:anywhere]">
            <span className="block font-medium">{row.title}</span>
            {row.lines.map((line) => (
              <small key={line} className="block text-[12px] text-muted">
                {line}
              </small>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

export interface TakeOverListProps {
  part: string;
  report: TakeOverReport;
  /** When the file was saved, as the list names it ("heute, 14:32"); null when it is not known. */
  saved: string | null;
  /** The document has joints. */
  joints: boolean;
  onAccept: () => void;
  onLeave: () => void;
  /** Set while all new states are fetched: which one of how many this is, and the way to end. Esc and the close button end then, too. */
  all?: { number: number; count: number; onStop: () => void } | undefined;
}

export function TakeOverList({ part, report, saved, joints, onAccept, onLeave, all }: TakeOverListProps) {
  const { t } = useI18n();
  const title = windowTitle(t, report.state, part);
  const warning = windowWarning(t, report.state);
  const rows = reportRows(t, report, { joints });
  const doubts = doubtRows(t, report);
  const file = report.formerFile === undefined || report.formerFile === report.file ? report.file : t("main.linkedPart.fileInstead", { file: report.file, former: report.formerFile });
  return (
    <LinkedWindow
      title={title}
      glyph="linkedFileNew"
      testId="take-over-window"
      onClose={all ? all.onStop : onLeave}
      buttons={
        <>
          {all ? (
            <Button onClick={all.onStop} data-testid="take-over-stop">
              {t("main.linkedPart.stop")}
            </Button>
          ) : null}
          <Button onClick={onLeave} data-testid="take-over-leave">
            {t("main.linkedPart.leave")}
          </Button>
          <Button variant="primary" onClick={onAccept} data-testid="take-over-accept">
            {t("main.linkedPart.accept")}
          </Button>
        </>
      }
    >
      {all ? (
        <p className="m-0 text-[12px] font-semibold" data-testid="take-over-number">
          {t("main.linkedPart.numberOf", { number: all.number, count: all.count })}
        </p>
      ) : null}
      <p className="m-0 mb-1.5 text-[12px] [overflow-wrap:anywhere] text-muted" data-testid="take-over-file">
        {saved === null ? file : `${file} · ${saved}`}
      </p>
      {warning === null ? null : (
        <p role="note" data-testid="take-over-warning" className="relative m-0 mb-1.5 bg-surface-2 py-1.5 pr-2 pl-3 before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-warning before:content-['']">
          {warning}
        </p>
      )}
      <Rows rows={rows} />
      {jointsLost(report) ? <p className="m-0 mt-1.5">{t("main.linkedPart.staysPut")}</p> : null}
      {doubts.length > 0 ? <Doubts rows={doubts} /> : null}
      <p className="m-0 mt-2 text-[12px] text-muted">{t("main.linkedPart.seeModel")}</p>
    </LinkedWindow>
  );
}

/** The list of one part while all new states are fetched one after another. */
export function AllList({ part, report, saved, number, count, joints, onAccept, onLeave, onStop }: Omit<TakeOverListProps, "all"> & { number: number; count: number; onStop: () => void }) {
  // A new window for every part, so the focus starts on "Übernehmen" again.
  return <TakeOverList key={number} part={part} report={report} saved={saved} joints={joints} onAccept={onAccept} onLeave={onLeave} all={{ number, count, onStop }} />;
}

/** What came of fetching all new states. The whole text can be copied when a part was not fetched. */
export function AllSummary({ rows, taken, onClose }: { rows: readonly SummaryRow[]; taken: number; onClose: () => void }) {
  const { t } = useI18n();
  const title = t(taken > 0 ? "main.linkedPart.summary.titleTaken" : "main.linkedPart.summary.titleNone");
  const failed = rows.some((r) => r.key === "failed");
  const { state, copy } = useCopy(() => [LINK_ERROR_CODE, title, ...rows.flatMap((r) => [r.title, ...r.lines])].join("\n"));
  return (
    <LinkedWindow
      title={title}
      glyph="linkedFile"
      testId="take-over-summary"
      onClose={onClose}
      buttons={
        <>
          {failed ? (
            <Button onClick={copy} data-testid="take-over-summary-copy">
              {/* The three words share one place, so the answer to the click moves nothing. */}
              <span className="inline-grid">
                {([["idle", t("common.copy")], ["copied", t("common.copied")], ["failed", t("common.copyFailed")]] as const).map(([id, label]) => (
                  <span key={id} className={cx("col-start-1 row-start-1", state !== id && "invisible")} aria-hidden={state !== id}>
                    {label}
                  </span>
                ))}
              </span>
            </Button>
          ) : null}
          <Button variant="primary" onClick={onClose} data-testid="take-over-summary-done">
            {t("common.close")}
          </Button>
        </>
      }
    >
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((row) => (
          <li key={row.key} data-testid={`summary-row-${row.key}`} className="flex items-start gap-2 py-1.5">
            <span aria-hidden="true" className={cx("mt-[1px] flex flex-none text-[16px]", row.tone === "warn" ? "text-warning" : "text-muted")}>
              <Glyph name={row.glyph} />
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <b className="block font-semibold">{row.title}</b>
              {row.lines.map((line) => (
                <small key={line} className="block text-[12px] text-muted">
                  {line}
                </small>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {taken > 0 ? <p className="m-0 mt-1 text-[12px] text-muted">{t("main.linkedPart.summary.undo")}</p> : null}
    </LinkedWindow>
  );
}

/** The file of a part was asked for and is not to be had: why, and the two ways on. */
export function NoFileNote({ part, file, looking, onLook, onOtherFile, onClose }: { part: string; file: PartFile; looking: boolean; onLook: () => void; onOtherFile: () => void; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <LinkedWindow
      title={t("main.linkedPart.noFileTitle", { part })}
      glyph="linkedFile"
      testId="take-over-no-file"
      onClose={onClose}
      buttons={
        <>
          <Button onClick={onLook} data-testid="no-file-look">
            {t("main.linkedPart.look")}
          </Button>
          <Button variant="primary" onClick={onOtherFile} data-testid="no-file-other">
            {t("main.linkedPart.otherFile")}
          </Button>
        </>
      }
    >
      <LinkedFileLine file={file.file} watch={file} looking={looking} testId="no-file" />
    </LinkedWindow>
  );
}

/** While the file is chosen and read, and when there is nothing to take over. */
export function TakeOverNote({ kind, part, file, stop, onClose, onAgain }: { kind: "reading" | "same" | "changed"; part: string; file?: string; /** While all new states are fetched: the button ends the run. */ stop?: boolean; onClose: () => void; onAgain?: (() => void) | undefined }) {
  const { t } = useI18n();
  const title = kind === "same" ? t("main.linkedPart.windowSame") : kind === "reading" ? t("main.linkedPart.windowBusy") : t("main.linkedPart.windowNewer", { part });
  return (
    <LinkedWindow
      title={title}
      glyph="linkedFile"
      testId="take-over-window"
      onClose={onClose}
      buttons={
        <>
          <Button onClick={onClose} data-testid={kind === "same" ? "take-over-ok" : "take-over-leave"}>
            {t(kind === "same" ? "common.close" : kind === "reading" ? (stop ? "main.linkedPart.stop" : "common.cancel") : "main.linkedPart.leave")}
          </Button>
          {onAgain ? (
            <Button variant="primary" onClick={onAgain} data-testid="take-over-again">
              {t("main.linkedPart.again")}
            </Button>
          ) : null}
        </>
      }
    >
      {kind === "reading" ? (
        <p role="status" className="m-0">
          {t("main.linkedPart.reading")}
        </p>
      ) : kind === "same" ? (
        <p className="m-0 [overflow-wrap:anywhere]" data-testid="take-over-same">
          {t("main.linkedPart.sameText", { file: file ?? "" })}
        </p>
      ) : (
        <p className="m-0" data-testid="take-over-changed">
          {t("main.linkedPart.documentChanged")}
        </p>
      )}
    </LinkedWindow>
  );
}

/** A refusal or a failure: the error as the program shows every one, standing where the list would. */
export function LinkFailureNotice({ failure, onClose }: { failure: LinkFailure; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <div
      data-linked-window=""
      className={cx(PLACE, "w-[380px]")}
      data-testid="take-over-failure"
      onKeyDown={(e) => keepKeys(e, onClose)}
    >
      <ErrorNotice
        headline={failure.headline}
        code={failure.code}
        details={failure.details}
        defaultOpen
        detailsMaxHeight="220px"
        close={{ label: t("common.closeNotice", { name: failure.headline }), onClick: onClose, testId: "take-over-failure-close" }}
        className="shadow-dialog"
      />
    </div>
  );
}

export interface LinkedHintProps {
  part: string;
  file: string;
  /** What is known about the file; null for a part inside another one and where the program cannot look. */
  watch: PartFile | null;
  looking: boolean;
  /** Why the files cannot be looked at or fetched here (the browser demo), or undefined. */
  takeOverBlocked?: string | undefined;
  onLook: () => void;
  onOpenFile: () => void;
  /** The file is being opened: its button is off. */
  opening: boolean;
  onTakeOver: () => void;
  onOtherFile: () => void;
  onDetach: () => void;
  onClose: () => void;
}

type HintStep = "takeOver" | "openFile" | "look" | "other";

/**
 * What a double-click window offers beside detaching: `main` is the button in front, `aside` the one below the state of the file. What helps with the file as it is:
 * a new state is fetched, a file that is there is opened, one that is not is chosen anew.
 */
function hintSteps(watch: PartFile | null): { main: HintStep; aside: HintStep | null } {
  if (watch === null) return { main: "takeOver", aside: null };
  if (watch.state === "newer" || watch.state === "onlineOnly") return { main: "takeOver", aside: "openFile" };
  if ((watch.state === "unseen" && watch.why === "nowhere") || watch.state === "refused") return { main: "other", aside: null };
  if (watch.state === "current" || watch.state === "unseen") return { main: "openFile", aside: "look" };
  return { main: "other", aside: "look" };
}

const HINT_STEPS = {
  takeOver: { label: "main.linkedPart.takeOver", testId: "linked-hint-take-over" },
  openFile: { label: "main.linkedPart.openFile", testId: "linked-hint-open-file" },
  look: { label: "main.linkedPart.look", testId: "linked-hint-look" },
  other: { label: "main.linkedPart.otherFile", testId: "linked-hint-other-file" },
} as const;

/** What a double-click on the part says: which file it comes from, what is known about it, and what changes it. */
export function LinkedHint({ part, file, watch, looking, takeOverBlocked, opening, onLook, onOpenFile, onTakeOver, onOtherFile, onDetach, onClose }: LinkedHintProps) {
  const { t } = useI18n();
  const { main, aside } = hintSteps(watch);
  const run: Record<HintStep, () => void> = { takeOver: onTakeOver, openFile: onOpenFile, look: onLook, other: onOtherFile };
  const button = (step: HintStep, front: boolean) => (
    <Button
      variant={front ? "primary" : "neutral"}
      size={front ? "md" : "sm"}
      disabled={takeOverBlocked !== undefined || (step === "openFile" && opening)}
      onClick={run[step]}
      data-testid={HINT_STEPS[step].testId}
    >
      {t(HINT_STEPS[step].label)}
    </Button>
  );
  return (
    <LinkedWindow
      title={t("main.linkedPart.openTitle", { part })}
      glyph="linkedFile"
      testId="linked-hint-window"
      wide
      onClose={onClose}
      buttons={
        <>
          <Button onClick={onDetach} data-testid="linked-hint-detach">
            {t("main.linkedPart.detach")}
          </Button>
          {button(main, true)}
        </>
      }
    >
      <p className="m-0 [overflow-wrap:anywhere]">{t("main.linkedPart.openText", { file })}</p>
      <div className="mt-2.5 border-t border-line pt-2.5">
        <LinkedFileLine file={file} watch={watch} looking={looking} testId="linked-hint-file" />
        {aside === null ? null : <div className="mt-1.5 pl-[30px]">{button(aside, false)}</div>}
      </div>
      {takeOverBlocked === undefined ? null : <p className="m-0 mt-2 text-[12px] text-muted">{takeOverBlocked}</p>}
    </LinkedWindow>
  );
}
