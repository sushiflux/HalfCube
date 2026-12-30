// The progress of a picture in the status bar while the window is in another workspace: one builds on, and a click leads to the picture.
import { useI18n } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { Tip } from "../../../ui/Tip.tsx";
import { useRenderSession } from "./hooks.ts";
import { ProgressTrack } from "./PictureBar.tsx";
import { percentOf, percentText } from "./render-model.ts";

export function RenderChip({ model, onOpen }: { model: HalfCubeModelImpl; onOpen: () => void }) {
  const { t, language } = useI18n();
  const { job, phase } = useRenderSession(model);
  if (!job || job.trial) return null;
  const percent = percentOf(phase, job);
  return (
    <Tip label={t("main.render.toPicture")} side="top" align="end" fixed>
      <button type="button" onClick={onOpen} data-testid="status-render" className="inline-flex h-[20px] cursor-pointer items-center gap-2 rounded-ctl px-1.5 font-medium text-fg hover:bg-surface-2">
        {t("main.render.running")}
        <ProgressTrack percent={percent} className="w-24" />
        <span className="min-w-8 text-right tabular-nums">{percentText(percent, language)}</span>
      </button>
    </Tip>
  );
}
