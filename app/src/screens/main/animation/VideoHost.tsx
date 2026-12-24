// The window "Video ausgeben": size, pictures per second, one animation or all, then the system's save dialog, then the progress, and at the end the way to the file or
// what went wrong. While a video is made the window stays in front, so nothing else can be done; Esc asks before it ends the work. The window keeps its size from the
// first choice to the end. VideoView is the drawn part (props only); VideoHost holds the state and does the work.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatBytes } from "../../../files/when.ts";
import { sanitizeFileName } from "../../../export/export-file.ts";
import { chooseVideoTarget, type VideoTarget } from "../../../files/video-file.ts";
import { videoFailureText, type VideoFailureText } from "../../../files/video-failure.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import { animationById } from "../../../document/animations.ts";
import type { HalfCubeDocument } from "../../../document/types.ts";
import { Button } from "../../../ui/Button.tsx";
import { useConfirm } from "../../../ui/Confirm.tsx";
import { cx } from "../../../ui/cx.ts";
import { Dialog } from "../../../ui/Dialog.tsx";
import { ErrorNotice } from "../../../ui/ErrorNotice.tsx";
import { Glyph } from "../../../ui/Glyph.tsx";
import { Segmented } from "../../../ui/Segmented.tsx";
import { VIDEO_FPS } from "../../../video/format.ts";
import type { DocumentView } from "../../../viewport/document-view.ts";
import type { PictureView } from "../../../viewport/picture-view.ts";
import type { AnimationController } from "./controller.ts";
import { exportVideo, takeVideoSource } from "./video-export.ts";
import { videoExportFailureText } from "./video-failure.ts";
import { contentOf, DEFAULT_VIDEO_CHOICE, estimatedBytes, formatOf, fpsPossible, VIDEO_BEGINS, VIDEO_SIZE_IDS, videoSizeLabel, VideoPace, type VideoChoice, type VideoContent, type VideoState } from "./video-model.ts";

/** What the window shows. */
export type VideoStage =
  /** `asking`: the save dialog is open. */
  | { kind: "choice"; asking: boolean }
  | { kind: "running"; state: VideoState | null }
  | { kind: "saved"; name: string; bytes: number; target: VideoTarget | null; revealFailed: string | null }
  | { kind: "failed"; failure: VideoFailureText };

export interface VideoViewProps {
  stage: VideoStage;
  choice: VideoChoice;
  content: VideoContent;
  onChoice: (choice: VideoChoice) => void;
}

function Choices({ choice, content, onChoice, asking }: Omit<VideoViewProps, "stage"> & { asking: boolean }) {
  const { t, language } = useI18n();
  const choose = (change: Partial<VideoChoice>): void => {
    if (!asking) onChoice({ ...choice, ...change });
  };
  const row = (label: string, control: ReactNode): ReactNode => (
    <>
      <span className="font-medium">{label}</span>
      <span className="flex min-w-0">{control}</span>
    </>
  );
  return (
    <div className="grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] items-center gap-x-5 gap-y-3.5 text-[13.5px]" data-testid="video-choices">
      {row(
        t("steps.video.size"),
        <Segmented
          label={t("steps.video.size")}
          value={choice.size}
          onChange={(size) => choose({ size })}
          options={VIDEO_SIZE_IDS.map((id) => ({ value: id, label: videoSizeLabel(id), testId: `video-size-${id}` }))}
        />,
      )}
      {row(
        t("steps.video.rate"),
        <Segmented
          label={t("steps.video.rate")}
          value={String(formatOf(choice).fps)}
          onChange={(fps) => choose({ fps: fps === "60" ? 60 : 30 })}
          options={VIDEO_FPS.map((fps) => ({
            value: String(fps),
            label: String(fps),
            testId: `video-fps-${fps}`,
            disabled: !fpsPossible(choice.size, fps),
            hint: t("steps.video.rateHint", { size: videoSizeLabel(choice.size) }),
          }))}
        />,
      )}
      {row(
        t("steps.video.content"),
        <Segmented
          label={t("steps.video.content")}
          value={content.content}
          onChange={(value) => choose({ content: value })}
          options={[
            { value: "this", label: t("steps.video.contentThis"), testId: "video-content-this", disabled: !content.thisPossible, hint: t("steps.video.thisEmpty") },
            { value: "all", label: t("steps.video.contentAll"), testId: "video-content-all", disabled: !content.allPossible, hint: t("steps.video.onlyOne") },
          ]}
        />,
      )}
      {row(
        t("steps.video.fileSize"),
        <span className="flex h-9 items-center text-muted" data-testid="video-estimate">
          {t("steps.video.fileSizeAbout", { size: formatBytes(estimatedBytes(choice, content), language) })}
        </span>,
      )}
    </div>
  );
}

