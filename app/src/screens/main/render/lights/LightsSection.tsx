// "Leuchten": everything in the project that shines, in the tab of the light. A box switches a light, a click on its row chooses it and unfolds what can be set of it.
// Ctrl adds a row, Shift takes everything in between; with several rows chosen the head offers to make a group of them. The groups stand first and are folded, and a
// long list is drawn in portions, so a model with hundreds of diodes stays easy to handle.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useI18n } from "../../../../i18n/runtime.ts";
import type { LightEntry } from "../../../../lights/index.ts";
import { placeOfLamp, lampById } from "../../../../document/lights.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { cx } from "../../../../ui/cx.ts";
import { FloatingMenu, MenuItem, type MenuAnchor } from "../../../../ui/FloatingMenu.tsx";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Tip } from "../../../../ui/Tip.tsx";
import type { RenderDesk } from "../render-desk.ts";
import { GroupDetails, LightDetails } from "./LightDetails.tsx";
import { LightMenu } from "./LightMenu.tsx";
import { LightName } from "./LightName.tsx";
import { chosenLights, groupKey, KIND_GLYPH, LAMP_KINDS, lightRows, removedByKey, type LightRow } from "./light-model.ts";
import { useLights, type Lights } from "./use-lights.ts";

export interface LightsSectionProps {
  model: HalfCubeModelImpl;
  desk: RenderDesk;
  /** Lamps the 3D view leaves out because it draws only the brightest. */
  lampsLeft: readonly string[];
}

const QUIET = "flex h-7 flex-none cursor-pointer items-center gap-1 rounded-ctl px-2 text-[12.5px] font-medium text-primary hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary";
const ROW = "group relative flex h-10 items-center gap-1.5 pr-1 pl-2";

