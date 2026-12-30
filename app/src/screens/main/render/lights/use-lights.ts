// The lights of the document as the list and the handles work with them: the values with the drag in them, and what is done with them. A drag shows at once and is
// stored when it ends; everything is one undo step.
import { useMemo, useSyncExternalStore } from "react";
import { commandErrorText } from "../../../../commands/common.ts";
import type { CommandError, CommandResult } from "../../../../commands/registry.ts";
import { freeLightName, lightGroupsOf } from "../../../../document/lights.ts";
import { lockedPart } from "../../../../document/link-lock.ts";
import type { HalfCubeDocument, LightGroupMember } from "../../../../document/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { useI18n } from "../../../../i18n/runtime.ts";
import { gradientColours, lightList, type LampValues, type LightChange, type LightEntry, type LightList } from "../../../../lights/index.ts";
import type { BodyView } from "../../../../model/editors.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import { linkedText } from "../../../../model/linked-text.ts";
import type { SurfaceFailure } from "../../surfaces/surface-failure.ts";
import type { GlowValue } from "../../surfaces/use-surfaces.ts";
import { useDocument, useModelView } from "../../hooks.ts";
import type { RenderDesk } from "../render-desk.ts";
import type { LightDeskState } from "./light-desk.ts";
import { chosenLights, groupKey, withoutDraft, type ChosenLights } from "./light-model.ts";

/** What a command of the lights answers. */
interface Answer {
  id?: string;
  fixed?: boolean;
  skipped?: number;
}

export interface LightActions {
  /** Shows a value on the way. */
  preview: (change: LightChange) => void;
  /** Stores a value as one undo step; what the command answered, null when it failed or nothing was to do. */
  commit: (change: LightChange) => Promise<Answer | null>;
  /** Takes a drag back. */
  cancel: () => void;
  setOn: (light: LightEntry, on: boolean) => void;
  setGroupOn: (group: string, on: boolean) => void;
  /** Brightness and colour of one light. */
  previewValue: (light: LightEntry, value: GlowValue) => void;
  commitValue: (light: LightEntry, value: GlowValue) => void;
  setLamp: (lamp: string, values: LampValues) => void;
  previewLamp: (lamp: string, values: LampValues) => void;
  rename: (key: string, name: string) => void;
  remove: (lamps: readonly string[], name: string) => void;
  /** A new group of these, unfolded, with its name ready to be typed over. */
  makeGroup: (members: readonly LightGroupMember[]) => void;
  intoGroup: (group: string, members: readonly LightGroupMember[]) => void;
  leaveGroup: (members: readonly LightGroupMember[]) => void;
  dissolve: (group: string) => void;
}

export interface Lights {
  /** As it is stored, and with what is being dragged. */
  doc: HalfCubeDocument;
  shown: HalfCubeDocument;
  bodies: ReadonlyMap<string, BodyView>;
  list: LightList;
  /** The colours the gradients of the groups give, by the key of the light. */
  colours: ReadonlyMap<string, string>;
  state: LightDeskState;
  chosen: ChosenLights;
  /** Why a light cannot be changed: it belongs to a part from a file; null: it can. */
  lockedText: (id: string) => string | null;
  actions: LightActions;
}

export const useLightDesk = (desk: RenderDesk): LightDeskState => useSyncExternalStore(desk.lights.subscribe, desk.lights.getState);

function failureOf(t: Translate, error: CommandError): SurfaceFailure {
  return { code: "HC-LAMP-001", headline: t("main.lights.failed"), details: [{ kind: "text", text: t("main.lights.failedText") }, { kind: "code", text: commandErrorText(t, error) }] };
}

