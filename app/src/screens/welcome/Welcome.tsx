import { motion } from "motion/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { branding } from "../../branding.ts";
import { useT } from "../../i18n/runtime.ts";
import { openEntry } from "../../platform-limits.ts";
import { Button } from "../../ui/Button.tsx";
import { CreditLine, Logo, Wordmark } from "../../ui/Brand.tsx";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { CornerTabHeader } from "../../ui/CornerTabFrame.tsx";
import { cx } from "../../ui/cx.ts";
import { IconChevronRight, IconFree, IconOpen, IconTour } from "../../ui/icons.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { Modal } from "../../ui/Modal.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { currentVersion } from "../../version.ts";
import { FeaturesPage } from "./FeaturesPage.tsx";
import { nextPage, previousPage, stepState, type WelcomePage } from "./steps.ts";
import "./welcome.css";

export interface WelcomeProps {
  open: boolean;
  /** Esc, the close button, "Skip" and "Later": the dialog goes away for this start. */
  onClose: () => void;
  onNewProject: () => void;
  onOpenProject: () => void;
  onTour: () => void;
  /** The checkbox "Don't show this at the next start". */
  dontShowAgain: boolean;
  onDontShowAgainChange: (value: boolean) => void;
}

/**
 * Welcome at program start, three pages: the slogan "Sketch first, then build." beside a picture of one model, half in the 3D view, half rendered, with the early-access note, then what this version can
 * do (one card per product area, each opens the feature overview), then "How do you want to start?". It appears at every start until the user ticks "Don't show this at the next start". The language page
 * is not here: the setup chooses the language.
 */
