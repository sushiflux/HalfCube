// Whether the chosen part or faces give off light: the check box, and below it how bright and in which colour (LightValues.tsx). The check box stands in a row of its
// own that never moves; the sliders unfold under it, inside the lower area of the panel. A part that gives off light is no glass, which the row says before it is ticked.
import { useI18n } from "../../../i18n/runtime.ts";
import { Checkbox } from "../../../ui/Checkbox.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import { LightValues } from "./LightValues.tsx";
import type { Surfaces } from "./use-surfaces.ts";

export function GlowSwitch({ surfaces }: { surfaces: Surfaces }) {
  const { t } = useI18n();
  const { glow, target, blocked } = surfaces;
  const state = glow?.state ?? "none";
  const word =
    glow === null || blocked !== null
      ? ""
      : glow.glass
        ? t("steps.appearance.glow.glass")
        : state === "none"
          ? t("steps.appearance.glow.off")
          : state === "some"
            ? t("steps.appearance.glow.some")
            : t(target.mode === "faces" ? "steps.appearance.glow.onFaces" : "steps.appearance.glow.on");
  return (
    <div data-testid="glow" className="relative flex min-h-[40px] flex-none items-center justify-between gap-3 border-t border-line bg-surface-2 py-1 pr-3 pl-3.5">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-primary" />
      <Tip label={blocked ?? ""} fixed className="flex-none">
        <Checkbox
          tone="text"
          checked={state === "all"}
          mixed={state === "some"}
          disabled={blocked !== null}
          onChange={surfaces.switchGlow}
          label={<span className="font-semibold">{t("steps.appearance.glow.check")}</span>}
          data-testid="glow-check"
          {...(blocked === null ? {} : { className: "cursor-not-allowed! opacity-45" })}
        />
      </Tip>
      <span role="status" data-testid="glow-word" className="min-w-0 text-right text-[12px] leading-[1.25] text-muted [overflow-wrap:anywhere]">
        {word}
      </span>
    </div>
  );
}

export function GlowValues({ surfaces }: { surfaces: Surfaces }) {
  const { t } = useI18n();
  const { glow, target, previewGlow, commitGlow, cancel, blocked } = surfaces;
  if (glow === null || glow.state === "none") return null;
  const of = target.mode === "faces" ? `${target.bodyId} ${target.faces.join(" ")}` : target.bodyIds.join(" ");
  return (
    <div data-testid="glow-values" className="px-3 pt-1.5 pb-2">
      <LightValues of={of} color={glow.color} strength={glow.strength} tone={glow.tone} disabled={blocked !== null} onPreview={previewGlow} onCommit={commitGlow} onCancel={cancel} {...(glow.graded ? { colourBy: t("main.lights.gradientSets") } : {})} testId="glow" />
    </div>
  );
}
