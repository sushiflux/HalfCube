// The parts that come from a file, in the main window: looking at their files, getting a newer state (of the file the link names, of one the user chooses, or of all
// parts one after another), detaching, and what a double-click on such a part says. Every change is a command (linkedPart.takeOver, linkedPart.detach), so it is
// one undo step and the AI interface can do the same. While the list of a new state is shown the view already shows that state; only "Übernehmen" keeps it, and
// while it is open no other function takes the model.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CommandError } from "../../commands/registry.ts";
import { LINK_COMMANDS, type Counted, type KnownStep, type LinkRefusal, type OpenFileStep, type TakeOverEnd, type TakeOverReport } from "../../files/link-types.ts";
import type { LinkWatch, LinkWatchState, PartFile, TakeOverAllResult, TakeOverChoice, TakeOverQuestion } from "../../files/link-watch.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { linkedText } from "../../model/linked-text.ts";
import { lockedReason } from "../../platform-limits.ts";
import { componentOf } from "../../document/components.ts";
import { AllList, AllSummary, LinkFailureNotice, LinkedHint, NoFileNote, TakeOverList, TakeOverNote, WindowIdentity } from "./LinkedPartWindows.tsx";
import { fileStateText, linkCrash, linkFailure, linkedOfError, linkedPartHolding, savedText, summaryRows, unavailableText, type LinkAction, type LinkFailure } from "./linked-part-model.ts";
import type { StatusMessage } from "./use-status-line.ts";
import { componentRowId, focusTreeRow } from "./tree-model.ts";

/** Where the new state comes from: the file the link names, or one the user chooses. */
type Source = "known" | "dialog";

/** What stands on the screen: nothing, a window of a part, the lists of all new states, or why something was not done. */
type Window =
  | { kind: "hint"; component: string }
  | { kind: "reading"; component: string }
  | { kind: "same"; component: string; file: string }
  | { kind: "list"; component: string; source: Source; report: TakeOverReport; accept: () => TakeOverEnd; cancel: () => void }
  | { kind: "changed"; component: string; source: Source }
  | { kind: "noFile"; component: string; file: PartFile }
  | { kind: "failure"; component: string; failure: LinkFailure }
  | { kind: "allReading" }
  | { kind: "allList"; question: TakeOverQuestion }
  | { kind: "allDone"; result: TakeOverAllResult; cloud: string[] };

/** A run that fetches all new states: what the user chose ends the question that is waiting. */
interface AllRun {
  stop: boolean;
  answer: ((choice: TakeOverChoice) => void) | null;
}

export interface LinkedPartsOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  show: (message: StatusMessage) => void;
  /** A picture of the view as it stands, for the file; null when none is to be had. */
  picture: () => Promise<Uint8Array | null>;
  /** Looks at the files of the parts; null where the program cannot (the browser demo). */
  links: LinkWatch | null;
  /** What it knows about them. */
  watch: LinkWatchState;
}

export interface LinkedPartsApi {
  /** Says which file the part holding this thing comes from and offers what changes it; nothing for a thing that is no part of one. */
  openHint: (id: string) => boolean;
  /** Gets the new state of the file the link names. */
  fetch: (component: string) => void;
  /** Gets the new state from a file the user chooses. */
  chooseFile: (component: string) => void;
  /** Gets the new states of all parts, one list after another. */
  fetchAll: () => void;
  /** Looks at the files of all parts and says what it found about this one. */
  look: (component: string) => void;
  /** Opens the file of a part in the place of this project, after the question about unsaved changes. */
  openFile: (component: string) => void;
  /** True while that runs. */
  openingFile: boolean;
  detach: (component: string) => void;
  /** Closes whatever stands and clears an undecided preview: another document is about to take this one's place. */
  dismiss: () => void;
  /** While the view may show a state nobody has taken over: the picture from before it. Null when the view can be pictured as it is. */
  keptPicture: () => { bytes: Uint8Array | null } | null;
  /** Why the files cannot be looked at or fetched here (the browser demo), or undefined. */
  takeOverBlocked: string | undefined;
  /** What is known about the files of the parts. */
  watch: LinkWatchState;
  /** Over the 3D view. */
  window: ReactNode;
}

const refusalOfError = (error: CommandError): LinkRefusal | null => {
  const refusal = error.details?.["refusal"] as LinkRefusal | undefined;
  return refusal !== undefined && typeof refusal.reason === "string" ? refusal : null;
};

