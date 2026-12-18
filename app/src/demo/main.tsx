// The browser demo: the program's own interface (App.tsx) on the demo's bridge, under a thin line of its own. Only vite.demo.config.ts builds it.
import { exampleQuestion } from "./setup.ts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../App.tsx";
import "../index.css";
import { installKeyRecording } from "../keys/key-recording.ts";
import { installMouseInput } from "../keys/mouse-input.ts";
import "../keys/mouse-runtime.ts";
import { i18n } from "../i18n/runtime.ts";
import "../theme/runtime.ts";
import "../theme/line-styles-runtime.ts";
import { ErrorBoundary } from "../screens/crash/ErrorBoundary.tsx";
import { getMainModel } from "../screens/main/main-model.ts";
import { getEngineSession } from "../ui/loading/useEngineSession.ts";
import { DemoBar } from "./DemoBar.tsx";
import { ExamplePicker } from "./ExamplePicker.tsx";
import { ScreenGate } from "./ScreenGate.tsx";

installMouseInput(window);
installKeyRecording(window);

// Closing or leaving the page would throw unsaved work away: the browser asks first.
window.addEventListener("beforeunload", (event) => {
  if (getMainModel(getEngineSession()).document.isDirty) event.preventDefault();
});

const container = document.getElementById("root");
if (!container) throw new Error("The page has no #root element.");
const root = createRoot(container);
void i18n.ready.then(() =>
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <ScreenGate>
          <div className="flex h-full flex-col">
            <DemoBar />
            <div className="min-h-0 flex-1">
              <App />
            </div>
          </div>
          <ExamplePicker question={exampleQuestion} />
        </ScreenGate>
      </ErrorBoundary>
    </StrictMode>,
  ),
);
