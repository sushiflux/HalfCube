// Components in the main window, in one place: which one is active, how the browser tree draws them, the small window that makes one, the entries of the context
// menus, renaming, dragging, hiding, taking apart, deleting (always asked) and the colour. Every action is the command of the same name (component.create,
// component.rename ...), so one action is one undo step and the AI interface can do the same; a busy model shows a line in the status bar, any other failure
// opens the failure dialog with its own code. Which component is active belongs to the window, not to the document: it makes no undo step.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { answerReading, type DialogRequest } from "../../commands/dialog-request.ts";
import { componentOf, componentOfBody, parentOf, ROOT_COMPONENT } from "../../document/components.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { componentNameError, freeComponentName, parentRefusal, planDeleteComponent, type DissolveImpact, type MoveBodiesImpact } from "../../model/component-edit.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { lockedReason } from "../../platform-limits.ts";
import { useTheme } from "../../theme/runtime.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import { FloatingMenu } from "../../ui/FloatingMenu.tsx";
import { HostWindowProvider } from "../../ui/host-window.tsx";
import { ComponentEntries, ComponentListMenu, type ComponentAction, type ComponentEntry } from "./ComponentMenus.tsx";
import { ComponentPropertiesDialog } from "./ComponentPropertiesDialog.tsx";
import { OPEN_NEW_COMPONENT_EVENT } from "./component-events.ts";
import {
  checkDrop,
  componentChoices,
  componentRefusalText,
  deleteQuestion,
  draggedFrom,
  listOf,
  movedName,
  movedText,
  quoted,
  renameIssue,
  treeAssembly,
  type Dragged,
  type TreeAssembly,
} from "./component-model.ts";
import type { ComponentsNodeProps } from "./components-node-props.ts";
import { NewComponentWindow, type NewComponentStart } from "./NewComponentWindow.tsx";
import type { Failure } from "./report.tsx";
import type { MenuAt } from "./TreeDocumentRow.tsx";
import { componentRowId, type TreeRow } from "./tree-model.ts";
import type { StatusMessage } from "./use-status-line.ts";

export interface ComponentsOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  /** The setting "Band der aktiven Komponente". */
  band: "own" | "uniform";
  sketchOpen: boolean;
  /** A function with its own dialog runs. */
  commandRunning: boolean;
  /** The bodies that are selected in the 3D view (a drag or a menu entry on one of them is for all of them). */
  selectedBodies: () => readonly string[];
  /** Isolates a component, or ends the isolation when it is the isolated one; isolated: the component that is isolated now. */
  isolated: string | null;
  onIsolate: (componentId: string) => void;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
}

/** What the context menu is about: a component, or bodies. */
export type ComponentMenuTarget = { component: string } | { bodies: readonly string[] };

export interface ComponentsApi {
  active: string;
  assembly: TreeAssembly | null;
  activate: (id: string) => void;
  tree: ComponentsNodeProps;
  /** The menu of a component without bodies. With bodies the menu of the see-through value opens instead and takes the same entries (menuEntries). */
  openMenu: (componentId: string, at: MenuAt) => void;
  menuEntries: (target: ComponentMenuTarget, at: MenuAt, done: () => void) => ReactNode;
  toggleEye: (row: TreeRow) => Promise<void>;
  /** Makes a component of a group of timeline steps. */
  fromGroup: (groupId: string) => void;
  /** The small window, over the 3D view. */
  window: ReactNode;
  /** Menus and dialogs, anywhere in the main window. */
  overlays: ReactNode;
}

interface MenuState {
  kind: "component" | "move";
  at: MenuAt;
  /** kind "component": the component; kind "move": what is moved. */
  component?: string;
  what?: Dragged;
}

const focusRow = (rowId: string): void => {
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(rowId)}"]`)?.focus()));
};

