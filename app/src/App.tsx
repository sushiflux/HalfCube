import { MotionConfig } from "motion/react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AboutDialog } from "./about/AboutDialog.tsx";
import { devParams } from "./dev/params.ts";
import { FeaturesDialog } from "./features/FeaturesDialog.tsx";
import { FileDialogs } from "./files/FileDialogs.tsx";
import { setDocumentSource } from "./report/known-names.ts";
import { ReportDialog } from "./report/ReportDialog.tsx";
import { helperStore } from "./help/live-helper-runtime.ts";
import { getFileServices } from "./files/host.ts";
import { useI18n } from "./i18n/runtime.ts";
import { MainWindow } from "./screens/main/MainWindow.tsx";
import { startStep } from "./platform-limits.ts";
import { getMainModel, startNewDocument } from "./screens/main/main-model.ts";
import { useSettingsProblems } from "./prefs/use-settings-problems.tsx";
import { patchUrl, readUrlState } from "./screens/main/url-state.ts";
import { bodyNameOf } from "./steps/common/geom-words.ts";
import { isWelcomeHidden, setWelcomeHidden } from "./screens/welcome/preference.ts";
import { Welcome } from "./screens/welcome/Welcome.tsx";
import { UpdatesHost } from "./updates/UpdatesHost.tsx";
import { ConfirmProvider, useConfirm } from "./ui/Confirm.tsx";
import { engineStatusToProgress, selectEngineView, withStartStep, type CrashNames } from "./ui/loading/engine.ts";
import { LoadingPanel } from "./ui/loading/LoadingPanel.tsx";
import { LoadingScreen } from "./ui/loading/LoadingScreen.tsx";
import { followStart, type ReportStart } from "./ui/loading/start-log.ts";
import { getDesktopBridge } from "./platform.ts";
import { useEngineSession } from "./ui/loading/useEngineSession.ts";

// Dev-only demo scenes: loaded on demand and only reachable in the dev channel (see dev/params.ts).
const DemoStartup = lazy(() => import("./dev/demos.tsx").then((m) => ({ default: m.DemoStartup })));
const DemoPanel = lazy(() => import("./dev/demos.tsx").then((m) => ({ default: m.DemoPanel })));
const DemoGallery = lazy(() => import("./dev/demos.tsx").then((m) => ({ default: m.DemoGallery })));
const DemoCrash = lazy(() => import("./dev/demos.tsx").then((m) => ({ default: m.DemoCrash })));
const DemoFeatureDialog = lazy(() => import("./dev/feature-dialog-demo.tsx").then((m) => ({ default: m.DemoFeatureDialog })));
const DemoBlock4Dialogs = lazy(() => import("./dev/block4-dialogs-demo.tsx").then((m) => ({ default: m.DemoBlock4Dialogs })));
const DemoBlock6Dialogs = lazy(() => import("./dev/block6-dialogs-demo.tsx").then((m) => ({ default: m.DemoBlock6Dialogs })));

