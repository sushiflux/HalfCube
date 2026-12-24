// Ctrl+C and Ctrl+V wired to the main window: listens for the two keys, reads what is chosen and where the pointer is,
// runs the commands `clipboard.copy` and `clipboard.paste` (commands/builtin-clipboard.ts, where the rules are) and tells the user what happened: a line in
// the status bar for a copy and a paste, a calm notice over the view for a refusal, the marking in the view for a paste. The paste is at once, with no
// dialog and no preview; nothing follows the pointer.
//
// What the pointer decides for a body: a body surface under it (any surface, whatever the selection filters say) carries the copy; over nothing the copy goes
// to the plane parallel to the ground through the original's anchor (clipboard/place.ts). For sketch elements the pointer's point on the sketch plane is the
// target. The pointer is the last position seen over the view; a key pressed while it is elsewhere (over a bar or a dialog) pastes nothing and says so.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CommandError } from "../commands/registry.ts";
import { partBox } from "../assembly/part-box.ts";
import { applyDirection, applyPlacement, invertPlacement, type Placement } from "../assembly/placement.ts";
import { pathsOf } from "../document/active-place.ts";
import { bodyIdsOfComponent } from "../document/body-transparency.ts";
import { isProjectedId, type HalfCubeDocument } from "../document/types.ts";
import { useI18n } from "../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../model/halfcube-model.ts";
import type { ModelView } from "../model/index.ts";
import { placeNames, type PlaceRefusal } from "../model/occurrence-edit.ts";
import { occurrenceRefusalText } from "../screens/main/occurrence-text.ts";
import { copiedBox } from "./part-place.ts";
import { meshBodyOf } from "../steps/meshImport/pick-guard.ts";
import { focusZoneOf } from "../screens/main/repeat-last-model.ts";
import type { StatusMessage } from "../screens/main/use-status-line.ts";
import type { Failure } from "../screens/main/failure.ts";
import type { SketchSession } from "../screens/sketch/session.ts";
import { keysBelongToTarget, menuIsOpen } from "../ui/typing-target.ts";
import { frameOfView } from "../viewport/sketch/frame.ts";
import type { Vec3 } from "../viewport/math.ts";
import { placedFrame } from "../viewport/placed-content.ts";
import type { EntityRef, PasteTargetData, PlaneFrame, Viewport } from "../viewport/types.ts";
import type { SketchView } from "../model/index.ts";
import { clipboardKeyAction } from "./keys.ts";
import { noticeOfError, noticeOfReason, type NoticeFacts } from "./notice.ts";
import { anchorOfBox, boundsOfBox, unionBox } from "./place.ts";
import { clipboardOf } from "./store.ts";

/** How long the marking of a paste stays when nothing else happens (ms). It also goes at the next press of the mouse or of a key. */
export const MARK_MS = 2500;
/** How long a notice stays (ms), the time the status line keeps a warning. */
export const NOTICE_MS = 5000;

const OVERLAY_SELECTOR = "[data-testid='axis-navigator'],[data-overlay]";

export interface ClipboardNotice {
  id: number;
  text: string;
  /** The part it is about, set in front of the text. */
  name?: string;
}

/** A part at one of its places: its component and the ids of the occurrences on the way. */
export interface PartAt {
  component: string;
  path: string;
}

/** What a paste of a part answers. */
export interface PastedPart {
  occurrence: string;
  component: string;
  count: number;
  in: string;
  path: string;
}

