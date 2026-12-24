// Isolating in the main window: the state of the isolation (only a state of the window, never of the document), the actions
// the isolate buttons and the bar of the browser tree call (they run the commands view.isolate and view.endIsolation), the end by a new document or by the
// target going away, and what the 3D view is given (isolation-model.ts says what stays). Esc leaves it: use-selection.ts asks `escape` first, after what is
// open (a command, a menu, a field) and before the selection is cleared.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { hiddenCount, isolationOf, isolationStatus, isolationTargetOfRow, rowPale, sameTarget, type Isolation, type IsolationTarget } from "./isolation-model.ts";
import type { IsolationNodeProps } from "./isolation-node-props.ts";
import type { Failure } from "./report.tsx";
import type { TreeRow } from "./tree-model.ts";
import type { StatusMessage } from "./use-status-line.ts";

export interface IsolationOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  /** True while the 3D view exists (the commands are unavailable without it). */
  hasView: boolean;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
}

export interface IsolationApi {
  /** What is isolated now, or null. The same object for as long as the isolation lasts (a change of the document does not renew it). */
  isolation: Isolation | null;
  /** Isolates the target; false when the document has no such thing. Replaces an earlier isolation. */
  isolate: (target: IsolationTarget) => { ok: true; label: string; changed: boolean } | { ok: false };
  /** Ends it; false when there was none. */
  end: () => boolean;
  /** The Esc key: ends the isolation and answers true when there was one (the caller then keeps the selection). */
  escape: () => boolean;
  /** Isolates the target, or ends the isolation when it is the isolated one. */
  toggle: (target: IsolationTarget, name: string) => void;
  /** What the browser tree draws and calls. */
  tree: IsolationNodeProps;
  /** The line for the status bar while isolated (null when not). */
  statusText: string | null;
}

export function useIsolation({ model, doc, hasView, show, report }: IsolationOptions): IsolationApi {
  const { t } = useI18n();
  const [isolation, setState] = useState<Isolation | null>(null);
  // The isolation as the callbacks see it at this very moment (state is read on the next render, a command that runs twice in a row must see the first one).
  const current = useRef<Isolation | null>(null);
  const setIsolation = useCallback((next: Isolation | null) => {
    current.current = next;
    setState(next);
  }, []);

  // The ref follows the state after every render (a command in between sets both itself, see setIsolation).
  useEffect(() => {
    current.current = isolation;
  });

  // A new document (New, Open) starts without it; a target that is gone (a delete, an undo) ends it and says so in the status bar. (State adjusted while rendering,
  // when the document changed; the line for the status bar is shown by an effect, as it is not this component's state.)
  const [seenDoc, setSeenDoc] = useState(doc);
  const [gone, setGone] = useState<{ name: string } | null>(null);
  if (seenDoc !== doc) {
    setSeenDoc(doc);
    if (isolation) {
      const loaded = model.document.lastChange === "load";
      if (loaded || isolationOf(doc, isolation.target) === null) {
        setState(null);
        if (!loaded) setGone({ name: isolation.label });
      }
    }
  }
  useEffect(() => {
    if (gone) show({ text: t("main.isolate.gone", { name: gone.name }), tone: "info" });
  }, [gone, show, t]);

  const isolate = useCallback(
    (target: IsolationTarget): { ok: true; label: string; changed: boolean } | { ok: false } => {
      const next = isolationOf(model.document.getSnapshot(), target);
      if (!next) return { ok: false };
      if (current.current && sameTarget(current.current.target, target)) return { ok: true, label: current.current.label, changed: false };
      setIsolation(next);
      return { ok: true, label: next.label, changed: true };
    },
    [model, setIsolation],
  );
  const end = useCallback((): boolean => {
    const was = current.current !== null;
    setIsolation(null);
    return was;
  }, [setIsolation]);
  const escape = end;

  const run = useCallback(
    async (target: IsolationTarget | null, name: string): Promise<void> => {
      const answer = target ? await model.commands.run("view.isolate", { ...target }) : await model.commands.run("view.endIsolation", {});
      if (answer.ok) return;
      if (answer.error.code === "not_found") {
        show({ text: t("main.isolate.notFound", { name }), tone: "warning" });
        return;
      }
      void report({ title: t("main.errors.isolateTitle", { name }), code: "HC-MAIN-045", text: t("main.errors.isolateText"), error: new Error(answer.error.message) });
    },
    [model, show, report, t],
  );

  const toggle = useCallback((target: IsolationTarget, name: string) => void run(isolation && sameTarget(isolation.target, target) ? null : target, name), [isolation, run]);

  const tree = useMemo<IsolationNodeProps>(
    () => ({
      target: isolation?.target ?? null,
      label: isolation?.label ?? null,
      available: hasView,
      isPale: (row: TreeRow) => rowPale(isolation, row, doc),
      targetOf: isolationTargetOfRow,
      onToggle: (row: TreeRow) => {
        const target = isolationTargetOfRow(row);
        if (target) toggle(target, row.label);
      },
      onEnd: () => void run(null, isolation?.label ?? ""),
    }),
    [isolation, hasView, doc, run, toggle],
  );

  const statusText = useMemo(
    () =>
      isolation
        ? isolationStatus(isolation, hiddenCount(isolation, doc), {
            isolated: t("main.isolate.status"),
            hidden: (count) => t(count === 1 ? "main.isolate.statusHiddenOne" : "main.isolate.statusHiddenMany", { count }),
            leave: t("main.isolate.statusLeave"),
          })
        : null,
    [isolation, doc, t],
  );

  return { isolation, isolate, end, escape, toggle, tree, statusText };
}
