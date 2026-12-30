// The sheets of the drawing as tabs under the table: a plain list. A click shows a sheet; the plus adds one; a tab is renamed, moved and deleted with the
// mouse or the keyboard. Arrows move the focus only, Enter or space shows the sheet, so walking along 200 tabs calculates nothing.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { MAX_DRAWING_NAME_LENGTH } from "../../../../document/drawings.ts";
import type { Drawing, DrawingSheet, HalfCubeDocument } from "../../../../document/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { CLICK_SLOP_PX } from "../../../../keys/mouse-input.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import type { ConfirmOptions } from "../../../../ui/Confirm.tsx";
import { cx } from "../../../../ui/cx.ts";
import { FloatingMenu, MenuHeading, MenuItem, MenuSeparator, type MenuAnchor } from "../../../../ui/FloatingMenu.tsx";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Tip } from "../../../../ui/Tip.tsx";
import type { StatusMessage } from "../../use-status-line.ts";
import type { DrawingController } from "../use-drawing-workspace.ts";
import { runDrawing } from "./run-drawing.ts";
import { bodyName, partName, sheetTitle, sizeText } from "./sheet-title.ts";
import { focusLater } from "../../../../ui/focus-later.ts";

export interface SheetTabsProps {
  t: Translate;
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  drawing: DrawingController;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  show: (message: StatusMessage) => void;
}

/** How far a drag near an edge of the strip moves it along. */
const EDGE = 40;
const EDGE_STEP = 14;

interface Drag {
  readonly pointer: number;
  readonly sheet: string;
  readonly x: number;
  moving: boolean;
  /** The place it would get, from 0, counted without itself. */
  to: number;
}

const focusTab = (strip: HTMLElement | null, sheet: string): void => {
  focusLater(() => strip?.querySelector<HTMLElement>(`[data-sheet="${CSS.escape(sheet)}"]`));
};

