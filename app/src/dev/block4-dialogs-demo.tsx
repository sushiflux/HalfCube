// Dev-only demo scene (?demo=block4&dialog=<id>&variant=<name>, dev channel only): the real dialogs of the function steps (the steps) over a
// view-coloured area, each in the states a person can reach, with a made-up command that does nothing. It is for looking at the dialogs in every
// theme and language and for measuring them (nothing may move when a message comes, when a choice changes or when a value is prefilled); the
// end-to-end tests may use it, a release build never contains it.
import { useMemo, type ReactNode } from "react";
import { createEmptyDocument } from "../document/create.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import { useI18n } from "../i18n/runtime.ts";
import { PickHint } from "../ui/feature-dialog/index.ts";
import { galleryDialog, galleryDialogIds } from "./block4-dialogs/registry.tsx";

/** The document the dialogs stand over: a box (a sketch and its extrusion) and a second body, so a join has something to choose from. */
export function galleryDocument(): HalfCubeDocument {
  const empty = createEmptyDocument({ rootName: "Teil", documentId: "gallery" });
  return {
    ...empty,
    nextId: 100,
    components: [
      {
        id: "root",
        name: "Teil",
        bodies: [
          { id: "b1", name: "Körper1", createdBy: "f2", visible: true },
          { id: "b2", name: "Körper2", createdBy: "f4", visible: true },
        ],
      },
    ],
    timeline: [
      {
        id: "f1",
        type: "sketch",
        name: "Skizze1",
        component: "root",
        visible: true,
        plane: { kind: "originPlane", plane: "xy" },
        sketch: { points: [], lines: [], circles: [], constraints: [] },
      },
      { id: "f2", type: "extrude", name: "Extrusion1", component: "root", profile: { sketch: "f1", region: "l1,l2,l3,l4" }, extent: "oneSide", distance: { value: 10, unit: "mm" }, operation: "newBody", body: "b1" },
      {
        id: "f3",
        type: "sketch",
        name: "Skizze2",
        component: "root",
        visible: true,
        plane: { kind: "originPlane", plane: "xz" },
        sketch: { points: [], lines: [], circles: [], constraints: [] },
      },
      { id: "f4", type: "extrude", name: "Extrusion2", component: "root", profile: { sketch: "f3", region: "l1,l2,l3,l4" }, extent: "oneSide", distance: { value: 6, unit: "mm" }, operation: "newBody", body: "b2" },
    ],
  };
}

/** The pick hints of the kinds (?hint=<kind>): the real card beside the dialog of the gallery, for measuring that the two never overlap. */
function GalleryHint({ kind }: { kind: string }) {
  const { t } = useI18n();
  const texts: Readonly<Record<string, string>> = {
    primitive: t("steps.primitive.pickHint"),
    wall: t("steps.wall.pickHint"),
    pipe: t("steps.pipe.pickHint"),
    emboss: t("steps.emboss.pickHint"),
    loft: t("steps.loft.pickHint"),
    mirror: t("steps.mirror.pickHint"),
    revolve: t("steps.revolve.pickHint"),
    sweep: t("steps.sweep.pickHint"),
    thicken: t("steps.thicken.pickHint"),
    thread: t("steps.thread.pickHint"),
  };
  return (
    <>
      <PickHint testId="demo-pick-hint" glyph="fnExtrude" text={texts[kind] ?? ""} keyLabel="Esc" />
      {/* Stands in for the controls of the view (Home, opposite side and the axis navigator, 128 px) at the top right, which the real view draws. */}
      <div data-testid="view-controls-0" className="pointer-events-none absolute top-3 right-3 h-[128px] w-[170px] border border-dashed border-line" />
    </>
  );
}

export function DemoBlock4Dialogs() {
  const { language } = useI18n();
  const doc = useMemo(() => galleryDocument(), []);
  const query = new URLSearchParams(location.search);
  const dialog = query.get("dialog") ?? galleryDialogIds[0] ?? "";
  const variant = query.get("variant") ?? "";
  const node: ReactNode = galleryDialog(dialog, variant, { doc, language });
  return (
    <div className="flex h-full flex-col bg-bg text-fg" data-testid="demo-block4" data-dialog={dialog} data-variant={variant}>
      <div className="relative min-h-0 flex-1 bg-viewport" data-testid="demo-view">
        {node}
        {query.get("hint") ? <GalleryHint kind={query.get("hint") ?? ""} /> : null}
      </div>
    </div>
  );
}
