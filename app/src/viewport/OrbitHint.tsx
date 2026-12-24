// What the view shows only while it is turned: a small flat cross at the point it turns around and, once a release would make the view exactly straight, the
// name of that view under it ("→ Vorne"). It lies over the canvas, takes no pointer events and moves nothing.
import { useCallback, useSyncExternalStore } from "react";
import type { Translate } from "../i18n/core.ts";
import { useI18n } from "../i18n/runtime.ts";
import type { StraightName } from "./orbit-drag.ts";
import type { SceneId } from "./scene-id.ts";
import type { PaneViewport } from "./types.ts";

export function straightNameText(t: Translate, name: StraightName): string {
  switch (name.kind) {
    case "standard": return t(`viewport.views.${name.view}`);
    case "sketch": return t("main.mouse.goal.sketch");
    case "straight": return t("main.mouse.goal.straight");
    case "side": {
      const side = t(`main.mouse.goal.${name.side}`);
      return name.tilt === "level" ? side : t(name.tilt === "above" ? "main.mouse.goal.above" : "main.mouse.goal.below", { side });
    }
  }
}

const ARM = "M11 1.5V8M11 14V20.5M1.5 11H8M14 11H20.5";

export function OrbitHint({ viewport }: { viewport: PaneViewport<SceneId> }) {
  const { t } = useI18n();
  const subscribe = useCallback((listener: () => void) => viewport.onOrbitMark(listener), [viewport]);
  const mark = useSyncExternalStore(subscribe, () => viewport.orbitMark());
  if (!mark) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-[2] overflow-hidden" data-testid="orbit-hint" data-goal={mark.goal ? straightNameText(t, mark.goal) : undefined} aria-hidden="true">
      {mark.at ? (
        <svg width={22} height={22} viewBox="0 0 22 22" fill="none" strokeLinecap="round" className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: mark.at.x, top: mark.at.y }} data-testid="orbit-pivot">
          <path d={ARM} stroke="var(--c-viewport)" strokeWidth={4.4} />
          <path d={ARM} stroke="var(--c-primary)" strokeWidth={1.8} />
        </svg>
      ) : null}
      {mark.goal ? (
        <span
          data-testid="orbit-goal"
          className="absolute -translate-x-1/2 rounded-ctl border border-line-strong bg-surface px-2 py-0.5 text-[12.5px] font-medium whitespace-nowrap text-fg shadow-card"
          style={mark.at ? { left: `clamp(70px, ${mark.at.x}px, calc(100% - 70px))`, top: `clamp(8px, ${mark.at.y + 18}px, calc(100% - 36px))` } : { left: "50%", bottom: 70 }}
        >
          {`→ ${straightNameText(t, mark.goal)}`}
        </span>
      ) : null}
    </div>
  );
}
