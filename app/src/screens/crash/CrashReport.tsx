// "Report this error" on the crash page: the same report as in the program's window, drawn without any of its parts. Always English: the words come straight from
// the English text files (the report's own and crash-page.en.json), not through the app's translation, and the colours from crash.css. What can fail here (the bridge, the open document's names) is asked
// carefully and simply missing then.
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { branding } from "../../branding.ts";
import { sandboxLevelStore } from "../../engine/sandbox-level.ts";
import english from "../../../../translations/en/main/report.json" with { type: "json" };
import page from "./crash-page.en.json" with { type: "json" };
import { lockedReason } from "../../platform-limits.ts";
import { getDesktopBridge } from "../../platform.ts";
import { documentNames } from "../../report/known-names.ts";
import { recentCodes } from "../../report/recent-codes.ts";
import { FACT_IDS, fieldProblem, FIELD_IDS, reportLines, type FactId, type FieldId, type Facts } from "../../report/report-text.ts";
import { scrubText } from "../../report/scrub.ts";
import { createReportSession, inputOf, reportAsText, type ReportState } from "../../report/session.ts";
import { failureWords, reportFacts, reportLabels, scrubWords, type ReportTexts } from "../../report/texts.ts";
import { REPORT_LIMITS } from "../../report/wire.ts";
import { copyText } from "../../ui/clipboard.ts";
import { useFocusTrap } from "../../ui/useFocusTrap.ts";
import { currentVersion } from "../../version.ts";
import { activeBackend } from "../../viewport/active-backend.ts";
import { CrashScroll } from "./CrashScroll.tsx";

/** A text of the English file by its key, with its placeholders filled in. */
export const crashTexts: ReportTexts = (key, params) => {
  let value: unknown = english.main.report;
  for (const part of key.split(".")) value = (value as Record<string, unknown>)[part];
  const filled: Record<string, string | number> = { product: branding.name, ...params };
  return String(value).replace(/\{(\w+)\}/g, (all, name: string) => String(filled[name] ?? all));
};
const w = crashTexts;
const labels = reportLabels(w);

function safely<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

const session = createReportSession(() => safely(() => getDesktopBridge()?.report, undefined));

/** The error as it goes into the report: name, message, stack and component stack, without names and paths. */
export function crashErrorText(error: { name: string; message: string; stack: string | undefined; componentStack: string | undefined }): string {
  const head = `${error.name}: ${error.message}`;
  const stack = error.stack?.trim() ?? "";
  const parts = [stack.startsWith(error.name) ? stack : `${head}\n${stack}`.trim()];
  if (error.componentStack?.trim()) parts.push(`Component stack:\n${error.componentStack.trim()}`);
  return scrubText(parts.join("\n\n"), { words: scrubWords(w), names: safely(documentNames, []) });
}

function factsNow(state: ReportState): Facts {
  return reportFacts(w, {
    info: state.info,
    version: safely(currentVersion, { id: "", display: "unknown", channel: "dev" as const }),
    graphics: safely(activeBackend, undefined),
    language: safely(() => document.documentElement.lang || navigator.language, "unknown"),
    sandbox: safely(() => sandboxLevelStore.get()?.level, undefined),
    codes: safely(recentCodes, []),
  });
}

