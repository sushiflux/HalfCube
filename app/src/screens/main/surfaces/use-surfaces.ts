// The surfaces of the render workspace: what is chosen now and what choosing does. Every choice is stored at once as one undo step, one after the other in the order of
// the clicks (a surface with pictures takes a moment to load); a drag is shown by the editor of surfaces and stored when it ends.
import { useMemo, useSyncExternalStore } from "react";
import type { CommandResult } from "../../../commands/registry.ts";
import { findAppearance } from "../../../document/materials.ts";
import type { HalfCubeDocument } from "../../../document/types.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import { shippedLibrary } from "../../../materials/shipped.ts";
import { glowOfTarget, settingsOfTarget, sizeRange, type SurfaceSettings, type TargetGlow } from "../../../materials/surface-edit.ts";
import { netSurfaceText } from "../../../net-surfaces/problem.ts";
import { linkedText } from "../../../model/linked-text.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import type { EntityRef } from "../../../viewport/types.ts";
import { choiceOf, currentChoice, documentValue, nameOfChoice, targetCount, targetOfAppearance, type AppearanceTargetSet } from "../appearance-model.ts";
import { useDocument, useModelView } from "../hooks.ts";
import type { TreeTarget } from "../material-model.ts";
import { useDesk } from "../render/hooks.ts";
import type { RenderDesk } from "../render/render-desk.ts";
import { sameSettings, startSettings, type PatternRange, type SharedSettings } from "./pattern-model.ts";
import type { NetOffer } from "./net-model.ts";
import { marksOf, surfaceKeyOf } from "./surface-catalogue.ts";
import { failedCommand, nameOfFile, otherFailure, refusedPicture, type SurfaceFailure } from "./surface-failure.ts";
import { commandTarget, editTargetOf, linkedRefusalOf } from "./surface-target.ts";
import { shippedSurface, shippedText } from "../../../materials/shipped-surfaces.ts";

/** What a slider or a choice of the light sets. */
export interface GlowValue {
  color?: string;
  strength?: number;
}

/** Every size there can be, for a target without one picture to measure by. */
const ANY_SIZE: PatternRange = { min: 0.1, max: 10_000 };

export interface Surfaces {
  doc: HalfCubeDocument;
  /** The document with the drag in it. */
  shown: HalfCubeDocument;
  target: AppearanceTargetSet;
  marks: ReadonlySet<string>;
  values: SharedSettings | null;
  range: PatternRange;
  /** Why nothing can be chosen now. */
  blocked: string | null;
  failure: SurfaceFailure | null;
  dismiss: () => void;
  choose: (value: string) => void;
  takeFile: (file: File) => void;
  preview: (change: Partial<SurfaceSettings>) => void;
  commit: (change: Partial<SurfaceSettings>) => void;
  cancel: () => void;
  reset: (() => void) | null;
  /** The light of the target, with the drag in it; null: nothing is chosen. */
  glow: TargetGlow | null;
  /** Lets the whole target give off light, or stops it. */
  switchGlow: (on: boolean) => void;
  previewGlow: (change: GlowValue) => void;
  commitGlow: (change: GlowValue) => void;
  /** Surfaces from the net; null: not on this page. */
  net: NetOffer | null;
  /** Takes a surface that nothing uses out of the project, as one undo step. */
  remove: (id: string) => void;
}

