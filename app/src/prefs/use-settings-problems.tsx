// Shows the problems of the settings file (settings-problems.ts) in the window's error dialog once the window is ready for it (after the
// loading screen and the welcome screen, like the offer to restore a backup).
import { useEffect } from "react";
import { useT } from "../i18n/runtime.ts";
import { useReportFailure, type Failure } from "../screens/main/report.tsx";
import type { SettingsProblem } from "./settings-bridge.ts";
import { subscribeSettingsProblems, takeSettingsProblems } from "./settings-problems.ts";

type Translate = ReturnType<typeof useT>;

export function settingsProblemFailure(t: Translate, problem: SettingsProblem): Failure {
  return problem.code === "HC-SETTINGS-001"
    ? { title: t("settingsFile.damagedTitle"), code: problem.code, text: t("settingsFile.damagedText", { name: problem.keptAs ?? "" }), error: problem.systemText }
    : { title: t("settingsFile.unsavedTitle"), code: problem.code, text: t("settingsFile.unsavedText"), error: problem.systemText };
}

export function useSettingsProblems(ready: boolean): void {
  const report = useReportFailure();
  const t = useT();
  useEffect(() => {
    if (!ready) return;
    const show = () => {
      for (const pending of takeSettingsProblems()) {
        void report(settingsProblemFailure(t, pending.problem)).then(() => pending.onShown?.());
      }
    };
    show();
    return subscribeSettingsProblems(show);
  }, [ready, report, t]);
}
