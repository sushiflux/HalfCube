// The button that makes a picture, at the right end of the tool row: the left half starts at once, the right half says with which quality and size and opens the
// choice. Both are remembered. The menu stays open while something is chosen, because one usually looks at both.
import { useState } from "react";
import { renderSetupOf } from "../../../document/render-setup.ts";
import { useT } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { settingsStore, useSettings } from "../../../prefs/settings-runtime.ts";
import { pixelsOf, RENDER_QUALITIES, RENDER_SIZES, type RenderQuality } from "../../../render/output.ts";
import { cx } from "../../../ui/cx.ts";
import { FloatingMenu, MenuHeading, MenuItem, MenuNote, MenuSeparator } from "../../../ui/FloatingMenu.tsx";
import { Glyph } from "../../../ui/Glyph.tsx";
import { releaseFocusOnPress } from "../../../ui/pointer-focus.ts";
import { Tip } from "../../../ui/Tip.tsx";
import { useDocument } from "../hooks.ts";
import { useDesk, useRenderSession } from "./hooks.ts";
import { tookKey, type RenderDesk } from "./render-desk.ts";
import { timeText } from "./render-model.ts";

const HALF = "relative flex h-full cursor-pointer items-center whitespace-nowrap text-on-primary hover:bg-[color-mix(in_srgb,var(--c-on-primary)_13%,transparent)] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-on-primary";

export function RenderButton({ model, desk, blocked, onStart }: { model: HalfCubeModelImpl; desk: RenderDesk; blocked: string | undefined; onStart: () => void }) {
  const t = useT();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const { renderQuality: quality, renderSize: size } = useSettings();
  const { job } = useRenderSession(model);
  const { menu, took } = useDesk(desk);
  const { aspect } = renderSetupOf(useDocument(model));
  const choice = `${t(`main.render.quality.${quality}`)} · ${t(`main.render.size.${size}`)}`;
  const off = blocked ?? (job ? t("main.render.busy") : undefined);
  const open = menu === "quality";
  // Only what helps to choose: the ends of the list and the usual one.
  const asideOf = (q: RenderQuality): string | undefined =>
    q === "draft" || q === "standard" ? t(`main.render.qualityHint.${q}`) : q === RENDER_QUALITIES.at(-1) ? t("main.render.qualityHint.best") : undefined;
  const time = took.get(tookKey(quality, size));
  return (
    <div ref={setBox} data-testid="render-split" data-hint="renderStart" className="flex h-10 items-stretch rounded-ctl bg-primary">
      <Tip label={off ?? t("main.render.startTip", { choice })} align="end" fixed>
        <button
          type="button"
          aria-disabled={off !== undefined || undefined}
          data-testid="render-start"
          onMouseDown={releaseFocusOnPress}
          onClick={() => {
            if (off !== undefined) return;
            desk.setMenu(null);
            onStart();
          }}
          className={cx(HALF, "gap-2 rounded-l-ctl pr-4 pl-3 text-[14px] font-semibold", off !== undefined && "cursor-not-allowed!")}
        >
          <span className={cx("flex items-center gap-2", off !== undefined && "opacity-[0.62]")}>
            <span aria-hidden="true" className="flex text-[20px] [--c-fn:currentColor]">
              <Glyph name="workspaceRender" />
            </span>
            {t("main.render.start")}
          </span>
        </button>
      </Tip>
      <span aria-hidden="true" className="my-2 w-px bg-on-primary opacity-40" />
      <Tip label={open ? "" : t("main.render.choose")} align="end" fixed>
        <button
          type="button"
          aria-label={`${t("main.render.choose")}: ${choice}`}
          aria-haspopup="menu"
          aria-expanded={open}
          data-testid="render-choose"
          onClick={() => desk.toggleMenu("quality")}
          className={cx(HALF, "gap-1.5 rounded-r-ctl pr-2.5 pl-3 text-[12.5px] font-medium")}
        >
          {/* Every choice lies in the same cell, so the button is as wide as the longest and nothing beside it moves. */}
          <span className="grid text-left">
            {RENDER_QUALITIES.flatMap((q) =>
              RENDER_SIZES.map((s) => {
                const on = q === quality && s === size;
                return (
                  <span key={`${q}/${s}`} aria-hidden={!on} className={cx("col-start-1 row-start-1", !on && "invisible")} {...(on ? { "data-testid": "render-choice" } : {})}>
                    {`${t(`main.render.quality.${q}`)} · ${t(`main.render.size.${s}`)}`}
                  </span>
                );
              }),
            )}
          </span>
          <span aria-hidden="true" className="flex text-[14px]">
            <Glyph name="chevronDown" />
          </span>
        </button>
      </Tip>
      {open && box ? (
        <FloatingMenu
          anchor={{ el: box }}
          label={t("main.render.choose")}
          width={Math.max(300, box.offsetWidth)}
          testId="render-menu"
          onClose={(focusBack) => {
            desk.setMenu(null);
            if (focusBack) box?.querySelector<HTMLElement>("[data-testid=render-choose]")?.focus();
          }}
        >
          <MenuHeading>{t("main.render.qualityHeading")}</MenuHeading>
          {RENDER_QUALITIES.map((q) => (
            <MenuItem key={q} role="menuitemradio" checked={q === quality} initial={q === quality} label={t(`main.render.quality.${q}`)} aside={asideOf(q)} testId={`render-quality-${q}`} onSelect={() => settingsStore.setMany({ renderQuality: q })} />
          ))}
          <MenuSeparator />
          <MenuHeading>{t("main.render.sizeHeading")}</MenuHeading>
          {RENDER_SIZES.map((s) => {
            const { width, height } = pixelsOf(s, aspect);
            return <MenuItem key={s} role="menuitemradio" checked={s === size} label={t(`main.render.size.${s}`)} aside={`${width} × ${height}`} testId={`render-size-${s}`} onSelect={() => settingsStore.setMany({ renderSize: s })} />;
          })}
          <MenuNote testId="render-time">{time === undefined ? t("main.render.notMeasured") : t("main.render.measured", { time: timeText(t, time) })}</MenuNote>
        </FloatingMenu>
      ) : null}
    </div>
  );
}
