// The badge over the 3D view in the animation workspace, in the place of the component badge of the design: which animation is shown, and that the model stays
// as it is. It reports how much room it takes, so the bar of a joint starts under it.
import { useLayoutEffect, useRef } from "react";
import type { Translate } from "../../../i18n/core.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { BADGE_GAP } from "../ContextBar.tsx";

export function AnimationBadge({ t, name, onClearance }: { t: Translate; name: string | null; onClearance: (px: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => onClearance(el.offsetTop + el.offsetHeight + BADGE_GAP);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      onClearance(0);
    };
  }, [onClearance]);
  return (
    <div
      ref={ref}
      data-overlay=""
      data-testid="animation-badge"
      className="absolute top-2 left-3 z-[2] flex min-h-6 max-w-[calc(100%-var(--badge-reserve,164px))] flex-wrap items-center gap-x-2.5 gap-y-1 overflow-hidden rounded-ctl border border-muted bg-surface py-[3px] pr-2.5 pl-3.5 text-[12px] leading-none [overflow-wrap:anywhere]"
    >
      <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
      <span className="font-medium text-muted">{t("main.workspace.animation")}</span>
      {name === null ? null : (
        <span className="inline-flex max-w-full items-center gap-x-1.5 text-[13px] leading-[1.2] font-semibold">
          <span aria-hidden="true" className="flex shrink-0 text-[15px] text-muted">
            <Glyph name="workspaceAnimation" />
          </span>
          <b data-testid="animation-badge-name" className="min-w-0 font-semibold">{name}</b>
        </span>
      )}
      <span className="inline-flex max-w-full items-center gap-1.5 leading-[1.2] font-medium text-muted">
        <span aria-hidden="true" className="flex shrink-0 text-[14px]">
          <Glyph name="info" />
        </span>
        {t("main.animationTimeline.badge")}
      </span>
    </div>
  );
}