export function useSurfaces(model: HalfCubeModelImpl, selection: readonly EntityRef[], tree: TreeTarget | null, desk: RenderDesk): Surfaces {
  const { t, language } = useI18n();
  const doc = useDocument(model), { bodies } = useModelView(model), editor = model.surfaceEditor;
  useSyncExternalStore(editor.subscribe, editor.getState);
  const shown = editor.shown(doc);
  const target = useMemo(() => targetOfAppearance(doc, selection, tree, bodies), [doc, selection, tree, bodies]);
  const { surfaceFailure: failure } = useDesk(desk);
  const setFailure = (next: SurfaceFailure | null): void => desk.setSurfaceFailure(next);
  /** A change of what the picture will look like: the model comes back, because it shows it. */
  const onChange = (): void => desk.show(null);
  const value = currentChoice(doc, target);
  const marks = useMemo(() => marksOf(doc, value), [doc, value]);
  const edit = useMemo(() => editTargetOf(target), [target]);
  const values = useMemo(() => (edit ? settingsOfTarget(shown, edit) : null), [shown, edit]);
  const glow = useMemo(() => (edit ? glowOfTarget(shown, edit) : null), [shown, edit]);
  const single = value.startsWith("doc:") ? findAppearance(doc, value.slice(4)) : undefined;
  const linked = linkedRefusalOf(model, doc, target);
  const blocked = targetCount(target) === 0 ? t("steps.appearance.hintNothing") : linked ? linkedText(t, linked) : null;

  /** The project of the click is still the open one. */
  const stillOpen = (): boolean => model.document.getSnapshot().documentId === doc.documentId;
  const after = (name: string, work: () => Promise<CommandResult | SurfaceFailure | null>, changesLook = true): void => {
    if (changesLook) onChange();
    setFailure(null);
    desk.inTurn(async () => {
      if (!stillOpen()) return;
      try {
        const answer = await work();
        if (answer === null || !stillOpen()) return;
        if ("headline" in answer) setFailure(answer);
        else if (!answer.ok) setFailure(failedCommand(t, language, name, answer.error));
      } catch (error) {
        if (stillOpen()) setFailure(otherFailure(t, error instanceof Error ? error.message : String(error)));
      }
    });
  };
  const run = (id: string, params: object): Promise<CommandResult> => model.commands.run(id, { ...commandTarget(target), ...params }, { source: "ui" });

  const { netSurfaces } = model;
  const targetBodies = target.mode === "faces" ? [target.bodyId] : target.bodyIds;
  /** Something else was chosen for a part a surface is still being downloaded for: that one is not wanted any more. */
  const insteadOfNet = (): void => {
    if (netSurfaces.getState().loading && desk.waitsFor(targetBodies)) netSurfaces.cancelLoad();
  };
  // The part is the one that was chosen at the click, whatever is chosen when the pictures are there. Not in turn with the others: a second click takes the place of the first.
  const takeFromNet: NetOffer["onTake"] = (find) => {
    if (blocked !== null || !edit) return;
    onChange();
    setFailure(null);
    desk.waitFor(targetBodies);
    void netSurfaces.put(edit, find).then((answer) => {
      if (answer.kind === "refused") setFailure(refusedPicture(t, language, find.name, answer.refused));
      else if (answer.kind === "failed") setFailure(netSurfaceText(t, answer.error));
      else if (answer.kind === "done" && !answer.result.ok) setFailure(failedCommand(t, language, find.name, answer.result.error));
    });
  };

  const start = single ? startSettings(single) : null;
  return {
    doc,
    shown,
    target,
    marks,
    values,
    range: single?.texture ? sizeRange(single.texture) : ANY_SIZE,
    blocked,
    failure,
    dismiss: () => setFailure(null),
    choose: (chosen) => {
      if (blocked !== null) return;
      insteadOfNet();
      const key = surfaceKeyOf(chosen), choice = choiceOf(chosen), shipped = key === null ? undefined : shippedSurface(key);
      const name = shipped ? shippedText(shipped.name, language) : nameOfChoice(doc, shippedLibrary(), chosen, language);
      if (key !== null) after(name, () => run("body.setSurface", { surface: key, language }));
      else if (choice?.from === "none") after(name, () => run("body.setSurface", { none: true }));
      else if (choice?.from === "document") after(name, () => run("body.setSurface", { appearance: choice.id }));
      else if (choice?.from === "library") after(name, () => run("body.setAppearance", { library: choice.key, language }));
    },
    takeFile: (file) => {
      if (blocked !== null || !edit) return;
      insteadOfNet();
      after(file.name, async () => {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const answer = stillOpen() ? await editor.useOwnPicture(edit, bytes, nameOfFile(file.name)) : null;
        if (answer === null) return null;
        return answer.taken ? refusedPicture(t, language, file.name, answer.taken) : answer.result;
      });
    },
    preview: (change) => {
      if (!edit || blocked !== null) return;
      onChange();
      editor.preview(edit, change);
    },
    commit: (change) => {
      if (!edit || blocked !== null) return;
      const refused = editor.preview(edit, change);
      if (refused) {
        editor.cancel();
        setFailure(otherFailure(t, refused.reason === "invalid" ? `${refused.path} ${refused.text}` : refused.reason));
        return;
      }
      // Fixed now, for this part, though it may have to wait until a surface before it is loaded.
      const store = editor.release();
      if (store) after("", store);
    },
    cancel: () => editor.cancel(),
    glow,
    switchGlow: (on) => {
      if (blocked !== null) return;
      insteadOfNet();
      const had = glow && on ? { ...(glow.color === undefined ? {} : { color: glow.color }), ...(glow.strength === undefined ? {} : { strength: glow.strength }) } : {};
      after("", () => run("body.setGlow", { on, language, ...had }));
    },
    previewGlow: (change) => {
      if (!edit || blocked !== null) return;
      onChange();
      editor.previewGlow(edit, { on: true, onlyGlowing: true, ...change });
    },
    commitGlow: (change) => {
      if (!edit || blocked !== null) return;
      const refused = editor.previewGlow(edit, { on: true, onlyGlowing: true, ...change });
      if (refused) {
        editor.cancel();
        setFailure(otherFailure(t, refused.reason === "invalid" ? `${refused.path} ${refused.text}` : refused.reason));
        return;
      }
      const store = editor.release();
      if (store) after("", store);
    },
    reset: start && values && !sameSettings(start, values) && blocked === null && edit ? () => after("", () => run("body.setSurface", { ...start })) : null,
    net: netSurfaces.available
      ? {
          finder: netSurfaces,
          loader: netSurfaces,
          valueOf: ({ id }) => {
            const own = netSurfaces.inProject(doc, id);
            return own === null ? null : documentValue(own);
          },
          inProject: ({ id }) => netSurfaces.inProject(doc, id) !== null,
          onTake: takeFromNet,
        }
      : null,
    remove: (id) => after(findAppearance(doc, id)?.name ?? "", () => model.commands.run("appearance.delete", { appearance: id }, { source: "ui" }), false),
  };
}
