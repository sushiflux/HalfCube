// Ctrl+C and Ctrl+V wired to the main window (decisions E121 and E130): listens for the two keys, reads what is chosen and where the pointer is,
// runs the commands `clipboard.copy` and `clipboard.paste` (commands/builtin-clipboard.ts, where the rules are) and tells the user what happened: a line in
// the status bar for a copy and a paste, a calm notice over the view for a refusal, the marking of E130 in the view for a paste. The paste is at once, with no
// dialog and no preview; nothing follows the pointer.
//
// What the pointer decides for a body: a body surface under it (any surface, whatever the selection filters say) carries the copy; over nothing the copy goes
// to the plane parallel to the ground through the original's anchor (clipboard/place.ts). For sketch elements the pointer's point on the sketch plane is the
// target. The pointer is the last position seen over the view; a key pressed while it is elsewhere (over a bar or a dialog) pastes nothing and says so.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CommandError } from "../commands/registry.ts";
import { isProjectedId, type HalfCubeDocument } from "../document/types.ts";
import { useI18n } from "../i18n/runtime.ts";
import type { HalfCubeModelImpl } from "../model/halfcube-model.ts";
import type { ModelView } from "../model/index.ts";
import { meshBodyOf } from "../steps/meshImport/pick-guard.ts";
import { focusZoneOf } from "../screens/main/repeat-last-model.ts";
import type { StatusMessage } from "../screens/main/use-status-line.ts";
import type { Failure } from "../screens/main/failure.ts";
import type { SketchSession } from "../screens/sketch/session.ts";
import { keysBelongToTarget, menuIsOpen } from "../ui/typing-target.ts";
import { frameOfView } from "../viewport/sketch/frame.ts";
import type { EntityRef, PasteTargetData, Viewport } from "../viewport/types.ts";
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
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => Promise<void>;
}

export interface ClipboardApi {
  /** The notice to show over the view, or null. */
  notice: ClipboardNotice | null;
}

/** The bodies a selection of the view stands for: a body or a face of it is the body, a component is all its bodies. Each once, in the order chosen. */
export function bodiesOfSelection(refs: readonly EntityRef[], doc: Pick<HalfCubeDocument, "components">): string[] {
  const ids: string[] = [];
  for (const ref of refs) {
    if (ref.kind === "body" || ref.kind === "face") ids.push(ref.bodyId);
    else if (ref.kind === "component") ids.push(...(doc.components.find((c) => c.id === ref.componentId)?.bodies.map((b) => b.id) ?? []));
  }
  return [...new Set(ids)];
}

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
  const say = useCallback((text: string) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    counter.current += 1;
    setNotice({ id: counter.current, text });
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
      const text = noticeOfError(tr, error, factsOf());
      if (text !== null) return say(text);
      await o.report({ title, code, error: new Error(error.message) });
    },
    [factsOf, say],
  );

  const copy = useCallback(async () => {
    const { options: o, t: tr } = latest.current;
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
  }, [fail, say]);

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
    if (content.kind === "bodies" && sketching) return noticeFor("sketch_open");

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
        const found = content.ids.flatMap((id) => shown.find((b) => b.id === id) ?? []);
        if (found.length !== content.ids.length) {
          params = { point: { x: 0, y: 0, z: 0 } };
        } else {
          const anchor = anchorOfBox(unionBox(found.map((b) => boundsOfBox(b.bbox))));
          const hit = viewport.pointOnPlane(at.x, at.y, { origin: [0, 0, anchor[2]], xAxis: [1, 0, 0], yAxis: [0, 1, 0] });
          if (!hit) return noticeFor("no_target");
          params = { point: { x: hit.point[0], y: hit.point[1], z: anchor[2] } };
        }
      }
    }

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
  }, [factsOf, fail, mark, say]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { options: o } = latest.current;
      const action = clipboardKeyAction(event, {
        zone: focusZoneOf(event.target, document),
        keysBelongToTarget: keysBelongToTarget(event.target),
        inert: document.getElementById("root")?.hasAttribute("inert") ?? false,
        menuOpen: menuIsOpen(document),
      });
      if (action === null) return;
      // A function dialog, the choice of a plane or a target is under way: the key does nothing (and keeps its usual meaning).
      if (o.busy) return;
      event.preventDefault();
      void (action === "copy" ? copy() : paste());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [copy, paste]);

  return useMemo(() => ({ notice }), [notice]);
}
