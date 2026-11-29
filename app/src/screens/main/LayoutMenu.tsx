// The list "Aufteilung" of the navigation bar's layout button: the five layouts as radio entries with their icon and a check mark, then
// the check box that couples top, front and right (they hold their direction and pan and zoom together), and a line that says how to show
// one view alone. Work switches of the open window, no settings; the layout is remembered in the address bar, not in the document.
// While one view is shown alone no layout is marked (none of them is shown); choosing one brings the views back in that layout. What each
// view shows is chosen in the header of the view (PaneHeader.tsx).
import { useT } from "../../i18n/runtime.ts";
import { MenuHeading, MenuItem, MenuNote, MenuSeparator } from "../../ui/FloatingMenu.tsx";
import type { SoloInfo } from "../../viewport/view-group.ts";
import { layoutKinds, type LayoutKind, type ViewLayout } from "../../viewport/view-layout.ts";
import { LayoutIcon } from "./LayoutIcon.tsx";

/** The state and actions of the layout button and its list (the ViewGroup of the 3D view). */
export interface ViewsBarProps {
  /** The layout of the views that are shown now (one view while one is shown alone). */
  layout: ViewLayout;
  /** Set while one view of a larger layout is shown alone: the full layout behind it and the cell the view came from. */
  solo: SoloInfo | null;
  active: number;
  onKind: (kind: LayoutKind) => void;
  onCoupled: (coupled: boolean) => void;
  /** Why the layout cannot change now (an open sketch); undefined = it can. */
  disabledReason?: string | undefined;
  /** The active view holds its direction (a coupled standard view): orbiting is off there. */
  activeLocked: boolean;
}

/** The entries of the list; the caller draws the frame (role "menu"), places it and handles Esc and the arrow keys. */
export function LayoutMenu({ views, onPicked }: { views: ViewsBarProps; onPicked: () => void }) {
  const t = useT();
  const coupled = (views.solo?.layout ?? views.layout).coupled;
  return (
    <>
      <MenuHeading>{t("viewport.multi.layoutHeading")}</MenuHeading>
      {layoutKinds.map((kind) => {
        const on = views.solo === null && kind === views.layout.kind;
        return (
          <MenuItem
            key={kind}
            role="menuitemradio"
            label={t(`viewport.multi.layouts.${kind}`)}
            icon={
              <span className="text-[16px]">
                <LayoutIcon kind={kind} />
              </span>
            }
            checked={on}
            autoFocus={on}
            testId={`nav-layout-${kind}`}
            onSelect={() => {
              views.onKind(kind);
              onPicked();
            }}
          />
        );
      })}
      <MenuSeparator />
      <MenuItem
        role="menuitemcheckbox"
        label={t("viewport.multi.couple")}
        hint={t("viewport.multi.coupleHint")}
        checked={coupled}
        testId="nav-views-couple"
        onSelect={() => views.onCoupled(!coupled)}
      />
      <MenuNote testId="nav-views-hint">{t("viewport.multi.listHint")}</MenuNote>
    </>
  );
}