export function LightsSection({ model, desk, lampsLeft }: LightsSectionProps) {
  const { t } = useI18n();
  const lights = useLights(model, desk);
  const { list, state, chosen, actions, bodies } = lights;
  const [adding, setAdding] = useState<HTMLElement | null>(null);
  /** `key`: the menu is about this one row, which is not among the chosen ones; choosing it would unfold it and move the list under the menu. */
  const [menu, setMenu] = useState<{ at: MenuAnchor; key: string | null } | null>(null);
  /** The lists that show all of their lights. */
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
  const rows = useMemo(() => lightRows(list, state.open, whole), [list, state.open, whole]);
  const keys = useMemo(() => rows.flatMap((r) => (r.kind === "more" ? [] : [r.key])), [rows]);
  const box = useRef<HTMLDivElement>(null);
  const several = state.chosen.size > 1, alone = state.chosen.size === 1 ? [...state.chosen][0]! : null;

  // The light that was chosen on the model or in the browser tree is unfolded and comes into sight.
  const [seen, setSeen] = useState<string | null>(null);
  if (alone !== seen) {
    setSeen(alone);
    const light = list.lights.find((l) => l.key === alone);
    if (light) {
      const of = light.group ?? "";
      if (!keys.includes(light.key) && (light.group === null || state.open.has(light.group))) setWhole(new Set([...whole, of]));
    }
  }
  const group = alone === null ? null : (list.lights.find((l) => l.key === alone)?.group ?? null);
  useEffect(() => {
    if (group !== null && !desk.lights.getState().open.has(group)) desk.lights.toggleOpen(group, true);
  }, [desk, alone, group]);
  const listed = alone !== null && keys.includes(alone);
  useEffect(() => {
    if (alone !== null && listed) box.current?.querySelector(`[data-light="${CSS.escape(alone)}"]`)?.parentElement?.scrollIntoView({ block: "nearest" });
  }, [alone, listed]);
  useEffect(() => () => desk.lights.point(null), [desk]);

  const focus = (key: string | undefined): void => {
    if (key !== undefined) box.current?.querySelector<HTMLElement>(`[data-light="${CSS.escape(key)}"] [data-light-name]`)?.focus();
  };
  const choose = (key: string, event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): void => {
    const add = event.ctrlKey || event.metaKey;
    // A second click on the one chosen row folds it again.
    if (!add && !event.shiftKey && alone === key) desk.lights.clear();
    else desk.lights.choose(key, { add, range: event.shiftKey, rows: keys });
  };
  const openMenu = (key: string, at: MenuAnchor): void => {
    setMenu({ at, key: state.chosen.has(key) ? null : key });
  };
  const canRename = (key: string): boolean => {
    const light = list.lights.find((l) => l.key === key);
    return light ? light.member.kind === "lamp" && !light.linked : list.groups.some((g) => groupKey(g.id) === key && !g.linked);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const own = (event.target as HTMLElement).closest<HTMLElement>("[data-light-name]"), key = own?.closest<HTMLElement>("[data-light]")?.dataset.light;
    if (key === undefined) return;
    const at = keys.indexOf(key), row = rows.find((r) => r.key === key);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: keys.length - 1 }[event.key];
    if (to !== undefined) focus(keys[Math.min(keys.length - 1, Math.max(0, to))]);
    else if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && row?.kind === "group") desk.lights.toggleOpen(row.group.id, event.key === "ArrowRight");
    else if (event.key.toLowerCase() === "a" && (event.ctrlKey || event.metaKey)) desk.lights.chooseAll(list.lights.filter((l) => row?.kind !== "light" || l.group === row.light.group).map((l) => l.key));
    else if (event.key === "Escape" && state.chosen.size > 0) desk.lights.clear();
    else if (event.key === "F2" && canRename(key)) {
      if (alone !== key) desk.lights.choose(key);
      desk.lights.rename(key);
    } else if (event.key === "Delete") {
      const removed = removedByKey(list, state.chosen, key);
      if (removed && "group" in removed) actions.dissolve(removed.group);
      else if (removed) actions.remove(removed.lamps, removed.name);
    } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      const rect = own!.getBoundingClientRect();
      openMenu(key, { x: rect.left + 40, y: rect.bottom });
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const tabStop = alone ?? keys[0];
  const shared = { lights, desk, tabStop, menuOf: menu?.key ?? null, choose, openMenu };
  return (
    <section aria-label={t("main.lights.title")} data-testid="lights" className="mt-2 border-t border-line">
      {/* It stays at the top while a long list goes by, so a group can be made from anywhere in it, and leaves with the last row (the margin, see LightPanel). */}
      <div className="sticky top-0 z-[5] -mx-3 mb-10 flex min-h-[38px] items-center justify-between gap-1 bg-surface pr-2 pl-3">
        <h3 className="min-w-0 truncate text-[12.5px] font-semibold" data-testid="lights-title">
          {several ? t("main.lights.chosen", { count: state.chosen.size }) : t("main.lights.title")}
        </h3>
        {several ? (
          <span className="flex flex-none items-center">
            <button type="button" disabled={chosen.members.length === 0} onClick={() => actions.makeGroup(chosen.members)} data-testid="lights-group" className={cx(QUIET, chosen.members.length === 0 && "invisible")}>
              {t("main.lights.makeGroup")}
            </button>
            <MoreButton label={t("main.lights.more", { name: t("main.lights.chosen", { count: state.chosen.size }) })} testId="lights-more" reached shown onOpen={(el) => setMenu({ at: { el }, key: null })} />
          </span>
        ) : (
          <Tip label={adding ? "" : bodies.size === 0 ? t("main.render.noBodies") : t("main.lights.addTip")} align="end" fixed>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={adding !== null}
              aria-disabled={bodies.size === 0 || undefined}
              data-hint="renderLamps"
              data-testid="lights-add"
              onClick={(event) => {
                const el = event.currentTarget;
                if (bodies.size > 0) setAdding((open) => (open ? null : el));
              }}
              className={cx(QUIET, bodies.size === 0 && "cursor-default opacity-45")}
            >
              <span aria-hidden="true" className="flex text-[15px]">
                <Glyph name="plus" />
              </span>
              {t("main.lights.add")}
            </button>
          </Tip>
        )}
      </div>
      {adding ? (
        <FloatingMenu anchor={{ el: adding }} label={t("main.lights.add")} width={264} testId="lights-add-menu" onClose={() => setAdding(null)}>
          {LAMP_KINDS.map((kind) => (
            <MenuItem
              key={kind}
              label={t(`main.lights.kind.${kind}`)}
              hint={t(`main.lights.kindHint.${kind}`)}
              icon={<Glyph name={KIND_GLYPH[kind]} />}
              testId={`lights-add-${kind}`}
              onSelect={() => {
                setAdding(null);
                desk.show(null);
                desk.setPreview(false);
                desk.lights.startPlacing(kind);
              }}
            />
          ))}
        </FloatingMenu>
      ) : null}
      <div ref={box} role="list" aria-label={t("main.lights.title")} onKeyDown={onKeyDown} onPointerLeave={() => desk.lights.point(null)} className="-mx-3 -mt-10" data-testid="lights-list">
        {rows.length === 0 ? <p className="px-3 pb-2 text-[12.5px] leading-[1.4] text-muted" data-testid="lights-empty">{t("main.lights.empty")}</p> : null}
        {rows.map((row) => (row.kind === "more" ? <MoreRow key={row.key} row={row} onShow={() => setWhole(new Set([...whole, row.key.slice("more:".length)]))} /> : row.kind === "group" ? <GroupRow key={row.key} row={row} {...shared} /> : <SingleRow key={row.key} row={row} {...shared} />))}
      </div>
      {lampsLeft.length > 0 ? (
        <p className="mt-2 flex items-start gap-1.5 text-[12px] leading-[1.35] text-muted" data-testid="lights-left">
          <span aria-hidden="true" className="flex pt-px text-[14px]">
            <Glyph name="info" />
          </span>
          {t("main.lights.onlyBrightest")}
        </p>
      ) : null}
      {menu ? <LightMenu anchor={menu.at} chosen={menu.key === null ? chosen : chosenLights(list, new Set([menu.key]))} lights={lights} desk={desk} onClose={() => setMenu(null)} /> : null}
    </section>
  );
}

