import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { formatTimestamp } from "../i18n/core.ts";
import { useI18n } from "../i18n/runtime.ts";
import { getDesktopBridge } from "../platform.ts";
import { rememberCode } from "../report/recent-codes.ts";
import { ReportButton } from "../report/ReportButton.tsx";
import { currentVersion } from "../version.ts";
import { CopyButton } from "./CopyButton.tsx";
import { CornerTab } from "./CornerTabFrame.tsx";
import { cx } from "./cx.ts";
import { noticeSignature } from "./error-notice-model.ts";
import { buildErrorText, metaLine, type ErrorBlock } from "./errorText.ts";
import { Glyph } from "./Glyph.tsx";
import { IconChevronRight, StepIcon } from "./icons.tsx";
import { ScrollArea } from "./ScrollArea.tsx";

const noDetails: readonly ErrorBlock[] = [];

export interface ErrorNoticeProps {
  /** What failed, specific: "Engine konnte nicht gestartet werden: halfcube-engine.exe fehlt". */
  headline: string;
  /** Error code, shown with the headline and never folded away. */
  code: string;
  /** The detailed description, folded behind the arrow. */
  details?: readonly ErrorBlock[];
  /** Extra buttons next to Copy: retry, reload, quit ... */
  actions?: ReactNode;
  defaultOpen?: boolean;
  /** When it happened; defaults to the moment this failure first appears (a notice that shows another failure later starts again). */
  occurredAt?: Date;
  className?: string;
  /**
   * error (default): a failure, red accent. notice: something the user should know that blocks nothing (calm primary accent, an info icon, announced politely).
   * warning: the step worked but with a remark (the warning colour and the warning triangle, announced politely, same copy and details as an error).
   */
  tone?: "error" | "notice" | "warning";
  /** Height limit of the details box in CSS length units; the box scrolls with an overlay thumb beyond that. */
  detailsMaxHeight?: string;
  /**
   * The notice can be closed: it carries the corner tab with the X itself, so it stays one card with one outline (never a notice inside a second frame). The
   * label names the notice ("Meldung „…“ schließen"). Such a notice lies over other content, so its outline is the strong line of the windows.
   */
  close?: { label: string; onClick: () => void; testId?: string };
  /** An error carries the button "report a bug". "small": the symbol alone, in a narrow card; false: none (the report window's own errors). */
  reportable?: boolean | "small";
  "data-testid"?: string;
}

/**
 * How an error is shown: a headline with the error code that stays visible and an arrow that unfolds the details.
 * Neither is ever cut off. "Copy" copies the complete text (message, details, code, app version, time), also while
 * folded. Layout is rigid: the copy confirmation and the arrow label take their room from the start.
 *
 * The time in the copied text is the moment this failure first showed. A notice that stays in place while another failure replaces the first
 * (the notice under a function dialog is the same element for every failure of the command) must not carry the first failure's time, so
 * the body is keyed by what the notice says: a new failure starts a new moment. Whether the details are unfolded stays with the user.
 */
export function ErrorNotice(props: ErrorNoticeProps) {
  const [open, setOpen] = useState(props.defaultOpen ?? false);
  return <ErrorNoticeBody key={noticeSignature(props.headline, props.code, props.details ?? noDetails)} {...props} open={open} onToggle={() => setOpen((o) => !o)} />;
}

