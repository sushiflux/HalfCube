// The projection method among the document settings of the tree: a field like those of the units next to it (UnitSelect.tsx, MassUnitChip.tsx), with the plain
// words "Europe" and "USA". The list behind it says for each what it means, with its symbol and its technical name; so does the tooltip. Same keys as there.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { PROJECTION_METHODS, type ProjectionMethod } from "../../../../document/drawings.ts";
import { useT } from "../../../../i18n/runtime.ts";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { useHostWindow } from "../../../../ui/host-window.tsx";
import { Tip } from "../../../../ui/Tip.tsx";
import { moveIndex, typeAhead } from "../../select-model.ts";

/** The cone and its two circles, as in the title block: first angle shows the circles behind the cone, third angle before it. */
export function ProjectionSymbol({ method }: { method: ProjectionMethod }) {
  const cone = method === "first" ? 1 : 14;
  const circles = method === "first" ? 18 : 5;
  return (
    <svg width="34" height="16" viewBox="0 0 24 11" fill="none" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round" aria-hidden="true" data-testid={`projection-symbol-${method}`} className="flex-none">
      <path d={`M${cone} 3.9l8 -2v7.2l-8 -2z`} />
      <circle cx={circles} cy="5.5" r="4" />
      <circle cx={circles} cy="5.5" r="2" />
    </svg>
  );
}

const LIST_WIDTH = 272;
const OPTION_HEIGHT = 46;

export function ProjectionSetting({ value, onChange, disabledReason }: { value: ProjectionMethod; onChange: (value: ProjectionMethod) => void; disabledReason?: string | undefined }) {
  const host = useHostWindow();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const reasonId = `${id}-reason`;
  const name = (m: ProjectionMethod) => t(`main.drawingOutput.projection.${m}`);
  const detail = (m: ProjectionMethod) => t(`main.drawingOutput.projection.${m}Detail`);

  const openList = () => {
    if (disabledReason) return;
    setActive(Math.max(0, PROJECTION_METHODS.indexOf(value)));
    setPlace(null);
    setOpen(true);
  };
  const close = (focusBack: boolean) => {
    setOpen(false);
    if (focusBack) button.current?.focus();
  };
  const choose = (index: number) => {
    const method = PROJECTION_METHODS[index];
    close(true);
    if (method && method !== value) onChange(method);
  };

  // As the lists of the units: under the field with the right edges in line, above it when there is no room below.
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const height = PROJECTION_METHODS.length * OPTION_HEIGHT + 8;
    const left = Math.max(8, Math.min(host.innerWidth - LIST_WIDTH - 8, r.right - LIST_WIDTH));
    const below = r.bottom + 2;
    const top = below + height > host.innerHeight - 8 ? Math.max(8, r.top - 2 - height) : below;
    setPlace({ left, top });
  }, [open, host]);

  useEffect(() => {
    if (open && place) list.current?.focus({ preventScroll: true });
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!list.current?.contains(target) && !button.current?.contains(target)) close(false);
    };
    const onResize = () => close(false);
    host.document.addEventListener("pointerdown", onDown, true);
    host.addEventListener("resize", onResize);
    return () => {
      host.document.removeEventListener("pointerdown", onDown, true);
      host.removeEventListener("resize", onResize);
    };
  }, [open, host]);

  const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation(); // the tree's own arrow keys do not move away from the field
      openList();
    }
  };

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const key = event.key;
    if (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End") setActive((i) => moveIndex(i, key, PROJECTION_METHODS.length));
    else if (key === "Enter" || key === " ") choose(active);
    else if (key === "Escape") close(true);
    else if (key === "Tab") return close(false);
    else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const i = typeAhead(PROJECTION_METHODS.map(name), active, key);
      if (i >= 0) setActive(i);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      <Tip label={disabledReason ?? detail(value)} align="end" className="ml-auto" fixed>
        <button
          ref={button}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? `${id}-list` : undefined}
          aria-label={t("main.drawingOutput.projection.select", { value: name(value) })}
          aria-disabled={disabledReason ? true : undefined}
          aria-describedby={disabledReason ? reasonId : undefined}
          data-testid="projection-select"
          data-projection={value}
          onClick={(e) => {
            e.stopPropagation();
            if (open) close(false);
            else openList();
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={onButtonKeyDown}
          className={cx(
            "ml-auto inline-flex h-[26px] min-w-[76px] items-center justify-between gap-0.5 rounded-ctl border bg-surface pr-1.5 pl-[9px] text-[12.5px] font-semibold text-fg",
            open ? "border-primary shadow-[inset_0_0_0_1px_var(--c-primary)]" : "border-line-strong",
            disabledReason ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-surface-2",
          )}
        >
          {/* As wide as the longer of the two words of the language (pseudo elements take the room, never page text), so neither is cut and the field keeps its width with the choice. */}
          <span
            data-first={name("first")}
            data-third={name("third")}
            className="whitespace-nowrap before:invisible before:block before:h-0 before:overflow-hidden before:content-[attr(data-first)] after:invisible after:block after:h-0 after:overflow-hidden after:content-[attr(data-third)]"
          >
            {name(value)}
          </span>
          <span className="text-[14px] text-muted">
            <Glyph name="chevronDown" />
          </span>
        </button>
      </Tip>
      {disabledReason ? (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      ) : null}
      {open
        ? createPortal(
            <div
              ref={list}
              id={`${id}-list`}
              role="listbox"
              tabIndex={-1}
              aria-label={t("main.drawingOutput.projection.list")}
              aria-activedescendant={`${id}-opt-${active}`}
              data-testid="projection-list"
              onKeyDown={onListKeyDown}
              style={{ left: place?.left ?? 0, top: place?.top ?? 0, width: LIST_WIDTH, visibility: place ? "visible" : "hidden" }}
              className="fixed z-[90] rounded-ctl border border-line-strong bg-surface py-[3px] text-fg shadow-dialog outline-none"
            >
              {PROJECTION_METHODS.map((m, index) => {
                const chosen = m === value;
                return (
                  <div
                    key={m}
                    id={`${id}-opt-${index}`}
                    role="option"
                    aria-selected={chosen}
                    data-testid={`projection-option-${m}`}
                    onClick={() => choose(index)}
                    onPointerMove={() => active !== index && setActive(index)}
                    style={{ minHeight: OPTION_HEIGHT }}
                    className={cx(
                      "relative flex w-full cursor-pointer items-center gap-2.5 py-1 pr-2.5 pl-3 text-[13px]",
                      chosen ? "bg-primary-soft font-semibold" : "font-medium",
                      active === index && !chosen && "bg-surface-2",
                      chosen && "before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']",
                      active === index && "outline-2 -outline-offset-2 outline-primary",
                    )}
                  >
                    <ProjectionSymbol method={m} />
                    <span className="min-w-0 flex-1">
                      <span className="block">{name(m)}</span>
                      <span className="block text-[11.5px] leading-[14px] font-medium text-muted">{detail(m)}</span>
                    </span>
                    <span aria-hidden="true" className={cx("flex-none text-[15px] text-primary", !chosen && "invisible")}>
                      <Glyph name="check" />
                    </span>
                  </div>
                );
              })}
            </div>,
            host.document.body,
          )
        : null}
    </>
  );
}
