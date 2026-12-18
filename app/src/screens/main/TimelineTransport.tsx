// The playback bar at the end of the timeline: to the start, one step back, play or pause, one step on, to the end, and the tempo, left of the position text.
// The buttons move the document's rollback marker (use-timeline-play.ts decides and runs it); the bar draws the buttons and says why one is off.
import { useI18n } from "../../i18n/runtime.ts";
import { localeOf } from "../../i18n/registry.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { PlayProps } from "./step-edit-props.ts";

function Button({ testId, glyph, label, off, reason, on = false, onClick }: { testId: string; glyph: GlyphName; label: string; off: boolean; reason: string | null; on?: boolean; onClick: () => void }) {
  // A button that does nothing now (the marker is already there) or that waits (a sketch is open) is off: it stays in place and reachable, and says why.
  const text = reason ?? label;
  return (
    <Tip label={text} side="top" fixed>
      <button
        type="button"
        aria-label={label}
        aria-disabled={off || undefined}
        aria-description={off && reason ? reason : undefined}
        aria-pressed={on ? true : undefined}
        data-testid={testId}
        onClick={() => {
          if (!off) onClick();
        }}
        className={cx(
          "grid size-[26px] flex-none place-items-center rounded-sm border-0 bg-transparent text-[16px]",
          off ? "cursor-default opacity-40" : "cursor-pointer text-muted hover:bg-surface-2 hover:text-fg",
          on && "bg-primary-soft text-primary",
        )}
      >
        <Glyph name={glyph} />
      </button>
    </Tip>
  );
}

export function TimelineTransport({ play }: { play: PlayProps }) {
  const { t, language } = useI18n();
  const blocked = play.blocked;
  const idle = (can: boolean): boolean => !can || (blocked !== null && !play.on);
  const speedText = `${play.speed.toLocaleString(localeOf(language))}×`;
  const seconds = play.seconds.toLocaleString(localeOf(language), { maximumFractionDigits: 1 });
  return (
    <div role="toolbar" aria-label={t("steps.timeline.playLabel")} data-testid="timeline-transport" data-playing={play.on || undefined} className="flex flex-none items-center gap-px">
      <Button testId="timeline-play-first" glyph="playerSkipBack" label={t("steps.timeline.playFirst")} off={idle(play.canFirst)} reason={blocked} onClick={play.onFirst} />
      <Button testId="timeline-play-back" glyph="playerStepBack" label={t("steps.timeline.playBack")} off={idle(play.canBack)} reason={blocked} onClick={play.onBack} />
      <Button
        testId="timeline-play-toggle"
        glyph={play.on ? "playerPause" : "playerPlay"}
        label={play.on ? t("steps.timeline.playPause") : t("steps.timeline.playPlay")}
        off={blocked !== null && !play.on}
        reason={blocked}
        on={play.on}
        onClick={play.onToggle}
      />
      <Button testId="timeline-play-forward" glyph="playerStepForward" label={t("steps.timeline.playForward")} off={idle(play.canForward)} reason={blocked} onClick={play.onForward} />
      <Button testId="timeline-play-last" glyph="playerSkipForward" label={t("steps.timeline.playLast")} off={idle(play.canLast)} reason={blocked} onClick={play.onLast} />
      <Tip label={t("steps.timeline.playSpeed", { seconds })} side="top" fixed>
        <button
          type="button"
          aria-label={t("steps.timeline.playSpeedLabel", { speed: play.speed.toLocaleString(localeOf(language)) })}
          data-testid="timeline-play-speed"
          data-speed={play.speed}
          onClick={play.onSpeed}
          className="h-[26px] min-w-[30px] flex-none cursor-pointer rounded-sm border-0 bg-transparent px-1 text-[12px] font-semibold text-muted hover:bg-surface-2 hover:text-fg"
        >
          {speedText}
        </button>
      </Tip>
    </div>
  );
}
