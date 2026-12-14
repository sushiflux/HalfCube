// The settings page "Drucken": the slicer "3D drucken" opens the file in (the programs found and the one picked, "Anderes Programm wählen…",
// "Erneut suchen"), the mesh quality of the file, and the cache folder (where it is, "Ordner öffnen", "Leeren"). A choice applies at once, like
// every page of the settings dialog. The slicer is remembered by the desktop program, not in the page's settings, so the page never stores a program.
import { useState } from "react";
import { MESH_QUALITIES, type MeshQuality } from "../files/export-types.ts";
import { useI18n } from "../i18n/runtime.ts";
import type { MessageKey } from "../i18n/types.ts";
import { getDesktopBridge } from "../platform.ts";
import { settingsStore, useSettings } from "../prefs/settings-runtime.ts";
import { Row } from "../screens/main/SettingsRow.tsx";
import { Button } from "../ui/Button.tsx";
import { ErrorNotice } from "../ui/ErrorNotice.tsx";
import { Segmented } from "../ui/Segmented.tsx";
import { clearFailureOf, printFailureText, type PrintFailure } from "./print-model.ts";
import { SlicerList } from "./PrintHost.tsx";
import { printStateStore, usePrintState } from "./print-runtime.ts";

export function PrintSettings() {
  const { t, language } = useI18n();
  const settings = useSettings();
  const state = usePrintState(true);
  const bridge = getDesktopBridge()?.print;
  const [status, setStatus] = useState<string | null>(null);
  const [failure, setFailure] = useState<PrintFailure | null>(null);
  const [working, setWorking] = useState<"rescan" | "pick" | "clear" | null>(null);

  const run = async (what: "rescan" | "pick" | "clear", job: () => Promise<void>) => {
    if (working) return;
    setWorking(what);
    setStatus(null);
    setFailure(null);
    try {
      await job();
    } finally {
      setWorking(null);
    }
  };

  const failureText = failure ? printFailureText(t, language, failure) : null;

  return (
    <>
      <Row label={t("steps.print.settings.slicer")} testId="setting-print-slicer">
        <div className="flex max-w-[560px] flex-col gap-2">
          {state === null ? (
            <p className="text-[12.5px] text-muted">{t("steps.print.settings.loading")}</p>
          ) : state.slicers.length === 0 ? (
            <p className="text-[12.5px] text-muted" data-testid="print-settings-nothing">
              {state.detection ? t("steps.print.settings.nothing") : t("steps.print.settings.notLooked")}
            </p>
          ) : (
            <SlicerList
              slicers={state.slicers}
              value={state.chosen}
              lastUsed={state.chosen}
              label={t("steps.print.settings.slicerAria")}
              onChange={(id) => {
                if (!bridge || id === state.chosen) return;
                void bridge.choose(id).then((next) => printStateStore.set(next));
              }}
            />
          )}
          <p className="text-[12.5px] leading-[1.4] text-muted">{t("steps.print.settings.slicerHelp")}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={!bridge}
              loading={working === "pick"}
              data-testid="print-settings-other"
              onClick={() =>
                void run("pick", async () => {
                  if (!bridge) return;
                  const answer = await bridge.pickProgram({ title: t("steps.print.pickTitle"), filterName: t("steps.print.pickFilter") });
                  printStateStore.set(answer.state);
                  if (answer.kind === "refused") setStatus(t("steps.print.note.notProgram", { path: answer.path }));
                })
              }
            >
              {t("steps.print.settings.other")}
            </Button>
            {state?.detection !== false ? (
              <Button
                size="sm"
                disabled={!bridge}
                loading={working === "rescan"}
                data-testid="print-settings-rescan"
                onClick={() =>
                  void run("rescan", async () => {
                    if (bridge) printStateStore.set(await bridge.rescan());
                  })
                }
              >
                {t("steps.print.settings.rescan")}
              </Button>
            ) : null}
          </div>
        </div>
      </Row>
      <Row label={t("steps.print.settings.quality")} testId="setting-print-quality">
        <Segmented<MeshQuality>
          label={t("steps.print.settings.quality")}
          value={settings.printQuality}
          onChange={(v) => settingsStore.set("printQuality", v)}
          options={MESH_QUALITIES.map((value) => ({ value, label: t(`steps.export.mesh.${value}` as MessageKey), testId: `print-settings-quality-${value}` }))}
        />
        <p className="mt-1.5 text-[12.5px] leading-[1.4] text-muted" data-testid="print-settings-quality-hint">
          {t(`steps.export.mesh.${settings.printQuality}Hint` as MessageKey)}
        </p>
      </Row>
      <Row label={t("steps.print.settings.cache")} testId="setting-print-cache">
        <div className="flex max-w-[560px] flex-col items-start gap-1.5">
          <span className="mono text-xs [overflow-wrap:anywhere] text-fg" data-testid="print-settings-cache-path">
            {state?.cacheDir ?? ""}
          </span>
          <p className="text-[12.5px] leading-[1.4] text-muted">{t("steps.print.settings.cacheHelp")}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={!bridge}
              data-testid="print-settings-open-folder"
              onClick={() =>
                void bridge?.reveal({ target: "folder" }).then((r) => {
                  if (!r.ok) setStatus(t("steps.print.note.revealFailed", { message: r.message }));
                })
              }
            >
              {t("steps.print.settings.openFolder")}
            </Button>
            <Button
              size="sm"
              disabled={!bridge}
              loading={working === "clear"}
              data-testid="print-settings-clear"
              onClick={() =>
                void run("clear", async () => {
                  if (!bridge) return;
                  const answer = await bridge.clear();
                  if (answer.kind === "error") setFailure(clearFailureOf(answer.error));
                  else setStatus(answer.removed === 0 ? t("steps.print.settings.clearedNone") : answer.removed === 1 ? t("steps.print.settings.clearedOne") : t("steps.print.settings.cleared", { count: answer.removed }));
                })
              }
            >
              {t("steps.print.settings.clear")}
            </Button>
          </div>
          {/* The answer of the last action keeps its room, so nothing below it moves when it appears. */}
          <p role="status" className="min-h-[18px] text-[12.5px] text-fg [overflow-wrap:anywhere]" data-testid="print-settings-status">
            {status}
          </p>
          {failureText ? <ErrorNotice className="w-full" headline={failureText.headline} code={failureText.code} details={failureText.details} /> : null}
        </div>
      </Row>
    </>
  );
}
