// The dialogs and notices of the file functions: saving, the lock of a file open elsewhere and the
// recovery after a crash. They only show what the flow asks (prompts.ts) and answer it. Own dialogs, never the browser's or the system's.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useI18n } from "../i18n/runtime.ts";
import type { Language } from "../i18n/types.ts";
import type { Translate } from "../i18n/core.ts";
import { Button } from "../ui/Button.tsx";
import { useConfirm } from "../ui/Confirm.tsx";
import { Dialog } from "../ui/Dialog.tsx";
import { ErrorNotice } from "../ui/ErrorNotice.tsx";
import { Glyph } from "../ui/Glyph.tsx";
import { fileNotices } from "./notices.ts";
import { problemText } from "./problem.ts";
import { filePrompts, type LockPrompt, type PendingPrompt, type ProblemPrompt, type RecoveryPrompt, type SavePrompt } from "./prompts.ts";
import type { RecoveryEntryInfo } from "./types.ts";
import { formatSince, formatWhen } from "./when.ts";

/** Mount once, near the root: the question that is asked now, the recovery dialog, and the notices. */
export function FileDialogs() {
  const current = useSyncExternalStore(filePrompts.subscribe, filePrompts.getCurrent, filePrompts.getCurrent);
  const background = useSyncExternalStore(filePrompts.subscribe, filePrompts.getBackground, filePrompts.getBackground);
  return (
    <>
      {background?.prompt.kind === "recovery" ? <RecoveryDialog pending={background} prompt={background.prompt} /> : null}
      {current?.prompt.kind === "save" ? <SaveDialog pending={current} prompt={current.prompt} /> : null}
      {current?.prompt.kind === "lock" ? <LockDialog pending={current} prompt={current.prompt} /> : null}
      {current?.prompt.kind === "problem" ? <ProblemDialog pending={current} prompt={current.prompt} /> : null}
      <FileNotices />
    </>
  );
}

// ---- "Änderungen an <Name> speichern?" ------------------------------------------------------------------------------------

const saveAfter = { close: "files.save.thenClose", new: "files.save.thenNew", open: "files.save.thenOpen", restore: "files.save.thenRestore" } as const;

/**
 * Nicht speichern (destructive, framed) / Abbrechen / Speichern (the main action, filled and focused). The focus is not on the
 * destructive button; Esc and the backdrop mean Abbrechen.
 */
function SaveDialog({ pending, prompt }: { pending: PendingPrompt; prompt: SavePrompt }) {
  const { t, language } = useI18n();
  const saveRef = useRef<HTMLButtonElement>(null);
  const [now] = useState(() => new Date());
  const since = prompt.lastSavedAt ? formatWhen(prompt.lastSavedAt, now, language, t) : null;
  return (
    <Dialog
      open
      onClose={() => pending.answer("cancel")}
      title={t("files.save.title", { name: prompt.name })}
      role="alertdialog"
      size="sm"
      initialFocus={saveRef}
      footer={
        <>
          <Button variant="destructiveOutline" onClick={() => pending.answer("discard")} data-testid="save-discard">
            {t("files.save.discard")}
          </Button>
          <Button onClick={() => pending.answer("cancel")} data-testid="save-cancel">
            {t("common.cancel")}
          </Button>
          <Button ref={saveRef} variant="primary" onClick={() => pending.answer("save")} data-testid="save-confirm">
            {t("files.save.confirm")}
          </Button>
        </>
      }
    >
      <div data-testid="save-dialog">
        <p className="mb-2.5">
          {since ? t("files.save.sinceSave", { time: since }) : t("files.save.neverSaved")} {t("files.save.lost")}
        </p>
        <p className="text-[13px] leading-normal text-muted">{t(saveAfter[prompt.context])}</p>
      </div>
    </Dialog>
  );
}

// ---- "<Name> ist bereits geöffnet" ----------------------------------------------------------------------------------------