interface RowShared {
  lights: Lights;
  desk: RenderDesk;
  /** The row the Tab key reaches. */
  tabStop: string | undefined;
  /** The row whose menu is open without being chosen. */
  menuOf: string | null;
  choose: (key: string, event: MouseEvent) => void;
  openMenu: (key: string, at: MenuAnchor) => void;
}

function MoreButton({ label, testId, reached = false, shown = false, onOpen }: { label: string; testId: string; reached?: boolean; shown?: boolean; onOpen: (el: HTMLElement) => void }) {
  return (
    <button
      type="button"
      tabIndex={reached ? 0 : -1}
      aria-label={label}
      aria-haspopup="menu"
      data-testid={testId}
      onClick={(event) => {
        event.stopPropagation();
        onOpen(event.currentTarget);
      }}
      className={cx("grid size-7 flex-none cursor-pointer place-items-center rounded-ctl text-[16px] text-muted hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary", !shown && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100")}
    >
      <Glyph name="moreDots" />
    </button>
  );
}

/** The chosen row and what is unfolded under it are one: a tint and the accent line over the whole height. */
function Chosen({ on, children, unfolded }: { on: boolean; children: React.ReactNode; unfolded: React.ReactNode }) {
  return (
    <div className={cx("relative", on && "bg-surface-2")}>
      {on ? <span aria-hidden="true" className="absolute inset-y-0 left-0 z-[1] w-[3px] bg-primary" /> : null}
      {children}
      {unfolded}
    </div>
  );
}

function SingleRow({ row, lights, desk, tabStop, menuOf, choose, openMenu }: RowShared & { row: Extract<LightRow, { kind: "light" }> }) {
  const { t } = useI18n();
  const { light, key, inGroup } = row, { state, actions } = lights;
  const on = state.chosen.has(key), alone = on && state.chosen.size === 1;
  const locked = light.linked ? lights.lockedText(light.member.kind === "lamp" ? light.member.lamp : light.member.kind === "component" ? light.member.component : light.member.body) : null;
  const second = light.missing ? t(`main.lights.missing.${light.missing}`) : light.kind === "body" ? t("main.lights.partGlows") : light.kind === "face" ? t("main.lights.faceGlows") : t("main.lights.sitsOn", { body: seatName(lights, light) });
  return (
    <Chosen on={on} unfolded={alone ? <LightDetails light={light} lights={lights} desk={desk} locked={locked} /> : null}>
      <div
        role="listitem"
        data-light={key}
        data-testid={`light-row-${key}`}
        data-shines={light.shines}
        data-missing={light.missing ?? ""}
        className={cx(ROW, inGroup && "pl-7", !on && (menuOf === key ? "bg-surface-2" : "hover:bg-surface-2"))}
        onPointerEnter={() => desk.lights.point(key)}
        onContextMenu={(event) => {
          event.preventDefault();
          openMenu(key, { x: event.clientX, y: event.clientY });
        }}
      >
        <Tip label={locked ?? ""} fixed align="start" className="flex-none">
          <Checkbox checked={light.on} disabled={locked !== null} onChange={(next) => actions.setOn(light, next)} label="" aria-label={t("main.lights.onOff", { name: light.name })} tabIndex={tabStop === key ? 0 : -1} data-testid={`light-on-${key}`} className={cx("gap-0! p-1", locked !== null && "cursor-not-allowed! opacity-45")} />
        </Tip>
        {state.renaming === key ? (
          <>
            <RowGlyph light={light} />
            <LightName name={light.name} onKeep={(name) => actions.rename(key, name)} onCancel={() => desk.lights.rename(null)} />
          </>
        ) : (
          <button type="button" data-light-name="" tabIndex={tabStop === key ? 0 : -1} aria-expanded={alone} aria-pressed={on} onClick={(event) => choose(key, event)} data-testid={`light-name-${key}`} className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-ctl text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
            <RowGlyph light={light} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={cx("truncate text-[13px] leading-[17px]", on ? "font-semibold" : "font-medium", !light.on && "text-muted")}>{light.name}</span>
              <span className={cx("truncate text-[11.5px] leading-[14px]", light.missing ? "text-warning" : "text-muted")}>{second}</span>
            </span>
            {light.missing || locked !== null ? (
              <span aria-hidden="true" className={cx("flex flex-none text-[16px]", light.missing ? "text-warning" : "text-muted")}>
                <Glyph name={light.missing ? "warning" : "lock"} />
              </span>
            ) : null}
            <i aria-hidden="true" className="block size-3 flex-none rounded-full ring-1 ring-muted" style={{ background: light.shines ? (lights.colours.get(light.key) ?? light.color) : "transparent" }} />
          </button>
        )}
        <MoreButton label={t("main.lights.more", { name: light.name })} testId={`light-more-${key}`} shown={on} onOpen={(el) => openMenu(key, { el })} />
      </div>
    </Chosen>
  );
}

function RowGlyph({ light }: { light: LightEntry }) {
  return (
    <span aria-hidden="true" className={cx("flex flex-none text-[18px]", light.shines ? "text-fg" : "text-muted")}>
      <Glyph name={KIND_GLYPH[light.kind]} />
    </span>
  );
}

/** The name of the body a lamp sits on. */
function seatName({ shown }: Lights, light: LightEntry): string {
  const lamp = light.member.kind === "lamp" ? lampById(shown, light.member.lamp) : undefined, body = lamp && placeOfLamp(lamp).body;
  return shown.components.flatMap((c) => c.bodies).find((b) => b.id === body)?.name ?? "";
}

function GroupRow({ row, lights, desk, tabStop, menuOf, choose, openMenu }: RowShared & { row: Extract<LightRow, { kind: "group" }> }) {
  const { t } = useI18n();
  const { group, key, open } = row, { state, actions } = lights;
  const on = state.chosen.has(key), alone = on && state.chosen.size === 1, count = group.lights.length;
  const locked = group.linked ? lights.lockedText(group.id) : null;
  return (
    <Chosen on={on} unfolded={alone ? <GroupDetails group={group} lights={lights} locked={locked} /> : null}>
      <div
        role="listitem"
        data-light={key}
        data-testid={`light-row-${key}`}
        className={cx(ROW, "gap-0.5 pl-1", !on && (menuOf === key ? "bg-surface-2" : "hover:bg-surface-2"))}
        onContextMenu={(event) => {
          event.preventDefault();
          openMenu(key, { x: event.clientX, y: event.clientY });
        }}
      >
        <button type="button" tabIndex={-1} aria-label={t(open ? "main.lights.fold" : "main.lights.unfold", { name: group.name })} onClick={() => desk.lights.toggleOpen(group.id)} data-testid={`light-fold-${group.id}`} className="grid h-7 w-5 flex-none cursor-pointer place-items-center text-[14px] text-muted hover:text-fg">
          <span className={cx("flex transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")}>
            <Glyph name="chevronRight" />
          </span>
        </button>
        <Tip label={locked ?? ""} fixed align="start" className="flex-none">
          <Checkbox checked={group.on} disabled={locked !== null} onChange={(next) => actions.setGroupOn(group.id, next)} label="" aria-label={t("main.lights.onOff", { name: group.name })} tabIndex={tabStop === key ? 0 : -1} data-testid={`light-on-${key}`} className={cx("gap-0! p-1", locked !== null && "cursor-not-allowed! opacity-45")} />
        </Tip>
        {state.renaming === key ? (
          <>
            <span aria-hidden="true" className="flex flex-none text-[18px]">
              <Glyph name={KIND_GLYPH.group} />
            </span>
            <LightName name={group.name} onKeep={(name) => actions.rename(key, name)} onCancel={() => desk.lights.rename(null)} />
          </>
        ) : (
          <button type="button" data-light-name="" tabIndex={tabStop === key ? 0 : -1} aria-expanded={alone} aria-pressed={on} onClick={(event) => choose(key, event)} onDoubleClick={() => desk.lights.toggleOpen(group.id, true)} data-testid={`light-name-${key}`} className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-ctl pl-1 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
            <span aria-hidden="true" className={cx("flex flex-none text-[18px]", group.on ? "text-fg" : "text-muted")}>
              <Glyph name={KIND_GLYPH.group} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={cx("truncate text-[13px] leading-[17px]", on ? "font-semibold" : "font-medium", !group.on && "text-muted")}>{group.name}</span>
              <span className="truncate text-[11.5px] leading-[14px] text-muted">{count === 0 ? t("main.lights.groupEmpty") : count === 1 ? t("main.lights.groupOne") : t("main.lights.groupCount", { count })}</span>
            </span>
            {locked !== null ? (
              <span aria-hidden="true" className="flex flex-none text-[16px] text-muted">
                <Glyph name="lock" />
              </span>
            ) : null}
          </button>
        )}
        <MoreButton label={t("main.lights.more", { name: group.name })} testId={`light-more-${key}`} shown={on} onOpen={(el) => openMenu(key, { el })} />
      </div>
    </Chosen>
  );
}

function MoreRow({ row, onShow }: { row: Extract<LightRow, { kind: "more" }>; onShow: () => void }) {
  const { t } = useI18n();
  return (
    <div role="listitem" className={cx("flex h-9 items-center", row.inGroup ? "pl-8" : "pl-3")}>
      <button type="button" onClick={onShow} data-testid={`lights-${row.key}`} className={cx(QUIET, "-ml-2")}>
        {t("main.lights.showRest", { count: row.rest })}
      </button>
    </div>
  );
}