export function useLinkedParts({ model, doc, show, picture, links, watch }: LinkedPartsOptions): LinkedPartsApi {
  const { t, language } = useI18n();
  const [open, setOpen] = useState<Window | null>(null);
  const takeOverBlocked = lockedReason("file", "takeOver");
  // What holds the model while the list is shown, and what to give it back with; `run` tells a late answer of an abandoned request apart.
  const held = useRef<{ release: (() => void) | null; cancel: (() => void) | null }>({ release: null, cancel: null });
  const run = useRef(0);
  // The view before the new state was shown in it: a file saved while the list is open gets this picture, never the state nobody has taken over.
  const still = useRef<{ bytes: Uint8Array | null } | null>(null);
  // Set while all new states are fetched; until it has ended nothing else of these parts starts, because it holds the model between its questions.
  const all = useRef<AllRun | null>(null);
  // Set while the file of a part is being opened; its buttons are off so long.
  const opening = useRef(false);
  const [openingFile, setOpeningFile] = useState(false);
  const keptPicture = useCallback(() => still.current, []);
  const shown = useRef<Window | null>(null);
  // Where the keyboard was, so closing puts it back.
  const origin = useRef<HTMLElement | null>(null);

  const nameOf = useCallback((component: string): string => componentOf(model.document.getSnapshot(), component)?.name ?? component, [model]);

  /** Lets go of the model; cancel: the preview of a list that was not accepted goes too. */
  const letGo = useCallback((cancel: boolean): void => {
    run.current += 1;
    const running = all.current;
    if (running !== null) {
      all.current = null;
      running.stop = true;
      running.answer?.("stop");
    }
    if (cancel) held.current.cancel?.();
    still.current = null;
    held.current.release?.();
    held.current = { release: null, cancel: null };
  }, []);
  useEffect(() => () => letGo(true), [letGo]);

  /**
   * Takes what stands away and gives the keyboard back: to where it was, and where that has gone to the row of the part. Only when it would be lost, never
   * from somewhere the user has gone to meanwhile.
   */
  const giveBack = useCallback((component: string | null): void => {
    const back = origin.current;
    origin.current = null;
    // After the view is drawn anew: what was there may have gone with the part's link.
    requestAnimationFrame(() => {
      const now = document.activeElement;
      if (now !== null && now !== document.body && now.closest("[data-linked-window]") === null) return;
      if (back?.isConnected) back.focus();
      else if (component !== null) focusTreeRow(componentRowId(component));
    });
  }, []);
  const shut = useCallback(
    (component: string | null): void => {
      setOpen(null);
      giveBack(component);
    },
    [giveBack],
  );

  const about = open !== null && "component" in open && open.component !== "" ? open.component : null;
  const close = useCallback((): void => {
    letGo(true);
    shut(about);
  }, [letGo, shut, about]);

  const dismiss = useCallback((): void => {
    letGo(true);
    origin.current = null;
    setOpen(null);
  }, [letGo]);

  const remember = (): void => {
    if (origin.current === null && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) origin.current = document.activeElement;
  };

  /** True when the command cannot run here and now (another workspace, an open sketch); the status line says why. */
  const unavailable = useCallback(
    (id: string): boolean => {
      const can = model.commands.availability(id);
      if (can.available) return false;
      show({ text: unavailableText(t, can.reason), tone: "warning" });
      return true;
    },
    [model, show, t],
  );

  /** A command that could not be asked or answered with an error: the sentence for it, in the window's place. */
  const failed = useCallback(
    (action: LinkAction, component: string, error: CommandError): void => {
      const linked = linkedOfError(error);
      if (linked !== null || error.code === "busy" || error.code === "unavailable") {
        const text = linked !== null ? linkedText(t, linked) : error.code === "busy" ? t("steps.timeline.busy") : unavailableText(t, error.details?.["reason"]);
        show({ text, tone: "warning" });
        shut(component);
        return;
      }
      const refusal = refusalOfError(error);
      const failure = refusal === null ? linkCrash(t, action, nameOf(component), new Error(error.message)) : linkFailure(t, language, model.document.getSnapshot(), action, nameOf(component), refusal);
      setOpen({ kind: "failure", component, failure });
    },
    [t, language, model, nameOf, show, shut],
  );

  /** True when nothing of the parts can start now; the status line says so. */
  const occupied = useCallback((): boolean => {
    if (all.current === null) return false;
    show({ text: t("steps.timeline.busy"), tone: "warning" });
    return true;
  }, [show, t]);

  const takeOver = useCallback(
    (component: string, from: Source): void => {
      if (takeOverBlocked !== undefined) {
        show({ text: takeOverBlocked, tone: "warning" });
        return;
      }
      if (unavailable(LINK_COMMANDS.takeOver) || occupied()) return;
      // A list that is open already is closed first: it holds the model. Its picture is still the true one.
      const kept = still.current;
      letGo(true);
      if (model.commands.workspace.claimBlock !== null) {
        show({ text: t("steps.timeline.busy"), tone: "warning" });
        shut(component);
        return;
      }
      remember();
      const request = run.current;
      setOpen({ kind: "reading", component });
      void (async () => {
        // Taken before the command: from here on the view may show the new state, also for a save that waits behind it.
        const before = kept ?? { bytes: await picture().catch(() => null) };
        if (request !== run.current) return;
        still.current = before;
        const answer = await model.commands.run(LINK_COMMANDS.takeOver, from === "known" ? { component, known: true } : { component }, { source: "ui" });
        const step = answer.ok ? (answer.result as KnownStep) : null;
        // The window was closed while the file was read: nothing is taken over.
        if (request !== run.current) {
          if (step?.kind === "ready") step.cancel();
          return;
        }
        if (step?.kind !== "ready") still.current = null;
        if (!answer.ok) return failed("takeOver", component, answer.error);
        switch (step!.kind) {
          case "cancelled":
            shut(component);
            return;
          case "same":
            setOpen({ kind: "same", component, file: step!.file });
            return;
          case "noFile":
            setOpen({ kind: "noFile", component, file: step!.file });
            return;
          case "refused":
            setOpen({ kind: "failure", component, failure: linkFailure(t, language, model.document.getSnapshot(), "takeOver", nameOf(component), step!.refusal) });
            return;
          case "failed":
            setOpen({ kind: "failure", component, failure: linkCrash(t, "takeOver", nameOf(component), step!.error) });
            return;
          case "ready": {
            const ready = step as Extract<KnownStep, { kind: "ready" }>;
            // Something else may have taken the model while the file was read: then nothing is shown that could not be decided.
            const release = model.commands.workspace.claimDialog("linkedPart");
            if (release === null) {
              ready.cancel();
              still.current = null;
              show({ text: t("steps.timeline.busy"), tone: "warning" });
              shut(component);
              return;
            }
            // Nothing of the part is different, so there is nothing to decide: it is brought up to date and the status line says it.
            if (ready.report.state === "sameContent") {
              release();
              const end = ready.accept();
              still.current = null;
              if (end.kind === "done") {
                show({ text: t("main.linkedPart.unchanged"), tone: "info" });
                shut(end.component);
              } else {
                ready.cancel();
                setOpen({ kind: "changed", component, source: from });
              }
              return;
            }
            held.current = { release, cancel: () => ready.cancel() };
            setOpen({ kind: "list", component, source: from, report: ready.report, accept: () => ready.accept(), cancel: () => ready.cancel() });
          }
        }
      })();
    },
    [takeOverBlocked, unavailable, occupied, letGo, model, show, t, language, failed, shut, nameOf, picture],
  );

  const fetch = useCallback((component: string): void => takeOver(component, "known"), [takeOver]);
  const chooseFile = useCallback((component: string): void => takeOver(component, "dialog"), [takeOver]);

  const accept = useCallback((): void => {
    if (open?.kind !== "list") return;
    // The claim is given back first: taking over is a change like any other.
    held.current.release?.();
    held.current = { release: null, cancel: null };
    const end = open.accept();
    still.current = null;
    if (end.kind === "done") {
      // Another project taken over gives the part another id.
      show({ text: t("main.linkedPart.taken", { part: nameOf(end.component) }), tone: "info" });
      shut(end.component);
    } else {
      open.cancel();
      setOpen({ kind: "changed", component: open.component, source: open.source });
    }
  }, [open, show, t, nameOf, shut]);

  const fetchAll = useCallback((): void => {
    if (takeOverBlocked !== undefined || links === null) {
      if (takeOverBlocked !== undefined) show({ text: takeOverBlocked, tone: "warning" });
      return;
    }
    if (unavailable(LINK_COMMANDS.takeOver) || occupied()) return;
    const kept = still.current;
    letGo(true);
    if (model.commands.workspace.claimBlock !== null) {
      show({ text: t("steps.timeline.busy"), tone: "warning" });
      shut(null);
      return;
    }
    remember();
    const running: AllRun = { stop: false, answer: null };
    all.current = running;
    const request = run.current;
    setOpen({ kind: "allReading" });
    void (async () => {
      // One picture for the whole run: between its questions the view shows states nobody has taken over yet.
      const before = kept ?? { bytes: await picture().catch(() => null) };
      if (request !== run.current) return;
      still.current = before;
      let result: TakeOverAllResult | null = null;
      try {
        result = await links.takeOverAll(
          (question) =>
            new Promise<TakeOverChoice>((answer) => {
              if (running.stop) return answer("stop");
              running.answer = (choice) => {
                running.answer = null;
                if (request === run.current) setOpen({ kind: "allReading" });
                answer(choice);
              };
              setOpen({ kind: "allList", question });
            }),
          () => running.stop,
        );
      } catch (error) {
        if (request === run.current) setOpen({ kind: "failure", component: "", failure: { ...linkCrash(t, "takeOver", "", error instanceof Error ? error : new Error(String(error))), headline: t("main.linkedPart.summary.titleNone") } });
      }
      // Another document took the place of this one, or something else closed the run: nothing is left to say.
      if (request !== run.current) return;
      all.current = null;
      still.current = null;
      if (result === null) return;
      if (result.stopped === "replaced" || (result.stopped === null && result.taken.length + result.unchanged.length + result.left.length + result.failed.length === 0)) return close();
      const cloud = [...links.getState().parts.values()].filter((p) => p.state === "onlineOnly").map((p) => p.component);
      setOpen({ kind: "allDone", result, cloud });
    })();
  }, [takeOverBlocked, links, unavailable, occupied, letGo, model, show, t, picture, close, shut]);

  /** "Beenden", or the window closed while a run is on: it ends after the part it is at. */
  const stopAll = useCallback((): void => {
    const running = all.current;
    if (running === null) return;
    running.stop = true;
    running.answer?.("stop");
  }, []);

  const look = useCallback(
    (component: string): void => {
      if (takeOverBlocked !== undefined) {
        show({ text: takeOverBlocked, tone: "warning" });
        return;
      }
      if (unavailable(LINK_COMMANDS.look)) return;
      void (async () => {
        const answer = await model.commands.run(LINK_COMMANDS.look, {}, { source: "ui" });
        if (!answer.ok) return show({ text: answer.error.code === "busy" ? t("steps.timeline.busy") : t("main.linkedPart.lookFailed"), tone: "warning" });
        const { outcome } = answer.result as { outcome: string };
        if (outcome === "failed") return show({ text: t("main.linkedPart.lookFailed"), tone: "warning" });
        const found = links?.getState().parts.get(component);
        if (outcome === "done" && found !== undefined) show({ text: t("main.linkedPart.looked", { part: nameOf(component), state: fileStateText(t, language, found).text }), tone: "info" });
      })();
    },
    [takeOverBlocked, unavailable, model, links, show, t, language, nameOf],
  );

  const openFile = useCallback(
    (component: string): void => {
      if (takeOverBlocked !== undefined) {
        show({ text: takeOverBlocked, tone: "warning" });
        return;
      }
      // A second click while the file is being looked at, asked about or read does nothing.
      if (opening.current || unavailable(LINK_COMMANDS.openFile) || occupied()) return;
      opening.current = true;
      setOpeningFile(true);
      void (async () => {
        const answer = await model.commands.run(LINK_COMMANDS.openFile, { component }, { source: "ui" });
        opening.current = false;
        setOpeningFile(false);
        if (!answer.ok) return failed("takeOver", component, answer.error);
        const step = answer.result as OpenFileStep;
        if (step.kind === "noFile") setOpen({ kind: "noFile", component, file: step.file });
        else if (step.kind === "refused") setOpen({ kind: "failure", component, failure: linkFailure(t, language, model.document.getSnapshot(), "takeOver", nameOf(component), step.refusal) });
        // Opened, kept, or its reason was shown: nothing to add; the window the click came from goes.
        else if (shown.current?.kind === "hint" || shown.current?.kind === "noFile") shut(component);
      })();
    },
    [takeOverBlocked, unavailable, occupied, model, show, t, language, failed, nameOf, shut],
  );

  const detach = useCallback(
    (component: string): void => {
      if (unavailable(LINK_COMMANDS.detach) || occupied()) return;
      letGo(true);
      remember();
      void (async () => {
        const name = nameOf(component);
        const answer = await model.commands.run(LINK_COMMANDS.detach, { component }, { source: "ui" });
        if (!answer.ok) return failed("detach", component, answer.error);
        const still = (answer.result as { stillLinked?: Counted } | null | undefined)?.stillLinked;
        show({ text: still !== undefined && still.count > 0 ? t("main.linkedPart.detachedInner", { part: name, names: still.names.join(", ") }) : t("main.linkedPart.detached", { part: name }), tone: "info" });
        shut(component);
      })();
    },
    [unavailable, occupied, letGo, model, nameOf, failed, show, shut, t],
  );

  const openHint = useCallback(
    (id: string): boolean => {
      const info = linkedPartHolding(model.document.getSnapshot(), id);
      if (info === null) return false;
      // A list that is open holds the model: it stays.
      if (all.current !== null || held.current.release !== null || held.current.cancel !== null) return true;
      remember();
      setOpen({ kind: "hint", component: info.component });
      return true;
    },
    [model],
  );

  // A part that was deleted, detached or undone while its window stands takes the window with it.
  const gone = about !== null && open?.kind !== "failure" && open?.kind !== "list" && linkedPartHolding(doc, about)?.component !== about;
  if (gone) setOpen(null);
  // What stands now, for an answer that arrives later; a window that went with its part gives the keyboard back like a closed one.
  useEffect(() => {
    const before = shown.current;
    shown.current = open;
    if (open === null && before !== null && origin.current !== null) giveBack("component" in before && before.component !== "" ? before.component : null);
  }, [open, giveBack]);

  const joints = useMemo(() => (doc.joints?.length ?? 0) > 0, [doc.joints]);
  const savedOf = (component: string): string | null => savedText(t, language, watch.parts.get(component) ?? null);

  let view: ReactNode = null;
  if (open?.kind === "hint") {
    const info = linkedPartHolding(doc, open.component, watch.parts);
    if (info !== null)
      view = (
        <LinkedHint
          part={info.name}
          file={info.file}
          watch={info.watch}
          looking={watch.looking}
          takeOverBlocked={takeOverBlocked}
          onLook={() => look(open.component)}
          onOpenFile={() => openFile(open.component)}
          opening={openingFile}
          onTakeOver={() => fetch(open.component)}
          onOtherFile={() => chooseFile(open.component)}
          onDetach={() => detach(open.component)}
          onClose={close}
        />
      );
  } else if (open?.kind === "reading" || open?.kind === "same" || open?.kind === "changed") {
    view = (
      <TakeOverNote
        kind={open.kind}
        part={nameOf(open.component)}
        {...(open.kind === "same" ? { file: open.file } : {})}
        onClose={close}
        onAgain={open.kind === "changed" ? () => takeOver(open.component, open.source) : undefined}
      />
    );
  } else if (open?.kind === "list") {
    view = <TakeOverList part={nameOf(open.component)} report={open.report} saved={open.source === "known" ? savedOf(open.component) : null} joints={joints} onAccept={accept} onLeave={close} />;
  } else if (open?.kind === "noFile") {
    view = <NoFileNote part={nameOf(open.component)} file={open.file} looking={watch.looking} onLook={() => look(open.component)} onOtherFile={() => chooseFile(open.component)} onClose={close} />;
  } else if (open?.kind === "allReading") {
    view = <TakeOverNote kind="reading" part="" stop onClose={stopAll} />;
  } else if (open?.kind === "allList") {
    const { question } = open;
    view = (
      <AllList
        part={nameOf(question.component)}
        report={question.report}
        saved={savedOf(question.component)}
        number={question.number}
        count={question.count}
        joints={joints}
        onAccept={() => all.current?.answer?.("accept")}
        onLeave={() => all.current?.answer?.("leave")}
        onStop={stopAll}
      />
    );
  } else if (open?.kind === "allDone") {
    view = <AllSummary rows={summaryRows(t, language, doc, open.result, open.cloud)} taken={open.result.taken.length + open.result.unchanged.length} onClose={close} />;
  } else if (open?.kind === "failure") {
    view = <LinkFailureNotice failure={open.failure} onClose={close} />;
  }

  return { openHint, fetch, chooseFile, fetchAll, look, openFile, openingFile, detach, dismiss, keptPicture, takeOverBlocked, watch, window: view === null ? null : <WindowIdentity.Provider value={open}>{view}</WindowIdentity.Provider> };
}