export function CrashCopy({ getText, label, primary = false }: { getText: () => string; label: string; primary?: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const texts = [
    { id: "idle", text: label },
    { id: "copied", text: page.copied },
    { id: "failed", text: page.notCopied },
  ] as const;
  return (
    <>
      <button
        type="button"
        className={primary ? "pcc-btn pcc-btn-primary" : "pcc-btn"}
        onClick={() => {
          void copyText(getText()).then((ok) => {
            setState(ok ? "copied" : "failed");
            window.setTimeout(() => setState("idle"), 1600);
          });
        }}
      >
        <span className="pcc-copy">
          {texts.map((t) => (
            <span key={t.id} data-hidden={state === t.id ? "false" : "true"} aria-hidden={state !== t.id}>
              {t.text}
            </span>
          ))}
        </span>
      </button>
      <span role="status" className="pcc-only-read">
        {state === "copied" ? page.copied : state === "failed" ? page.notCopied : ""}
      </span>
    </>
  );
}

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const bug = (
  <Icon>
    <path d="M9 9v-1a3 3 0 0 1 6 0v1M8 9h8a6 6 0 0 1 1 3v3a5 5 0 0 1-10 0v-3a6 6 0 0 1 1-3M3 13h4M17 13h4M12 20v-6M4 19l3.35-2M20 19l-3.35-2M4 7l3.75 2.4M20 7l-3.75 2.4" />
  </Icon>
);
const cross = (
  <Icon>
    <path d="M18 6L6 18M6 6l12 12" />
  </Icon>
);

function message(id: FieldId, state: ReportState): { text: string; bad: boolean } {
  const problem = state.touched.has(id) || state.tried ? fieldProblem(id, state.draft) : undefined;
  if (problem?.kind === "required") return { text: w(id === "what" ? "requiredWhat" : "requiredSubject"), bad: true };
  if (problem !== undefined) return { text: w(problem.kind === "short" ? "tooShort" : "tooLong", { length: problem.length, limit: problem.limit }), bad: true };
  if (id === "reply") return { text: w("hints.reply"), bad: false };
  const min = id === "subject" ? REPORT_LIMITS.subjectMin : id === "what" ? REPORT_LIMITS.whatMin : 0;
  return { text: min > 0 && state.draft[id] === "" ? w("hints.subject", { min }) : "", bad: false };
}

function CrashField({ id, state, rows, readOnly }: { id: FieldId; state: ReportState; rows?: number; readOnly: boolean }) {
  const domId = useId();
  const { text, bad } = message(id, state);
  const shared = {
    id: domId,
    "data-testid": `report-${id}`,
    value: state.draft[id],
    placeholder: w(`placeholders.${id}`),
    autoComplete: "off",
    spellCheck: false,
    readOnly,
    "aria-invalid": bad,
    "aria-describedby": `${domId}-msg`,
    onBlur: () => session.touch(id),
  };
  return (
    <div className="pcc-rep-field">
      <label htmlFor={domId}>
        {w(`fields.${id}`)}
        {id === "steps" || id === "reply" ? <span> {w("optional")}</span> : null}
      </label>
      {rows === undefined ? <input type="text" onChange={(e) => session.edit(id, e.currentTarget.value)} {...shared} /> : <textarea rows={rows} onChange={(e) => session.edit(id, e.currentTarget.value)} {...shared} />}
      <p id={`${domId}-msg`} role={bad ? "alert" : undefined} data-bad={bad}>
        {bad ? "! " : ""}
        {text}
      </p>
    </div>
  );
}

function CrashReportWindow({ state }: { state: ReportState }) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(panel, true);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") session.close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const facts = factsNow(state);
  const { phase, draft } = state;
  const canSend = state.info?.canSend === true;
  const sent = phase.kind === "sent";
  const locked = sent || phase.kind === "sending";
  const asText = () => reportAsText(session.get(), factsNow(session.get()), labels);
  const save = () => void session.save(asText(), { suggestedName: w("fileName"), title: w("saveTitle"), filterName: w("saveType") });
  const incomplete = state.tried && FIELD_IDS.some((id) => fieldProblem(id, draft) !== undefined);
  const failure = phase.kind === "failed" ? { ...phase.failure, ...failureWords(w, phase.failure.code) } : undefined;
  const box = (id: FactId | "error", label: string) => (
    <label key={id} className={id === "error" ? "pcc-rep-box pcc-rep-wide" : "pcc-rep-box"}>
      <input type="checkbox" checked={!draft.off.has(id)} disabled={locked} onChange={(e) => session.toggle(id, e.currentTarget.checked)} data-testid={`report-with-${id}`} />
      {label}
    </label>
  );
  const status =
    phase.kind === "sent"
      ? `${w("success")} ${w("number", { number: phase.number })}`
      : phase.kind === "sending"
        ? w("sending")
        : incomplete
          ? w("incomplete")
          : state.savedAs !== undefined
            ? w("saved", { name: state.savedAs })
            : canSend
              ? w("idle")
              : w("off");

  return (
    <div className="pcc-rep-layer">
      <div ref={panel} className="pcc-rep" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-testid="report-window" data-phase={phase.kind}>
        <div className="pcc-rep-head">
          <h2 id={titleId}>{w("button")}</h2>
          <button type="button" className="pcc-rep-close" aria-label={w("close")} onClick={session.close} data-testid="report-close">
            {cross}
          </button>
        </div>
        <div className="pcc-rep-body">
          <CrashScroll className="pcc-rep-col" testId="report-form" role="group">
            <div className="pcc-rep-pad">
              <p className="pcc-rep-intro">{canSend || !state.asked ? w("intro") : w("introOff")}</p>
              <CrashField id="subject" state={state} readOnly={locked} />
              <CrashField id="what" state={state} rows={4} readOnly={locked} />
              <CrashField id="steps" state={state} rows={3} readOnly={locked} />
              <CrashField id="reply" state={state} readOnly={locked} />
            </div>
          </CrashScroll>
          <CrashScroll className="pcc-rep-col pcc-rep-right" testId="report-content" role="group">
            <div className="pcc-rep-pad">
              <h3>{w("previewHeading")}</h3>
              <p className="pcc-rep-intro">{w("anonymous")}</p>
              <fieldset>
                <legend>{canSend || !state.asked ? w("alongHeading") : w("alongHeadingOff")}</legend>
                {state.error !== undefined || state.cleaning ? box("error", w("errorText")) : null}
                {FACT_IDS.filter((id) => facts[id] !== undefined).map((id) => box(id, w(`facts.${id}`)))}
              </fieldset>
              <CrashScroll className="pcc-rep-preview" testId="report-preview" role="region">
                <pre>
                  {reportLines(inputOf(state, facts), labels).map((line, i) => (
                    <span key={i} data-style={line.style}>
                      {line.lead}
                      {line.text}
                      {"\n"}
                    </span>
                  ))}
                </pre>
              </CrashScroll>
              <div className="pcc-rep-note">
                <b>{w("privacyHeading")}</b>
                {canSend || !state.asked ? w("privacy") : w("privacyOff")}
              </div>
            </div>
          </CrashScroll>
          {failure ? (
            <div className="pcc-rep-failure" role="alert" data-testid="report-failure" data-error-code={failure.code}>
              <b>
                {failure.title} <code>({failure.code})</code>
              </b>
              <p>
                {failure.text} {failure.kept}
              </p>
              <p>
                <code>{failure.systemText}</code>
              </p>
              <div className="pcc-actions">
                <CrashCopy getText={() => `${failure.title} (${failure.code})\n\n${failure.text}\n${failure.systemText}`} label={page.copyError} />
                <CrashCopy getText={asText} label={w("copy")} />
                <button type="button" className="pcc-btn" onClick={save}>
                  {w("save")}
                </button>
                <button type="button" className="pcc-btn" onClick={session.dismissFailure}>
                  {w("done")}
                </button>
              </div>
            </div>
          ) : null}
        </div>
        <div className="pcc-rep-foot" data-ready={state.asked}>
          <p role="status" data-testid="report-status" data-bad={incomplete}>
            {status}
          </p>
          {canSend ? (
            <>
              <button type="button" className="pcc-btn" onClick={session.close}>
                {sent ? w("done") : page.cancel}
              </button>
              <button type="button" className="pcc-btn pcc-btn-primary" disabled={locked || state.cleaning} onClick={() => void session.send(facts, labels)} data-testid="report-send">
                {sent ? w("sent") : w("send")}
              </button>
            </>
          ) : (
            <>
              {safely(() => getDesktopBridge()?.report, undefined) ? (
                <button type="button" className="pcc-btn" onClick={save} data-testid="report-save">
                  {w("save")}
                </button>
              ) : null}
              <CrashCopy primary getText={asText} label={w("copy")} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** The button of the crash page and the window behind it. */
export function CrashReportButton({ error }: { error: { name: string; message: string; stack: string | undefined; componentStack: string | undefined } }) {
  const state = useSyncExternalStore(session.subscribe, session.get, session.get);
  const locked = useMemo(() => safely(() => lockedReason("report", "crash"), undefined) !== undefined, []);
  const open = useCallback(() => {
    // Cleaning a text must never be what keeps a crash from being reported: then only its kind goes along.
    const text = safely(() => crashErrorText(error), error.name);
    session.open({ kind: "crash", error: { text, code: error.name } }, w("words.name"));
  }, [error]);
  return (
    <>
      <button type="button" className="pcc-btn" disabled={locked} onClick={open} data-testid="crash-report">
        {bug}
        {page.reportError}
        {locked ? ` ${page.onlyInProgram}` : ""}
      </button>
      {state.open ? <CrashReportWindow state={state} /> : null}
    </>
  );
}
