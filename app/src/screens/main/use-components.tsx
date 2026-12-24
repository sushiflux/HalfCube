// Components in the main window, in one place: which one is active, how the browser tree draws them, the small window that makes one, the entries of the context
// menus, renaming, dragging, hiding, taking apart, deleting (always asked) and the colour. Every action is the command of the same name (component.create,
// component.rename ...), so one action is one undo step and the AI interface can do the same; a busy model shows a line in the status bar, any other failure
// opens the failure dialog with its own code. Which component is active belongs to the window, not to the document: it makes no undo step.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { answerReading, type DialogRequest } from "../../commands/dialog-request.ts";
import { pathsOf } from "../../document/active-place.ts";
import { componentOf, componentOfBody, parentOf, ROOT_COMPONENT } from "../../document/components.ts";
import { hasOwnSpace } from "../../document/occurrences.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { componentNameError, freeComponentName, parentRefusal, planDeleteComponent, type DissolveImpact, type MoveBodiesImpact } from "../../model/component-edit.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { placeNameError } from "../../model/occurrence-edit.ts";
import { lockedReason } from "../../platform-limits.ts";
import { useTheme } from "../../theme/runtime.ts";
import { useConfirm } from "../../ui/Confirm.tsx";
import { FloatingMenu } from "../../ui/FloatingMenu.tsx";
import { HostWindowProvider } from "../../ui/host-window.tsx";
import { ComponentEntries, ComponentListMenu, type ComponentAction, type ComponentEntry } from "./ComponentMenus.tsx";
import { ComponentPropertiesDialog, type LinkedSection } from "./ComponentPropertiesDialog.tsx";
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
  nameErrorText,
  quoted,
  renameIssue,
  treeAssembly,
  type Dragged,
  type DropCheck,
  type TreeAssembly,
} from "./component-model.ts";
import type { ComponentsNodeProps } from "./components-node-props.ts";
import { NewComponentWindow, type NewComponentStart } from "./NewComponentWindow.tsx";
import type { Failure } from "./report.tsx";
import type { MenuAt } from "./TreeDocumentRow.tsx";
import { partName, partOfRow, partShown, type PartOfRow } from "./part-rows.ts";
import { componentRowId, focusTreeRow as focusRow, type TreeRow } from "./tree-model.ts";
import { linkedText } from "../../model/linked-text.ts";
import { linkedOfError, linkedPartInfo, signText } from "./linked-part-model.ts";
import type { LinkedPartsApi } from "./use-linked-parts.tsx";
import { usePartActions, type PartsLink } from "./use-part-actions.ts";
import type { PrepareMove } from "./use-part-move.tsx";
import { usePartMove } from "./use-part-move.tsx";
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
  isolated: { id: string; at?: string } | null;
  onIsolate: (target: { id: string; at?: string }) => void;
  /** The clipboard and the choice in the tree and the view, which the actions of parts use. */
  parts: RefObject<PartsLink | null>;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
  /** The parts that come from a file: looking, getting a newer state, detaching, and what a double-click on one says (use-linked-parts.tsx). */
  linked: Pick<LinkedPartsApi, "openHint" | "fetch" | "chooseFile" | "fetchAll" | "look" | "openFile" | "openingFile" | "detach" | "takeOverBlocked" | "watch">;
}

/** What the context menu is about: a component (with its row in the tree, which says at which place), or bodies. */
export type ComponentMenuTarget = { component: string; rowId?: string } | { bodies: readonly string[] };

