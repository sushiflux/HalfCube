// Says that the engine could not read the document: the 3D view keeps the state before, and without a word it would look as if the change had been taken.
import { useEffect } from "react";
import { useI18n } from "../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import type { Failure } from "./report.tsx";

export function useUnreadableModel(model: HalfCubeModelImpl, report: (failure: Failure) => unknown): void {
  const { t } = useI18n();
  useEffect(() => model.sync.onUnreadable(({ error }) => void report({ title: t("engineWatch.unreadable.headline"), code: "HC-MAIN-055", text: t("engineWatch.unreadable.text"), error })), [model, report, t]);
}