export function SheetTabs({ t, model, doc, drawing: controller, confirm, show }: SheetTabsProps) {
  const { drawing, sheet: shown } = controller;
  const strip = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ sheet: string; anchor: MenuAnchor } | null>(null);
  /** The plus while its menu is open. */
  const [adding, setAdding] = useState<HTMLElement | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const drag = useRef<Drag | null>(null);
  /** Where the dragged tab would go: the line between two tabs, in pixels of the strip. */
  const [drop, setDrop] = useState<{ sheet: string; x: number } | null>(null);
  const sheets = useMemo(() => drawing?.sheets ?? [], [drawing]);
  const shownId = shown?.id;

  const measure = useCallback(() => {
    const element = strip.current;
    if (!element) return;
    const left = element.scrollLeft > 1;
    const right = element.scrollLeft < element.scrollWidth - element.clientWidth - 1;
    setEdges((now) => (now.left === left && now.right === right ? now : { left, right }));
  }, []);
  useLayoutEffect(() => {
    const element = strip.current;
    if (!element) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure, sheets]);
  // The sheet that is shown is in sight, also the two hundredth.
  useLayoutEffect(() => {
    const element = strip.current;
    const tab = shownId === undefined ? null : element?.querySelector<HTMLElement>(`[data-sheet="${CSS.escape(shownId)}"]`);
    if (!element || !tab) return;
    const left = tab.offsetLeft, right = left + tab.offsetWidth;
    if (left < element.scrollLeft) element.scrollLeft = left;
    else if (right > element.scrollLeft + element.clientWidth) element.scrollLeft = right - element.clientWidth;
    measure();
  }, [shownId, sheets, measure]);
  // The wheel moves along the strip; the page itself has nothing to scroll here.
  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    const onWheel = (e: WheelEvent) => {
      if (element.scrollWidth <= element.clientWidth) return;
      e.preventDefault();
      element.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  const move = (id: string, to: number) => {
    if (!drawing) return;
    const from = drawing.sheets.findIndex((s) => s.id === id);
    if (from < 0 || to < 0 || to >= drawing.sheets.length || to === from) return;
    void runDrawing({ t, model, show }, "drawing.sheet.move", { id: drawing.id, sheet: id, to }).then((result) => {
      if (result) focusTab(strip.current, id);
    });
  };

  const rename = (sheet: DrawingSheet, value: string | null, focus: boolean) => {
    setRenaming(null);
    if (focus) focusTab(strip.current, sheet.id);
    if (!drawing || value === null) return;
    const typed = value.trim();
    // Cleared: the program names it again by what it shows.
    const name = typed === "" ? null : typed;
    if (name === (sheet.name ?? null) || (sheet.name === undefined && typed === sheetTitle(t, doc, drawing, sheet))) return;
    void runDrawing({ t, model, show }, "drawing.sheet.rename", { id: drawing.id, sheet: sheet.id, name });
  };

  const remove = async (sheet: DrawingSheet) => {
    if (!drawing) return;
    if (drawing.sheets.length === 1) return show({ text: t("main.drawingWorkspace.sheets.lastSheet"), tone: "warning" });
    const name = sheetTitle(t, doc, drawing, sheet);
    const yes = await confirm({
      title: t("main.drawingWorkspace.sheets.deleteTitle", { name }),
      message: t("main.drawingWorkspace.sheets.deleteText"),
      confirmLabel: t("main.drawingWorkspace.sheets.delete"),
      tone: "destructive",
    });
    if (!yes) return focusTab(strip.current, sheet.id);
    const at = drawing.sheets.findIndex((s) => s.id === sheet.id);
    const next = drawing.sheets[at + 1] ?? drawing.sheets[at - 1]!;
    const result = await runDrawing({ t, model, show }, "drawing.sheet.remove", { id: drawing.id, sheet: sheet.id });
    if (!result) return;
    if (sheet.id === shownId) controller.showSheet(next.id);
    focusTab(strip.current, sheet.id === shownId ? next.id : (shownId ?? next.id));
    show({ text: t("main.drawingWorkspace.sheets.deleted", { name }), tone: "info" });
  };

  const add = async (params: Record<string, unknown>) => {
    setAdding(null);
    if (!drawing) return;
    const result = await runDrawing({ t, model, show }, "drawing.sheet.add", { id: drawing.id, ...params });
    const made = result?.["sheet"];
    if (typeof made !== "string") return;
    controller.showSheet(made);
    focusTab(strip.current, made);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, sheet: DrawingSheet, index: number) => {
    if (event.key === "F2") {
      event.preventDefault();
      setRenaming(sheet.id);
      return;
    }
    if (event.key === "Delete") {
      event.preventDefault();
      void remove(sheet);
      return;
    }
    const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (step !== 0 && event.ctrlKey && event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      move(sheet.id, index + step);
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const to = step !== 0 ? (index + step + sheets.length) % sheets.length : event.key === "Home" ? 0 : event.key === "End" ? sheets.length - 1 : -1;
    if (to < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const next = sheets[to]!.id;
    setFocused(next);
    strip.current?.querySelector<HTMLElement>(`[data-sheet="${CSS.escape(next)}"]`)?.focus();
  };

  const openMenu = (event: MouseEvent<HTMLButtonElement>, sheet: DrawingSheet) => {
    event.preventDefault();
    // From the keyboard there is no pointer to open it at.
    const anchor: MenuAnchor = event.clientX === 0 && event.clientY === 0 ? { el: event.currentTarget } : { x: event.clientX, y: event.clientY };
    setMenu({ sheet: sheet.id, anchor });
  };

  // ---------------------------------------------------------------------------------------------- dragging a tab to another place
  const onPointerDown = (event: PointerEvent<HTMLButtonElement>, sheet: DrawingSheet) => {
    if (event.button !== 0) return;
    drag.current = { pointer: event.pointerId, sheet: sheet.id, x: event.clientX, moving: false, to: -1 };
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    const element = strip.current;
    if (!d || !element || d.pointer !== event.pointerId) return;
    if (!d.moving) {
      if (Math.abs(event.clientX - d.x) <= CLICK_SLOP_PX) return;
      d.moving = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const bounds = element.getBoundingClientRect();
    if (event.clientX < bounds.left + EDGE) element.scrollLeft -= EDGE_STEP;
    else if (event.clientX > bounds.right - EDGE) element.scrollLeft += EDGE_STEP;
    const others = [...element.querySelectorAll<HTMLElement>("[data-sheet]")].filter((tab) => tab.dataset["sheet"] !== d.sheet);
    const found = others.findIndex((tab) => {
      const r = tab.getBoundingClientRect();
      return event.clientX < r.left + r.width / 2;
    });
    d.to = found < 0 ? others.length : found;
    const before = others[d.to];
    const last = others[others.length - 1];
    setDrop({ sheet: d.sheet, x: before ? before.offsetLeft : last ? last.offsetLeft + last.offsetWidth : 0 });
  };
  const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    if (!d.moving) {
      drag.current = null;
      return;
    }
    // The click that follows the release must not show the sheet.
    setTimeout(() => (drag.current = null));
    setDrop(null);
    move(d.sheet, d.to);
  };
  const stopDrag = () => {
    drag.current = null;
    setDrop(null);
  };
  useEffect(() => {
    if (!drop) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      stopDrag();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [drop]);

  const roving = sheets.some((s) => s.id === focused) ? focused : shownId;
  const menuSheet = menu ? sheets.find((s) => s.id === menu.sheet) : undefined;
  const menuIndex = menuSheet ? sheets.indexOf(menuSheet) : -1;

  const cue = (side: "left" | "right") => (
    <Tip label={t(side === "left" ? "main.drawingWorkspace.sheets.earlier" : "main.drawingWorkspace.sheets.later")} side="top" fixed className="h-full">
      <button
        type="button"
        tabIndex={-1}
        aria-label={t(side === "left" ? "main.drawingWorkspace.sheets.earlier" : "main.drawingWorkspace.sheets.later")}
        data-testid={`sheet-tabs-${side}`}
        onClick={() => {
          const element = strip.current;
          if (element) element.scrollLeft += (side === "left" ? -0.8 : 0.8) * element.clientWidth;
        }}
        className="flex h-full w-7 cursor-pointer items-center justify-center bg-surface text-[16px] text-muted hover:bg-surface-2 hover:text-fg"
      >
        <Glyph name="chevronRight" className={side === "left" ? "rotate-180" : undefined} />
      </button>
    </Tip>
  );

  return (
    // The many tabs scroll inside the bar; they never make the window wider.
    <div data-testid="sheet-tabs" className="flex h-10 flex-none items-stretch border-t border-line bg-surface px-2.5 select-none [contain:inline-size]">
      <div className="relative flex min-w-0">
        <div
          ref={strip}
          role="tablist"
          aria-label={t("main.drawingWorkspace.sheets.label")}
          onScroll={measure}
          className="relative flex min-w-0 items-stretch overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
        >
          {sheets.map((sheet, index) => {
            const name = sheetTitle(t, doc, drawing!, sheet);
            const selected = sheet.id === shownId;
            const border = cx("flex-none border-r border-line", index === 0 && "border-l");
            if (renaming === sheet.id) {
              return (
                <span key={sheet.id} data-sheet={sheet.id} className={cx(border, "flex items-center gap-1.5 px-2")}>
                  <span className="text-[13px] text-muted tabular-nums">{index + 1}</span>
                  <RenameField label={t("main.drawingWorkspace.sheets.renameLabel", { number: index + 1 })} value={name} onDone={(value, focus) => rename(sheet, value, focus)} />
                </span>
              );
            }
            return (
              <button
                key={sheet.id}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={sheet.id === roving ? 0 : -1}
                data-sheet={sheet.id}
                data-testid="sheet-tab"
                onClick={() => {
                  if (!drag.current?.moving) controller.showSheet(sheet.id);
                }}
                onDoubleClick={() => setRenaming(sheet.id)}
                onFocus={() => setFocused(sheet.id)}
                onContextMenu={(event) => openMenu(event, sheet)}
                onKeyDown={(event) => onKeyDown(event, sheet, index)}
                onPointerDown={(event) => onPointerDown(event, sheet)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={stopDrag}
                className={cx(
                  border,
                  "relative flex min-w-10 cursor-pointer items-center gap-[7px] px-3.5 text-[13px] leading-none whitespace-nowrap hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                  selected ? "font-semibold text-fg" : "font-medium text-muted",
                  drop?.sheet === sheet.id && "opacity-60",
                )}
              >
                <span className="font-medium text-muted tabular-nums">{index + 1}</span>
                <span className="max-w-[240px] overflow-hidden text-ellipsis">{name}</span>
                {selected ? <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-primary" /> : null}
              </button>
            );
          })}
          {drop ? <span aria-hidden="true" data-testid="sheet-tabs-drop" className="pointer-events-none absolute top-0 bottom-0 w-0.5 -translate-x-px bg-primary" style={{ left: drop.x }} /> : null}
        </div>
        {edges.left ? <span className="absolute inset-y-0 left-0 border-r border-line">{cue("left")}</span> : null}
        {edges.right ? <span className="absolute inset-y-0 right-0 border-l border-line">{cue("right")}</span> : null}
      </div>
      {drawing ? (
        <Tip label={t("main.drawingWorkspace.sheets.add")} side="top" fixed className="h-full">
          <button
            type="button"
            aria-label={t("main.drawingWorkspace.sheets.add")}
            aria-haspopup="menu"
            aria-expanded={adding !== null}
            data-testid="sheet-add"
            onClick={(event) => setAdding(adding ? null : event.currentTarget)}
            className={cx("flex h-full w-10 flex-none cursor-pointer items-center justify-center border-r border-line text-[17px] hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary", adding ? "bg-surface-2 text-primary" : "text-fg")}
          >
            <Glyph name="plus" />
          </button>
        </Tip>
      ) : null}

      {adding && drawing ? (
        <FloatingMenu
          anchor={{ el: adding }}
          label={t("main.drawingWorkspace.sheets.add")}
          width={320}
          testId="sheet-add-menu"
          onClose={(focusBack) => {
            setAdding(null);
            if (focusBack) adding.focus();
          }}
        >
          <AddEntries t={t} model={model} doc={doc} drawing={drawing} onAdd={(params) => void add(params)} />
        </FloatingMenu>
      ) : null}

      {menu && menuSheet && drawing ? (
        <FloatingMenu
          anchor={menu.anchor}
          label={t("main.drawingWorkspace.sheets.menu", { name: sheetTitle(t, doc, drawing, menuSheet) })}
          width={220}
          testId="sheet-menu"
          onClose={(focusBack) => {
            setMenu(null);
            if (focusBack) focusTab(strip.current, menuSheet.id);
          }}
        >
          <MenuItem
            label={t("main.drawingWorkspace.sheets.rename")}
            keyLabel="F2"
            testId="sheet-menu-rename"
            icon={<Glyph name="pencil" />}
            onSelect={() => {
              setMenu(null);
              setRenaming(menuSheet.id);
            }}
          />
          <MenuItem
            label={t("main.drawingWorkspace.sheets.left")}
            testId="sheet-menu-left"
            disabled={menuIndex === 0}
            icon={<Glyph name="chevronRight" className="rotate-180" />}
            onSelect={() => {
              setMenu(null);
              move(menuSheet.id, menuIndex - 1);
            }}
          />
          <MenuItem
            label={t("main.drawingWorkspace.sheets.right")}
            testId="sheet-menu-right"
            disabled={menuIndex === sheets.length - 1}
            icon={<Glyph name="chevronRight" />}
            onSelect={() => {
              setMenu(null);
              move(menuSheet.id, menuIndex + 1);
            }}
          />
          <MenuSeparator />
          <MenuItem
            label={t("main.drawingWorkspace.sheets.delete")}
            testId="sheet-menu-delete"
            disabled={sheets.length === 1}
            hint={sheets.length === 1 ? t("main.drawingWorkspace.sheets.lastSheet") : undefined}
            icon={<Glyph name="trash" />}
            onSelect={() => {
              setMenu(null);
              void remove(menuSheet);
            }}
          />
        </FloatingMenu>
      ) : null}
    </div>
  );
}

/** What the plus offers: an empty sheet, or a sheet for one of the parts. */
function AddEntries({ t, model, doc, drawing, onAdd }: { t: Translate; model: HalfCubeModelImpl; doc: HalfCubeDocument; drawing: Drawing; onAdd: (params: Record<string, unknown>) => void }) {
  const format = model.drawings?.format(doc) ?? { settings: doc.settings, decimalComma: false };
  // The rows of the parts list when there is one, else every body of the model.
  const parts = drawing.parts
    ? drawing.parts.flatMap((part) => {
        const body = part.bodies.find((id) => bodyName(doc, id) !== undefined);
        if (part.off || body === undefined) return [];
        const count = t("main.drawingWorkspace.sheets.pieces", { count: part.count });
        return [{ body, name: partName(t, doc, part), aside: part.size ? `${part.count} × ${sizeText(part.size, format)}` : count }];
      })
    : doc.components.flatMap((c) => c.bodies).map((b) => ({ body: b.id, name: b.name, aside: undefined }));
  return (
    <>
      <MenuItem label={t("main.drawingWorkspace.sheets.blank")} hint={t("main.drawingWorkspace.sheets.blankNote")} testId="sheet-add-blank" icon={<Glyph name="sheetPaper" />} initial onSelect={() => onAdd({})} />
      {parts.length > 0 ? (
        <>
          <MenuSeparator />
          <MenuHeading>{t("main.drawingWorkspace.sheets.forPart")}</MenuHeading>
          {parts.map((part) => (
            <MenuItem key={part.body} label={part.name} hint={part.aside} testId="sheet-add-part" onSelect={() => onAdd({ body: part.body })} />
          ))}
        </>
      ) : null}
    </>
  );
}

/** The name typed into the tab: Enter or leaving keeps it, Esc leaves it as it was. */
function RenameField({ label, value, onDone }: { label: string; value: string; onDone: (value: string | null, focus: boolean) => void }) {
  const [draft, setDraft] = useState(value);
  const field = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);
  const finish = (next: string | null, focus: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(next, focus);
  };
  return (
    <input
      ref={field}
      type="text"
      value={draft}
      maxLength={MAX_DRAWING_NAME_LENGTH}
      aria-label={label}
      data-testid="sheet-rename"
      spellCheck={false}
      autoComplete="off"
      size={Math.min(30, Math.max(10, draft.length + 1))}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => finish(draft, false)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          finish(draft, true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(null, true);
        }
      }}
      className="h-7 rounded-ctl border border-primary bg-surface px-1.5 text-[13px] font-semibold text-fg outline-none"
    />
  );
}
