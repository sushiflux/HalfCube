// What a user does with the saved camera views, from the digit keys and from the node "Ansichten" of the browser tree: one place that
// runs the view commands, tells the status bar what happened and reports a failure in our own dialog. The callers only say which
// view or key; what the answer means for the user is decided here.
import { useCallback, useMemo } from "react";
import type { CommandError, CommandSource } from "../../commands/index.ts";
import type { NamedView } from "../../document/types.ts";
import { MAX_NAMED_VIEWS, nextFreeKey, nextViewName, viewsOf, type ViewKey } from "../../document/views.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import type { Failure } from "./report.tsx";
import type { StatusMessage } from "./use-status-line.ts";

/** How an action ended, for the caller that has something open (an inline field stays open when the model was busy). */
export type ActionOutcome = "done" | "busy" | "failed";

export interface ViewActions {
  /** Ctrl + digit, or a click on a key: saves the camera on the key (a view that is on it gets the camera, keeping its name). */
  saveOnKey(key: ViewKey, source?: CommandSource): Promise<ActionOutcome>;
  /** The digit alone: jumps to the view on the key. */
  recallKey(key: ViewKey, source?: CommandSource): Promise<ActionOutcome>;
  recallId(id: string): Promise<ActionOutcome>;
  /** Adds a view without a key from the camera; resolves with its id (null when nothing was added). */
  add(): Promise<{ outcome: ActionOutcome; id: string | null }>;
  rename(id: string, name: string): Promise<ActionOutcome>;
  update(id: string): Promise<ActionOutcome>;
  assignKey(id: string, key: ViewKey | null): Promise<ActionOutcome>;
  /** Deletes without asking (the caller has asked). */
  deleteNow(id: string): Promise<ActionOutcome>;
}

export interface ViewActionsOptions {
  model: HalfCubeModelImpl;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
}

const isNeedsCamera = (error: CommandError): boolean => error.code === "unavailable" && error.details?.reason === "needs_camera";