function Shell() {
  const { t } = useI18n();
  const confirm = useConfirm();
  const { demo } = devParams();
  const startupDemo = demo?.startsWith("start") ? demo : undefined;
  const panelDemo = demo?.startsWith("panel-") ? demo : undefined;

  // Without a demo parameter the real engine starts. Demo scenes (dev channel only) replace it with a made-up sequence.
  const real = demo === undefined;
  const engine = useEngineSession(real);
  const before = useSyncExternalStore(startStep.subscribe, startStep.get, startStep.get);
  const [startupDone, setStartupDone] = useState(!real && startupDemo === undefined);
  // Once the welcome screen was dealt with the address says so (screen=main), so a reload goes straight to the main window.
  const [welcomeOpen, setWelcomeOpen] = useState(() =>
    demo === "welcome" ? true : panelDemo === undefined && demo !== "crash" && !isWelcomeHidden() && readUrlState().screen !== "main",
  );
  const closeWelcome = () => {
    setWelcomeOpen(false);
    patchUrl({ screen: "main" });
  };
  const [dontShowAgain, setDontShowAgain] = useState(() => isWelcomeHidden());

  // The file functions of the window (null without the desktop bridge or an engine session: demo scenes).
  const engineSession = engine?.session ?? null;
  const files = useMemo(() => (engineSession ? getFileServices(getMainModel(engineSession), engineSession) : null), [engineSession]);

  // The main process writes down how long the start takes and what it waits for.
  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge?.startStep) return;
    const report: ReportStart = (step, state) => bridge.startStep?.(step, state);
    report("page", "done");
    return engineSession ? followStart(engineSession, report) : undefined;
  }, [engineSession]);

  // The names in the open document are taken out of an error text before it goes into a bug report.
  useEffect(() => {
    if (engineSession) setDocumentSource(() => getMainModel(engineSession).document.getSnapshot());
  }, [engineSession]);

  // After a crash the backups are offered once the start is over and the welcome screen is out of the way.
  const recoveryChecked = useRef(false);
  const [recoveryAnswered, setRecoveryAnswered] = useState(false);
  useEffect(() => {
    if (!files || recoveryChecked.current || !startupDone || welcomeOpen) return;
    recoveryChecked.current = true;
    void files.flow.checkRecovery().finally(() => setRecoveryAnswered(true));
  }, [files, startupDone, welcomeOpen]);

  // A damaged or unwritable settings file is told once the start is over and the welcome screen is out of the way.
  useSettingsProblems(startupDone && !welcomeOpen);

  const notAvailable = (messageKey: "app.notAvailableOpen") => {
    void confirm({ title: t("app.notAvailableTitle"), message: t(messageKey), confirmLabel: t("common.ok"), hideCancel: true });
  };

  if (demo === "gallery") {
    return (
      <Suspense fallback={null}>
        <DemoGallery />
      </Suspense>
    );
  }

  if (demo === "feature-dialog") {
    return (
      <Suspense fallback={null}>
        <DemoFeatureDialog />
      </Suspense>
    );
  }

  if (demo === "block4") {
    return (
      <Suspense fallback={null}>
        <DemoBlock4Dialogs />
      </Suspense>
    );
  }

  if (demo === "block6") {
    return (
      <Suspense fallback={null}>
        <DemoBlock6Dialogs />
      </Suspense>
    );
  }

  const view = engine ? selectEngineView(engine.status.phase, startupDone) : "none";
  // A crash that named a step is told with the step's name in the open document, never with its id.
  const crashNames = (): CrashNames | undefined => {
    if (!engine) return undefined;
    const doc = getMainModel(engine.session).document.getSnapshot();
    return { step: (id) => doc.timeline.find((f) => f.id === id)?.name ?? null, body: (id) => bodyNameOf(t, doc, id) };
  };
  const onEngineAction = (id: string) => {
    if (id === "retry") void engine?.session.retry();
  };

  return (
    <div className="h-full bg-bg text-fg">
      <MainWindow
        session={engine?.session ?? null}
        engineReady={engine?.status.phase === "ready"}
        arrived={startupDone}
        // The live helper never comes before the offer to restore a backup: the search for backups has ended and the offer, if there was one, is answered.
        helperReady={startupDone && !welcomeOpen && (files === null || recoveryAnswered)}
        overlay={
          <>
            <Suspense fallback={null}>
              {panelDemo ? <DemoPanel name={panelDemo} /> : null}
              {demo === "crash" ? <DemoCrash /> : null}
            </Suspense>
            {engine && view === "panel" ? (
              <LoadingPanel progress={engineStatusToProgress(engine.status, t, "running", crashNames())} onAction={onEngineAction} />
            ) : null}
          </>
        }
      />

      {engine && view === "screen" ? (
        <LoadingScreen
          progress={withStartStep(engineStatusToProgress(engine.status, t, "start"), before)}
          onAction={onEngineAction}
          onHandoverDone={() => {
            setStartupDone(true);
            getDesktopBridge()?.startStep?.("handover", "done");
          }}
        />
      ) : null}

      {startupDemo && !startupDone ? (
        <Suspense fallback={null}>
          <DemoStartup name={startupDemo} onDone={() => setStartupDone(true)} />
        </Suspense>
      ) : null}

      <Welcome
        open={welcomeOpen && startupDone}
        onClose={closeWelcome}
        onNewProject={() => {
          // The main window is already there behind the welcome screen; "new" makes sure it holds an empty document (asking
          // first when the document in it has unsaved changes).
          if (!files) {
            startNewDocument(getMainModel(engine?.session ?? null));
            closeWelcome();
            return;
          }
          void files.flow.newDocument().then((outcome) => {
            if (outcome !== "cancelled") closeWelcome();
          });
        }}
        onOpenProject={() => {
          if (!files) {
            notAvailable("app.notAvailableOpen");
            return;
          }
          void files.flow.open().then((outcome) => {
            if (outcome === "done") closeWelcome();
          });
        }}
        onTour={() => {
          // The short tour is the intro of the live helper: the welcome screen goes, the intro opens once nothing else is on the screen.
          closeWelcome();
          helperStore.requestIntro();
        }}
        dontShowAgain={dontShowAgain}
        onDontShowAgainChange={(value) => {
          setDontShowAgain(value);
          setWelcomeHidden(value);
        }}
      />

      {/* The questions, the recovery dialog and the quiet notices of the file functions. */}
      <FileDialogs />

      {/* One view for the whole window, over the main window and over the welcome screen; its state is in the address. */}
      <AboutDialog ready={startupDone} />

      {/* The feature overview "Was kann HalfCube?": from the welcome screen and from "About HalfCube"; its state is in the address too. */}
      <FeaturesDialog ready={startupDone} />

      {/* "Report a bug": from "About HalfCube" and from every error notice, over whatever is open. */}
      <ReportDialog />

      {/* The update function: automatic checks, the update windows, "What's new" after an update. */}
      <UpdatesHost ready={startupDone} welcomeOpen={welcomeOpen} />
    </div>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ConfirmProvider>
        <Shell />
      </ConfirmProvider>
    </MotionConfig>
  );
}
