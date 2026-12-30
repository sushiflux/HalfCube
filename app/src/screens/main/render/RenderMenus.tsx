// The menus under the tools of the render tab: the saved views, the shape of the picture and the lens.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { RENDER_ASPECTS, type RenderAspect } from "../../../document/render-setup.ts";
import type { RenderSetup } from "../../../document/types.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { FloatingMenu, MenuItem } from "../../../ui/FloatingMenu.tsx";
import { Glyph, type GlyphName } from "../../../ui/Glyph.tsx";
import { placeFloatingMenu, type MenuPlace } from "../../../ui/menu-placement.ts";
import { Segmented } from "../../../ui/Segmented.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import { useDocument } from "../hooks.ts";
import { useDesk, useRenderSetup } from "./hooks.ts";
import { FOCAL_LENGTH, LENSES, lensOf, percentText, ratioText, type Lens } from "./render-model.ts";
import type { RenderDesk } from "./render-desk.ts";
import { evenScale, SetupSlider } from "./SetupSlider.tsx";

const ASPECT_GLYPH: Readonly<Record<RenderAspect, GlyphName>> = { wide: "aspectWide", classic: "aspectClassic", square: "aspectSquare", portrait: "aspectPortrait" };

/** A small panel under a tool that holds controls instead of entries: closes with Esc, with a press outside and when the window changes. */
function ToolPanel({ anchor, label, width, testId, onClose, children }: { anchor: HTMLElement; label: string; width: number; testId: string; onClose: (focusBack: boolean) => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<MenuPlace | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useLayoutEffect(() => {
    const el = box.current;
    // Only the edges: a full DOMRect also has x and y and would count as a point.
    const { left, top, bottom } = anchor.getBoundingClientRect();
    if (el) setPlace(placeFloatingMenu({ left, top, bottom }, { width: el.offsetWidth, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }));
  }, [anchor]);
  useEffect(() => {
    if (place) (box.current?.querySelector<HTMLElement>("[aria-checked=true]") ?? box.current?.querySelector<HTMLElement>("button"))?.focus();
  }, [place]);
  useEffect(() => {
    const close = (): void => closeRef.current(false);
    const onDown = (event: PointerEvent): void => {
      const target = event.target as Node;
      if (!box.current?.contains(target) && !anchor.contains(target)) close();
    };
    window.addEventListener("resize", close);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("resize", close);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [anchor]);
  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={label}
      data-testid={testId}
      data-navbar-portal=""
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose(true);
      }}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, width, visibility: place ? "visible" : "hidden" }}
      className="fixed z-[110] flex flex-col gap-2.5 rounded-ctl border border-muted bg-surface px-3.5 py-3 text-fg shadow-dialog"
    >
      {children}
    </div>,
    document.body,
  );
}

export interface RenderMenusProps {
  model: HalfCubeModelImpl;
  desk: RenderDesk;
  /** Stores a change of the picture's camera. */
  onCamera: (patch: { aspect?: RenderAspect; focalLength?: number | null; blur?: number }) => void;
  onView: (id: string) => void;
}

const BLUR = { min: 0, max: 100, step: 5 } as const;

export function RenderMenus({ model, desk, onCamera, onView }: RenderMenusProps) {
  const { t, language } = useI18n();
  const { menu } = useDesk(desk);
  const doc = useDocument(model);
  const setup = useRenderSetup(model, desk);
  if (menu === null || menu === "quality") return null;
  const tool = { views: "renderView", format: "renderFormat", lens: "renderLens" }[menu];
  const button = document.querySelector<HTMLElement>(`[data-testid="tool-${tool}"]`);
  if (!button) return null;
  const close = (focusBack: boolean): void => {
    desk.setMenu(null);
    if (focusBack) button.focus();
  };
  if (menu === "views") {
    return (
      <FloatingMenu anchor={{ el: button }} label={t("main.render.view.label")} width={240} testId="render-views" onClose={close}>
        {(doc.views ?? []).map((view) => (
          <MenuItem
            key={view.id}
            label={view.name}
            icon={<Glyph name="camera" />}
            testId={`render-view-${view.id}`}
            onSelect={() => {
              close(true);
              onView(view.id);
            }}
          />
        ))}
      </FloatingMenu>
    );
  }
  if (menu === "format") {
    return (
      <FloatingMenu anchor={{ el: button }} label={t("main.render.format.label")} width={240} testId="render-formats" onClose={close}>
        {RENDER_ASPECTS.map((aspect) => (
          <MenuItem
            key={aspect}
            role="menuitemradio"
            checked={aspect === setup.aspect}
            label={`${t(`main.render.aspect.${aspect}`)} ${ratioText(aspect)}`}
            icon={<Glyph name={ASPECT_GLYPH[aspect]} />}
            testId={`render-format-${aspect}`}
            onSelect={() => {
              close(true);
              onCamera({ aspect });
            }}
          />
        ))}
      </FloatingMenu>
    );
  }
  const draft = (patch: Partial<RenderSetup>): void => desk.preview({ ...setup, ...patch });
  return (
    <ToolPanel anchor={button} label={t("main.render.lens.label")} width={292} testId="render-lens" onClose={close}>
      <span className="text-[12.5px] font-medium">{t("main.render.angle.label")}</span>
      <Segmented<Lens>
        label={t("main.render.angle.label")}
        size="sm"
        className="w-full [&_[role=radio]]:flex-1 [&_[role=radio]]:justify-center"
        value={lensOf(setup.focalLength)}
        onChange={(lens) => onCamera({ focalLength: FOCAL_LENGTH[lens] })}
        options={LENSES.map((lens) => ({ value: lens, label: t(`main.render.angle.${lens}`), testId: `render-lens-${lens}` }))}
      />
      <Tip label={t("main.render.onlyInPicture")} align="start" fixed className="w-full *:min-w-0 *:flex-1">
        <SetupSlider
          label={t("main.render.blur")}
          scale={evenScale(BLUR)}
          from={0}
          value={setup.blur}
          text={percentText(setup.blur, language)}
          onPreview={(blur) => draft({ blur })}
          onCommit={(blur) => onCamera({ blur })}
          onCancel={() => desk.preview(null)}
          testId="render-blur"
        />
      </Tip>
    </ToolPanel>
  );
}
