// The light of the picture, a tab beside the model: four moods and a picture of one's own to choose from, the sliders on top of them folded away, and the ground.
import { useState } from "react";
import { RENDER_MOODS } from "../../../document/render-setup.ts";
import type { RenderSetup } from "../../../document/types.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { Checkbox } from "../../../ui/Checkbox.tsx";
import { cx } from "../../../ui/cx.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { ScrollArea } from "../../../ui/ScrollArea.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import { useDesk, useRenderSetup } from "./hooks.ts";
import { LightsFailure } from "./lights/LightsFailure.tsx";
import { LightsSection } from "./lights/LightsSection.tsx";
import { MOOD_IMAGES } from "./moods/index.ts";
import { OwnLightFailures, OwnLightRow } from "./OwnLight.tsx";
import { LIGHT_SLIDERS, lightChanged, lightText, photoBrightnessText, waitsForMood } from "./render-model.ts";
import type { RenderDesk } from "./render-desk.ts";
import { evenScale, SetupSlider } from "./SetupSlider.tsx";

export interface LightPanelProps {
  model: HalfCubeModelImpl;
  desk: RenderDesk;
  onLight: (patch: Partial<Pick<RenderSetup, "mood" | "direction" | "brightness" | "shadow" | "warmth">>) => void;
  onGround: (patch: { mirror?: boolean; transparent?: boolean }) => void;
  onReset: () => void;
  /** Chooses a file for the light, or takes its picture out. */
  onOwnLight: (what: "load" | "remove") => void;
  /** Lamps the 3D view leaves out because it draws only the brightest. */
  lampsLeft: readonly string[];
}