export interface ClipboardOptions {
  model: HalfCubeModelImpl;
  doc: HalfCubeDocument;
  modelView: ModelView;
  viewport: Viewport | null;
  /** What is selected in the 3D view now (read when Ctrl+C arrives, never while rendering). */
  viewSelectionRef: { readonly current: readonly EntityRef[] };
  /** Makes these the selection of the view (a pasted body stays chosen). */
  select: (refs: readonly EntityRef[]) => void;
  /** Makes a step and a tree row the chosen ones in the timeline and the tree, like the end of the move dialog does. */
  selectStep: (stepId: string, treeRowId: string | null) => void;
  /** The session of the open sketch, or null. */
  sketchSession: SketchSession | null;
  sketchView: SketchView | null;
  /** A function dialog, the choice of a plane or a target is under way: the keys are theirs. */
  busy: boolean;
  /** Why nothing can be pasted at the pointer now (the bodies are not where they belong), or null. */
  pasteBlocked?: string | null;
  /** Why nothing can be copied or pasted at all (the animation workspace), or null. */
  locked?: string | null;
  /** The part whose row is chosen in the browser tree, or null. */
  partOfTree: () => PartAt | null;
  /** The one part that is chosen in the view, or null. */
  partOfView: () => PartAt | null;
  /** Where the coordinates of the view lie in those of the document; undefined where they are the same. */
  viewAt: () => Placement | undefined;
  /** A part was put in: its place becomes the chosen one. `focus`: the paste came from the tree or a menu, so the focus goes to its row. */
  onPartPlaced: (part: PastedPart, focus: boolean) => void;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
}

export interface ClipboardApi {
  /** The notice to show over the view, or null. */
  notice: ClipboardNotice | null;
  /** Says something about a part over the view, its name in front. */
  note: (name: string, text: string) => void;
  /** Says why something is not possible, the same way. */
  say: (text: string) => void;
  /** Puts a part on the clipboard, like Ctrl+C on its row. */
  copyPart: (part: PartAt) => void;
  /** Puts the copied part in beside the one it was copied from: the paste of a menu or of the tree, where no pointer says where. */
  pasteBeside: () => void;
}

/** The bodies a selection of the view stands for: a body or a face of it is the body, a component is all its bodies. Each once, in the order chosen. */
export function bodiesOfSelection(refs: readonly EntityRef[], doc: Pick<HalfCubeDocument, "components">): string[] {
  const ids: string[] = [];
  for (const ref of refs) {
    if (ref.kind === "body" || ref.kind === "face") ids.push(ref.bodyId);
    else if (ref.kind === "component") ids.push(...bodyIdsOfComponent(doc, ref.componentId));
  }
  return [...new Set(ids)];
}

/** The part Ctrl+C means: the one chosen in the view, or with nothing chosen there the one whose row is chosen in the tree. Null: copy as before. */
export const partToCopy = (refs: readonly EntityRef[], ofTree: PartAt | null, ofView: PartAt | null): PartAt | null => (refs.length === 0 ? ofTree : ofView);

type Triple = { x: number; y: number; z: number };
/** The target of a paste, read in the view, in the coordinates of the document. */
function inDocument(params: Record<string, unknown>, at: Placement | undefined): Record<string, unknown> {
  if (!at) return params;
  const by = (value: unknown, to: (p: Placement, v: Vec3) => Vec3): Triple | undefined => {
    if (value === undefined) return undefined;
    const { x, y, z } = value as Triple;
    const [a, b, c] = to(at, [x, y, z]);
    return { x: a, y: b, z: c };
  };
  const normal = by(params["normal"], applyDirection);
  return { ...params, point: by(params["point"], applyPlacement), ...(normal ? { normal } : {}) };
}

/** The marking of a part: the dashed outline of where it sits, in the coordinates of the view. */
function outline(target: PasteTargetData, at: Placement | undefined): PasteTargetData {
  const back = at && invertPlacement(at);
  const d = (v: Vec3): Vec3 => (back ? applyDirection(back, v) : v);
  return { ...target, dashed: true, at: back ? applyPlacement(back, target.at) : target.at, normal: d(target.normal), axisU: d(target.axisU), axisV: d(target.axisV) };
}

/** The focus is on a row of the browser tree and not in a field there. */
const rowOfTree = (target: EventTarget | null): boolean => target instanceof Element && target.closest("[role=tree]") !== null && !keysBelongToTarget(target);

interface Pointer {
  x: number;
  y: number;
  /** Over the bare view: inside the view area and not over one of its overlays (the navigator, a palette, a notice). */
  over: boolean;
}