export function Welcome({ open, onClose, onNewProject, onOpenProject, onTour, dontShowAgain, onDontShowAgainChange }: WelcomeProps) {
  const t = useT();
  const [page, setPage] = useState<WelcomePage>(1);
  const titleId = useId();
  const nextRef = useRef<HTMLButtonElement>(null);
  const firstActionRef = useRef<HTMLButtonElement>(null);

  // Keep the keyboard focus on the main control of the page that is showing.
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    (page === 3 ? firstActionRef : nextRef).current?.focus();
  }, [page]);

  const steps: readonly { page: WelcomePage; label: string }[] = [
    { page: 1, label: t("welcome.stepIntro") },
    { page: 2, label: t("welcome.stepFeatures") },
    { page: 3, label: t("welcome.stepStart") },
  ];

  const opening = openEntry() ?? { title: t("welcome.openProject"), hint: t("welcome.openProjectHint") };
  const actions: readonly { icon: ReactNode; title: string; hint: string; run: () => void; primary?: boolean; ref?: typeof firstActionRef }[] = [
    { icon: <Glyph name="plus" strokeWidth={1.8} />, title: t("welcome.newProject"), hint: t("welcome.newProjectHint"), run: onNewProject, primary: true, ref: firstActionRef },
    { icon: <IconOpen />, title: opening.title, hint: opening.hint, run: onOpenProject },
    { icon: <IconTour />, title: t("welcome.tour"), hint: t("welcome.tourHint"), run: onTour },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      aria-labelledby={titleId}
      initialFocus={nextRef}
      closeOnBackdrop={false}
      className="grid h-[min(600px,calc(100vh-min(12vh,120px)-16px))] w-[920px] grid-cols-[300px_1fr] overflow-hidden rounded-card border border-line bg-surface text-fg shadow-dialog max-[860px]:grid-cols-1"
    >
      <aside className="hc-night flex flex-col px-[30px] pt-[30px] max-[860px]:hidden" aria-hidden="true">
        <div className="hc-night-grid" />
        <Logo size={300} source="medium" className="hc-night-mark" />
        <div className="relative z-[1] flex items-center gap-3">
          <Logo size={40} source="medium" />
          <Wordmark size={27} />
        </div>
        <div className="hc-night-what relative z-[1] mt-3 text-[11.5px] font-semibold tracking-[0.16em] uppercase">
          {t("welcome.firstStart")}
        </div>
        <ol className="relative z-[1] mt-10 flex list-none flex-col p-0">
          {steps.map((step) => {
            const state = stepState(step.page, page);
            return (
              <li key={step.page} className="hc-night-step" data-state={state}>
                <span className="hc-night-dot">
                  {state === "done" ? (
                    <svg width="12" height="12" viewBox="0 0 16 16">
                      <path d="M3.4 8.4l3 3 6.2-7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : (
                    step.page
                  )}
                </span>
                {step.label}
              </li>
            );
          })}
        </ol>
        <div className="hc-night-foot relative z-[1] mt-auto pt-3.5 pb-5">
          <div className="mono text-[#d5e2ea]">{currentVersion().display}</div>
          <CreditLine onDark className="mt-1 block" />
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-col bg-surface">
        {/* The header names the page (the same words as the step in the side panel); it is one line on every page, so the corner tab never moves. */}
        <CornerTabHeader
          action={{ kind: "close", label: t("common.closeWindow", { name: t("welcome.dialogLabel") }), onClick: onClose, testId: "welcome-close" }}
          contentClassName="pl-10"
        >
          <div className="text-[15px] font-semibold" data-testid="welcome-header-title">
            {steps[page - 1]!.label}
          </div>
        </CornerTabHeader>

        <ScrollArea className="flex-1" viewportClassName={page === 1 ? undefined : "px-10 pt-6 pb-4"}>
          {page === 1 ? (
            <section aria-labelledby={titleId} className="hc-intro">
              <div className="hc-intro-words">
                {/* The slogan is English in both languages, like on the loading screen; lang tells screen readers so. */}
                <h2 id={titleId} lang="en" className="text-[27px] leading-[1.2] font-semibold tracking-[-0.015em] text-balance">
                  {branding.slogan}
                </h2>
                <p className="mt-[18px] flex items-center gap-3 text-[13.5px]">
                  <span className="grid size-7 flex-none place-items-center rounded-ctl bg-primary-soft text-base text-primary">
                    <IconFree />
                  </span>
                  {t("welcome.pointFree")}
                </p>
                <p className="hc-intro-note relative pl-[15px] text-[13px] text-muted">
                  <span className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" aria-hidden="true" />
                  <b className="font-semibold text-fg">{t("welcome.earlyTitle")}</b> {t("welcome.earlyText")}
                </p>
              </div>
              {/* Says nothing the slogan does not say already: one model, half in the 3D view, half rendered. */}
              <div className="hc-intro-picture" aria-hidden="true" data-testid="welcome-picture" />
            </section>
          ) : page === 2 ? (
            <FeaturesPage titleId={titleId} />
          ) : (
            <section aria-labelledby={titleId}>
              <h2 id={titleId} className="text-[27px] leading-[1.2] font-semibold tracking-[-0.015em]">
                {t("welcome.startTitle")}
              </h2>
              <div className="mt-[22px] grid gap-2.5">
                {actions.map((action, index) => (
                  <motion.button
                    key={action.title}
                    ref={action.ref}
                    type="button"
                    onClick={action.run}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.06 + index * 0.06, duration: 0.25 }}
                    className={cx(
                      "relative grid w-full cursor-pointer grid-cols-[40px_1fr_auto] items-center gap-3.5 overflow-hidden rounded-card border px-4 py-3.5 text-left",
                      action.primary ? "border-primary bg-primary-soft" : "border-line bg-surface-2 hover:border-line-strong",
                    )}
                  >
                    {action.primary ? <span className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" aria-hidden="true" /> : null}
                    <span
                      className={cx(
                        "grid size-10 place-items-center rounded-ctl text-xl",
                        action.primary ? "bg-primary text-on-primary" : "bg-surface text-primary",
                      )}
                    >
                      {action.icon}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[15px] font-semibold">{action.title}</span>
                      <span className="block text-[13px] text-muted">{action.hint}</span>
                    </span>
                    <span className="text-lg text-muted">
                      <IconChevronRight />
                    </span>
                  </motion.button>
                ))}
              </div>
            </section>
          )}
        </ScrollArea>

        <div className="flex h-[76px] flex-none items-center gap-3.5 border-t border-line px-10">
          <Checkbox checked={dontShowAgain} onChange={onDontShowAgainChange} label={t("welcome.dontShowAgain")} className="min-w-0 flex-1" />
          {page === 1 ? (
            <>
              <Button variant="quiet" size="lg" onClick={onClose}>
                {t("common.skip")}
              </Button>
              <Button ref={nextRef} variant="primary" size="lg" className="min-w-[104px]" onClick={() => setPage(nextPage(page))}>
                {t("common.next")}
              </Button>
            </>
          ) : page === 2 ? (
            <>
              <Button size="lg" onClick={() => setPage(previousPage(page))}>
                {t("common.back")}
              </Button>
              <Button ref={nextRef} variant="primary" size="lg" className="min-w-[104px]" onClick={() => setPage(nextPage(page))}>
                {t("common.next")}
              </Button>
            </>
          ) : (
            <>
              <Button size="lg" onClick={() => setPage(previousPage(page))}>
                {t("common.back")}
              </Button>
              <Button size="lg" onClick={onClose}>
                {t("common.later")}
              </Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
