// A small card under the hint line (the column of SketchMode.tsx, where the switches of a tool stand) with one work action on the selection: "Verknüpfung
// lösen" on projected geometry, "Als Referenzmaß" on a dimension. A work action, not a setting. It has the card of the tool switches
// (SketchToolOptions.tsx): the same frame, shadow, text size and height, one row, the symbol in the accent colour like the symbol of the hint line.
// The whole card is the button (no frame inside a frame), its hint is our own tooltip.
import { Glyph } from "../../ui/Glyph.tsx";
import type { GlyphName } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";

export interface SketchActionCardProps {
  label: string;
  hint: string;
  glyph: GlyphName;
  /** The test id of the card; the button inside has the same with "-button" behind it. */
  testId: string;
  /** "danger": the symbol takes the destructive colour (an action that takes something out of the sketch); the card stays the same. */
  tone?: "default" | "danger";
  onClick: () => void;
}

export function SketchActionCard({ label, hint, glyph, testId, onClick, tone = "default" }: SketchActionCardProps) {
  return (
    <Tip label={hint} align="start" fixed className="pointer-events-auto">
      <div data-overlay="" data-testid={testId} className="pointer-events-auto overflow-hidden rounded-ctl border border-line-strong bg-surface shadow-card">
        <button
          type="button"
          onClick={onClick}
          data-testid={`${testId}-button`}
          className="flex h-8 w-full cursor-pointer items-center gap-2 px-3 text-[12.5px] font-medium whitespace-nowrap text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-primary"
        >
          <span className={tone === "danger" ? "text-[16px] text-destructive" : "text-[16px] text-primary"}>
            <Glyph name={glyph} />
          </span>
          {label}
        </button>
      </div>
    </Tip>
  );
}
