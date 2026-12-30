// The column at the right of the view in the render workspace, with two tabs: the light of the picture, and how the parts look.
import { useI18n } from "../../../i18n/runtime.ts";
import type { EntityRef } from "../../../viewport/types.ts";
import { cx } from "../../../ui/cx.ts";
import type { TreeTarget } from "../material-model.ts";
import { SurfacePanel } from "../surfaces/SurfacePanel.tsx";
import { useSurfaces } from "../surfaces/use-surfaces.ts";
import { FilmPanel } from "../film/FilmPanel.tsx";
import type { FilmActions } from "../film/use-film-actions.ts";
import { useDesk } from "./hooks.ts";
import { LightPanel, type LightPanelProps } from "./LightPanel.tsx";
import type { RenderPanelTab } from "./render-desk.ts";

export interface RenderPanelProps extends LightPanelProps {
  selection: readonly EntityRef[];
  tree: TreeTarget | null;
  films: FilmActions;
  /** Something is isolated or the view is exploded. */
  viewApart: boolean;
}

export function RenderPanel({ selection, tree, films, viewApart, ...light }: RenderPanelProps) {
  const { t } = useI18n();
  const { model, desk } = light, { panel, make } = useDesk(desk);
  // A film has a tab of its own, with its name.
  const tabs: readonly RenderPanelTab[] = make === "picture" ? ["light", "surfaces"] : ["light", "surfaces", "film"];
  const name = { light: t("main.render.light"), surfaces: t("steps.appearance.title"), film: make === "picture" ? "" : t(`main.film.kind.${make}`) };
  return (
    <aside aria-label={name[panel]} data-testid="render-panel" className="flex w-[304px] flex-none flex-col border-l border-line bg-surface text-[13px] text-fg min-[1200px]:w-[312px]">
      <div role="tablist" className="flex min-h-[38px] flex-none border-b border-line">
        {tabs.map((tab) => {
          const on = tab === panel;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              data-testid={`render-tab-${tab}`}
              {...(tab === "light" ? { "data-hint": "renderLight" } : {})}
              onClick={() => desk.setPanel(tab)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                const next = tabs[(tabs.indexOf(tab) + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]!;
                desk.setPanel(next);
                event.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-testid=render-tab-${next}]`)?.focus();
              }}
              className={cx("relative grid min-w-0 flex-auto cursor-pointer place-items-center px-1.5 [overflow-wrap:anywhere] text-center text-[13px] leading-tight hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary", on ? "font-semibold text-fg" : "font-medium text-muted")}
            >
              {name[tab]}
              {on ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[3px] bg-primary" /> : null}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" aria-label={name[panel]} className="flex min-h-0 flex-1 flex-col">
        {panel === "light" ? <LightPanel {...light} /> : panel === "film" ? <FilmPanel model={model} desk={desk} actions={films} viewApart={viewApart} /> : <SurfaceTab model={model} desk={desk} selection={selection} tree={tree} />}
      </div>
    </aside>
  );
}

function SurfaceTab({ model, desk, selection, tree }: Pick<RenderPanelProps, "model" | "desk" | "selection" | "tree">) {
  return <SurfacePanel model={model} surfaces={useSurfaces(model, selection, tree, desk)} />;
}