export interface ComponentsApi {
  active: string;
  assembly: TreeAssembly | null;
  /** `place`: where it is worked on when it is there several times; absent: the nearest. */
  activate: (id: string, place?: string) => void;
  tree: ComponentsNodeProps;
  /** The menu of a component without bodies. With bodies the menu of the see-through value opens instead and takes the same entries (menuEntries). */
  openMenu: (componentId: string, at: MenuAt, rowId?: string) => void;
  menuEntries: (target: ComponentMenuTarget, at: MenuAt, done: () => void) => ReactNode;
  toggleEye: (row: TreeRow) => Promise<void>;
  /** What can be done with the part of a row, for the search; empty while this version does not offer it. `part` null: none is chosen. */
  partEntries: (part: PartOfRow | null) => readonly ComponentEntry[];
  performPart: (action: ComponentAction, part: PartOfRow | null) => void;
  /** Asked before a part is moved (use-part-move.tsx). */
  prepareMove: PrepareMove;
  /** Runs a command about parts and says a refusal over the view; null when it was refused. */
  runForPart: (id: string, params: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  /** Opens "Eigenschaften…" of a component. */
  showProperties: (componentId: string) => void;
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
  rowId?: string | undefined;
  what?: Dragged;
}

/** Of several equal parts the one the row stands for is isolated; the row of all of them, and a part that is there once, mean the component. */
const isolatedAt = (doc: HalfCubeDocument, part: PartOfRow | null): string | undefined => (part && part.equal === null && pathsOf(doc, part.component).length > 1 ? part.path : undefined);

export function useComponents({ model, doc, band, sketchOpen, commandRunning, selectedBodies, isolated, onIsolate, parts: partsLink, show, report, linked }: ComponentsOptions): ComponentsApi {
  const { t } = useI18n();
  const { theme, mode } = useTheme();
  const confirm = useConfirm();
  const store = model.document;
  const active = useSyncExternalStore(store.subscribeActive, () => store.activeComponent);
  const place = useSyncExternalStore(store.subscribeActive, () => store.activePlace);
  const assembly = useMemo(() => treeAssembly(doc, active, theme, mode, band, place), [doc, active, theme, mode, band, place]);
  const choices = useMemo(() => componentChoices(doc, theme, mode), [doc, theme, mode]);
  const [creating, setCreating] = useState<NewComponentStart | null>(null);
  const [renaming, setRenaming] = useState<{ component: string; occurrence: string | null; rowId: string } | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [properties, setProperties] = useState<string | null>(null);

  // ---- running a command ------------------------------------------------------------------------------------------------------------

  const run = useCallback(
    async (id: string, params: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
      const answer = await model.commands.run(id, params, { source: "ui" });
      if (answer.ok) return answer.result as Record<string, unknown>;
      const refused = linkedOfError(answer.error);
      if (refused !== null) show({ text: linkedText(t, refused), tone: "warning" });
      else if (answer.error.code === "busy") show({ text: t("steps.timeline.busy"), tone: "warning" });
      else void report({ title: t("steps.component.failedTitle"), code: "HC-MAIN-049", text: t("steps.component.failedText"), error: new Error(answer.error.message) });
      return null;
    },
    [model, show, report, t],
  );
  const parts = usePartActions({ model, link: partsLink, show, report });
  const prepareMove = usePartMove({ model, run: parts.run, say: (text) => partsLink.current?.say(text), show });
  const nameOf = useCallback((id: string): string => componentOf(store.getSnapshot(), id)?.name ?? id, [store]);

  const activate = useCallback(
    (id: string, at?: string) => {
      if (store.activeComponent === id && (at === undefined || store.activePlace === at)) return;
      // A part that comes from a file is not worked on here: the window says which file it is and what changes it.
      if (model.commands.linkedRefusal("component.activate", { component: id }) !== null && linked.openHint(id)) return;
      void run("component.activate", { component: id, ...(at === undefined ? {} : { place: at }) }).then((result) => {
        if (result) show({ text: t("steps.component.activated", { name: nameOf(id) }), tone: "info" });
      });
    },
    [model, store, linked, run, show, t, nameOf],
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

  const dropCheck = useCallback(
    (now: HalfCubeDocument, what: Dragged, target: string): DropCheck => {
      const refusal = model.commands.linkedRefusal(what.kind === "component" ? "component.setParent" : "component.moveBodies", what.kind === "component" ? { component: what.id, parent: target } : { bodies: [...what.ids], component: target });
      return refusal === null ? checkDrop(t, now, what, target) : { ok: false, same: false, text: linkedText(t, refusal) };
    },
    [model, t],
  );
  const moveTo = useCallback(
    async (what: Dragged, target: string): Promise<void> => {
      const check = dropCheck(store.getSnapshot(), what, target);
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
    [store, run, show, t, nameOf, dropCheck],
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
      const visible = !row.eye.shown || row.eye.mixed !== undefined;
      const part = partOfRow(store.getSnapshot(), row.componentId, row.id, row.place ?? "");
      if (part && (part.equal || part.occurrence)) await parts.setVisible(part, visible);
      else await setVisible(row.componentId, visible);
    },
    [store, parts, setVisible],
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
      const parent = parentOf(now, component) ?? ROOT_COMPONENT;
      if (!(await run("component.delete", { component: id }))) return;
      show({ text: t("steps.component.deleted", { name: component.name }), tone: "info" });
      focusRow(componentRowId(parent));
    },
    [blocked, store, confirm, run, report, show, t],
  );

  /** Deletes what a row stands for: one place at once, the last one or all of them as the whole component, which is asked about. */
  const deleteRow = async (id: string, part: PartOfRow | null): Promise<void> => {
    if (part === null || part.occurrence === null || part.count < 2) return askDelete(id);
    if (blocked !== null) show({ text: blocked, tone: "warning" });
    else await parts.remove(part);
  };
  const startRename = (component: string, rowId: string): void => {
    const row = partOfRow(store.getSnapshot(), component, rowId, store.activePlace);
    const named = row?.occurrence && (row.count > 1 || row.occurrence.name !== undefined) ? row.occurrence.id : null;
    setRenaming({ component, occurrence: named, rowId });
  };

  // ---- the menus --------------------------------------------------------------------------------------------------------------------

  const single = doc.components.length <= 1;
  // Without the tool "New component" the entries that make or change the structure are locked with it.
  const locked = lockedReason("bodyTool", "newComponent");
  /** Why a command cannot run because it names a part that comes from a file, in words; undefined: it can. */
  const fromFile = (command: string, params: Record<string, unknown>): string | undefined => {
    const refusal = model.commands.linkedRefusal(command, params);
    return refusal === null ? undefined : linkedText(t, refusal);
  };
  /** The command an entry about a part runs, to ask beforehand whether a linked part stands in its way. */
  const partCommand = (action: ComponentAction, part: PartOfRow): [string, Record<string, unknown>] | null => {
    const occurrence = part.occurrence?.id;
    if (action === "movePart" && occurrence !== undefined) return ["occurrence.move", { occurrence }];
    if (action === "copyIndependent") return ["occurrence.copy", { component: part.component, from: part.path }];
    if (action === "makeIndependent" && occurrence !== undefined) return ["occurrence.makeIndependent", { occurrence }];
    if ((action === "hold" || action === "release") && occurrence !== undefined) return ["occurrence.setFixed", { occurrence }];
    if (action === "putBack") return ["occurrence.putBack", { component: part.component }];
    return null;
  };
  const entriesOf = (target: ComponentMenuTarget): ComponentEntry[] => {
    if ("bodies" in target) {
      const count = target.bodies.length;
      const inFile = fromFile("component.moveBodies", { bodies: [...target.bodies] });
      return [
        { action: "fromBodies", glyph: "newComponent", label: count > 1 ? t("steps.component.menuFromBodies", { count }) : t("steps.component.menuFromBody"), line: true, blocked: inFile ?? locked ?? (commandRunning ? t("steps.component.reasonCommand") : undefined) },
        // With one component there is nowhere to move it to.
        ...(single ? [] : [{ action: "moveTo" as const, glyph: "component" as const, label: t("steps.component.menuMoveTo"), more: true, blocked: inFile }]),
      ];
    }
    const component = componentOf(doc, target.component);
    if (!component) return [];
    const root = component.id === ROOT_COMPONENT;
    const part = partOfRow(doc, component.id, target.rowId, place);
    // A part of its own (it has places) cannot be moved into another component or taken apart, so nothing offers it.
    const own = hasOwnSpace(doc, component.id);
    const isActive = component.id === active && (part === null || part.equal !== null || part.path === place);
    // The entries about parts begin with the one that chooses all equal ones; it stands with hiding, the others follow below a line.
    const ofPart = (root ? [] : parts.entries(part, blocked)).map((entry) => {
      const command = part === null ? null : partCommand(entry.action, part);
      const inFile = command === null ? undefined : fromFile(...command);
      return inFile === undefined ? entry : { ...entry, blocked: inFile };
    });
    const equal = ofPart.filter((e) => e.action === "selectEqual");
    const link = linkedPartInfo(doc, component.id, linked.watch.parts);
    const busyReason = commandRunning ? t("steps.component.reasonCommand") : sketchOpen ? t("steps.component.reasonSketch") : undefined;
    const inner = link !== null && link.outer !== null ? t("main.linkedPart.innerReason", { part: link.name, outer: link.outer }) : undefined;
    return [
      ...(!single && !isActive && !part?.equal ? [{ action: "activate" as const, label: t("steps.component.menuActivate"), line: true, blocked: fromFile("component.activate", { component: component.id }) }] : []),
      { action: "isolate", glyph: "isolate", label: t(isolated?.id === component.id && isolated.at === isolatedAt(doc, part) ? "steps.component.menuEndIsolate" : "steps.component.menuIsolate"), line: single || isActive || Boolean(part?.equal) },
      ...(root || !part ? [] : [!partShown(doc, part) ? { action: "show" as const, glyph: "eye" as const, label: t("steps.component.menuShow") } : { action: "hide" as const, glyph: "eyeOff" as const, label: t("steps.component.menuHide") }]),
      ...equal,
      ...(link === null
        ? []
        : [
            { action: "lookFile" as const, glyph: "search" as const, label: t("main.linkedPart.look"), line: true, blocked: inner ?? linked.takeOverBlocked },
            { action: "takeOver" as const, glyph: "refresh" as const, label: t("main.linkedPart.takeOver"), blocked: inner ?? linked.takeOverBlocked ?? busyReason },
            {
              action: "openFile" as const,
              glyph: "externalLink" as const,
              label: t("main.linkedPart.openFile"),
              blocked: inner ?? linked.takeOverBlocked ?? (linked.openingFile ? t("steps.component.reasonCommand") : link.state === "missing" ? signText(t, link) : undefined),
            },
            { action: "otherFile" as const, glyph: "linkedFile" as const, label: t("main.linkedPart.otherFile"), blocked: inner ?? linked.takeOverBlocked ?? busyReason },
            ...(severalNewer() ? [{ action: "takeOverAll" as const, glyph: "linkedFileNew" as const, label: t("main.linkedPart.takeOverAll"), blocked: linked.takeOverBlocked ?? busyReason }] : []),
            { action: "detach" as const, glyph: "unlink" as const, label: t("main.linkedPart.detach"), blocked: inner ?? blocked ?? undefined },
          ]),
      ...ofPart.filter((e) => e.action !== "selectEqual"),
      { action: "new", glyph: "newComponent", label: t("steps.component.menuNew"), line: true, blocked: fromFile("component.create", { parent: component.id }) ?? locked ?? (commandRunning ? t("steps.component.reasonCommand") : undefined) },
      ...(root || single || own ? [] : [{ action: "moveTo" as const, glyph: "component" as const, label: t("steps.component.menuMoveTo"), more: true, blocked: fromFile("component.setParent", { component: component.id }) }]),
      { action: "rename", glyph: "pencil", label: t("steps.component.menuRename"), keys: "F2", blocked: fromFile("component.rename", { component: component.id }) },
      { action: "properties", glyph: "info", label: t("steps.component.menuProperties") },
      ...(root
        ? []
        : [
            ...(own ? [] : [{ action: "dissolve" as const, glyph: "stepGroup" as const, label: t("steps.component.menuDissolve"), line: true, blocked: fromFile("component.dissolve", { component: component.id }) }]),
            { action: "delete" as const, line: own, glyph: "trash" as const, label: t("steps.component.menuDelete"), destructive: true, keys: t("main.sets.keyDelete"), blocked: fromFile("component.delete", { component: component.id }) ?? blocked ?? undefined },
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
    const part = partOfRow(store.getSnapshot(), id, target.rowId, store.activePlace);
    if (action === "activate") activate(id, part?.path);
    else if (action === "isolate") {
      const at = isolatedAt(store.getSnapshot(), part);
      onIsolate({ id, ...(at === undefined ? {} : { at }) });
    }
    else if (action === "hide" || action === "show") void (part && (part.equal || part.occurrence) ? parts.setVisible(part, action === "show") : setVisible(id, action === "show"));
    else if (action === "new") startNew(id);
    else if (action === "moveTo") setMenu({ kind: "move", at, what: { kind: "component", id } });
    else if (action === "rename") startRename(id, target.rowId ?? componentRowId(id));
    else if (action === "properties") setProperties(id);
    else if (action === "takeOver") linked.fetch(id);
    else if (action === "otherFile") linked.chooseFile(id);
    else if (action === "takeOverAll") linked.fetchAll();
    else if (action === "lookFile") linked.look(id);
    else if (action === "openFile") linked.openFile(id);
    else if (action === "detach") linked.detach(id);
    else if (action === "dissolve") void dissolve(id);
    else if (action === "delete") void deleteRow(id, part);
    else parts.perform(action, part);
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
  const openMenu = useCallback((componentId: string, at: MenuAt, rowId?: string) => setMenu({ kind: "component", at, component: componentId, rowId }), []);

  // ---- names ------------------------------------------------------------------------------------------------------------------------

  const tree: ComponentsNodeProps = {
    assembly,
    onActivate: activate,
    renamingRowId: renaming !== null && componentOf(doc, renaming.component) ? renaming.rowId : null,
    nameIssue: (row, draft) => (renaming?.occurrence ? nameErrorText(t, placeNameError(doc, renaming.occurrence, draft), draft) : row.componentId ? renameIssue(t, doc, row.componentId, draft) : null),
    onRename: async (row, draft, focusBack) => {
      if (renaming?.occurrence) {
        const name = await parts.rename(renaming.occurrence, draft);
        if (name === null) return false;
        if (name !== row.label) show({ text: t("steps.component.renamed", { name }), tone: "info" });
        setRenaming(null);
        if (focusBack) focusRow(row.id);
        return true;
      }
      const result = await run("component.rename", { component: row.componentId, name: draft });
      if (!result) return false;
      if (result["changed"] === true) show({ text: t("steps.component.renamed", { name: String(result["name"]) }), tone: "info" });
      setRenaming(null);
      if (focusBack) focusRow(row.id);
      return true;
    },
    onStartRename: (row) => {
      if (row.componentId) startRename(row.componentId, row.id);
    },
    onCancelRename: (focusBack) => {
      if (focusBack && renaming !== null) focusRow(renaming.rowId);
      setRenaming(null);
    },
    onOpenLinked: (row) => {
      if (!row.componentId) return;
      // A newer state is fetched at once; else the properties say which file it is and what is wrong with it.
      if (row.linked?.state === "newer") linked.fetch(row.componentId);
      else setProperties(row.componentId);
    },
    onAskDelete: (row) => {
      if (row.componentId) void deleteRow(row.componentId, partOfRow(doc, row.componentId, row.id, place));
    },
    dragOf: (row) => draggedFrom(row, selectedBodies()),
    checkDrop: (what, id) => dropCheck(doc, what, id),
    dragName: (what) => movedName(t, doc, what),
    onDrop: (what, id) => void moveTo(what, id),
  };

  // ---- what is drawn ----------------------------------------------------------------------------------------------------------------

  const closeMenu = (): void => setMenu(null);
  const nameHere = (id: string, rowId: string | undefined): string => {
    const part = partOfRow(doc, id, rowId, place);
    return part ? partName(doc, part) : nameOf(id);
  };
  /** "All new states" is offered when more than one can be fetched at once; one that lies only in the cloud is fetched on its own. */
  const severalNewer = (): boolean => linked.watch.newer.length > 1;
  /** The part of the properties about the file, for a component that is a part of one. */
  const sectionOf = (id: string): LinkedSection | undefined => {
    const link = linkedPartInfo(doc, id, linked.watch.parts);
    if (link === null) return undefined;
    const inner = link.outer === null ? undefined : t("main.linkedPart.innerReason", { part: link.name, outer: link.outer });
    const busy = commandRunning ? t("steps.component.reasonCommand") : sketchOpen ? t("steps.component.reasonSketch") : undefined;
    return {
      file: link.file,
      watch: link.watch,
      looking: linked.watch.looking,
      innerReason: inner,
      lookBlocked: inner ?? linked.takeOverBlocked,
      takeOverBlocked: inner ?? linked.takeOverBlocked ?? busy,
      detachBlocked: inner ?? busy,
      onLook: () => linked.look(id),
      onTakeOver: () => linked.fetch(id),
      onOtherFile: () => linked.chooseFile(id),
      onTakeOverAll: severalNewer() ? () => linked.fetchAll() : undefined,
      openFileBlocked: inner ?? linked.takeOverBlocked ?? (linked.openingFile ? t("steps.component.reasonCommand") : link.state === "missing" ? signText(t, link) : undefined),
      onOpenFile: () => linked.openFile(id),
      onDetach: () => linked.detach(id),
    };
  };
  let menuNode: ReactNode = null;
  if (menu?.kind === "component" && menu.component !== undefined && componentOf(doc, menu.component)) {
    const id = menu.component;
    menuNode = (
      <FloatingMenu
        anchor={menu.at}
        label={t("steps.component.menuLabel", { name: nameHere(id, menu.rowId) })}
        width={252}
        testId="component-menu"
        onClose={(focusBack) => {
          closeMenu();
          if (focusBack) focusRow(menu.rowId ?? componentRowId(id));
        }}
      >
        {menuEntries({ component: id, ...(menu.rowId === undefined ? {} : { rowId: menu.rowId }) }, menu.at, closeMenu)}
      </FloatingMenu>
    );
  } else if (menu?.kind === "move" && menu.what) {
    const what = menu.what;
    const here = what.kind === "component" ? (componentOf(doc, what.id) ? parentOf(doc, componentOf(doc, what.id)!) : null) : what.ids.every((id) => componentOfBody(doc, id)?.id === componentOfBody(doc, what.ids[0]!)?.id) ? (componentOfBody(doc, what.ids[0]!)?.id ?? null) : null;
    menuNode = (
      <ComponentListMenu
        anchor={menu.at}
        label={t("steps.component.menuMoveLabel")}
        heading={t("steps.component.moveHeading", { name: movedName(t, doc, what) })}
        choices={choices}
        value={null}
        blockedOf={(id) => {
          if (id === here) return t("steps.component.menuHere");
          const inFile = what.kind === "component" ? fromFile("component.setParent", { component: what.id, parent: id }) : fromFile("component.moveBodies", { bodies: [...what.ids], component: id });
          if (inFile !== undefined) return inFile;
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
    partEntries: (part) => parts.entries(part, blocked),
    performPart: (action, part) => void parts.perform(action, part),
    prepareMove,
    runForPart: parts.run,
    showProperties: setProperties,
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
            linked={sectionOf(properties)}
            onColor={async (id, color) => (await run("component.setColor", { component: id, color })) !== null}
            onClose={() => setProperties(null)}
          />
        ) : null}
      </>
    ),
  };
}
