// The intro of the first start: a dialog of one fixed size with six steps (what the program is, and the first things to do). The picture, the text and the buttons keep their
// places from step to step, so nothing moves but the content. Skip, the corner tab and Esc close it at every step; the last step offers the hints of the view.
// It is a modal dialog like the others (the page behind is inert, Tab stays inside, Esc closes), and it opens only when the host says nothing else owns the screen.
import { useEffect, useId, useRef } from "react";
import { useI18n } from "../i18n/runtime.ts";
import type { MessageKey } from "../i18n/types.ts";
import { Button } from "../ui/Button.tsx";
import { CornerTabHeader } from "../ui/CornerTabFrame.tsx";
import { cx } from "../ui/cx.ts";
import { Modal } from "../ui/Modal.tsx";
import { IntroArt, type IntroArtKind } from "./IntroArt.tsx";
import { INTRO_STEPS } from "./live-helper-model.ts";

/** The steps in their order: the picture and the key of the words (main.liveHelper.intro.steps.<name>). */
export const INTRO_CONTENT: readonly { name: IntroArtKind }[] = [{ name: "welcome" }, { name: "sketch" }, { name: "draw" }, { name: "extrude" }, { name: "view" }, { name: "help" }];

export interface IntroDialogProps {
  open: boolean;
  /** The step that is shown (from 0); while the dialog fades out it keeps the one it had. */
  step: number;
  onStep: (step: number) => void;
  /** Skip, the corner tab, Esc and "Fertig": the intro closes. */
  onClose: () => void;
  /** "Hinweise zeigen" at the last step: the intro closes and the hints of the view start. */
  onHints: () => void;
}

export function IntroDialog({ open, step, onStep, onClose, onHints }: IntroDialogProps) {
  const { t } = useI18n();
  const titleId = useId();
  const primary = useRef<HTMLButtonElement>(null);
  const content = INTRO_CONTENT[step] ?? INTRO_CONTENT[0]!;
  const last = step === INTRO_STEPS - 1;
  const base = `main.liveHelper.intro.steps.${content.name}` as const;
  const title = t(`${base}.title` as MessageKey);

  // The button that goes on is a different element at the last step: the focus follows it, so the keyboard keeps working.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    primary.current?.focus({ preventScroll: true });
  }, [step]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      aria-labelledby={titleId}
      initialFocus={primary}
      closeOnBackdrop={false}
      className="h-[min(480px,calc(100vh-min(12vh,120px)-16px))] w-[560px] overflow-hidden rounded-card border border-line bg-surface text-fg shadow-dialog"
    >
      <div
        className="flex size-full flex-col"
        data-testid="intro-dialog"
        data-step={step + 1}
        onKeyDown={(event) => {
          if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          if (event.key === "ArrowRight" && step < INTRO_STEPS - 1) {
            event.preventDefault();
            onStep(step + 1);
          } else if (event.key === "ArrowLeft" && step > 0) {
            event.preventDefault();
            onStep(step - 1);
          }
        }}
      >
        <CornerTabHeader line action={{ kind: "close", label: t("main.liveHelper.intro.closeLabel"), onClick: onClose, testId: "intro-close" }} contentClassName="pl-5">
          <h2 id={titleId} className="text-[14.5px] leading-snug font-semibold">
            {t("main.liveHelper.intro.title")}
          </h2>
        </CornerTabHeader>
        <div className="min-h-0 flex-[1_1_228px] basis-[228px] overflow-hidden">
          <IntroArt key={content.name} kind={content.name} name={title} />
        </div>
        <div className="flex-none px-6 pt-3.5" data-testid="intro-text">
          <h3 className="text-[19px] leading-[1.25] font-semibold" data-testid="intro-title">
            {title}
          </h3>
          <p className="mt-2 h-[69px] overflow-hidden text-[14.5px] leading-[23px]">{t(`${base}.text` as MessageKey)}</p>
          <div className="mt-2 flex items-center gap-3" data-testid="intro-step">
            <ol className="m-0 flex list-none gap-1 p-0" aria-hidden="true">
              {Array.from({ length: INTRO_STEPS }, (_, i) => (
                <li key={i} className={cx("h-[3px] w-4", i === step ? "bg-primary" : i < step ? "bg-primary opacity-55" : "bg-line-strong")} />
              ))}
            </ol>
            <span className="text-[12.5px] text-muted" aria-live="polite">
              {t("main.liveHelper.intro.step", { current: step + 1, total: INTRO_STEPS })}
            </span>
          </div>
        </div>
        <div className="mt-auto flex h-[58px] flex-none items-center gap-2 border-t border-line px-4">
          <Button variant="quiet" onClick={onClose} data-testid="intro-skip" className="-ml-2">
            {t("main.liveHelper.intro.skip")}
          </Button>
          <span className="flex-1" />
          {step > 0 ? (
            <Button onClick={() => onStep(step - 1)} data-testid="intro-back">
              {t("main.liveHelper.intro.back")}
            </Button>
          ) : null}
          {last ? (
            <>
              <Button onClick={onClose} data-testid="intro-done">
                {t("main.liveHelper.intro.done")}
              </Button>
              <Button variant="primary" ref={primary} onClick={onHints} data-testid="intro-hints">
                {t("main.liveHelper.intro.hints")}
              </Button>
            </>
          ) : (
            <Button variant="primary" ref={primary} onClick={() => onStep(step + 1)} data-testid="intro-next">
              {t("main.liveHelper.intro.next")}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
