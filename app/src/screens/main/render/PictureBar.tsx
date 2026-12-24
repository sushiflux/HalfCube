// The bar under a picture: how far it is while it is made, what it is and what can be done with it when it is finished. The bar keeps its place and its height.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../../i18n/runtime.ts";
import type { ProjectPicture } from "../../../render/pictures.ts";
import type { RenderJob, RenderPhase } from "../../../render/session.ts";
import { cx } from "../../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../../ui/Glyph.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import { factsText } from "./picture-words.ts";
import { percentOf, percentText, progressText } from "./render-model.ts";
import type { PictureActions } from "./use-picture-actions.ts";

/** Where the bar stands: over the lower edge of the view, never wider than it. */
function Bar({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-[4] flex justify-center px-3">
      <div role="group" aria-label={t("main.render.barLabel")} data-overlay="" data-testid="render-bar" className="pointer-events-auto flex h-11 max-w-full items-center gap-2 rounded-ctl border border-line-strong bg-surface pr-1 pl-3.5 text-[13px] whitespace-nowrap text-fg shadow-card">
        {children}
      </div>
    </div>
  );
}

const BUTTON = "inline-flex h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-ctl px-2.5 text-[13px] font-medium hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

export function ProgressTrack({ percent, className }: { percent: number; className: string }) {
  return (
    <span aria-hidden="true" className={cx("relative block h-1 flex-none overflow-hidden rounded-sm bg-[var(--c-progress-track)]", className)}>
      <i className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${percent}%` }} />
    </span>
  );
}

export function ProgressBar({ job, phase, endsAt, narrow, onCancel }: { job: RenderJob; phase: RenderPhase; endsAt: number | null; narrow: boolean; onCancel: () => void }) {
  const { t, language } = useI18n();
  // The rest counts down between two steps of the picture.
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  const percent = percentOf(phase, job);
  const words = progressText(t, phase, endsAt === null ? null : endsAt - now);
  return (
    <Bar>
      <span role="progressbar" aria-label={t("main.render.running")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${percentText(percent, language)}, ${words}`} className="flex items-center gap-2.5" data-testid="render-progress">
        <b className="min-w-[42px] font-semibold tabular-nums" data-testid="render-percent">{percentText(percent, language)}</b>
        <ProgressTrack percent={percent} className={narrow ? "w-[72px]" : "w-[200px]"} />
        <span className={cx("text-muted", narrow ? "min-w-[120px] whitespace-normal leading-4" : "min-w-[178px]")} data-testid="render-rest">{words}</span>
      </span>
      <button type="button" onClick={onCancel} disabled={phase === "stopping" || phase === "finishing"} data-testid="render-cancel" className={cx(BUTTON, "disabled:cursor-not-allowed disabled:opacity-45")}>
        {t("main.render.cancel")}
      </button>
    </Bar>
  );
}

function IconButton({ glyph, label, testId, onClick }: { glyph: GlyphName; label: string; testId: string; onClick: () => void }) {
  return (
    <Tip label={label} side="top" fixed>
      <button type="button" aria-label={label} data-testid={testId} onClick={onClick} className={cx(BUTTON, "w-[34px] px-0! text-[18px] text-muted hover:text-fg")}>
        <Glyph name={glyph} />
      </button>
    </Tip>
  );
}

export function FinishedBar({ picture, stoppedAt, narrow, actions }: { picture: ProjectPicture; stoppedAt: number | undefined; narrow: boolean; actions: PictureActions }) {
  const { t, language } = useI18n();
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async (): Promise<void> => {
    const ok = await actions.copy(picture);
    setCopied(ok ? "copied" : "failed");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied("idle"), 1600);
  };
  const copyWords = { idle: t("main.render.copy"), copied: t("main.render.copied"), failed: t("main.render.copyFailed") };
  const title = picture.stopped ? (stoppedAt === undefined ? t("main.render.stopped") : t("main.render.stoppedAt", { percent: percentText(stoppedAt, language) })) : t(`main.render.mood.${picture.mood}`);
  return (
    <Bar>
      <span className="flex min-w-0 items-baseline gap-2 pr-1" data-testid="render-facts">
        <b className="font-semibold">{title}</b>
        {narrow ? null : <span className="text-muted">{factsText(t, picture)}</span>}
      </span>
      <button type="button" onClick={() => void actions.save(picture)} data-testid="render-save" className={cx(BUTTON, "border border-line-strong")}>
        <span aria-hidden="true" className="flex text-[17px]">
          <Glyph name="deviceFloppy" />
        </span>
        {narrow ? t("main.render.save") : t("main.render.saveAs")}
      </button>
      <button type="button" aria-label={t("main.render.copy")} onClick={() => void copy()} data-testid="render-copy" data-copy-state={copied} className={BUTTON}>
        {/* The three answers lie in one cell, so the confirmation moves nothing. */}
        <span className="grid">
          {(["idle", "copied", "failed"] as const).map((id) => (
            <span key={id} aria-hidden={id !== copied} className={cx("col-start-1 row-start-1 text-center", id !== copied && "invisible")}>
              {copyWords[id]}
            </span>
          ))}
        </span>
      </button>
      <span className="sr-only" role="status">
        {copied === "idle" ? "" : copyWords[copied]}
      </span>
      <IconButton glyph="trash" label={t("main.render.delete")} testId="render-delete" onClick={() => void actions.remove(picture)} />
    </Bar>
  );
}

export function FailedBar({ onDismiss }: { onDismiss: () => void }) {
  const { t } = useI18n();
  return (
    <Bar>
      <b className="font-semibold">{t("main.render.failed")}</b>
      <IconButton glyph="trash" label={t("main.render.dismiss")} testId="render-dismiss" onClick={onDismiss} />
    </Bar>
  );
}
