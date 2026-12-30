// The register of the toolbar: every tool of the body tab stands here, with its tab, group and rank, and the row is built from it. A step
// kind puts itself in by the `toolbar` slot of its descriptor (steps/registry.ts: the tool starts the kind's function command); a tool that
// is no step (the new sketch, an analysis, a measurement) is a module in toolbar/ that default-exports its definition. Nothing in the
// toolbar names a tool, so a new tool is one entry in its own file. The sketch tab builds its views with the same rules from the sketch
// tools (sketch/SketchToolbar.tsx) and draws them with the same group component.
//
// A group shows its most used tools (slot.button) as buttons, up to what the 64 px row holds; every other tool of the group is an entry of
// the menu under the group's name. A group without a tool is not shown. Tools that are planned but not built stay in as disabled entries
// with their reason.
import { tipWithKey } from "../../keys/chord-label.ts";
import { bodyCommandId } from "../../keys/key-commands.ts";
import { keyLabelOf } from "../../keys/keymap-runtime.ts";
import { lockedReason } from "../../platform-limits.ts";
import { allSteps, type StepDescriptor } from "../../steps/registry.ts";
import { dialogLockReason } from "./toolbar-dialog.ts";
import { workspaceAllows } from "./workspace-lock.ts";
import {
  MAX_COMPACT_BUTTONS,
  MAX_GROUP_BUTTONS,
  TAB_GROUPS,
  type GroupLayout,
  type ToolbarContext,
  type ToolbarSlot,
  type ToolbarTab,
  type ToolbarTool,
  type ToolState,
  type ToolView,
} from "./toolbar-types.ts";

export { defineToolbarTools, type ToolbarContext, type ToolbarTool, type ToolbarWiring } from "./toolbar-types.ts";


const byRank = (a: { rank: number; id: string }, b: { rank: number; id: string }) => a.rank - b.rank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const tabOf = (slot: ToolbarSlot): ToolbarTab => slot.tab ?? "body";

/** The tool a step kind's `toolbar` slot makes: it starts the kind's function command, and says what the command says. */
export function stepTool(step: StepDescriptor): ToolbarTool | null {
  const slot = step.toolbar;
  if (!slot) return null;
  return {
    ...slot,
    id: step.type,
    glyph: step.glyph,
    label: slot.label,
    ...(slot.tip ? { tip: slot.tip } : {}),
    state: (context) => {
      const command = context.commands.list.find((c) => c.type === step.type);
      // A kind with a slot but no function command (not built yet) stays visible, disabled.
      if (!command) return { unavailable: context.t("main.toolbar.notYet") };
      return { unavailable: command.unavailable ?? undefined, active: command.active, run: () => command.start() };
    },
  };
}

/**
 * Every tool of the register for a list of step kinds and a list of tool modules: the kinds that have a slot, then the tools of the
 * modules. A module that exports no tool, an id used twice, or a group that does not belong to the tab are mistakes in the code: it throws,
 * naming the tool.
 */
export function buildToolbarTools(steps: readonly StepDescriptor[], modules: readonly { file: string; tools: unknown }[]): readonly ToolbarTool[] {
  const list: ToolbarTool[] = [];
  for (const step of steps) {
    const tool = stepTool(step);
    if (tool) list.push(tool);
  }
  for (const { file, tools } of modules) {
    const entries = Array.isArray(tools) ? tools : [tools];
    for (const entry of entries) {
      const tool = entry as Partial<ToolbarTool> | null | undefined;
      if (typeof tool !== "object" || tool === null || typeof tool.id !== "string" || typeof tool.group !== "string" || typeof tool.label !== "function") {
        throw new Error(`${file} does not default-export a toolbar tool or a list of them (made with defineToolbarTools).`);
      }
      if (typeof tool.repeatable !== "boolean") throw new Error(`The toolbar tool "${tool.id}" does not say whether it is repeatable (repeatable: true or false).`);
      list.push(tool as ToolbarTool);
    }
  }
  const ids = new Set<string>();
  for (const tool of list) {
    if (ids.has(tool.id)) throw new Error(`The toolbar tool "${tool.id}" is registered twice.`);
    ids.add(tool.id);
    const tab = tabOf(tool);
    if (!TAB_GROUPS[tab].some((g) => g.id === tool.group)) throw new Error(`The toolbar tool "${tool.id}" is in the group "${tool.group}", which the ${tab} tab does not have.`);
  }
  return list.sort(byRank);
}

const found = import.meta.glob<{ default?: unknown }>("./toolbar/*.ts", { eager: true });

// Collected on first use, not when this file loads: the step register loads modules that import code that imports this file again.
let register: readonly ToolbarTool[] | undefined;

/** Every registered tool, in rank order. */
export function toolbarTools(): readonly ToolbarTool[] {
  register ??= buildToolbarTools(
    allSteps(),
    Object.entries(found).map(([file, module]) => ({ file, tools: module.default })),
  );
  return register;
}

