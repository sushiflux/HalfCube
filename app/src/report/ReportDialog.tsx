// "Report a bug": what happened on the left, on the right what is sent along and the whole report exactly as it goes out. While the build has no address to send to,
// the window offers copying and saving instead of sending and says why. A failure lies over the lower part of the window and moves nothing; what was typed stays.
import { useCallback, useId, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { sandboxLevelStore } from "../engine/sandbox-level.ts";
import { languageInfo } from "../i18n/registry.ts";
import { useI18n } from "../i18n/runtime.ts";
import { getDesktopBridge } from "../platform.ts";
import { Button } from "../ui/Button.tsx";
import { Checkbox } from "../ui/Checkbox.tsx";
import { CopyButton } from "../ui/CopyButton.tsx";
import { CornerTabFrame, CornerTabHeader } from "../ui/CornerTabFrame.tsx";
import { cx } from "../ui/cx.ts";
import { ErrorNotice } from "../ui/ErrorNotice.tsx";
import { Glyph } from "../ui/Glyph.tsx";
import { IconAlert, IconFileExport } from "../ui/icons.tsx";
import { Modal } from "../ui/Modal.tsx";
import { ScrollArea } from "../ui/ScrollArea.tsx";
import { currentVersion } from "../version.ts";
import { activeBackend } from "../viewport/active-backend.ts";
import { reportSession, reportTexts as w, useReport } from "./open.ts";
import { recentCodes } from "./recent-codes.ts";
import { FACT_IDS, fieldProblem, FIELD_IDS, reportLines, type FactId, type FieldId, type ReportLine } from "./report-text.ts";
import { inputOf, reportAsText, type ReportState } from "./session.ts";
import { failureWords, reportFacts, reportLabels } from "./texts.ts";
import { REPORT_LIMITS } from "./wire.ts";

/** The message of a field and whether it is a problem; the calm hint as long as nothing is wrong or the user was not there yet. */
function fieldMessage(id: FieldId, state: ReportState): { text: string; bad: boolean } {
  const problem = state.touched.has(id) || state.tried ? fieldProblem(id, state.draft) : undefined;
  if (problem?.kind === "required") return { text: w(id === "what" ? "requiredWhat" : "requiredSubject"), bad: true };
  if (problem?.kind === "short") return { text: w("tooShort", { length: problem.length, limit: problem.limit }), bad: true };
  if (problem?.kind === "long") return { text: w("tooLong", { length: problem.length, limit: problem.limit }), bad: true };
  if (id === "reply") return { text: w("hints.reply"), bad: false };
  const min = id === "subject" ? REPORT_LIMITS.subjectMin : id === "what" ? REPORT_LIMITS.whatMin : 0;
  return { text: min > 0 && state.draft[id] === "" ? w("hints.subject", { min }) : "", bad: false };
}

function ReportField({ id, state, rows, readOnly, inputRef }: { id: FieldId; state: ReportState; rows?: number; readOnly: boolean; inputRef?: React.RefObject<HTMLInputElement | null> }) {
  const domId = useId();
  const { text, bad } = fieldMessage(id, state);
  const optional = id === "steps" || id === "reply";
  const shared = {
    id: domId,
    "data-testid": `report-${id}`,
    "data-report-field": id,
    value: state.draft[id],
    placeholder: w(`placeholders.${id}`),
    autoComplete: "off",
    spellCheck: false,
    readOnly,
    "aria-invalid": bad,
    "aria-required": !optional,
    "aria-describedby": `${domId}-msg`,
    onBlur: () => reportSession.touch(id),
    className: cx("block w-full rounded-ctl border bg-surface px-2.5 text-[13.5px] text-fg placeholder:text-muted", rows === undefined ? "h-9" : "resize-none py-[7px] leading-[1.45]", bad ? "border-destructive" : "border-line-strong"),
  };
  return (
    <div className="mb-1">
      <label htmlFor={domId} className="mb-1 block text-[13px] font-semibold">
        {w(`fields.${id}`)}
        {optional ? <span className="font-normal text-muted"> {w("optional")}</span> : null}
      </label>
      {rows === undefined ? (
        <input ref={inputRef} type="text" onChange={(e) => reportSession.edit(id, e.currentTarget.value)} {...shared} />
      ) : (
        <textarea rows={rows} onChange={(e) => reportSession.edit(id, e.currentTarget.value)} {...shared} />
      )}
      {/* The room of the longest message is kept, so nothing moves while typing. */}
      <div className="mt-0.5 mb-1.5 grid min-h-[18px] text-[12.5px] leading-[1.4]">
        {[w("tooLong", { length: 88888, limit: 2000 }), ...(id === "what" ? [w("requiredWhat")] : id === "subject" ? [w("requiredSubject")] : id === "reply" ? [w("hints.reply")] : [])].map((ghost) => (
          <span key={ghost} aria-hidden="true" className="invisible col-start-1 row-start-1 pl-5 select-none">
            {ghost}
          </span>
        ))}
        <span id={`${domId}-msg`} role={bad ? "alert" : undefined} data-testid={`report-${id}-message`} className={cx("col-start-1 row-start-1 flex items-start gap-1.5", bad ? "font-medium text-destructive" : "text-muted")}>
          {bad ? (
            <span className="mt-[2px] inline-flex text-sm">
              <IconAlert />
            </span>
          ) : null}
          <span>{text}</span>
        </span>
      </div>
    </div>
  );
}

function Preview({ lines }: { lines: readonly ReportLine[] }) {
  return (
    <div className="relative flex-none rounded-ctl border border-line bg-surface" style={{ height: "clamp(130px, calc(100vh - 590px), 420px)" }}>
      <ScrollArea className="h-full" viewportClassName="h-full px-3.5 py-2.5" role="region" aria-label={w("previewHeading")} data-testid="report-preview">
        <div className="selectable mono text-[12.5px] leading-[1.55] break-words whitespace-pre-wrap">
          {lines.map((line, index) => (
            <div key={index} className={cx(line.style === "heading" && "font-semibold")}>
              {line.lead}
              {line.style === "gap" ? <span className="text-muted">{line.text}</span> : line.text}
              {"\n"}
            </div>
          ))}
        </div>
      </ScrollArea>
    </div>
  );
}

/** Facts that come from the main process: their boxes have their place before it has answered. */
const FROM_MAIN: ReadonlySet<FactId> = new Set(["windows", "gpu", "memory", "displays"]);

/** Two labels in one place, so the button keeps its width. */
function OneOf({ first, second, showSecond }: { first: ReactNode; second: ReactNode; showSecond: boolean }) {
  return (
    <span className="inline-grid">
      <span className={cx("col-start-1 row-start-1 inline-flex items-center justify-center gap-2", showSecond && "invisible")} aria-hidden={showSecond}>
        {first}
      </span>
      <span className={cx("col-start-1 row-start-1 inline-flex items-center justify-center gap-2", !showSecond && "invisible")} aria-hidden={!showSecond}>
        {second}
      </span>
    </span>
  );
}

const icon = (name: "send" | "check") => (
  <span className="inline-flex text-base">
    <Glyph name={name} />
  </span>
);

export function ReportDialog() {
  const { t, language } = useI18n();
  const state = useReport();
  const titleId = useId();
  const subject = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const sandbox = useSyncExternalStore(sandboxLevelStore.subscribe, sandboxLevelStore.get, sandboxLevelStore.get);
  // `language` is a dependency although only the words behind it change: they are read through the store.
  const labels = useMemo(() => reportLabels((key, params) => t(`main.report.${key}`, params)), [t]);
  const { open, info } = state;
  const facts = useMemo(
    () =>
      open
        ? reportFacts((key, params) => t(`main.report.${key}`, params), {
            info,
            version: currentVersion(),
            graphics: activeBackend(),
            language: languageInfo[language].name,
            sandbox: sandbox?.level,
            codes: recentCodes(),
          })
        : {},
    [open, info, sandbox, t, language],
  );
  const asText = useCallback(() => reportAsText(reportSession.get(), facts, labels), [facts, labels]);
  const save = () => void reportSession.save(asText(), { suggestedName: w("fileName"), title: w("saveTitle"), filterName: w("saveType") });

  const { phase, draft } = state;
  const canSend = info?.canSend === true;
  const sending = phase.kind === "sending";
  const sent = phase.kind === "sent";
  const locked = sending || sent;
  const incomplete = state.tried && FIELD_IDS.some((id) => fieldProblem(id, draft) !== undefined);
  const failure = phase.kind === "failed" ? { ...phase.failure, ...failureWords(w, phase.failure.code) } : undefined;
  const hasError = state.cleaning || state.error !== undefined;
  const boxes = FACT_IDS.filter((id) => facts[id] !== undefined || (!state.asked && FROM_MAIN.has(id)));

  const send = () => {
    void reportSession.send(facts, labels);
    const bad = FIELD_IDS.find((id) => fieldProblem(id, draft) !== undefined);
    if (bad !== undefined) body.current?.querySelector<HTMLElement>(`[data-report-field="${bad}"]`)?.focus();
  };
  const box = (id: FactId | "error", label: string) => (
    <Checkbox
      key={id}
      className={cx("min-h-[27px]", id === "error" && "col-span-full")}
      tone="text"
      checked={!draft.off.has(id)}
      disabled={locked}
      onChange={(on) => reportSession.toggle(id, on)}
      label={<span className="font-normal">{label}</span>}
      data-testid={`report-with-${id}`}
    />
  );
  const status = (): { text: string; good?: boolean; bad?: boolean } => {
    if (phase.kind === "sent") return { text: w("success"), good: true };
    if (sending) return { text: w("sending") };
    if (incomplete) return { text: w("incomplete"), bad: true };
    if (state.savedAs !== undefined) return { text: w("saved", { name: state.savedAs }), good: true };
    return { text: canSend ? w("idle") : w("off") };
  };
  const now = status();

  return (
    <Modal open={open} onClose={reportSession.close} closeOnBackdrop={false} aria-labelledby={titleId} initialFocus={subject} top="compact" className="w-[940px]">
      <CornerTabFrame className="flex max-h-[calc(100vh-min(5vh,40px)-14px)] flex-col" data-testid="report-window" data-phase={phase.kind}>
        <CornerTabHeader line contentClassName="px-6 py-2" action={{ kind: "close", label: w("close"), onClick: reportSession.close, testId: "report-close" }}>
          <h2 id={titleId} className="text-[15px] font-semibold">
            {w("button")}
          </h2>
        </CornerTabHeader>

        <div ref={body} className="relative flex min-h-0 flex-1">
          <div className="grid min-h-0 w-full flex-1 grid-cols-2 max-[800px]:grid-cols-1 max-[800px]:overflow-y-auto">
            <ScrollArea className="flex min-w-0 flex-col" viewportClassName="min-h-0 flex-1 px-6 pt-3.5 pb-3">
              <p className="mb-3.5 text-[13px] leading-normal text-muted">{canSend || !state.asked ? w("intro") : w("introOff")}</p>
              <ReportField id="subject" state={state} readOnly={locked} inputRef={subject} />
              <ReportField id="what" state={state} rows={4} readOnly={locked} />
              <ReportField id="steps" state={state} rows={3} readOnly={locked} />
              <ReportField id="reply" state={state} readOnly={locked} />
            </ScrollArea>

            <ScrollArea className="flex min-w-0 flex-col border-l border-line bg-surface-2 max-[800px]:border-t max-[800px]:border-l-0" viewportClassName="flex min-h-0 flex-1 flex-col px-6 pt-3.5 pb-4">
              <h3 className="text-[13px] font-semibold">{w("previewHeading")}</h3>
              <p className="mt-1 flex gap-1.5 text-[12.5px] leading-[1.4] text-muted">
                <span className="mt-[2px] inline-flex text-[13px]">
                  <Glyph name="lock" />
                </span>
                {w("anonymous")}
              </p>
              <fieldset className="m-0 mt-3 min-w-0 border-0 p-0">
                <legend className="mb-1.5 p-0 text-[13px] font-semibold">{canSend || !state.asked ? w("alongHeading") : w("alongHeadingOff")}</legend>
                <div className="grid grid-cols-2 gap-x-3.5 gap-y-0.5">
                  {hasError ? box("error", w("errorText")) : null}
                  {boxes.map((id) => box(id, w(`facts.${id}`)))}
                </div>
              </fieldset>
              <div className="mt-3">
                <Preview lines={reportLines(inputOf(state, facts), labels)} />
              </div>
              <div className="relative mt-3 flex-none overflow-hidden rounded-ctl border border-line bg-surface py-2 pr-3 pl-[15px] text-[12.5px] leading-[1.45]">
                <span className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" aria-hidden="true" />
                <b className="mb-0.5 block font-semibold">{w("privacyHeading")}</b>
                {canSend || !state.asked ? w("privacy") : w("privacyOff")}
              </div>
            </ScrollArea>
          </div>

          {failure ? (
            <div className="absolute right-6 bottom-4 left-6">
              <ErrorNotice
                headline={failure.title}
                code={failure.code}
                details={[
                  { kind: "text", text: failure.text },
                  { kind: "text", text: failure.kept },
                  { kind: "code", text: failure.systemText },
                ]}
                defaultOpen
                detailsMaxHeight="min(24vh, 140px)"
                reportable={false}
                close={{ label: w("failure.close", { title: failure.title }), onClick: reportSession.dismissFailure, testId: "report-failure-close" }}
                data-testid="report-failure"
                actions={
                  <>
                    <CopyButton getText={asText} label={w("copy")} />
                    <Button icon={<IconFileExport />} onClick={save}>
                      {w("save")}
                    </Button>
                  </>
                }
              />
            </div>
          ) : null}
        </div>

        <div className={cx("flex min-h-[76px] flex-none flex-wrap items-center gap-2.5 border-t border-line px-6 py-2", !state.asked && "invisible")}>
          <div role="status" data-testid="report-status" className={cx("flex min-h-10 min-w-[220px] flex-1 items-center gap-2 text-[12.5px] leading-[1.4]", now.bad ? "font-medium text-destructive" : now.good ? "font-medium text-fg" : "text-muted")}>
            {now.good || now.bad ? <span className={cx("inline-flex flex-none text-base", now.good && "text-create")}>{now.good ? <Glyph name="check" /> : <IconAlert />}</span> : null}
            <span>
              {now.text}
              {phase.kind === "sent" ? (
                <span className="selectable mono ml-1.5 whitespace-nowrap" data-testid="report-number">
                  {w("number", { number: phase.number })}
                </span>
              ) : null}
            </span>
          </div>
          {canSend ? (
            <>
              <Button onClick={reportSession.close} data-testid="report-cancel">
                <OneOf first={t("common.cancel")} second={w("done")} showSecond={sent} />
              </Button>
              <Button variant="primary" loading={sending} disabled={sent || state.cleaning} onClick={send} data-testid="report-send">
                <OneOf
                  first={
                    <>
                      {icon("send")}
                      {w("send")}
                    </>
                  }
                  second={
                    <>
                      {icon("check")}
                      {w("sent")}
                    </>
                  }
                  showSecond={sent}
                />
              </Button>
            </>
          ) : (
            <>
              {getDesktopBridge()?.report ? (
                <Button icon={<IconFileExport />} onClick={save} data-testid="report-save">
                  {w("save")}
                </Button>
              ) : null}
              <span data-testid="report-copy">
                <CopyButton variant="primary" getText={asText} label={w("copy")} />
              </span>
            </>
          )}
        </div>
      </CornerTabFrame>
    </Modal>
  );
}

