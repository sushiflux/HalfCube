// The state of the report window: what the user typed and ticked, the error it started from, and how far sending has come. No React and no translation of its own:
// the report window and the crash page each hold one. What was typed stays until the report was sent, also while the window is closed.
import type { ReportBridge, ReportErrorCode, ReportFailure, ReportInfo } from "./report-types.ts";
import { emptyDraft, isDraftComplete, linesToText, reportLines, reportPayload, type FactId, type Facts, type FieldId, type ReportDraft, type ReportInput, type ReportLabels } from "./report-text.ts";
import { MAX_REDACT_LENGTH } from "./report-types.ts";
import type { ReportKind } from "./wire.ts";

export interface ReportOpening {
  kind: ReportKind;
  /** The error it starts from: its text without names and paths (scrub.ts), and its code, which stands in when the text cannot be cleaned to the end. */
  error?: { text: string; code: string };
}

export type ReportPhase = { kind: "idle" } | { kind: "sending" } | { kind: "sent"; number: string } | { kind: "failed"; failure: ReportFailure };

export interface ReportState {
  open: boolean;
  kind: ReportKind;
  draft: ReportDraft;
  /** Fields the user was in: their problems are shown. */
  touched: ReadonlySet<FieldId>;
  /** A click on "Send" was refused: every problem is shown. */
  tried: boolean;
  /** The error text as it stands in the report; undefined: none, or not cleaned yet (`cleaning`). */
  error: string | undefined;
  cleaning: boolean;
  info: ReportInfo | undefined;
  /** The main process has answered (or cannot): from then on `info` says whether sending is possible. */
  asked: boolean;
  phase: ReportPhase;
  /** The name of the file the report was saved to last. */
  savedAs: string | undefined;
}

const initial: ReportState = { open: false, kind: "general", draft: emptyDraft(), touched: new Set(), tried: false, error: undefined, cleaning: false, info: undefined, asked: false, phase: { kind: "idle" }, savedAs: undefined };

export interface ReportSession {
  get: () => ReportState;
  subscribe: (listener: () => void) => () => void;
  open: (opening: ReportOpening, nameWord: string) => void;
  close: () => void;
  edit: (field: FieldId, value: string) => void;
  touch: (field: FieldId) => void;
  toggle: (id: FactId | "error", on: boolean) => void;
  /** Sends what the preview shows. Refused while a field has a problem. */
  send: (facts: Facts, labels: ReportLabels) => Promise<void>;
  save: (text: string, words: { suggestedName: string; title: string; filterName: string }) => Promise<void>;
  dismissFailure: () => void;
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function createReportSession(bridge: () => ReportBridge | undefined): ReportSession {
  let state = initial;
  let opened = 0;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ReportState>): void => {
    state = { ...state, ...patch };
    for (const l of listeners) l();
  };
  const fail = (code: ReportErrorCode, systemText: string): void => set({ phase: { kind: "failed", failure: { code, systemText } } });

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    open: ({ kind, error }, nameWord) => {
      opened += 1;
      const turn = opened;
      // A sent report is done; anything else the user typed is still there.
      const fresh = state.phase.kind === "sent";
      const keep = fresh ? { draft: emptyDraft(), touched: new Set<FieldId>(), savedAs: undefined } : {};
      const phase: ReportPhase = state.phase.kind === "sending" ? state.phase : { kind: "idle" };
      set({ open: true, kind, error: undefined, cleaning: error !== undefined, tried: false, phase, ...keep });
      const api = bridge();
      if (api === undefined) set({ asked: true });
      else {
        api.info().then(
          (info) => set({ info, asked: true }),
          () => set({ asked: true }), // Without the facts the report still works; it just says less.
        );
      }
      if (error === undefined) return;
      // The last names come out in the main process. When that cannot be asked, only the code stays: nothing unchecked is shown as clean.
      const clean = api === undefined || error.text.length > MAX_REDACT_LENGTH ? Promise.resolve(error.code) : api.redact({ text: error.text, by: nameWord }).catch(() => error.code);
      void clean.then((text) => {
        if (turn === opened) set({ error: text, cleaning: false });
      });
    },

    close: () => set({ open: false }),

    edit: (field, value) => set({ draft: { ...state.draft, [field]: value }, touched: new Set([...state.touched, field]), savedAs: undefined }),
    touch: (field) => {
      if (!state.touched.has(field) && state.draft[field] !== "") set({ touched: new Set([...state.touched, field]) });
    },

    toggle: (id, on) => {
      const off = new Set(state.draft.off);
      if (on) off.delete(id);
      else off.add(id);
      set({ draft: { ...state.draft, off }, savedAs: undefined });
    },

    send: async (facts, labels) => {
      if (state.phase.kind === "sending" || state.phase.kind === "sent" || state.cleaning) return;
      if (!isDraftComplete(state.draft)) {
        set({ tried: true, phase: { kind: "idle" } });
        return;
      }
      const api = bridge();
      if (api === undefined) {
        fail("HC-REPORT-008", "The program's bridge is missing.");
        return;
      }
      const payload = reportPayload(state.kind, inputOf(state, facts), labels);
      set({ phase: { kind: "sending" }, tried: false });
      try {
        const result = await api.send(payload);
        set({ phase: result.kind === "sent" ? { kind: "sent", number: result.number } : { kind: "failed", failure: result.error } });
      } catch (error) {
        fail("HC-REPORT-008", message(error));
      }
    },

    save: async (text, { suggestedName, title, filterName }) => {
      const api = bridge();
      if (api === undefined) return;
      try {
        const result = await api.saveText({ text, suggestedName, labels: { title, filterName } });
        if (result.kind === "saved") set({ savedAs: result.displayName });
        if (result.kind === "error") set({ phase: { kind: "failed", failure: result.error } });
      } catch (error) {
        fail("HC-REPORT-008", message(error));
      }
    },

    dismissFailure: () => {
      if (state.phase.kind === "failed") set({ phase: { kind: "idle" } });
    },
  };
}

export const inputOf = (state: ReportState, facts: Facts): ReportInput => ({ draft: state.draft, facts, error: state.error });

/** The report as it can be copied and saved, complete or not. */
export const reportAsText = (state: ReportState, facts: Facts, labels: ReportLabels): string => linesToText(reportLines(inputOf(state, facts), labels));
