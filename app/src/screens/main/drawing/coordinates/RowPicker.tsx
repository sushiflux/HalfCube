// Which row of the table of changes a sign names: the letters side by side, and for a long table the chosen one with a list of all.
import { useState } from "react";
import type { Drawing } from "../../../../document/types.ts";
import { useT } from "../../../../i18n/runtime.ts";
import { FloatingMenu, MenuItem } from "../../../../ui/FloatingMenu.tsx";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Segmented } from "../../../../ui/Segmented.tsx";

/** More rows than this do not fit side by side. */
const SIDE_BY_SIDE = 8;

export function RowPicker({ rows, row, onChange }: { rows: NonNullable<Drawing["revisions"]>; row: number; onChange: (row: number) => void }) {
  const t = useT();
  /** The button the list hangs under, while it is open. */
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const label = t("main.drawingSheetSetup.mark.row");
  return (
    <span className="flex items-center gap-2">
      <span className="text-muted">{label}</span>
      {rows.length <= SIDE_BY_SIDE ? (
        <Segmented
          label={label}
          size="sm"
          orientation="horizontal"
          value={String(row)}
          onChange={(value) => onChange(Number(value))}
          options={rows.map((r, i) => ({ value: String(i), label: r.mark, testId: `sheet-mark-row-${i}` }))}
        />
      ) : (
        <>
          <button type="button" aria-haspopup="menu" aria-expanded={anchor !== null} data-testid="sheet-mark-rows" onClick={(e) => setAnchor(anchor ? null : e.currentTarget)} className="inline-flex h-7 min-w-10 cursor-pointer items-center justify-center gap-1 rounded-ctl border border-line-strong px-2 font-semibold hover:bg-surface-2">
            {rows[row]?.mark}
            <Glyph name="chevronDown" />
          </button>
          {anchor ? (
            <FloatingMenu
              anchor={{ el: anchor }}
              label={label}
              width={240}
              testId="sheet-mark-row-menu"
              onClose={(focusBack) => {
                setAnchor(null);
                if (focusBack) anchor.focus();
              }}
            >
              {rows.map((r, i) => (
                <MenuItem
                  key={i}
                  role="menuitemradio"
                  checked={i === row}
                  initial={i === row}
                  label={r.mark}
                  hint={r.text}
                  testId={`sheet-mark-row-${i}`}
                  onSelect={() => {
                    setAnchor(null);
                    anchor.focus();
                    onChange(i);
                  }}
                />
              ))}
            </FloatingMenu>
          ) : null}
        </>
      )}
    </span>
  );
}