export function useComponents({ model, doc, band, sketchOpen, commandRunning, selectedBodies, isolated, onIsolate, show, report }: ComponentsOptions): ComponentsApi {
  const { t } = useI18n();
  const { theme, mode } = useTheme();
  const confirm = useConfirm();
  const store = model.document;
  const active = useSyncExternalStore(store.subscribeActive, () => store.activeComponent);
  const assembly = useMemo(() => treeAssembly(doc, active, theme, mode, band), [doc, active, theme, mode, band]);
  const choices = useMemo(() => componentChoices(doc, theme, mode), [doc, theme, mode]);
  const [creating, setCreating] = useState<NewComponentStart | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [properties, setProperties] = useState<string | null>(null);

  // ---- running a command ------------------------------------------------------------------------------------------------------------

  const run = useCallback(
    async (id: string, params: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
      const answer = await model.commands.run(id, params, { source: "ui" });
      if (answer.ok) return answer.result as Record<string, unknown>;
      if (answer.error.code === "busy") show({ text: t("steps.timeline.busy"), tone: "warning" });
      else void report({ title: t("steps.component.failedTitle"), code: "HC-MAIN-049", text: t("steps.component.failedText"), error: new Error(answer.error.message) });
      return null;
    },
    [model, show, report, t],
  );
  const nameOf = useCallback((id: string): string => componentOf(store.getSnapshot(), id)?.name ?? id, [store]);

  const activate = useCallback(
    (id: string) => {
      if (store.activeComponent === id) return;
      void run("component.activate", { component: id }).then((result) => {
        if (result) show({ text: t("steps.component.activated", { name: nameOf(id) }), tone: "info" });
      });
    },
    [store, run, show, t, nameOf],
  );

  // ---- making one -------------------------------------------------------------------------------------------------------------------

  const startNew = useCallback(
    (parent: string, bodies: readonly string[] = []) => {
      const now = store.getSnapshot();
      const single = bodies.length === 1 ? componentOfBody(now, bodies[0]!)?.bodies.find((b) => b.id === bodies[0])?.name : undefined;
      const name = single !== undefined && componentNameError(now, parent, single) === null ? single : freeComponentName(now, parent, t("steps.component.defaultName"));
      setCreating({ name, parent, bodies });
    },
    [store, t],
  );
  useEffect(() => {
    const onOpen = (event: Event): void => {
      const request = (event as CustomEvent<DialogRequest>).detail;
      if (answerReading(request, model.commands.workspace)) startNew(store.activeComponent);
    };
    window.addEventListener(OPEN_NEW_COMPONENT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_NEW_COMPONENT_EVENT, onOpen);
  }, [model, store, startNew]);
  // The window gives way to a function that opens: its own window stands at the same place.
  const [seenRunning, setSeenRunning] = useState(commandRunning);
  if (seenRunning !== commandRunning) {
    setSeenRunning(commandRunning);
    if (commandRunning && creating !== null) setCreating(null);
  }
  const create = useCallback(
    async (name: string, parent: string, bodies: readonly string[]): Promise<boolean> => {
      const result = await run("component.create", { name, parent, ...(bodies.length > 0 ? { bodies: [...bodies] } : {}) });
      if (!result) return false;
      setCreating(null);
      show({ text: t("steps.component.created", { name: String(result["name"]) }), tone: "info" });
      return true;
    },
    [run, show, t],
  );
  const fromGroup = useCallback(
    (groupId: string) => {
      const left = lockedReason("bodyTool", "newComponent");
      if (left !== undefined) {
        show({ text: left, tone: "warning" });
        return;
      }
      void run("component.fromGroup", { group: groupId }).then((result) => {
        if (result) show({ text: t("steps.component.fromGroupDone", { name: String(result["name"]) }), tone: "info" });
      });
    },
    [run, show, t],
  );

  // ---- moving -----------------------------------------------------------------------------------------------------------------------

  const moveTo = useCallback(
    async (what: Dragged, target: string): Promise<void> => {
      const check = checkDrop(t, store.getSnapshot(), what, target);
      if (!check.ok || check.same) {
        show({ text: check.text, tone: check.ok ? "info" : "warning" });
        return;
      }
      if (what.kind === "component") {
        if (await run("component.setParent", { component: what.id, parent: target })) show({ text: t("steps.component.movedComponent", { name: nameOf(what.id), target: nameOf(target) }), tone: "info" });
        return;
      }
      const result = await run("component.moveBodies", { bodies: [...what.ids], component: target });
      if (result) show({ text: movedText(t, store.getSnapshot(), what.ids, target, result as unknown as MoveBodiesImpact), tone: "info" });
    },
    [store, run, show, t, nameOf],
  );

  // ---- hiding, taking apart, deleting --------------------------------------------------------------------------------------------------

  const setVisible = useCallback(
    async (id: string, visible: boolean): Promise<void> => {
      const result = await run("component.setVisible", { components: [id], visible });
      if (result) show({ text: t(visible ? "steps.component.shownAgain" : "steps.component.hiddenNow", { name: nameOf(id) }), tone: "info" });
    },
    [run, show, t, nameOf],
  );
  const toggleEye = useCallback(
    async (row: TreeRow): Promise<void> => {
      if (!row.eye || row.eye.covered || !row.componentId) return;
      await setVisible(row.componentId, !row.eye.shown);
    },
    [setVisible],
  );

  const dissolve = useCallback(
    async (id: string): Promise<void> => {
      const name = nameOf(id);
      const result = (await run("component.dissolve", { component: id })) as unknown as DissolveImpact | null;
      if (!result) return;
      const target = nameOf(result.parent);
      show({
        text: result.renamed.length === 0 ? t("steps.component.dissolved", { name, target }) : t("steps.component.dissolvedRenamed", { name, target, list: listOf(t, result.renamed.map((r) => quoted(t, r.to))) }),
        tone: "info",
      });
      focusRow(componentRowId(result.parent));
    },
    [run, show, t, nameOf],
  );

  const blocked = sketchOpen ? t("steps.component.reasonSketch") : commandRunning ? t("steps.component.reasonCommand") : null;
  const askDelete = useCallback(
    async (id: string): Promise<void> => {
      if (blocked !== null) {
        show({ text: blocked, tone: "warning" });
        return;
      }
      const now = store.getSnapshot();
      const component = componentOf(now, id);
      if (!component || id === ROOT_COMPONENT) return;
      const plan = planDeleteComponent(now, id);
      if (!plan.ok) {
        void report({ title: t("steps.component.deleteRefused", { name: component.name }), code: "HC-MAIN-050", text: componentRefusalText(t, now, plan.refusal, id, id) });
        return;
      }
      const question = deleteQuestion(t, now, id, plan.impact);
      const names = (list: readonly string[], testId: string, label: string): ReactNode =>
        list.length === 0 ? null : (
          <div className="flex flex-col gap-1">
            <p>{label}</p>
            <ul data-testid={testId} className="list-disc pl-5 font-medium">
              {list.map((name, i) => (
                <li key={`${name}-${i}`}>{name}</li>
              ))}
            </ul>
          </div>
        );
      const confirmed = await confirm({
        title: question.title,
        message: (
          <div className="flex flex-col gap-2.5" data-testid="delete-component-dialog">
            <p>{question.text}</p>
            {names(question.foreignSteps, "delete-component-steps", t("steps.component.deleteForeignSteps"))}
            {names(question.foreignBodies, "delete-component-bodies", t("steps.component.deleteForeignBodies"))}
            {names(question.returned, "delete-component-returned", t("steps.component.deleteReturned"))}
            {question.analyses.length > 0 ? <p>{t("steps.timeline.deleteAnalyses", { list: question.analyses.join(", ") })}</p> : null}
            <p className="text-muted">{t("steps.component.deleteUndo")}</p>
          </div>
        ),
        confirmLabel: t("steps.component.deleteConfirm"),
        tone: "destructive",
      });
      if (!confirmed) return;
      const parent = parentOf(component) ?? ROOT_COMPONENT;
      if (!(await run("component.delete", { component: id }))) return;
      show({ text: t("steps.component.deleted", { name: component.name }), tone: "info" });
      focusRow(componentRowId(parent));
    },
    [blocked, store, confirm, run, report, show, t],
  );

  // ---- the menus --------------------------------------------------------------------------------------------------------------------

  const single = doc.components.length <= 1;
  // Without the tool "New component" the entries that make or change the structure are locked with it.
  const locked = lockedReason("bodyTool", "newComponent");
  const entriesOf = (target: ComponentMenuTarget): ComponentEntry[] => {
    if ("bodies" in target) {
      const count = target.bodies.length;
      return [
        { action: "fromBodies", glyph: "newComponent", label: count > 1 ? t("steps.component.menuFromBodies", { count }) : t("steps.component.menuFromBody"), line: true, blocked: locked ?? (commandRunning ? t("steps.component.reasonCommand") : undefined) },
        // With one component there is nowhere to move it to.
        ...(single ? [] : [{ action: "moveTo" as const, glyph: "component" as const, label: t("steps.component.menuMoveTo"), more: true }]),
      ];
    }
    const component = componentOf(doc, target.component);
    if (!component) return [];
    const root = component.id === ROOT_COMPONENT;
    return [
      ...(!single && component.id !== active ? [{ action: "activate" as const, label: t("steps.component.menuActivate"), line: true }] : []),
      { action: "isolate", glyph: "isolate", label: t(isolated === component.id ? "steps.component.menuEndIsolate" : "steps.component.menuIsolate"), line: single || component.id === active },
      ...(root ? [] : [component.hidden === true ? { action: "show" as const, glyph: "eye" as const, label: t("steps.component.menuShow") } : { action: "hide" as const, glyph: "eyeOff" as const, label: t("steps.component.menuHide") }]),
      { action: "new", glyph: "newComponent", label: t("steps.component.menuNew"), line: true, blocked: locked ?? (commandRunning ? t("steps.component.reasonCommand") : undefined) },
      ...(root || single ? [] : [{ action: "moveTo" as const, glyph: "component" as const, label: t("steps.component.menuMoveTo"), more: true }]),
      { action: "rename", glyph: "pencil", label: t("steps.component.menuRename"), keys: "F2" },
      { action: "properties", glyph: "info", label: t("steps.component.menuProperties") },
      ...(root
        ? []
        : [
            { action: "dissolve" as const, glyph: "stepGroup" as const, label: t("steps.component.menuDissolve"), line: true },
            { action: "delete" as const, glyph: "trash" as const, label: t("steps.component.menuDelete"), destructive: true, keys: t("main.sets.keyDelete"), blocked: blocked ?? undefined },
          ]),
    ];
  };
  const perform = (action: ComponentAction, target: ComponentMenuTarget, at: MenuAt): void => {
    if ("bodies" in target) {
      if (action === "fromBodies") startNew(componentOfBody(store.getSnapshot(), target.bodies[0]!)?.id ?? store.activeComponent, target.bodies);
      else if (action === "moveTo") setMenu({ kind: "move", at, what: { kind: "bodies", ids: target.bodies } });
      return;
    }
    const id = target.component;
    if (action === "activate") activate(id);
    else if (action === "isolate") onIsolate(id);
    else if (action === "hide" || action === "show") void setVisible(id, action === "show");
    else if (action === "new") startNew(id);
    else if (action === "moveTo") setMenu({ kind: "move", at, what: { kind: "component", id } });
    else if (action === "rename") setRenaming(id);
    else if (action === "properties") setProperties(id);
    else if (action === "dissolve") void dissolve(id);
    else if (action === "delete") void askDelete(id);
  };
  // The action starts a moment after the menu has gone, so the focus it moves (a field, a dialog) is not taken away again by the menu giving it back.
  const menuEntries = (target: ComponentMenuTarget, at: MenuAt, done: () => void): ReactNode => (
    <ComponentEntries
      entries={entriesOf(target)}
      onRun={(action) => {
        done();
        requestAnimationFrame(() => requestAnimationFrame(() => latest.current.perform(action, target, at)));
      }}
    />
  );
  const latest = useRef({ perform });
  useEffect(() => {
    latest.current = { perform };
  });
  const openMenu = useCallback((componentId: string, at: MenuAt) => setMenu({ kind: "component", at, component: componentId }), []);

  // ---- names ------------------------------------------------------------------------------------------------------------------------

  const tree: ComponentsNodeProps = {
    assembly,
    onActivate: activate,
    renamingRowId: renaming !== null && componentOf(doc, renaming) ? componentRowId(renaming) : null,
    nameIssue: (row, draft) => (row.componentId ? renameIssue(t, doc, row.componentId, draft) : null),
    onRename: async (row, draft, focusBack) => {
      const result = await run("component.rename", { component: row.componentId, name: draft });
      if (!result) return false;
      if (result["changed"] === true) show({ text: t("steps.component.renamed", { name: String(result["name"]) }), tone: "info" });
      setRenaming(null);
      if (focusBack) focusRow(row.id);
      return true;
    },
    onStartRename: (row) => setRenaming(row.componentId ?? null),
    onCancelRename: (focusBack) => {
      if (focusBack && renaming !== null) focusRow(componentRowId(renaming));
      setRenaming(null);
    },
    onAskDelete: (row) => {
      if (row.componentId) void askDelete(row.componentId);
    },
    dragOf: (row) => draggedFrom(row, selectedBodies()),
    checkDrop: (what, id) => checkDrop(t, doc, what, id),
    dragName: (what) => movedName(t, doc, what),
    onDrop: (what, id) => void moveTo(what, id),
  };

  // ---- what is drawn ----------------------------------------------------------------------------------------------------------------

  const closeMenu = (): void => setMenu(null);
  let menuNode: ReactNode = null;
  if (menu?.kind === "component" && menu.component !== undefined && componentOf(doc, menu.component)) {
    const id = menu.component;
    menuNode = (
      <FloatingMenu
        anchor={menu.at}
        label={t("steps.component.menuLabel", { name: nameOf(id) })}
        width={252}
        testId="component-menu"
        onClose={(focusBack) => {
          closeMenu();
          if (focusBack) focusRow(componentRowId(id));
        }}
      >
        {menuEntries({ component: id }, menu.at, closeMenu)}
      </FloatingMenu>
    );
  } else if (menu?.kind === "move" && menu.what) {
    const what = menu.what;
    const here = what.kind === "component" ? (componentOf(doc, what.id) ? parentOf(componentOf(doc, what.id)!) : null) : what.ids.every((id) => componentOfBody(doc, id)?.id === componentOfBody(doc, what.ids[0]!)?.id) ? (componentOfBody(doc, what.ids[0]!)?.id ?? null) : null;
    menuNode = (
      <ComponentListMenu
        anchor={menu.at}
        label={t("steps.component.menuMoveLabel")}
        heading={t("steps.component.moveHeading", { name: movedName(t, doc, what) })}
        choices={choices}
        value={null}
        blockedOf={(id) => {
          if (id === here) return t("steps.component.menuHere");
          if (what.kind !== "component") return null;
          const refusal = parentRefusal(doc, what.id, id);
          return refusal ? componentRefusalText(t, doc, refusal, what.id, id) : null;
        }}
        onPick={(id) => void moveTo(what, id)}
        onClose={(focusBack) => {
          closeMenu();
          if (focusBack) focusRow(what.kind === "component" ? componentRowId(what.id) : `body:${what.ids[0]!}`);
        }}
      />
    );
  }
  if (menuNode && menu?.at.host) menuNode = <HostWindowProvider host={menu.at.host}>{menuNode}</HostWindowProvider>;

  return {
    active,
    assembly,
    activate,
    tree,
    openMenu,
    menuEntries,
    toggleEye,
    fromGroup,
    window: creating ? <NewComponentWindow key={`${creating.name}|${creating.parent}|${creating.bodies.join()}`} doc={doc} start={creating} choices={choices} onCreate={create} onClose={() => setCreating(null)} /> : null,
    overlays: (
      <>
        {menuNode}
        {properties !== null ? (
          <ComponentPropertiesDialog
            key={properties}
            doc={doc}
            id={properties}
            onColor={async (id, color) => (await run("component.setColor", { component: id, color })) !== null}
            onClose={() => setProperties(null)}
          />
        ) : null}
      </>
    ),
  };
}