export function useLights(model: HalfCubeModelImpl, desk: RenderDesk): Lights {
  const { t, language } = useI18n();
  const doc = useDocument(model), view = useModelView(model), { lightEditor } = model;
  const shown = useSyncExternalStore(lightEditor.subscribe, () => lightEditor.shown(model.document.getSnapshot()));
  const state = useLightDesk(desk);
  const bodies = useMemo(() => new Map(view.bodies.map((b) => [b.id, b])), [view.bodies]);
  const list = useMemo(() => withoutDraft(lightList(shown, bodies, (id) => lockedPart(shown, id) !== null), doc), [shown, bodies, doc]);
  const colours = useMemo(() => gradientColours(shown, bodies).lights, [shown, bodies]);
  const chosen = useMemo(() => chosenLights(list, state.chosen), [list, state.chosen]);

  const actions = useMemo((): LightActions => {
    const { lights } = desk;
    const took = (answer: CommandResult): Answer | null => {
      if (!answer.ok) {
        lights.fail(failureOf(t, answer.error));
        return null;
      }
      const result = (answer.result ?? {}) as Answer;
      if (result.fixed) lights.say({ text: t("main.lights.fixed"), tone: "info" });
      if (result.skipped) lights.say({ text: result.skipped === 1 ? t("main.lights.skippedOne") : t("main.lights.skipped", { count: result.skipped }), tone: "info" });
      return result;
    };
    const run = async ({ command, params }: LightChange): Promise<Answer | null> => {
      // The model comes back, because it shows what changes.
      desk.show(null);
      lights.fail(null);
      return took(await model.commands.run(command, params, { source: "ui" }));
    };
    const preview = (change: LightChange): void => {
      desk.show(null);
      lightEditor.preview(change);
    };
    const commit = async (change: LightChange): Promise<Answer | null> => {
      desk.show(null);
      if (lightEditor.preview(change) !== null) {
        // It cannot be done: the command says why.
        lightEditor.cancel();
        return run(change);
      }
      lights.fail(null);
      const answer = await lightEditor.commit();
      return answer && took(answer);
    };
    const value = (light: LightEntry, v: GlowValue): LightChange => ({ command: "light.set", params: { members: [light.member], ...v, language } });
    return {
      preview,
      commit,
      cancel: () => lightEditor.cancel(),
      setOn: (light, on) => void run({ command: "light.set", params: { members: [light.member], on, language } }),
      setGroupOn: (group, on) => void run({ command: "lightGroup.set", params: { group, on } }),
      previewValue: (light, v) => preview(value(light, v)),
      commitValue: (light, v) => void commit(value(light, v)),
      previewLamp: (lamp, values) => preview({ command: "lamp.set", params: { lamps: [lamp], ...values } }),
      setLamp: (lamp, values) => void commit({ command: "lamp.set", params: { lamps: [lamp], ...values } }),
      rename: (key, name) => {
        lights.rename(null);
        const id = key.slice(key.indexOf(":") + 1);
        void run(key.startsWith("group:") ? { command: "lightGroup.rename", params: { group: id, name } } : { command: "lamp.rename", params: { lamp: id, name } });
      },
      remove: (lamps, name) => {
        if (lamps.length === 0) return;
        void run({ command: "lamp.delete", params: { lamps } }).then((done) => {
          if (done === null) return;
          lights.clear();
          if (name !== "") lights.say({ text: t("main.lights.removed", { name }), tone: "info" });
        });
      },
      makeGroup: (members) => {
        const name = freeLightName(lightGroupsOf(model.document.getSnapshot()), t("main.lights.group"));
        void run({ command: "lightGroup.create", params: { name, members } }).then((done) => {
          if (done?.id === undefined) return;
          lights.choose(groupKey(done.id));
          lights.rename(groupKey(done.id));
        });
      },
      intoGroup: (group, members) => void run({ command: "lightGroup.add", params: { group, members } }),
      leaveGroup: (members) => void run({ command: "lightGroup.remove", params: { members } }),
      dissolve: (group) => void run({ command: "lightGroup.delete", params: { group } }).then((done) => {
          if (done) lights.clear();
        }),
    };
  }, [model, desk, lightEditor, t, language]);

  return {
    doc,
    shown,
    bodies,
    list,
    colours,
    state,
    chosen,
    lockedText: (id) => {
      const refusal = lockedPart(doc, id);
      return refusal && linkedText(t, refusal);
    },
    actions,
  };
}