export function useViewActions({ model, show, report }: ViewActionsOptions): ViewActions {
  const { t } = useI18n();
  const commands = model.commands;

  const nameOf = useCallback((id: string): string => viewsOf(model.document.getSnapshot()).find((v) => v.id === id)?.name ?? id, [model]);
  const info = useCallback((text: string) => show({ text, tone: "info" }), [show]);
  const warn = useCallback((text: string) => show({ text, tone: "warning" }), [show]);

  /**
   * The common part of every failure: busy and a view that is gone say so in the status line, a full list and anything unexpected
   * open the failure dialog with the code and the technical text. A missing 3D view is silent (the controls are disabled then).
   */
  const failed = useCallback(
    (error: CommandError, failure: { title: string; code: string; text: string }): ActionOutcome => {
      if (error.code === "busy") {
        warn(t("main.views.busy"));
        return "busy";
      }
      if (isNeedsCamera(error)) return "failed";
      if (error.code === "not_found") {
        warn(t("main.views.gone"));
        return "failed";
      }
      if (error.code === "refused" && error.details?.reason === "too_many") {
        void report({
          title: t("main.errors.viewFullTitle", { limit: MAX_NAMED_VIEWS }),
          code: "HC-MAIN-016",
          text: t("main.errors.viewFullText", { limit: MAX_NAMED_VIEWS }),
          error: new Error(error.message),
        });
        return "failed";
      }
      void report({ title: failure.title, code: failure.code, text: failure.text, error: new Error(error.message) });
      return "failed";
    },
    [report, t, warn],
  );

  return useMemo<ViewActions>(
    () => ({
      async saveOnKey(key, source = "ui") {
        // A view that is created gets a free default name in the language of the window; one that exists keeps its name.
        const name = nextViewName(viewsOf(model.document.getSnapshot()), t("main.views.baseName"));
        const answer = await commands.run("view.save", { key, name }, { source });
        if (answer.ok) {
          info(t("main.views.saved", { key, name: (answer.result as { view: NamedView }).view.name }));
          return "done";
        }
        if (answer.error.code === "busy") {
          warn(t("main.views.saveBusy", { key }));
          return "busy";
        }
        return failed(answer.error, { title: t("main.errors.viewSaveTitle", { key }), code: "HC-MAIN-009", text: t("main.errors.viewSaveText") });
      },

      async recallKey(key, source = "ui") {
        const answer = await commands.run("view.recall", { key }, { source });
        if (answer.ok) return "done";
        const { error } = answer;
        if (error.code === "not_found") {
          warn(t("main.views.empty", { key }));
          return "failed";
        }
        return failed(error, { title: t("main.errors.viewRecallTitle", { key }), code: "HC-MAIN-010", text: t("main.errors.viewRecallText") });
      },

      async recallId(id) {
        const answer = await commands.run("view.recallById", { id }, { source: "ui" });
        if (answer.ok) return "done";
        return failed(answer.error, { title: t("main.errors.viewJumpTitle", { name: nameOf(id) }), code: "HC-MAIN-017", text: t("main.errors.viewEditText") });
      },

      async add() {
        const name = nextViewName(viewsOf(model.document.getSnapshot()), t("main.views.baseName"));
        // The new view takes the next free digit key (1 to 9, then 0); with all ten taken it is still created, without a key.
        const key = nextFreeKey(viewsOf(model.document.getSnapshot()));
        const answer = key === null ? await commands.run("view.add", { name }, { source: "ui" }) : await commands.run("view.save", { key, name }, { source: "ui" });
        if (answer.ok) {
          const view = (answer.result as { view: NamedView }).view;
          info(t("main.views.added", { name: view.name }));
          return { outcome: "done", id: view.id };
        }
        return { outcome: failed(answer.error, { title: t("main.errors.viewAddTitle"), code: "HC-MAIN-011", text: t("main.errors.viewAddText") }), id: null };
      },

      async rename(id, name) {
        const before = nameOf(id);
        const answer = await commands.run("view.rename", { id, name }, { source: "ui" });
        if (answer.ok) {
          const { view, changed } = answer.result as { view: NamedView; changed: boolean };
          if (changed) info(t("main.views.renamed", { name: view.name }));
          return "done";
        }
        return failed(answer.error, { title: t("main.errors.viewRenameTitle", { name: before }), code: "HC-MAIN-012", text: t("main.errors.viewEditText") });
      },

      async update(id) {
        const answer = await commands.run("view.update", { id }, { source: "ui" });
        if (answer.ok) {
          const { view } = answer.result as { view: NamedView };
          info(t("main.views.updated", { name: view.name }));
          return "done";
        }
        return failed(answer.error, { title: t("main.errors.viewUpdateTitle", { name: nameOf(id) }), code: "HC-MAIN-013", text: t("main.errors.viewEditText") });
      },

      async assignKey(id, key) {
        const answer = await commands.run("view.assignKey", { id, key }, { source: "ui" });
        if (answer.ok) {
          const { view, changed, displaced } = answer.result as { view: NamedView; changed: boolean; displaced: NamedView | null };
          if (changed) {
            if (key === null) info(t("main.views.keyCleared", { name: view.name }));
            else if (displaced) info(t("main.views.keySetDisplaced", { name: view.name, key, other: displaced.name }));
            else info(t("main.views.keySet", { name: view.name, key }));
          }
          return "done";
        }
        return failed(answer.error, { title: t("main.errors.viewKeyTitle", { name: nameOf(id) }), code: "HC-MAIN-014", text: t("main.errors.viewEditText") });
      },

      async deleteNow(id) {
        const name = nameOf(id);
        const answer = await commands.run("view.delete", { id }, { source: "ui" });
        if (answer.ok) {
          info(t("main.views.deleted", { name }));
          return "done";
        }
        return failed(answer.error, { title: t("main.errors.viewDeleteTitle", { name }), code: "HC-MAIN-015", text: t("main.errors.viewEditText") });
      },
    }),
    [commands, model, t, info, warn, failed, nameOf],
  );
}