/** "Trotzdem öffnen" / "Trotzdem speichern" neutral, "Abbrechen" the main action and focused (E85, E87). */
function LockDialog({ pending, prompt }: { pending: PendingPrompt; prompt: LockPrompt }) {
  const { t, language } = useI18n();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [now] = useState(() => new Date());
  const unknown = t("files.lock.unknown");
  const since = formatSince(prompt.holder.since, now, language, t) ?? unknown;
  // Lock files of this version name nobody: only whether it is this user on this computer or someone else (E85).
  const holderText =
    prompt.holder.who === "self" ? t("files.lock.self") : prompt.holder.who === "other" ? t("files.lock.other") : (prompt.holder.user ?? unknown);
  const saving = prompt.action === "save";
  return (
    <Dialog
      open
      onClose={() => pending.answer("cancel")}
      title={t("files.lock.title", { name: prompt.name })}
      role="alertdialog"
      size="md"
      initialFocus={cancelRef}
      footer={
        <>
          <Button onClick={() => pending.answer("force")} data-testid="lock-force">
            {saving ? t("files.lock.forceSave") : t("files.lock.forceOpen")}
          </Button>
          <Button ref={cancelRef} variant="primary" onClick={() => pending.answer("cancel")} data-testid="lock-cancel">
            {t("common.cancel")}
          </Button>
        </>
      }
    >
      <div data-testid="lock-dialog">
        <p className="mb-2.5">{t("files.lock.intro")}</p>
        <dl className="mb-3 grid grid-cols-[112px_1fr] gap-x-3 gap-y-1.5 rounded-card border border-line bg-bg px-3 py-2.5 text-[13px] leading-snug">
          <dt className="font-medium text-muted">{t("files.lock.file")}</dt>
          <dd className="mono m-0 text-xs font-medium break-all">{prompt.path}</dd>
          <dt className="font-medium text-muted">{t("files.lock.user")}</dt>
          <dd className="m-0 font-semibold break-words" data-testid="lock-holder">
            {holderText}
          </dd>
          {prompt.holder.who === "named" || prompt.holder.who === "unknown" ? (
            <>
              <dt className="font-medium text-muted">{t("files.lock.host")}</dt>
              <dd className="m-0 font-semibold break-words">{prompt.holder.host ?? unknown}</dd>
            </>
          ) : null}
          <dt className="font-medium text-muted">{t("files.lock.since")}</dt>
          <dd className="m-0 font-semibold">{since}</dd>
        </dl>
        <p>{saving ? t("files.lock.warnSave") : t("files.lock.warnOpen")}</p>
      </div>
    </Dialog>
  );
}

// ---- a failure ----------------------------------------------------------------------------------------------------------

function ProblemDialog({ pending, prompt }: { pending: PendingPrompt; prompt: ProblemPrompt }) {
  const { t, language } = useI18n();
  const closeRef = useRef<HTMLButtonElement>(null);
  const text = problemText(t, language, prompt.problem);
  return (
    <Dialog
      open
      onClose={() => pending.answer()}
      title={text.headline}
      role="alertdialog"
      size="md"
      initialFocus={closeRef}
      footer={
        <Button ref={closeRef} variant="primary" onClick={() => pending.answer()} data-testid="problem-close">
          {t("files.problem.closeButton")}
        </Button>
      }
    >
      <div data-testid="file-problem">
        <ErrorNotice headline={text.headline} code={text.code} details={text.details} defaultOpen />
      </div>
    </Dialog>
  );
}

// ---- after a crash ---------------------------------------------------------------------------------------------------------

function RecoveryDialog({ pending, prompt }: { pending: PendingPrompt; prompt: RecoveryPrompt }) {
  const { t, language } = useI18n();
  const model = prompt.model;
  const state = useSyncExternalStore(model.subscribe, model.getState, model.getState);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const confirm = useConfirm();
  // Discarding deletes unsaved work for good, so it asks first (focus on "Abbrechen").
  const discard = async (entry: RecoveryEntryInfo) => {
    const name = entry.original === "none" ? t("main.title.untitled") : entry.displayName;
    const sure = await confirm({
      title: t("files.recovery.discardTitle"),
      message: t("files.recovery.discardText", { name }),
      confirmLabel: t("files.recovery.discard"),
      tone: "destructive",
    });
    if (sure) model.discard(entry.id);
  };
  // The dialog ends when its model says so (restored, everything discarded, or "Später entscheiden").
  useEffect(() => {
    if (!state.open) pending.answer();
  }, [state.open, pending]);
  const busy = state.busy !== null;
  const count = state.entries.length;
  return (
    <Dialog
      open={state.open}
      onClose={() => model.later()}
      closeOnBackdrop={false}
      title={t("files.recovery.title")}
      size="md"
      initialFocus={primaryRef}
      footer={
        <>
          <Button onClick={() => model.later()} disabled={busy} data-testid="recovery-later">
            {t("files.recovery.later")}
          </Button>
          {/* One document per window: the main button restores the newest entry, so it never promises "all". */}
          <Button ref={primaryRef} variant="primary" onClick={() => model.restoreNewest()} disabled={busy || count === 0} loading={busy} data-testid="recovery-restore-newest">
            {count > 1 ? t("files.recovery.restoreNewest") : t("files.recovery.restore")}
          </Button>
        </>
      }
    >
      <div data-testid="recovery-dialog">
        <p className="mb-2.5">{count === 1 ? t("files.recovery.introOne") : t("files.recovery.introMany", { count })}</p>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {state.entries.map((entry) => (
            <RecoveryRow key={entry.id} entry={entry} language={language} t={t} busy={busy} working={state.busy === entry.id} onRestore={() => model.restore(entry.id)} onDiscard={() => void discard(entry)} />
          ))}
        </ul>
        {count > 1 ? <p className="mt-3 text-[13px] leading-normal text-muted">{t("files.recovery.oneWindow")}</p> : null}
        <p className="mt-3 text-[13px] leading-normal text-muted">{t("files.recovery.note")}</p>
      </div>
    </Dialog>
  );
}

