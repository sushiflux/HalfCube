// The field "as a new component" of the function dialogs: what it shows and what a tick and a typed name do. The wish itself and what OK makes of it are
// in model/new-component.ts; the frame draws the field (ui/feature-dialog, NewComponentSpec).
import { useContext, useMemo, useSyncExternalStore } from "react";
import { componentOf } from "../../document/components.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Translate } from "../../i18n/core.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { isDeepestComponent, newComponentName, newComponentNameError, newComponentWish, setNewComponentWish, subscribeNewComponentWish, type NewComponentWish } from "../../model/new-component.ts";
import { MAX_NAME_LENGTH, type NameError } from "../../model/timeline-edit.ts";
import type { NewComponentSpec } from "../../ui/feature-dialog/index.ts";
import { StepStoreContext } from "./step-store.ts";

export interface NewComponentInput {
  featureId: string | null;
  mode: "create" | "edit";
  /** The step as the dialog has it now makes a new body. */
  makesBody: boolean;
  /** Why it makes none: another result is chosen (the default), or the dialog moves the bodies instead of copying them. */
  otherwise?: "notNewBody" | "notCopy";
  /** The bodies are pieces of one that stays (a split): the step works for both and stays with it, only the pieces go to the component. */
  pieces?: boolean;
}

const ERROR_KEY = { empty: "nameEmpty", tooLong: "nameTooLong", control: "nameControl", duplicate: "nameDuplicate" } as const satisfies Record<NameError, string>;

export function newComponentSpec(t: Translate, store: DocumentStore, wish: NewComponentWish | null, input: NewComponentInput): NewComponentSpec {
  const { featureId, mode, makesBody, otherwise = "notNewBody", pieces = false } = input;
  const doc = store.getSnapshot();
  const parent = componentOf(doc, store.activeComponent)?.name ?? "";
  const tooDeep = isDeepestComponent(store);
  const mine: NewComponentWish = wish?.featureId === featureId ? wish : { featureId: featureId ?? "", wanted: false, name: null, base: t("steps.component.defaultName") };
  const name = newComponentName(store, mine);
  const error = newComponentNameError(store, name);
  const said = (e: NameError) => t(`featureDialog.newComponent.${ERROR_KEY[e]}`, { max: MAX_NAME_LENGTH, parent });
  const hint = t(pieces ? "featureDialog.newComponent.hintPieces" : "featureDialog.newComponent.hint", { parent });
  const why = mode === "edit" ? "editing" : !makesBody ? otherwise : tooDeep ? "tooDeep" : null;
  return {
    checked: mine.wanted,
    onChange: (wanted) => setNewComponentWish(store, { ...mine, wanted }),
    disabled: featureId === null || why !== null,
    tip: t(`featureDialog.newComponent.${why ?? "tip"}`),
    name,
    onName: (typed) => setNewComponentWish(store, { ...mine, name: typed }),
    problem: error === null ? null : said(error),
    hint,
    // In the dialog of an existing step the box is never ticked, so its texts need no room there.
    reserve: mode === "edit" ? [] : [hint, said("empty"), said("tooLong"), said("control"), said("duplicate")],
  };
}

/** The field for the dialog of a step, or undefined where no document is at hand (a dialog drawn on its own). */
export function useNewComponent(input: NewComponentInput): NewComponentSpec | undefined {
  const { t } = useI18n();
  const store = useContext(StepStoreContext);
  const source = useMemo(() => {
    if (!store) return { subscribe: () => () => undefined, read: () => "" };
    return {
      subscribe: (listener: () => void) => {
        const offs = [subscribeNewComponentWish(store, listener), store.subscribe(listener), store.subscribeActive(listener)];
        return () => offs.forEach((off) => off());
      },
      // What the field shows depends on all three, so any change of them draws it again.
      read: () => {
        return JSON.stringify([newComponentWish(store), store.activeComponent, store.getSnapshot().components.map((c) => [c.id, c.name, c.parent])]);
      },
    };
  }, [store]);
  useSyncExternalStore(source.subscribe, source.read, source.read);
  return store ? newComponentSpec(t, store, newComponentWish(store), input) : undefined;
}