export function LightPanel({ model, desk, onLight, onGround, onReset, onOwnLight, lampsLeft }: LightPanelProps) {
  const { t, language } = useI18n();
  const setup = useRenderSetup(model, desk);
  const { finer } = useDesk(desk);
  const changed = lightChanged(setup);
  const own = setup.surroundings !== undefined, mirrorWaits = waitsForMood(setup, "mirror");
  // A missing picture is reported until its notice is closed; the row brings it back.
  const [closed, setClosed] = useState<string | null>(null);
  return (
    <div data-testid="render-light" className="relative flex min-h-0 flex-1 flex-col">
      <ScrollArea className="flex-1" viewportClassName="scroll-pt-10 px-3 pb-3">
        {/* Each heading stays at the top only as long as its own section is in sight: its margin below, which what follows takes back, is as high as the last row, so it leaves together with that row and never stands over nothing. */}
        <section aria-label={t("main.render.moods")} data-testid="render-moods">
          <div className="sticky top-0 z-[5] -mx-3 mb-8 flex min-h-[38px] items-center justify-between bg-surface pr-2 pl-3">
            <h3 className="text-[12.5px] font-semibold">{t("main.render.moods")}</h3>
            <button
              type="button"
              disabled={!changed}
              onClick={onReset}
              data-testid="render-light-reset"
              className={cx("h-7 cursor-pointer rounded-ctl px-2 text-[12.5px] font-medium text-primary hover:bg-surface-2", !changed && "invisible")}
            >
              {t("main.render.reset")}
            </button>
          </div>
          <div role="radiogroup" aria-label={t("main.render.moods")} className="-mt-8 flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
              {RENDER_MOODS.map((mood, i) => {
                const on = !own && setup.mood === mood;
                return (
                  <button
                    key={mood}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={on ? 0 : -1}
                    data-testid={`render-mood-${mood}`}
                    onClick={() => onLight({ mood })}
                    onKeyDown={(event) => {
                      const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
                      if (by === undefined) return;
                      event.preventDefault();
                      const next = RENDER_MOODS[(i + by + RENDER_MOODS.length) % RENDER_MOODS.length]!;
                      // Away from a picture of one's own the arrows only move the focus: choosing a mood takes the picture out.
                      if (!own) onLight({ mood: next });
                      event.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-testid=render-mood-${next}]`)?.focus();
                    }}
                    className={cx(
                      "relative flex cursor-pointer flex-col overflow-hidden rounded-ctl border text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary",
                      on ? "border-muted bg-primary-soft" : "border-line-strong bg-surface hover:bg-surface-2",
                    )}
                  >
                    <img src={MOOD_IMAGES[mood]} alt="" draggable={false} className="block aspect-video w-full object-cover" />
                    <span className={cx("px-2 py-[5px] text-[12.5px] leading-4 [overflow-wrap:anywhere]", on ? "font-semibold" : "font-medium")}>{t(`main.render.mood.${mood}`)}</span>
                    {on ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
                  </button>
                );
              })}
            </div>
            <OwnLightRow model={model} onOwnLight={onOwnLight} onExplain={() => setClosed(null)} />
          </div>
          <button
            type="button"
            aria-expanded={finer}
            onClick={() => desk.setFiner(!finer)}
            data-testid="render-finer"
            className="mt-2.5 flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-ctl text-[13px] font-medium hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary"
          >
            <span aria-hidden="true" className={cx("flex text-[14px] text-muted transition-transform duration-150 motion-reduce:transition-none", finer && "rotate-90")}>
              <Glyph name="chevronRight" />
            </span>
            {t("main.render.finer")}
          </button>
          {finer ? (
            <div className="flex flex-col gap-1 pb-1" data-testid="render-sliders">
              {LIGHT_SLIDERS.map((slider) => {
                const { key } = slider;
                const waits = waitsForMood(setup, key) ? t("main.render.ownLight.noShadow") : undefined;
                const row = (
                  <SetupSlider
                    label={t(`main.render.${key}`)}
                    scale={evenScale(slider)}
                    from={slider.from}
                    value={waits === undefined ? setup[key] : undefined}
                    text={waits !== undefined ? "–" : key === "brightness" && setup.surroundings ? photoBrightnessText(language, setup.brightness) : lightText(t, language, key, setup[key])}
                    {...(waits === undefined ? {} : { locked: waits })}
                    onPreview={(value) => desk.preview({ ...setup, [key]: value })}
                    onCommit={(value) => onLight({ [key]: value })}
                    onCancel={() => desk.preview(null)}
                    testId={`render-${key}`}
                  />
                );
                const tip = waits ?? (key === "direction" ? t("main.render.directionTip") : key === "shadow" ? t("main.render.onlyInPicture") : "");
                return (
                  // Beside the panel: above or below it would cover the next row.
                  <Tip key={key} label={tip} side="left" fixed className="-mx-3 px-3 *:min-w-0 *:flex-1">
                    {row}
                  </Tip>
                );
              })}
            </div>
          ) : null}
        </section>
        <LightsSection model={model} desk={desk} lampsLeft={lampsLeft} />
        <div className="mt-2 border-t border-line pt-3">
          <h3 className="mb-2 text-[12.5px] font-semibold">{t("main.render.ground")}</h3>
          <div className="flex flex-col items-start gap-2">
            <Tip label={t(setup.transparent ? "main.render.noGround" : mirrorWaits ? "main.render.ownLight.noMirror" : "main.render.onlyInPicture")} align="end" fixed>
              <Checkbox
                tone="text"
                checked={setup.mirror && !setup.transparent && !mirrorWaits}
                disabled={setup.transparent || mirrorWaits}
                onChange={(mirror) => onGround({ mirror })}
                label={t("main.render.mirror")}
                data-testid="render-mirror"
                {...(setup.transparent || mirrorWaits ? { className: "cursor-not-allowed! opacity-45" } : {})}
              />
            </Tip>
            <Tip label={t(own ? "main.render.ownLight.onlyLight" : "main.render.transparentTip")} align="end" fixed>
              <Checkbox tone="text" checked={setup.transparent} onChange={(transparent) => onGround({ transparent })} label={t("main.render.transparent")} data-testid="render-transparent" />
            </Tip>
          </div>
        </div>
      </ScrollArea>
      <div className="absolute inset-x-2 top-2 z-10 flex flex-col gap-2">
        <OwnLightFailures model={model} closed={closed} onClose={setClosed} />
        <LightsFailure desk={desk} />
      </div>
    </div>
  );
}

