import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { devParams } from "./dev/params.ts";
import "./index.css";
import { getDesktopBridge } from "./platform.ts";
import { ErrorBoundary } from "./screens/crash/ErrorBoundary.tsx";
import { flushSessionDocument } from "./screens/main/autosave.ts";
import { installKeyRecording } from "./keys/key-recording.ts";
import { installMouseInput } from "./keys/mouse-input.ts";
// The mouse buttons the user chose for the view, before the first view exists.
import "./keys/mouse-runtime.ts";
// Choosing the theme and the language has to happen before the first render (it sets the attributes on <html>).
import { i18n } from "./i18n/runtime.ts";
import "./theme/runtime.ts";
// The user's line styles: written onto the page before the first frame of the window (theme/line-styles-runtime.ts).
import "./theme/line-styles-runtime.ts";

// Dev-only: the 3D view demo (?demo=viewport) is a page of its own, outside the app shell. devParams() is empty in every
// channel except dev, so no other build ever loads this code.
const DemoViewport = lazy(() => import("./dev/viewport-demo.tsx").then((m) => ({ default: m.DemoViewport })));

// Which keys are held for the mouse view (keys/mouse-input.ts): it only watches, and it has to see a key even while one is recorded.
installMouseInput(window);
// Recording a key on the settings page "Tastatur" listens first: before any key handler of the app exists (keys/key-recording.ts).
installKeyRecording(window);

const container = document.getElementById("root");
if (!container) throw new Error("The page has no #root element.");

// Every error boundary of the program writes its own line to the log; React's own would add the message of the error, which may quote what a drawing says.
const root = createRoot(container, { onCaughtError: () => undefined });
// Drawn once the texts of the user's language are there (at once for German and English), so the window never starts in another one.
void i18n.ready.then(() =>
  root.render(
    <StrictMode>
      <ErrorBoundary
        onCrash={() => {
          // The crash page offers a reload: the document it brings back is the one the user had.
          flushSessionDocument();
          getDesktopBridge()?.files.markCrashed();
        }}
      >
        {devParams().demo === "viewport" ? (
          <Suspense fallback={null}>
            <DemoViewport />
          </Suspense>
        ) : (
          <App />
        )}
      </ErrorBoundary>
    </StrictMode>,
  ),
);
