// The Home button beside the axis navigator of a view: a click turns that view to the start view of the document (the standard
// isometric direction unless the document has one of its own) and fits everything, animated. A small arrow beside it, or a right-click
// on the button, opens the choices: "Isometrisch" (always the standard direction, fitted), "Aktuelle Ansicht als Startansicht
// festlegen" and "Startansicht zurücksetzen". Setting and resetting change the document (one undo step); the window does that, this
// file only draws the button and its menu. A view whose direction is held (a coupled standard view) has no Home button.
import { useRef, useState } from "react";
import { useT } from "../i18n/runtime.ts";
import { cx } from "../ui/cx.ts";
import { FloatingMenu, MenuHeading, MenuItem, MenuNote, type MenuAnchor } from "../ui/FloatingMenu.tsx";
import { Glyph } from "../ui/Glyph.tsx";
import { Tip } from "../ui/Tip.tsx";
import type { SceneId } from "./scene-id.ts";
import type { PaneViewport } from "./types.ts";

/** What the window gives the Home button of a view: the state of the document's start view and what to do with it. */
export interface HomeMenuProps {
  /** The document has a start view of its own. */
  own: boolean;
  /** True when this view looks along the start view of the document already (setting it again would change nothing). */
  isStart: (pane: PaneViewport<SceneId>) => boolean;
  /** Makes the direction this view looks along the start view of the document. */
  onSet: (pane: PaneViewport<SceneId>) => void;
  /** Takes the document's own start view away: Home goes back to the isometric direction. */
  onReset: () => void;
}

const buttonClass = "grid h-7 cursor-pointer place-items-center rounded-ctl text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-primary";

export function HomeButton({ pane, menu }: { pane: PaneViewport<SceneId>; menu: HomeMenuProps | undefined }) {
  const t = useT();
  const [at, setAt] = useState<MenuAnchor | null>(null);
  const home = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  // Whether "festlegen" has anything to do is read once, when the menu opens (the view does not move while the menu is open).
  const [same, setSame] = useState(false);

  const open = (anchor: MenuAnchor) => {
    if (!menu) return;
    setSame(menu.own && menu.isStart(pane));
    setAt(anchor);
  };
  const close = (focusBack: boolean) => {
    const wasPoint = at !== null && "x" in at;
    setAt(null);
    if (focusBack) (wasPoint ? home : more).current?.focus();
  };

  return (
    <div data-overlay="" data-testid="nav-home-group" className="pointer-events-auto flex items-start">
      <Tip label={t("viewport.multi.homeTip")} side="bottom" align="end">
        <button
          ref={home}
          type="button"
          aria-label={t("viewport.home")}
          data-testid="nav-home"
          onClick={() => pane.goHome()}
          onContextMenu={(event) => {
            if (!menu) return;
            event.preventDefault();
            open({ x: event.clientX, y: event.clientY });
          }}
          className={cx(buttonClass, "w-7 text-[18px]")}
        >
          <Glyph name="home" />
        </button>
      </Tip>
      {menu ? (
        <Tip label={t("viewport.multi.homeMore")} side="bottom" align="end">
          <button
            ref={more}
            type="button"
            aria-label={t("viewport.multi.homeMore")}
            aria-haspopup="menu"
            aria-expanded={at !== null}
            data-testid="nav-home-more"
            onClick={() => (at ? close(false) : more.current && open({ el: more.current }))}
            onKeyDown={(event) => {
              if ((event.key !== "ArrowDown" && event.key !== "ArrowUp") || !more.current) return;
              event.preventDefault();
              open({ el: more.current });
            }}
            className={cx(buttonClass, "w-4 text-[11px]", at && "bg-surface-2 text-fg")}
          >
            <Glyph name="chevronDown" />
          </button>
        </Tip>
      ) : null}
      {menu && at ? (
        <FloatingMenu anchor={at} label={t("viewport.multi.homeMenu")} width={320} testId="home-menu" onClose={close}>
          <MenuHeading>{t("viewport.multi.homeMenu")}</MenuHeading>
          <MenuItem
            label={t("viewport.multi.homeIso")}
            hint={t("viewport.multi.homeIsoHint")}
            icon={<Glyph name="body" />}
            testId="home-iso"
            onSelect={() => {
              close(true);
              pane.goIsometric();
            }}
          />
          <MenuItem
            label={t("viewport.multi.homeSet")}
            hint={same ? t("viewport.multi.homeSetSame") : t("viewport.multi.homeSetHint")}
            icon={<Glyph name="camera" />}
            disabled={same}
            testId="home-set"
            onSelect={() => {
              close(true);
              menu.onSet(pane);
            }}
          />
          <MenuItem
            label={t("viewport.multi.homeReset")}
            hint={menu.own ? t("viewport.multi.homeResetHint") : t("viewport.multi.homeResetNone")}
            icon={<Glyph name="refresh" />}
            disabled={!menu.own}
            testId="home-reset"
            onSelect={() => {
              close(true);
              menu.onReset();
            }}
          />
          <MenuNote testId="home-note">{t("viewport.multi.homeNow", { which: menu.own ? t("viewport.multi.homeNowOwn") : t("viewport.multi.homeNowIso") })}</MenuNote>
        </FloatingMenu>
      ) : null}
    </div>
  );
}
