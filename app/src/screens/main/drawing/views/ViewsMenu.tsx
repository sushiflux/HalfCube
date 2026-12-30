// The list under the button "Ansicht": the straight views as check marks in two columns, and below them the special views, each with a small picture and one sentence.
import type { DrawingSheet } from "../../../../document/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { FloatingMenu, MenuHeading, MenuItem, MenuSeparator } from "../../../../ui/FloatingMenu.tsx";
import { VIEW_KINDS, type DrawingEdit } from "../edit/use-drawing-edit.ts";

/** The pictures, 48 x 34: the part in the colour of the text, only what the view does in the function colour. */
const PICTURES = {
  half: ["M6 17H42M10 17V29H16V25H38V17", "M10 17V5H16V9H38V17M16 9L10 15M22 9L14 17M28 9L20 17M34 9L26 17M38 11L32 17"],
  brokenOut: ["M5 8H43V28H5Z", "M20 8c-2 5 2 6 1 10s4 4 7 3 6 2 8-2-2-6 1-11M28 8V16M32 8V16M28 16H32"],
  slanted: ["M6 31H30V24L6 15Z", "M17 4L40 13L36 23L13 14ZM20.2 11.5a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0M30.2 15.5a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0"],
  breaks: ["M14 11H4V23H14M34 11H44V23H34M21 11H27M21 23H27", "M14 9l-2 5 3 4-3 4 2 3M21 9l-2 5 3 4-3 4 2 3M27 9l-2 5 3 4-3 4 2 3M34 9l-2 5 3 4-3 4 2 3"],
  explosion: ["M14 20H34V26H14ZM16 26V32M32 26V32", "M12 4H36V9H12ZM24 10V19M2 20H8V26H2ZM9 23H13M40 20H46V26H40ZM39 23H35"],
} as const;
export type SpecialView = keyof typeof PICTURES;
const SPECIAL = Object.keys(PICTURES) as SpecialView[];

function Picture({ of }: { of: SpecialView }) {
  const [part, change] = PICTURES[of];
  return (
    <svg viewBox="0 0 48 34" width="48" height="34" aria-hidden="true" focusable="false" fill="none" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" className="flex-none">
      <path d={part} stroke="currentColor" className="text-fg" />
      <path d={change} stroke="var(--c-fn, currentColor)" />
    </svg>
  );
}

export interface ViewsMenuProps {
  t: Translate;
  button: HTMLElement;
  edit: DrawingEdit;
  sheet: DrawingSheet;
  /** The drawing shows one body only: nothing can be moved apart. */
  single: boolean;
  onClose: (focusBack: boolean) => void;
}

export function ViewsMenu({ t, button, edit, sheet, single, onClose }: ViewsMenuProps) {
  const special: Record<SpecialView, () => void> = {
    half: edit.halfSection,
    brokenOut: () => edit.views.start("outline"),
    slanted: () => edit.views.start("slanted"),
    breaks: () => edit.views.start("break"),
    explosion: edit.views.explosion,
  };
  const columns = [VIEW_KINDS.filter((_, i) => i % 2 === 0), VIEW_KINDS.filter((_, i) => i % 2 === 1)];
  return (
    <FloatingMenu anchor={{ el: button }} label={t("main.drawingEdit.tool.views.label")} width={380} testId="drawing-views-menu" onClose={onClose}>
      <MenuHeading>{t("main.drawingEdit.views.menu.here")}</MenuHeading>
      <div className="grid grid-cols-2">
        {columns.map((kinds, i) => (
          <div key={i} data-menu-column="">
            {kinds.map((kind) => (
              <MenuItem
                key={kind}
                role="menuitemcheckbox"
                checked={sheet.views.some((v) => v.kind === kind && !v.explode && !v.off)}
                label={t(`main.drawing.sheet.views.${kind}`)}
                testId={`drawing-views-${kind}`}
                onSelect={() => {
                  onClose(true);
                  edit.toggleViewOfKind(kind);
                }}
              />
            ))}
          </div>
        ))}
      </div>
      <p className="m-0 px-3 pt-0.5 pb-1.5 text-[11.5px] leading-[1.35] text-muted">{t("main.drawingEdit.tool.views.note")}</p>
      <MenuSeparator />
      <MenuHeading>{t("main.drawingEdit.views.menu.special")}</MenuHeading>
      {SPECIAL.map((of) => {
        const off = of === "explosion" && single;
        return (
          <button
            key={of}
            type="button"
            role="menuitem"
            aria-disabled={off || undefined}
            tabIndex={-1}
            data-testid={`drawing-views-${of}`}
            onClick={() => {
              if (off) return;
              // The tool that starts takes the focus itself.
              onClose(false);
              special[of]();
            }}
            className={`flex min-h-[46px] w-full items-center gap-3 px-3 py-1 text-left text-[13px] hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ${off ? "cursor-default" : "cursor-pointer"}`}
          >
            <span className={off ? "opacity-50" : undefined}>
              <Picture of={of} />
            </span>
            <span className={off ? "text-muted" : undefined}>
              <b className="block font-semibold">{t(`main.drawingEdit.views.menu.${of}`)}</b>
              <small className="block text-[11.5px] leading-[1.3] text-muted">{t(off ? "main.drawing.refused.nothingToExplode" : `main.drawingEdit.views.menu.${of}Note`)}</small>
            </span>
          </button>
        );
      })}
    </FloatingMenu>
  );
}