/** The tools of a tab as the toolbar draws them now: each tool's words, its key from the key map and the state it reports. */
export function toolViews(tab: ToolbarTab, context: ToolbarContext, tools: readonly ToolbarTool[] = toolbarTools()): ToolView[] {
  return tools
    .filter((tool) => tabOf(tool) === tab)
    .map((tool): ToolView => {
      const planned = tool.state === undefined;
      // What this build does not have, else what the workspace does not allow.
      const outside = workspaceAllows(context.workspace ?? "design", "tool", `${tabOf(tool)}:${tool.id}`) ? undefined : context.t("main.workspace.locked");
      const left = lockedReason("bodyTool", tool.id) ?? outside;
      const base: ToolState = left !== undefined ? { unavailable: left } : planned ? { unavailable: context.t("main.toolbar.notYet") } : tool.state!(context);
      // A dialog holds the window: a tool that is not on already would start and find the window taken, so it is locked with the reason, not left to do nothing.
      const locked = dialogLockReason(context);
      const own: ToolState = locked !== undefined && base.unavailable === undefined && base.active !== true ? { ...base, unavailable: locked, run: undefined } : base;
      // With parts chosen in an assembly the Move tool moves them with their own handles instead of opening its dialog.
      const parts = tool.id === "move" && locked === undefined && left === undefined && !planned ? context.moveChosenParts : undefined;
      // Asked again when it runs: the parts chosen then are the ones that move.
      const mine: ToolState = parts?.() ? { run: () => parts()?.() } : own;
      const run = mine.run;
      // A click on a repeatable tool is the user starting it: the window remembers it for the repeat key.
      const started = context.onToolStarted;
      const state: ToolState =
        tool.repeatable && run && started
          ? {
              ...mine,
              run: (anchor) => {
                started(tool.id);
                return run(anchor);
              },
            }
          : mine;
      const label = state.label ?? tool.label(context.t);
      // Only tools of the body tab are commands of the key map (the sketch tab's tools have their keys from the sketch tool register).
      const key = tabOf(tool) === "body" ? keyLabelOf(bodyCommandId(tool.id)) : "";
      const tip = tool.tip?.(context.t);
      return {
        id: tool.id,
        testId: `tool-${tool.id}`,
        glyph: state.glyph ?? tool.glyph,
        label,
        tip: key === "" ? tip : tipWithKey(context.t, tip ?? label, key),
        variant: tool.variant ?? "tool",
        compact: false,
        group: tool.group,
        rank: tool.rank,
        button: tool.button === true,
        repeatable: tool.repeatable,
        ...(key !== "" ? { key, plainTip: tip } : {}),
        state,
      };
    });
}

/**
 * The groups of a tab for a list of tools, in the order of the tab: each with its buttons and its menu. A group without a tool is left out. A
 * group never shows more buttons than fit; a group none of whose tools is marked as a button still shows its first one (a group is never only
 * a name).
 */
export function layoutGroups(tab: ToolbarTab, views: readonly ToolView[]): GroupLayout[] {
  const groups: GroupLayout[] = [];
  for (const def of TAB_GROUPS[tab]) {
    const members = views.filter((view) => view.group === def.id).sort(byRank);
    if (members.length === 0) continue;
    const compact = members.every((view) => view.compact);
    const room = compact ? MAX_COMPACT_BUTTONS : (def.most ?? MAX_GROUP_BUTTONS);
    let buttons = members.filter((view) => view.button).slice(0, room);
    if (buttons.length === 0) buttons = [members[0]!];
    groups.push({ id: def.id, labelKey: def.labelKey, buttons, menu: members.filter((view) => !buttons.includes(view)), compact });
  }
  return groups;
}

/**
 * The entries of a group's menu in sections, one per family: a new section starts where the family changes (the menu draws a separator
 * between sections). The order is the menu's own (rank, then id), so the tools of a family stand together when their ranks do. Entries
 * without a family follow each other in one section; an entry with a family never joins a neighbour of another family, with or without one.
 */
export function menuSections(menu: readonly ToolView[]): ToolView[][] {
  const sections: ToolView[][] = [];
  for (const view of menu) {
    const last = sections[sections.length - 1];
    if (last && last[0]!.family === view.family) last.push(view);
    else sections.push([view]);
  }
  return sections;
}

/**
 * The second line of a tool's entry in its group's menu: the reason the tool cannot be used, otherwise its tooltip, but only when that says
 * something the name does not (a tooltip that is the name again, which is every tool without a key, is no line).
 */
export function menuHint(view: Pick<ToolView, "label" | "tip" | "state"> & Partial<Pick<ToolView, "key" | "plainTip">>): string | undefined {
  if (view.state.unavailable !== undefined) return view.state.unavailable;
  // A tool with a key: the tooltip carries the key ("Name · Taste A"), which the menu draws as a key cap, so only the part before it counts.
  const tip = (view.key ? view.plainTip : view.tip)?.trim();
  return tip && tip.toLocaleLowerCase() !== view.label.trim().toLocaleLowerCase() ? tip : undefined;
}

/** The groups of the body tab for the window's state. */
export function bodyGroups(context: ToolbarContext): GroupLayout[] {
  return layoutGroups("body", toolViews("body", context));
}
