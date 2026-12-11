// The two entries "Physisches Material…" and "Darstellung…" at the end of the context menu of a body or component (tree and view). They only ask for the dialogs;
// what the dialogs work on is what is selected, which the menu's host makes the menu's target first. The look is the one of the editing entries of a body row.
import { useT } from "../../i18n/runtime.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";

/** Which dialog an entry asks for. */
export type MaterialDialogKind = "material" | "appearance";

const ENTRIES: readonly { kind: MaterialDialogKind; glyph: GlyphName; testId: string }[] = [
  { kind: "material", glyph: "fnMaterial", testId: "menu-material" },
  { kind: "appearance", glyph: "fnAppearance", testId: "menu-appearance" },
];

export function MaterialMenuEntries({ onChoose }: { onChoose: (kind: MaterialDialogKind) => void }) {
  const t = useT();
  return (
    <>
      <div role="separator" className="my-1 h-px bg-line" />
      {ENTRIES.map((entry) => (
        <div key={entry.kind} role="none">
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-edit-item=""
            data-testid={entry.testId}
            onClick={() => onChoose(entry.kind)}
            className="relative flex h-[34px] w-full cursor-pointer items-center gap-2.5 px-3 text-left before:absolute before:top-0 before:bottom-0 before:left-0 before:hidden before:w-[3px] before:bg-primary before:content-[''] hover:bg-primary-soft hover:before:block focus-visible:bg-primary-soft focus-visible:outline-none focus-visible:before:block"
          >
            <span className="text-[18px] text-muted">
              <Glyph name={entry.glyph} />
            </span>
            <span className="flex-1">{t(entry.kind === "material" ? "steps.appearance.menu.material" : "steps.appearance.menu.appearance")}</span>
          </button>
        </div>
      ))}
    </>
  );
}