export function useClipboard(options: ClipboardOptions): ClipboardApi {
  const { t } = useI18n();
  const latest = useRef({ options, t });
  useEffect(() => {
    latest.current = { options, t };
  });

  const [notice, setNotice] = useState<ClipboardNotice | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const counter = useRef(0);
  const say = useCallback((text: string, name?: string) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    counter.current += 1;
    setNotice({ id: counter.current, text, ...(name === undefined ? {} : { name }) });
    noticeTimer.current = setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);
  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  // The pointer over the view, as the last move told.
  const pointer = useRef<Pointer | null>(null);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      const over = el !== null && el.closest("[data-view-area]") !== null && el.closest(OVERLAY_SELECTOR) === null;
      pointer.current = { x: e.clientX, y: e.clientY, over };
    };
    const leave = (e: PointerEvent) => {
      // The pointer left the window.
      if (e.relatedTarget === null && pointer.current) pointer.current = { ...pointer.current, over: false };
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerout", leave, true);
    return () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerout", leave, true);
    };
  }, []);

  // The marking of a paste: set by the paste, taken away by the timer, by the next press of the mouse or of a key, and when the view changes.
  const markTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmark = useRef<(() => void) | null>(null);
  const clearMark = useCallback(() => {
    if (markTimer.current) clearTimeout(markTimer.current);
    markTimer.current = null;
    unmark.current?.();
    unmark.current = null;
  }, []);
  const mark = useCallback(
    (viewport: Viewport, target: PasteTargetData) => {
      clearMark();
      viewport.setPasteTarget(target);
      const stop = () => {
        clearMark();
      };
      const onKey = (e: KeyboardEvent) => {
        // A key that only changes what the next one means (Ctrl, Shift, Alt) does not end it, and neither does the Ctrl+V that made it (held down).
        if (e.key === "Control" || e.key === "Shift" || e.key === "Alt" || e.key === "Meta" || e.repeat) return;
        stop();
      };
      window.addEventListener("pointerdown", stop, true);
      window.addEventListener("keydown", onKey, true);
      unmark.current = () => {
        window.removeEventListener("pointerdown", stop, true);
        window.removeEventListener("keydown", onKey, true);
        viewport.setPasteTarget(null);
      };
      markTimer.current = setTimeout(stop, MARK_MS);
    },
    [clearMark],
  );
  // A view that goes away (and the window itself) takes its marking with it.
  const viewportNow = options.viewport;
  useEffect(() => () => clearMark(), [viewportNow, clearMark]);

  // A pasted body stays chosen: chosen once the shown model has it (the view drops a choice it does not know).
  const [wanted, setWanted] = useState<readonly string[] | null>(null);
  const bodies = options.modelView.bodies;
  const { select } = options;
  useEffect(() => {
    if (!wanted) return;
    if (!wanted.every((id) => bodies.some((b) => b.id === id))) return;
    const timer = setTimeout(() => {
      select(wanted.map((bodyId): EntityRef => ({ kind: "body", bodyId })));
      setWanted(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [wanted, bodies, select]);

  const factsOf = useCallback((): NoticeFacts => {
    const { options: o } = latest.current;
    return {
      content: clipboardOf(o.model.document).get(),
      sketchName: (id) => o.doc.timeline.find((f) => f.id === id)?.name ?? id,
    };
  }, []);

  const fail = useCallback(
    async (error: CommandError, title: string, code: string) => {
      const { options: o, t: tr } = latest.current;
      const facts = factsOf();
      const refusal = error.details?.["refusal"] as PlaceRefusal | undefined;
      if (facts.content?.kind === "part" && refusal !== undefined) return say(occurrenceRefusalText(tr, o.doc, refusal, facts.content.component));
      const text = noticeOfError(tr, error, facts);
      if (text !== null) return say(text);
      await o.report({ title, code, error: new Error(error.message) });
    },
    [factsOf, say],
  );

  const copyPart = useCallback(
    async (part: PartAt) => {
      const { options: o, t: tr } = latest.current;
      const answer = await o.model.commands.run("clipboard.copy", { component: part.component, place: part.path }, { source: "shortcut" });
      if (!answer.ok) return fail(answer.error, tr("steps.clipboard.failCopyTitle"), "HC-CLIP-002");
      const content = clipboardOf(o.model.document).get();
      if (content?.kind === "part") o.show({ text: tr("steps.occurrence.copied", { name: content.name }), tone: "info" });
    },
    [fail],
  );

  const copy = useCallback(async () => {
    const { options: o, t: tr } = latest.current;
    const part = o.sketchView === null ? partToCopy(o.viewSelectionRef.current, o.partOfTree(), o.partOfView()) : null;
    if (part) return copyPart(part);
    const sketching = o.sketchView !== null && o.sketchSession !== null;
    const list: string[] = sketching ? [...o.sketchSession!.getState().selection] : bodiesOfSelection(o.viewSelectionRef.current, o.doc);
    const params = sketching ? { elements: list } : { bodies: list };
    if (list.length === 0) return say(tr("steps.clipboard.noticeNothingChosen"));
    // A copy of a body is a step that works on the body, which a mesh body does not allow: said now, not when it is pasted.
    const mesh = sketching ? undefined : list.map((bodyId) => meshBodyOf(o.doc, { kind: "body", bodyId })).find((b) => b !== null);
    if (mesh) return say(tr("steps.meshImport.bodyRefused", { name: mesh.name }));
    const answer = await o.model.commands.run("clipboard.copy", params, { source: "shortcut" });
    if (!answer.ok) return fail(answer.error, tr("steps.clipboard.failCopyTitle"), "HC-CLIP-002");
    const content = clipboardOf(o.model.document).get();
    // What was copied is what the clipboard holds now: a choice may also hold dimensions, constraints and projected edges, which are not copied as elements.
    const count = content?.kind === "sketch" ? content.ids.length : list.length;
    let text: string;
    if (content?.kind === "bodies") text = content.ids.length === 1 ? tr("steps.clipboard.copiedBody", { name: content.names[0] ?? "" }) : tr("steps.clipboard.copiedBodies", { count: content.ids.length });
    else text = count === 1 ? tr("steps.clipboard.copiedElement") : tr("steps.clipboard.copiedElements", { count });
    // Projected edges of a sketch are left out of the copy; the user is told.
    const dropped = sketching && content?.kind === "sketch" && list.some((id) => isProjectedId(id));
    o.show({ text: dropped ? `${text} ${tr("steps.clipboard.projectedLeftOut")}` : text, tone: "info" });
  }, [copyPart, fail, say]);

  /** Runs the paste of a part and says what came of it; without a point it goes beside the one that was copied. */
  const pastePart = useCallback(
    async (params: Record<string, unknown>) => {
      const { options: o, t: tr } = latest.current;
      const answer = await o.model.commands.run("clipboard.paste", params, { source: "shortcut" });
      if (!answer.ok) return fail(answer.error, tr("steps.clipboard.failPasteTitle"), "HC-CLIP-001");
      const result = answer.result as PastedPart & { target?: PasteTargetData };
      o.onPartPlaced(result, params["point"] === undefined);
      if (params["point"] !== undefined && result.target && o.viewport) mark(o.viewport, outline(result.target, o.viewAt()));
      const doc = o.model.document.getSnapshot();
      say(tr("steps.occurrence.noteSame", { count: pathsOf(doc, result.component).length }), placeNames(doc).get(result.occurrence) ?? "");
    },
    [fail, mark, say],
  );
  const pasteBeside = useCallback(async () => {
    const content = clipboardOf(latest.current.options.model.document).get();
    if (content?.kind === "part") await pastePart({});
  }, [pastePart]);

  const paste = useCallback(async () => {
    const { options: o, t: tr } = latest.current;
    const facts = factsOf();
    const noticeFor = (reason: string): void => {
      const text = noticeOfReason(tr, reason, undefined, facts);
      if (text) say(text);
    };
    const content = facts.content;
    if (content === null) return noticeFor("clipboard_empty");
    const at = pointer.current;
    const viewport = o.viewport;
    if (!at?.over || !viewport) return noticeFor("not_over_view");
    const sketching = o.sketchView !== null;
    if (content.kind === "sketch" && !sketching) return noticeFor("no_open_sketch");
    if (content.kind !== "sketch" && sketching) return noticeFor("sketch_open");

    let params: Record<string, unknown>;
    if (content.kind === "sketch") {
      const frame = frameOfView(o.sketchView!);
      const hit = viewport.pointOnPlane(at.x, at.y, { origin: frame.origin, xAxis: frame.u, yAxis: frame.v });
      if (!hit) return noticeFor("no_target");
      params = { at: { x: hit.u, y: hit.v } };
    } else {
      const surface = viewport.surfaceAt(at.x, at.y);
      if (surface) {
        params = { point: { x: surface.point[0], y: surface.point[1], z: surface.point[2] }, normal: { x: surface.normal[0], y: surface.normal[1], z: surface.normal[2] } };
      } else {
        // Free space: the plane parallel to the ground through the anchor of the original. A body that is gone makes the command refuse with its reason
        // before the point is read, so any point does for it.
        const shown = o.modelView.bodies;
        const part = content.kind === "part" ? boundsOfBox(copiedBox(o.doc, content.component, content.path, partBox(o.doc, content.component, (id) => shown.find((b) => b.id === id)?.bbox))) : null;
        const ids = content.kind === "bodies" ? content.ids : [];
        const found = ids.flatMap((id) => shown.find((b) => b.id === id) ?? []);
        if (found.length !== ids.length) {
          params = { point: { x: 0, y: 0, z: 0 } };
        } else {
          const anchor = anchorOfBox(part ?? unionBox(found.map((b) => boundsOfBox(b.bbox))));
          const world = part ? o.viewAt() : undefined;
          const ground: PlaneFrame = { origin: [0, 0, anchor[2]], xAxis: [1, 0, 0], yAxis: [0, 1, 0] };
          const hit = viewport.pointOnPlane(at.x, at.y, world ? placedFrame(invertPlacement(world), ground) : ground);
          if (!hit) return noticeFor("no_target");
          params = { point: { x: hit.point[0], y: hit.point[1], z: world ? hit.point[2] : anchor[2] } };
        }
      }
    }

    // A part goes by the coordinates of the document; the view works in those of the part that is active.
    if (content.kind === "part") return pastePart(inDocument(params, o.viewAt()));
    const answer = await o.model.commands.run("clipboard.paste", params, { source: "shortcut" });
    if (!answer.ok) return fail(answer.error, tr("steps.clipboard.failPasteTitle"), "HC-CLIP-001");
    const result = answer.result as { feature?: string; bodies?: string[]; target?: PasteTargetData; chosen?: string[] };
    if (content.kind === "bodies") {
      const copies = result.bodies ?? [];
      if (result.feature) o.selectStep(result.feature, copies[0] ? `body:${copies[0]}` : null);
      if (copies.length > 0) setWanted(copies);
      if (result.target) mark(viewport, result.target);
    } else if (result.chosen) {
      o.sketchSession?.select(result.chosen);
    }
    o.show({ text: tr("steps.clipboard.pasted"), tone: "info" });
  }, [factsOf, fail, mark, pastePart, say]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { options: o } = latest.current;
      const action = clipboardKeyAction(event, {
        zone: focusZoneOf(event.target, document),
        keysBelongToTarget: keysBelongToTarget(event.target),
        inert: document.getElementById("root")?.hasAttribute("inert") ?? false,
        menuOpen: menuIsOpen(document),
        inTree: rowOfTree(event.target),
      });
      if (action === null) return;
      if (o.locked) {
        event.preventDefault();
        return o.show({ text: o.locked, tone: "warning" });
      }
      if (rowOfTree(event.target)) {
        const part = o.partOfTree();
        const ready = action === "copy" ? part !== null : clipboardOf(o.model.document).get()?.kind === "part";
        if (!ready || o.busy || o.sketchView !== null) return;
        event.preventDefault();
        void (action === "copy" ? copyPart(part!) : pasteBeside());
        return;
      }
      // A function dialog, the choice of a plane or a target is under way: the key does nothing (and keeps its usual meaning).
      if (o.busy) return;
      event.preventDefault();
      if (action !== "copy" && o.pasteBlocked) return o.show({ text: o.pasteBlocked, tone: "warning" });
      void (action === "copy" ? copy() : paste());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [copy, copyPart, paste, pasteBeside]);

  return useMemo(
    () => ({
      notice,
      note: (name, text) => say(text, name),
      say: (text) => say(text),
      copyPart: (part) => void copyPart(part),
      pasteBeside: () => void pasteBeside(),
    }),
    [notice, say, copyPart, pasteBeside],
  );
}
