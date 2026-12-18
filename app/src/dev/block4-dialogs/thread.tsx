// The thread dialog of the gallery: a bolt and a hole, the size list, a partial thread and a face that is gone.
import { usesDecimalComma } from "../../i18n/registry.ts";
import { chosenOf, defaultForm, putSize, type ThreadForm } from "../../steps/thread/form.ts";
import type { ThreadCommand, ThreadState } from "../../steps/thread/command.ts";
import { ThreadPanel } from "../../steps/thread/ThreadPanel.tsx";
import { noopCommand, type GalleryContext, type GalleryVariants } from "./registry.tsx";

function panel(ctx: GalleryContext, options: { internal?: boolean; form?: Partial<ThreadForm>; face?: boolean; extra?: Partial<ThreadState> } = {}) {
  const comma = usesDecimalComma(ctx.language);
  const size = chosenOf("M6");
  let form = defaultForm({ settings: ctx.doc.settings, decimalComma: comma });
  if (size) form = putSize(form, size, { settings: ctx.doc.settings, decimalComma: comma });
  form = { ...form, ...options.form };
  const state: ThreadState = {
    phase: "dialog",
    mode: "create",
    featureId: null,
    name: null,
    face: options.face === false ? null : { body: "b1", face: "f2:side0" },
    cylinder: options.face === false ? null : { diameter: 6, internal: options.internal === true, length: 18 },
    internal: options.internal === true,
    keptFit: null,
    form,
    applied: null,
    sizeTyped: false,
    errors: [],
    touched: false,
    invalid: null,
    pending: false,
    confirming: false,
    failure: null,
    ...options.extra,
  };
  return <ThreadPanel command={noopCommand<ThreadCommand>()} state={state} doc={ctx.doc} />;
}

export const threadVariants: GalleryVariants = {
  bolt: (ctx) => panel(ctx),
  hole: (ctx) => panel(ctx, { internal: true }),
  partial: (ctx) => panel(ctx, { form: { full: false } }),
  modelled: (ctx) => panel(ctx, { form: { modelled: true } }),
  noFace: (ctx) => panel(ctx, { face: false, extra: { invalid: { kind: "noFace" } } }),
};
