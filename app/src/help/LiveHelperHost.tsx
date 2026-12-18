// The live helper of the main window: it carries out what the store says (live-helper-store.ts) and decides when the helper may open by itself. One host per window.
//
// The intro opens by itself once (the first start, or when the welcome screen's tour or the restart in the settings asks for it), the hints of a view open by themselves on its
// first visit (the main window's hints are offered at the end of the intro and then stay behind the question mark), and the question mark shows them again. Whatever opens by
// itself waits until nothing else owns the screen (live-helper-model.ts, isFree): the loading and welcome screens, any dialog or "What's new", a running command; it then waits
// a moment more (SETTLE_MS) so the window that went away has really gone. A run of hints that is open when a dialog comes is hidden until the dialog is closed.
import { useEffect, useRef, useState } from "react";
import { useAnyModalOpen } from "../ui/Modal.tsx";
import { HintsLayer, findHintControl } from "./HintsLayer.tsx";
import { IntroDialog } from "./IntroDialog.tsx";
import { autoStart, isFree, SETTLE_MS, visibleHints, type HelperGate, type HintView } from "./live-helper-model.ts";
import { helperStore } from "./live-helper-runtime.ts";
import { useHelperState, type HelperStore } from "./live-helper-store.ts";

/** How long the hints that were asked for wait after the intro (or whatever asked) has closed: the dialog's fade-out is over. */
const ASKED_MS = 180;

export interface LiveHelperHostProps {
  /** The view that is on the screen: the main window, or the sketch mode. */
  view: HintView;
  /** What the main window knows of the moment; the host adds the modal windows it can see itself. */
  gate: HelperGate;
  /** Nothing is half done in the view (no sketch tool is on): hints that open by themselves wait for this; the question mark does not. Default true. */
  idle?: boolean;
  /** "Handbuch öffnen" on the last hint: the manual opens at the section of what the reader is doing. */
  onOpenManual: () => void;
  store?: HelperStore;
}

export function LiveHelperHost({ view, gate, idle = true, onOpenManual, store = helperStore }: LiveHelperHostProps) {
  const state = useHelperState(store);
  const modalOpen = useAnyModalOpen();
  const free = isFree({ ...gate, dialogOpen: gate.dialogOpen || modalOpen });
  const open = state.intro !== null || state.hints !== null;

  const startHere = (target: HintView, auto: boolean): boolean => {
    const first = visibleHints(target, (id) => findHintControl(id) !== null)[0];
    if (first === undefined) return false;
    store.startHints(target, first, auto);
    return true;
  };
  const startRef = useRef(startHere);
  useEffect(() => {
    startRef.current = startHere;
  });

  // By itself: the intro, and the hints of a view that is visited for the first time.
  const want = autoStart({ view, seen: state.seen, introRequested: state.introRequested, open, gate: { ...gate, dialogOpen: gate.dialogOpen || modalOpen, busy: gate.busy || !idle } });
  const wantKey = want === null ? "" : want.kind === "intro" ? "intro" : `hints:${want.view}`;
  useEffect(() => {
    if (wantKey === "") return;
    let timer = 0;
    const attempt = () => {
      if (wantKey === "intro") {
        store.openIntro();
        return;
      }
      // A view whose controls are not on the page yet (the sketch mode is still building its toolbar) is tried again until they are or the moment passes.
      if (!startRef.current(wantKey.slice("hints:".length) as HintView, true)) timer = window.setTimeout(attempt, SETTLE_MS);
    };
    timer = window.setTimeout(attempt, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [wantKey, store]);

  // Asked for: the question mark, or "Hinweise zeigen" at the end of the intro.
  const handled = useRef(state.hintsRequests);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (state.hintsRequests === handled.current) return;
    handled.current = state.hintsRequests;
    setAsked(true);
  }, [state.hintsRequests]);
  useEffect(() => {
    if (!asked || !free || open) return;
    const timer = window.setTimeout(() => {
      setAsked(false);
      startRef.current(view, false);
    }, ASKED_MS);
    return () => window.clearTimeout(timer);
  }, [asked, free, open, view]);

  // A view that changes under a run of hints ends it: its hints belong to the view they were started in.
  useEffect(() => {
    if (state.hints && state.hints.view !== view) store.endHints();
  }, [state.hints, view, store]);

  return (
    <>
      <IntroDialog
        open={state.intro !== null}
        step={state.intro ?? 0}
        onStep={(step) => store.introTo(step)}
        onClose={() => store.closeIntro()}
        onHints={() => {
          store.closeIntro();
          store.requestHints();
        }}
      />
      {state.hints && free && state.hints.view === view ? (
        <HintsLayer
          view={state.hints.view}
          current={state.hints.current}
          onGo={(id) => store.setHint(id)}
          onEnd={() => store.endHints()}
          onManual={() => {
            store.endHints();
            onOpenManual();
          }}
        />
      ) : null}
    </>
  );
}
