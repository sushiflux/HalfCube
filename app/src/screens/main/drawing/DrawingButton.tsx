// The button "Zeichnung" at the right end of the tab row of the design workspace: one click opens the sheet of the part that is worked on, or makes it.
import { useT } from "../../../i18n/runtime.ts";
import { cx } from "../../../ui/cx.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { releaseFocusOnPress } from "../../../ui/pointer-focus.ts";
import { Tip } from "../../../ui/Tip.tsx";

export function DrawingButton({ unavailable, exists, onOpen }: { unavailable: string | undefined; exists: boolean; onOpen: () => void }) {
  const t = useT();
  const disabled = unavailable !== undefined;
  return (
    <Tip label={unavailable ?? t(exists ? "main.drawingWorkspace.button.open" : "main.drawingWorkspace.button.make")} align="end" fixed className="mr-2 self-center">
      <button
        type="button"
        aria-disabled={disabled || undefined}
        onMouseDown={releaseFocusOnPress}
        onClick={() => {
          if (!disabled) onOpen();
        }}
        data-testid="drawing-button"
        className={cx(
          "inline-flex h-6 items-center gap-1.5 rounded-ctl border border-line-strong bg-surface pr-2.5 pl-2 text-[12.5px] font-semibold whitespace-nowrap text-fg",
          disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer hover:bg-surface-2",
        )}
      >
        <span aria-hidden="true" className="flex text-[17px]">
          <Glyph name="workspaceDrawing" />
        </span>
        {t("main.drawingWorkspace.button.label")}
      </button>
    </Tip>
  );
}
