// What the menus, the keys of the tree and the search do with a part that can be put in several times (part-rows.ts has the entries). Every action is the command of
// the same name (commands/builtin-occurrence.ts), so each is one undo step; a refusal is said over the view in plain words, like one of copy and paste.
import { useCallback, type RefObject } from "react";
import { clipboardOf } from "../../clipboard/store.ts";
import type { PartAt } from "../../clipboard/use-clipboard.ts";
import { activePlaceOf } from "../../document/active-place.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { bodyCommandId } from "../../keys/key-commands.ts";
import { keyLabelOf } from "../../keys/keymap-runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { linkedText } from "../../model/linked-text.ts";
import { placeNames, type PlaceRefusal } from "../../model/occurrence-edit.ts";
import type { ComponentAction, ComponentEntry } from "./ComponentMenus.tsx";
import { linkedOfError } from "./linked-part-model.ts";
import { occurrenceRefusalText } from "./occurrence-text.ts";
import { besideDeleted, partEntries, partName, type PartOfRow } from "./part-rows.ts";
import type { Failure } from "./report.tsx";
import { equalRowId, focusTreeRow } from "./tree-model.ts";
import type { StatusMessage } from "./use-status-line.ts";

/** What the clipboard and the window do for the actions; they are made after the components, so the window fills this in. */
export interface PartsLink {
  /** Says something over the view, the name of a part in front. */
  note: (name: string, text: string) => void;
  say: (text: string) => void;
  copyPart: (part: PartAt) => void;
  pasteBeside: () => void;
  /** A part was put in: its row is chosen. */
  onPlaced: (part: PartAt, focus: boolean) => void;
  /** Chooses the part and opens the value to move it by. */
  movePart: (part: PartOfRow) => void;
  /** Chooses the part at all its places. */
  selectEqual: (part: PartOfRow) => void;
}

export interface PartActionOptions {
  model: HalfCubeModelImpl;
  link: RefObject<PartsLink | null>;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
}

export interface PartActions {
  /** Empty while this version does not offer parts at several places. */
  entries: (part: PartOfRow | null, blocked: string | null) => ComponentEntry[];
  /** Answers false for an action that is none of a part. */
  perform: (action: ComponentAction, part: PartOfRow | null) => boolean;
  setVisible: (part: PartOfRow, visible: boolean) => Promise<void>;
  remove: (part: PartOfRow) => Promise<void>;
  /** The name the place has from then on, or null when it was refused. */
  rename: (occurrence: string, name: string) => Promise<string | null>;
  run: (id: string, params: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
}

export function usePartActions({ model, link, show, report }: PartActionOptions): PartActions {
  const { t } = useI18n();
  const store = model.document;

  const run = useCallback(
    async (id: string, params: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
      const answer = await model.commands.run(id, params, { source: "ui" });
      if (answer.ok) return answer.result as Record<string, unknown>;
      const refusal = answer.error.details?.["refusal"] as PlaceRefusal | undefined;
      const named = params["component"];
      const component = typeof named === "string" ? named : (store.getSnapshot().occurrences?.find((o) => o.id === params["occurrence"])?.component ?? "");
      const linked = linkedOfError(answer.error);
      if (refusal !== undefined) link.current?.say(occurrenceRefusalText(t, store.getSnapshot(), refusal, component));
      else if (linked !== null) show({ text: linkedText(t, linked), tone: "warning" });
      else if (answer.error.code === "busy") show({ text: t("steps.timeline.busy"), tone: "warning" });
      else void report({ title: t("steps.occurrence.failedTitle"), code: "HC-MAIN-052", text: t("steps.component.failedText"), error: new Error(answer.error.message) });
      return null;
    },
    [model, store, link, show, report, t],
  );
  const info = useCallback((text: string) => show({ text, tone: "info" }), [show]);
  const nameOf = useCallback((part: PartOfRow) => partName(store.getSnapshot(), part), [store]);

  const setVisible = useCallback(
    async (part: PartOfRow, visible: boolean): Promise<void> => {
      const list = part.equal ?? (part.occurrence ? [part.occurrence] : []);
      if (!(await run("occurrence.setVisible", { occurrences: list.map((o) => o.id), visible }))) return;
      const many = list.length > 1;
      info(many ? t(visible ? "steps.occurrence.shownAll" : "steps.occurrence.hiddenAll", { count: list.length }) : t(visible ? "steps.occurrence.shown" : "steps.occurrence.hidden", { name: nameOf(part) }));
    },
    [run, info, nameOf, t],
  );

  const remove = useCallback(
    async (part: PartOfRow): Promise<void> => {
      const gone = part.occurrence;
      if (!gone) return;
      const name = nameOf(part);
      const near = besideDeleted(store.getSnapshot(), gone);
      if (!(await run("occurrence.delete", { occurrence: gone.id }))) return;
      info(t("steps.occurrence.deleted", { name }));
      const doc = store.getSnapshot();
      if (near) focusTreeRow(equalRowId(doc, part.component, [...part.path.split("/").slice(0, -1), near.id].join("/")));
    },
    [run, info, nameOf, store, t],
  );

  const rename = useCallback(
    async (occurrence: string, name: string): Promise<string | null> => {
      const result = await run("occurrence.rename", { occurrence, name });
      return result ? (placeNames(store.getSnapshot()).get(occurrence) ?? name) : null;
    },
    [run, store],
  );

  const independent = useCallback(
    async (part: PartOfRow, inPlace: boolean): Promise<void> => {
      const name = nameOf(part);
      const result = inPlace ? await run("occurrence.makeIndependent", { occurrence: part.occurrence!.id }) : await run("occurrence.copy", { component: part.component, from: part.path });
      if (!result) return;
      const component = String(result["component"]);
      link.current?.onPlaced({ component, path: activePlaceOf(store.getSnapshot(), component, part.path) }, true);
      if (inPlace) info(t("steps.occurrence.madeIndependent", { name }));
      else link.current?.note(String(result["name"]), t("steps.occurrence.noteCopy"));
    },
    [run, info, link, nameOf, store, t],
  );

  const hold = useCallback(
    async (part: PartOfRow, fixed: boolean): Promise<void> => {
      if (await run("occurrence.setFixed", { occurrence: part.occurrence!.id, fixed })) info(t(fixed ? "steps.occurrence.held" : "steps.occurrence.released", { name: nameOf(part) }));
    },
    [run, info, nameOf, t],
  );

  const perform = (action: ComponentAction, part: PartOfRow | null): boolean => {
    if (action === "pastePart") link.current?.pasteBeside();
    else if (part === null) return false;
    else if (action === "copyPart") link.current?.copyPart(part);
    else if (action === "movePart") link.current?.movePart(part);
    else if (action === "selectEqual") link.current?.selectEqual(part);
    else if (action === "copyIndependent") void independent(part, false);
    else if (action === "makeIndependent" && part.occurrence) void independent(part, true);
    else if ((action === "hold" || action === "release") && part.occurrence) void hold(part, action === "hold");
    else if (action === "putBack") {
      void run("occurrence.putBack", { component: part.component }).then((done) => {
        if (done) info(t("steps.occurrence.putBackDone", { name: nameOf(part) }));
      });
    } else return false;
    return true;
  };

  return {
    entries: (part, blocked) => partEntries(t, store.getSnapshot(), part, { canPaste: clipboardOf(store).get()?.kind === "part", blocked, moveKey: keyLabelOf(bodyCommandId("move")) }),
    perform,
    setVisible,
    remove,
    rename,
    run,
  };
}