function RecoveryRow({
  entry,
  language,
  t,
  busy,
  working,
  onRestore,
  onDiscard,
}: {
  entry: RecoveryEntryInfo;
  language: Language;
  t: Translate;
  busy: boolean;
  working: boolean;
  onRestore: () => void;
  onDiscard: () => void;
}) {
  const [now] = useState(() => new Date());
  const when = (iso: string | null): string | null => {
    if (iso === null) return null;
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? null : formatWhen(date, now, language, t);
  };
  const autosaved = when(entry.autosavedAt);
  const saved = when(entry.savedAt);
  // A never saved document is named in the language shown now, not in the one of the session that wrote the entry.
  const name = entry.original === "none" ? t("main.title.untitled") : entry.displayName;
  return (
    <li data-testid="recovery-row" data-entry-id={entry.id} className="relative flex flex-wrap items-center gap-x-3 gap-y-2 overflow-hidden rounded-card border border-line bg-bg py-2.5 pr-3 pl-[15px]">
      <span className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" aria-hidden="true" />
      <span className="text-[22px] text-primary">
        <Glyph name="document" />
      </span>
      <div className="min-w-0 flex-1 leading-snug">
        <b className="block text-sm font-semibold break-words">{name}</b>
        {autosaved ? <span className="block text-[12.5px]">{t("files.recovery.autosaved", { time: autosaved })}</span> : null}
        <span className="block text-[12.5px] text-muted">
          {entry.original === "none" ? t("files.recovery.neverSaved") : saved ? t("files.recovery.savedFile", { time: saved }) : ""}
        </span>
        {entry.original === "missing" ? <span className="block text-[12.5px] text-muted">{t("files.recovery.fileMissing")}</span> : null}
        {entry.originalChanged ? <span className="block text-[12.5px] font-medium">{t("files.recovery.fileChanged")}</span> : null}
      </div>
      <div className="flex basis-full justify-end gap-1.5">
        <Button size="sm" onClick={onRestore} disabled={busy} loading={working} data-testid="recovery-restore">
          {t("files.recovery.restore")}
        </Button>
        <Button size="sm" variant="destructiveOutline" onClick={onDiscard} disabled={busy} data-testid="recovery-discard">
          {t("files.recovery.discard")}
        </Button>
      </div>
    </li>
  );
}

// ---- quiet notices --------------------------------------------------------------------------------------------------------

/**
 * Notices are laid over the work area at the bottom left, above the status bar; they take no room in the layout, never
 * block, and can be dismissed. The headline stays visible with its code; the arrow unfolds the details; "Kopieren" copies all.
 */
function FileNotices() {
  const { t } = useI18n();
  const notices = useSyncExternalStore(fileNotices.subscribe, fileNotices.getNotices, fileNotices.getNotices);
  if (notices.length === 0) return null;
  return (
    <div className="pointer-events-none fixed bottom-9 left-3 z-[60] flex w-[min(440px,calc(100vw-24px))] flex-col gap-2" data-testid="file-notices">
      {notices.map((notice) => (
        <div key={notice.key} className="pointer-events-auto" data-testid="file-notice" data-notice-key={notice.key}>
          <ErrorNotice
            tone="notice"
            headline={notice.headline}
            code={notice.code}
            details={notice.details}
            actions={
              <Button size="sm" variant="quiet" onClick={() => fileNotices.dismiss(notice.key)} data-testid="file-notice-close">
                {t("files.notice.close")}
              </Button>
            }
          />
        </div>
      ))}
    </div>
  );
}
