// The first place of the tool row: which workspace the window is in (design, animation, render or drawing) and the menu that changes it, one line about
// each. Its width never depends on the chosen workspace (all names lie on top of each other and the widest holds the room), so
// switching moves nothing. In a narrow window it is the symbol and the arrow only, and the name is in the help card or the tooltip.
import { useState } from "react";
import { useToolHelp } from "../../help/ToolHelp.tsx";
import { useT } from "../../i18n/runtime.ts";
import { lockedReason } from "../../platform-limits.ts";
import { cx } from "../../ui/cx.ts";
import { FloatingMenu, MenuItem } from "../../ui/FloatingMenu.tsx";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { Workspace } from "./workspace-lock.ts";

const WORKSPACES = [
  { id: "design", glyph: "body", name: "main.workspace.design", hint: "main.workspace.designHint" },
  { id: "animation", glyph: "workspaceAnimation", name: "main.workspace.animation", hint: "main.workspace.animationHint" },
  { id: "render", glyph: "workspaceRender", name: "main.workspace.render", hint: "main.workspace.renderHint" },
  { id: "drawing", glyph: "workspaceDrawing", name: "main.workspace.drawing", hint: "main.workspace.drawingHint" },
] as const satisfies readonly { id: Workspace; glyph: GlyphName; name: string; hint: string }[];

const MENU_WIDTH_PX = 272;

export interface WorkspaceButtonProps {
  mode: Workspace;
  /** Why the workspace cannot be changed now (an open sketch, a running command), or null. */
  blocked: string | null;
  onSelect: (mode: Workspace) => void;
}

export function WorkspaceButton({ mode, blocked, onSelect }: WorkspaceButtonProps) {
  const t = useT();
  // The button the menu hangs under while it is open; null while it is closed.
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const current = WORKSPACES.find((w) => w.id === mode)!;
  const label = t("main.workspace.buttonTip", { name: t(current.name) });
  // The help card replaces the tooltip while the button can be used (a blocked one keeps the tooltip that says why). Its title is
  // the tooltip's text, so the narrow window, where the button is a symbol only, still names the workspace on hover and focus.
  const card = useToolHelp("body", "workspace", label, undefined, true);
  const cardOn = card !== null && blocked === null && card.replacesTip;
  // Something that started while the menu was open takes the menu away.
  if (blocked !== null && anchor !== null) setAnchor(null);
  return (
    // Its width is taken off the room of the row before the groups are fitted into it (use-toolbar-fit.ts).
    <div data-row-fixed="" className="mr-2 flex flex-none items-center border-r border-line pr-2">
      <Tip label={anchor || cardOn ? "" : (blocked ?? label)} align="start" fixed>
        <button
          type="button"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={anchor !== null}
          aria-disabled={blocked !== null || undefined}
          aria-describedby={cardOn ? card.describedBy : undefined}
          {...(cardOn ? { onPointerEnter: card.handlers.onPointerEnter, onPointerLeave: card.handlers.onPointerLeave, onPointerDown: card.handlers.onPointerDown, onFocus: card.handlers.onFocus, onBlur: card.handlers.onBlur } : {})}
          data-testid="workspace-button"
          data-workspace={mode}
          onClick={(event) => {
            if (cardOn) card.handlers.onClick();
            const el = event.currentTarget;
            if (blocked === null) setAnchor((on) => (on ? null : el));
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" || blocked !== null) return;
            event.preventDefault();
            setAnchor(event.currentTarget);
          }}
          className={cx(
            "flex h-10 items-center gap-1.5 rounded-ctl px-2 text-[13.5px] font-semibold text-fg min-[1100px]:gap-2 min-[1100px]:px-2.5",
            "focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-primary",
            blocked !== null ? "cursor-not-allowed opacity-45" : "cursor-pointer hover:bg-surface-2",
            anchor !== null && "bg-surface-2",
          )}
        >
          <span aria-hidden="true" className="flex text-[22px]">
            <Glyph name={current.glyph} />
          </span>
          <span aria-hidden="true" className="hidden text-left min-[1100px]:grid">
            {WORKSPACES.map((w) => (
              <span key={w.id} className={cx("col-start-1 row-start-1 whitespace-nowrap", w.id !== mode && "invisible")}>
                {t(w.name)}
              </span>
            ))}
          </span>
          <span aria-hidden="true" className="flex text-[14px] text-muted">
            <Glyph name="chevronDown" />
          </span>
        </button>
      </Tip>
      {anchor ? (
        <FloatingMenu
          anchor={{ el: anchor }}
          label={t("main.workspace.label")}
          width={MENU_WIDTH_PX}
          testId="workspace-menu"
          onClose={(focusBack) => {
            setAnchor(null);
            if (focusBack) anchor.focus();
          }}
        >
          {WORKSPACES.map((w) => {
            // What this build does not have stays in the menu, greyed, with the reason in the place of its sentence.
            const missing = lockedReason("workspace", w.id);
            return (
              <MenuItem
                key={w.id}
                role="menuitemradio"
                checked={w.id === mode}
                initial={w.id === mode}
                label={t(w.name)}
                hint={missing ?? t(w.hint)}
                icon={<Glyph name={w.glyph} />}
                disabled={missing !== undefined}
                testId={`workspace-${w.id}`}
                onSelect={() => {
                  setAnchor(null);
                  anchor.focus();
                  onSelect(w.id);
                }}
              />
            );
          })}
        </FloatingMenu>
      ) : null}
    </div>
  );
}