function ErrorNoticeBody({
  headline,
  code,
  details = noDetails,
  actions,
  occurredAt,
  className,
  tone = "error",
  detailsMaxHeight = "min(32vh, 220px)",
  close,
  reportable = true,
  "data-testid": testId,
  open,
  onToggle,
}: ErrorNoticeProps & { open: boolean; onToggle: () => void }) {
  const { t, language } = useI18n();
  // Fresh with every failure (the body is keyed by it), so the copied time is the one of this failure.
  const [firstShown] = useState(() => new Date());
  const detailsId = useId();

  const report = useMemo(() => {
    // Always the desktop program; a page without the bridge (unit tests, the bare dev server) is named as Windows.
    const environment = t("error.environmentDesktop", { os: getDesktopBridge()?.os ?? "win32" });
    return {
      headline,
      code,
      blocks: details,
      version: currentVersion().display,
      environment,
      time: formatTimestamp(occurredAt ?? firstShown, language),
    };
  }, [headline, code, details, t, language, occurredAt, firstShown]);

  const getText = useCallback(() => buildErrorText(report), [report]);
  const isError = tone === "error";
  // The last codes go along with a bug report (report/recent-codes.ts).
  useEffect(() => {
    if (isError && reportable !== false) rememberCode(code);
  }, [isError, reportable, code]);

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      data-error-code={code}
      data-tone={tone}
      data-testid={testId}
      className={cx(
        "selectable relative overflow-hidden rounded-card border bg-surface py-4 pr-[18px] pl-[21px] text-left text-fg shadow-card",
        close ? "border-line-strong" : "border-line",
        className,
      )}
    >
      {/* Accent line: thin, straight, flush on the left edge over the full height. */}
      <span className={cx("absolute top-0 bottom-0 left-0 w-[3px]", tone === "notice" ? "bg-primary" : tone === "warning" ? "bg-warning" : "bg-destructive")} aria-hidden="true" />
      {/* The tab lies in the corner, over the padding of the card; the headline beside it ends before it and wraps. */}
      {close ? (
        <div className="absolute top-0 right-0 flex">
          <CornerTab kind="close" label={close.label} onClick={close.onClick} testId={close.testId} line={false} stretch={false} />
        </div>
      ) : null}
      <div className={cx("flex items-start gap-2.5", close && "min-h-9 pr-[42px]")}>
        {tone === "notice" || tone === "warning" ? (
          <span className={cx("mt-[2px] inline-grid size-4 flex-none place-items-center text-[16px]", tone === "warning" ? "text-warning" : "text-primary")}>
            <Glyph name={tone === "warning" ? "warning" : "info"} />
          </span>
        ) : (
          <StepIcon state="failed" className="mt-[2px]" />
        )}
        <div className="min-w-0 text-[15px] leading-[1.4] font-semibold break-words">
          {headline} <span className="mono text-[13px] font-medium whitespace-nowrap text-muted">({code})</span>
        </div>
      </div>

      {/* A narrow card has no room for the indent and the wide padding: its three buttons have to stand in one row, or the card gets taller than the room kept for it. */}
      <div className={cx("flex flex-wrap items-center justify-end", reportable === "small" ? "gap-1.5" : "gap-2 pl-[26px]", close ? "mt-2" : "mt-3")}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={onToggle}
          className="mr-auto inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm pr-1.5 text-[13.5px] font-semibold text-primary"
        >
          <IconChevronRight
            size={14}
            className={cx("transition-transform duration-150", open && "rotate-90")}
          />
          {/* Both labels take room in the same cell, so the width stays the same. */}
          <span className="inline-grid text-left">
            <span className={cx("col-start-1 row-start-1", open && "invisible")} aria-hidden={open}>
              {t("common.showDetails")}
            </span>
            <span className={cx("col-start-1 row-start-1", !open && "invisible")} aria-hidden={!open}>
              {t("common.hideDetails")}
            </span>
          </span>
        </button>
        <CopyButton getText={getText} className={reportable === "small" ? "px-2.5!" : undefined} />
        {isError && reportable !== false ? <ReportButton small={reportable === "small"} getError={() => ({ headline, code, details })} /> : null}
        {actions}
      </div>

      {open ? (
        <div id={detailsId} className="mt-3 ml-[26px] rounded-ctl bg-surface-2">
          <ScrollArea viewportClassName="px-3.5 py-2.5 text-[13px] leading-normal" style={{ maxHeight: detailsMaxHeight }}>
            {details.filter((block) => !block.copyOnly).map((block, index) =>
              block.kind === "code" ? (
                <p key={index} className="mono mb-[7px] text-[12.5px] break-words whitespace-pre-wrap">
                  {block.text}
                </p>
              ) : (
                <p key={index} className="mb-[7px]">
                  {block.text}
                </p>
              ),
            )}
            <p className="mono text-xs break-words text-muted">{metaLine(report)}</p>
          </ScrollArea>
        </div>
      ) : null}
    </div>
  );
}

/** One text the room of a notice is reserved for: the headline and the code of a failure. */
export interface ErrorNoticeReserveText {
  headline: string;
  code: string;
}

/**
 * The room of a folded ErrorNotice, without being one: the same padding, headline wrapping and button row, invisible and out of the reading
 * order, so a place that lays the notice over its surroundings later can keep the room from the start. Every candidate takes room in one grid cell,
 * so the cell is as tall as the longest. Keep the metrics in step with ErrorNotice above.
 */
export function ErrorNoticeReserve({ candidates, className }: { candidates: readonly ErrorNoticeReserveText[]; className?: string }) {
  return (
    <div aria-hidden="true" className={cx("grid [visibility:hidden]", className)}>
      {candidates.map((c, i) => (
        <div key={i} className="col-start-1 row-start-1 border border-transparent py-4 pr-[18px] pl-[21px]">
          <div className="flex items-start gap-2.5">
            <span className="mt-[2px] inline-block size-4 flex-none" />
            <div className="min-w-0 text-[15px] leading-[1.4] font-semibold break-words">
              {c.headline} <span className="mono text-[13px] font-medium whitespace-nowrap">({c.code})</span>
            </div>
          </div>
          <div className="mt-3 h-9" />
        </div>
      ))}
    </div>
  );
}