function Running({ state }: { state: VideoState | null }) {
  const { t } = useI18n();
  const percent = state?.percent ?? 0;
  const remaining = state?.remaining;
  return (
    <div className="flex flex-col justify-center gap-2.5" data-testid="video-running">
      <div className="flex items-baseline justify-between gap-4 text-[13.5px]">
        <span className="font-semibold" data-testid="video-percent">
          {state === null ? t("steps.video.preparing") : t("steps.video.percent", { percent })}
        </span>
        <span className="text-muted" data-testid="video-remaining">
          {remaining ? t(remaining.unit === "s" ? "steps.video.remainingSeconds" : "steps.video.remainingMinutes", { count: remaining.count }) : null}
        </span>
      </div>
      <div role="progressbar" aria-label={t("steps.video.title")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1 overflow-hidden rounded-sm bg-progress-track">
        <div className="h-full bg-primary" style={{ width: `${percent}%` }} />
      </div>
      {/* The room of the line is always kept. */}
      <p role="status" className="min-h-10 text-[13px] text-muted">
        {state?.again ? t("steps.video.again") : null}
      </p>
    </div>
  );
}

export function VideoView({ stage, choice, content, onChoice }: VideoViewProps) {
  const { t, language } = useI18n();
  return (
    // Everything stands in the same cell, and the choices always take their room: the window does not change its size.
    <div className="grid py-1 [&>*]:col-start-1 [&>*]:row-start-1" data-testid="video-dialog" data-stage={stage.kind}>
      <div className={cx(stage.kind !== "choice" && "invisible")} aria-hidden={stage.kind !== "choice"}>
        <Choices choice={choice} content={content} onChoice={onChoice} asking={stage.kind === "choice" && stage.asking} />
      </div>
      {stage.kind === "running" ? <Running state={stage.state} /> : null}
      {stage.kind === "saved" ? (
        <div role="status" className="flex flex-col justify-center gap-1" data-testid="video-saved">
          <p className="flex items-center gap-2 text-[15px] font-semibold">
            <span aria-hidden="true" className="flex text-[17px] text-primary">
              <Glyph name="check" />
            </span>
            {t("steps.video.saved")}
          </p>
          <p className="pl-[25px] text-[13px] [overflow-wrap:anywhere] text-muted">{t("steps.video.savedAs", { name: stage.name, size: formatBytes(stage.bytes, language) })}</p>
          <p className="min-h-10 pl-[25px] text-[13px] [overflow-wrap:anywhere] text-destructive">{stage.revealFailed}</p>
        </div>
      ) : null}
      {stage.kind === "failed" ? (
        <div className="self-center">
          <ErrorNotice headline={stage.failure.headline} code={stage.failure.code} details={stage.failure.details} data-testid="video-error" />
        </div>
      ) : null}
    </div>
  );
}

export interface VideoHostProps {
  open: boolean;
  onClose: () => void;
  controller: AnimationController;
  viewport: DocumentView | null;
  doc: HalfCubeDocument;
  /** The shown animation. */
  animation: string | null;
  documentName: string;
  /** Says something in the status line. */
  show: (message: { text: string; tone: "info" | "warning" }) => void;
  /** Tests of the dev channel: is handed the view that draws the pictures. */
  onView?: ((view: PictureView) => void) | undefined;
}

export function VideoHost({ open, onClose, controller, viewport, doc, animation, documentName, show, onView }: VideoHostProps) {
  const { t, language } = useI18n();
  const confirm = useConfirm();
  const [choice, setChoice] = useState<VideoChoice>(DEFAULT_VIDEO_CHOICE);
  const [stage, setStage] = useState<VideoStage>({ kind: "choice", asking: false });
  /** The video that is being made. */
  const work = useRef<AbortController | null>(null);
  const asked = useRef(false);
  /** The button Enter presses. */
  const main = useRef<HTMLButtonElement>(null);
  useEffect(() => () => work.current?.abort(), []);
  // The buttons change when the video is done: the keyboard goes on with the new ones, unless a question lies over them.
  useEffect(() => {
    if ((stage.kind === "saved" || stage.kind === "failed") && !asked.current) main.current?.focus();
  }, [stage.kind]);

  const content = contentOf(doc, animation, choice.content);
  const busy = stage.kind === "running" || (stage.kind === "choice" && stage.asking);

  const run = async (): Promise<void> => {
    if (work.current || !viewport) return;
    // The model and the view as they are at the click; nothing that comes later is in the video.
    controller.pause();
    const source = takeVideoSource(controller, viewport);
    if (!source || content.animations.length === 0) return;
    const abort = new AbortController();
    work.current = abort;
    setStage({ kind: "choice", asking: true });
    try {
      const only = content.content === "this" ? animationById(doc, content.animations[0]!)?.name : undefined;
      const answer = await chooseVideoTarget({
        suggestedName: sanitizeFileName(only === undefined ? documentName : `${documentName} ${only}`),
        labels: { title: t("steps.video.saveTitle"), filterName: t("steps.video.filterName") },
      });
      if (answer.kind === "cancelled") return setStage({ kind: "choice", asking: false });
      if (answer.kind === "error") return setStage({ kind: "failed", failure: videoFailureText(t, language, answer.error) });
      const { target } = answer;
      setStage({ kind: "running", state: null });
      const pace = new VideoPace();
      let said: VideoState = VIDEO_BEGINS;
      const result = await exportVideo({
        source,
        animations: content.animations,
        format: formatOf(choice),
        sink: target.sink,
        signal: abort.signal,
        onView,
        onProgress: (progress) => {
          const next = pace.next(progress, performance.now());
          if (progress.done > 1 && next.percent === said.percent && next.again === said.again && next.remaining?.count === said.remaining?.count && next.remaining?.unit === said.remaining?.unit) return;
          said = next;
          setStage({ kind: "running", state: next });
        },
      });
      if (result.kind === "saved") setStage({ kind: "saved", name: target.name, bytes: result.bytes, target, revealFailed: null });
      else if (result.kind === "error") setStage({ kind: "failed", failure: videoExportFailureText(t, language, target.name, result.error) });
      else {
        setStage({ kind: "choice", asking: false });
        show({ text: t("steps.video.stopped"), tone: "info" });
      }
    } finally {
      work.current = null;
    }
  };

  const close = async (): Promise<void> => {
    if (stage.kind === "choice" && stage.asking) return;
    if (!work.current) {
      setStage({ kind: "choice", asking: false });
      return onClose();
    }
    if (asked.current) return;
    asked.current = true;
    const running = work.current;
    const stop = await confirm({ title: t("steps.video.stopTitle"), message: t("steps.video.stopText"), confirmLabel: t("steps.video.stopConfirm"), cancelLabel: t("steps.video.stopKeep"), tone: "destructive" });
    asked.current = false;
    if (stop) running.abort();
  };

  const reveal = async (target: VideoTarget): Promise<void> => {
    const message = await target.reveal().then(
      (r) => (r.ok ? null : r.message),
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    setStage((s) => (s.kind === "saved" ? { ...s, revealFailed: message === null ? null : t("steps.video.revealFailed", { message }) } : s));
  };

  const footer =
    stage.kind === "running" ? (
      <Button onClick={() => work.current?.abort()} data-testid="video-stop">
        {t("common.cancel")}
      </Button>
    ) : stage.kind === "saved" ? (
      <>
        <Button onClick={() => stage.target && void reveal(stage.target)} data-testid="video-reveal">
          {t("steps.video.reveal")}
        </Button>
        <Button ref={main} variant="primary" onClick={() => void close()} data-testid="video-done">
          {t("steps.video.close")}
        </Button>
      </>
    ) : stage.kind === "failed" ? (
      <>
        <Button onClick={() => void close()} data-testid="video-done">
          {t("steps.video.close")}
        </Button>
        <Button ref={main} variant="primary" onClick={() => setStage({ kind: "choice", asking: false })} data-testid="video-again">
          {t("steps.video.retry")}
        </Button>
      </>
    ) : (
      <>
        <Button onClick={() => void close()} disabled={busy} data-testid="video-cancel">
          {t("common.cancel")}
        </Button>
        <Button ref={main} variant="primary" onClick={() => void run()} disabled={busy || content.animations.length === 0} data-testid="video-start">
          {t("steps.video.start")}
        </Button>
      </>
    );

  return (
    <Dialog open={open} onClose={() => void close()} title={t("steps.video.title")} showClose closeTestId="video-close" closeOnBackdrop={!busy} initialFocus={main} footer={footer}>
      <VideoView stage={stage} choice={choice} content={content} onChoice={setChoice} />
    </Dialog>
  );
}
