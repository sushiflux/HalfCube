// The light of the picture, a column at the right of the view: four moods to choose from, the sliders on top of them folded away, and the ground.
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
import { MOOD_IMAGES } from "./moods/index.ts";
import { LIGHT_SLIDERS, lightChanged, lightText } from "./render-model.ts";
import type { RenderDesk } from "./render-desk.ts";
import { SetupSlider } from "./SetupSlider.tsx";

export interface LightPanelProps {
  model: HalfCubeModelImpl;
  desk: RenderDesk;
  onLight: (patch: Partial<Pick<RenderSetup, "mood" | "direction" | "brightness" | "shadow" | "warmth">>) => void;
  onGround: (patch: { mirror?: boolean; transparent?: boolean }) => void;
  onReset: () => void;
}

export function LightPanel({ model, desk, onLight, onGround, onReset }: LightPanelProps) {
  const { t, language } = useI18n();
  const setup = useRenderSetup(model, desk);
  const { finer } = useDesk(desk);
  const changed = lightChanged(setup);
  return (
    <aside aria-label={t("main.render.light")} data-testid="render-light" data-hint="renderLight" className="flex w-[264px] flex-none flex-col border-l border-line bg-surface text-[13px] text-fg">
      <div className="flex h-[38px] flex-none items-center justify-between border-b border-line pr-2 pl-3">
        <h2 className="text-[13px] font-semibold">{t("main.render.light")}</h2>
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
      <ScrollArea className="flex-1" viewportClassName="px-3 py-3">
        <div role="radiogroup" aria-label={t("main.render.moods")} className="grid grid-cols-2 gap-2">
          {RENDER_MOODS.map((mood, i) => {
            const on = setup.mood === mood;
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
                  onLight({ mood: next });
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
              const row = (
                <SetupSlider
                  label={t(`main.render.${key}`)}
                  range={slider}
                  from={slider.from}
                  value={setup[key]}
                  text={lightText(t, language, key, setup[key])}
                  onPreview={(value) => desk.preview({ ...setup, [key]: value })}
                  onCommit={(value) => onLight({ [key]: value })}
                  testId={`render-${key}`}
                />
              );
              const tip = key === "direction" ? t("main.render.directionTip") : key === "shadow" ? t("main.render.onlyInPicture") : "";
              return (
                <Tip key={key} label={tip} align="start" fixed className="w-full *:min-w-0 *:flex-1">
                  {row}
                </Tip>
              );
            })}
          </div>
        ) : null}
        <div className="mt-2 border-t border-line pt-3">
          <h3 className="mb-2 text-[12.5px] font-semibold">{t("main.render.ground")}</h3>
          <div className="flex flex-col items-start gap-2">
            <Tip label={setup.transparent ? t("main.render.noGround") : t("main.render.onlyInPicture")} align="end" fixed>
              <Checkbox
                tone="text"
                checked={setup.mirror && !setup.transparent}
                disabled={setup.transparent}
                onChange={(mirror) => onGround({ mirror })}
                label={t("main.render.mirror")}
                data-testid="render-mirror"
                {...(setup.transparent ? { className: "cursor-not-allowed! opacity-45" } : {})}
              />
            </Tip>
            <Tip label={t("main.render.transparentTip")} align="end" fixed>
              <Checkbox tone="text" checked={setup.transparent} onChange={(transparent) => onGround({ transparent })} label={t("main.render.transparent")} data-testid="render-transparent" />
            </Tip>
          </div>
        </div>
      </ScrollArea>
    </aside>
  );
}

