// The row "Gemerkte Berechnungen" of the graphics page: how much the program keeps of what it computed for documents, and "Leeren". Only the
// desktop program keeps anything; elsewhere the button is off.
import { useEffect, useState } from "react";
import type { SavedStepsState } from "../../engine/saved-steps-types.ts";
import { formatBytes } from "../../files/when.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { getDesktopBridge } from "../../platform.ts";
import { Button } from "../../ui/Button.tsx";
import { ErrorNotice } from "../../ui/ErrorNotice.tsx";
import { Row } from "./SettingsRow.tsx";

export function SavedStepsRow() {
  const { t, language } = useI18n();
  const bridge = getDesktopBridge()?.savedSteps;
  const [state, setState] = useState<SavedStepsState | null>(null);
  const [cleared, setCleared] = useState(false);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<{ systemCode: string; systemText: string } | null>(null);

  useEffect(() => {
    let shown = true;
    void bridge?.state().then(
      (next) => shown && setState(next),
      () => undefined,
    );
    return () => {
      shown = false;
    };
  }, [bridge]);

  const clear = async () => {
    if (!bridge || working) return;
    setWorking(true);
    setFailure(null);
    setCleared(false);
    try {
      const answer = await bridge.clear();
      if (answer.kind === "error") setFailure(answer);
      else setCleared(true);
      setState(await bridge.state());
    } catch (error) {
      setFailure({ systemCode: "", systemText: error instanceof Error ? error.message : String(error) });
    } finally {
      setWorking(false);
    }
  };

  const size = state ? formatBytes(state.bytes, language) : "";
  const status = !state ? "" : cleared && state.files === 0 ? t("main.settings.savedSteps.cleared") : state.files === 0 ? t("main.settings.savedSteps.nothing") : t("main.settings.savedSteps.used", { size });

  return (
    <Row label={t("main.settings.savedSteps.label")} testId="setting-saved-steps">
      <div className="flex max-w-[560px] flex-col items-start gap-1.5">
        <p className="text-[12.5px] leading-[1.4] text-muted">{t("main.settings.savedSteps.help")}</p>
        <Button size="sm" disabled={!bridge} loading={working} onClick={() => void clear()} data-testid="saved-steps-clear">
          {t("main.settings.savedSteps.clear")}
        </Button>
        {/* Keeps its room, so nothing below it moves when the text comes or changes. */}
        <p role="status" className="min-h-[18px] text-[12.5px] text-fg" data-testid="saved-steps-status">
          {status}
        </p>
        {failure ? (
          <ErrorNotice
            className="w-full"
            headline={t("main.settings.savedSteps.failed")}
            code="HC-STEPS-001"
            details={[
              { kind: "text", text: t("main.settings.savedSteps.failedText") },
              { kind: "text", text: [failure.systemCode, failure.systemText].filter(Boolean).join(": ") },
            ]}
          />
        ) : null}
      </div>
    </Row>
  );
}
