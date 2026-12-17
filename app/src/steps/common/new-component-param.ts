// The parameter `newComponent` of the commands that make a body: what the check box "as a new component" of the dialogs does, for scripts and tests. The
// step and its component are one undo step (model/new-component.ts, commitStep).
import { optional, string } from "../../commands/params.ts";
import { fail, failParams, type CommandContext } from "../../commands/registry.ts";
import { i18n } from "../../i18n/runtime.ts";
import { componentOfNewBodies, isDeepestComponent, newComponentNameError, setNewComponentWish } from "../../model/new-component.ts";
import type { NameError } from "../../model/timeline-edit.ts";

export const newComponentParam = optional(
  string({
    description:
      "Name of a new component for the body, made below the active component in the same undo step; the step and the sketches nothing else needs go along. Different from the components beside it, at most 64 characters. Only for a step that makes a new body. Absent: the active component.",
  }),
);

const NAME_PROBLEM: Readonly<Record<NameError, string>> = {
  empty: "The name of the new component is empty.",
  tooLong: "The name of the new component is too long.",
  control: "The name of the new component has a line break or another control character.",
  duplicate: "Another component below the active one already has this name.",
};

/**
 * Checks the parameter before the command starts its editor, and answers how to commit with it: `into(editor, commit)` is `commit(editor)`, with the
 * component and its id in the answer when one is asked for.
 */
export function newComponentFor(ctx: CommandContext, name: string | undefined, makesBody: boolean) {
  if (name !== undefined) {
    if (!makesBody) failParams([{ path: "newComponent", message: "Only a step that makes a new body can put it into a new component.", code: "notAllowed" }]);
    if (isDeepestComponent(ctx.store)) fail("refused", "No component can be made below the active one: it lies as deep as components can.", { reason: "too_deep" });
    const error = newComponentNameError(ctx.store, name);
    if (error) failParams([{ path: "newComponent", message: NAME_PROBLEM[error], code: `name_${error}` }]);
  }
  return async <E extends { readonly featureId: string }, R extends object>(editor: E, commit: (editor: E) => Promise<R>): Promise<R & { component?: string }> => {
    if (name === undefined) return commit(editor);
    setNewComponentWish(ctx.store, { featureId: editor.featureId, wanted: true, name, base: i18n.getState().t("steps.component.defaultName") });
    try {
      const answer = await commit(editor);
      const component = componentOfNewBodies(ctx.store, editor.featureId);
      return component === null ? answer : { ...answer, component };
    } finally {
      setNewComponentWish(ctx.store, null);
    }
  };
}
