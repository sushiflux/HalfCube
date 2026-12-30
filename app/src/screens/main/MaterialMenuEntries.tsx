// The two entries "Physisches Material…" and "Erscheinungsbild…" at the end of the context menu of a body or component (tree and view). They only ask for the dialogs;
// what the dialogs work on is what is selected, which the menu's host makes the menu's target first. The look is the one of the editing entries of a body row.
import { useT } from "../../i18n/runtime.ts";
import { lockedReason } from "../../platform-limits.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";

/** Which dialog an entry asks for. */
export type MaterialDialogKind = "material" | "appearance";

const ENTRIES: readonly { kind: MaterialDialogKind; glyph: GlyphName; testId: string }[] = [
  { kind: "material", glyph: "fnMaterial", testId: "menu-material" },
  { kind: "appearance", glyph: "fnAppearance", testId: "menu-appearance" },
];

/** blocked: why the target cannot get another material or look (a part from a file). */
export function MaterialMenuEntries({ onChoose, blocked }: { onChoose: (kind: MaterialDialogKind) => void; blocked?: string | undefined }) {
  const t = useT();
  return (
    <>
      <div role="separator" className="my-1 h-px bg-line" />
      {ENTRIES.map((entry) => {
        const locked = lockedReason("bodyTool", entry.kind) ?? blocked;
        return (
        <div key={entry.kind} role="none">
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-edit-item=""
            data-testid={entry.testId}
            aria-disabled={locked !== undefined || undefined}
            aria-description={locked}
            data-tip={locked ?? ""}
            data-align="start"
            data-side="bottom"
            onClick={() => {
              if (locked === undefined) onChoose(entry.kind);
            }}
            className={cx(
              "hc-tipbox relative flex h-[34px] w-full items-center gap-2.5 px-3 text-left before:absolute before:top-0 before:bottom-0 before:left-0 before:hidden before:w-[3px] before:bg-primary before:content-[''] focus-visible:outline-none focus-visible:before:block",
              locked === undefined ? "cursor-pointer hover:bg-primary-soft hover:before:block focus-visible:bg-primary-soft" : "cursor-not-allowed text-muted",
            )}
          >
            <span className="text-[18px] text-muted">
              <Glyph name={entry.glyph} />
            </span>
            <span className="flex-1">{t(entry.kind === "material" ? "steps.appearance.menu.material" : "steps.appearance.menu.appearance")}</span>
          </button>
        </div>
        );
      })}
    </>
  );
}
