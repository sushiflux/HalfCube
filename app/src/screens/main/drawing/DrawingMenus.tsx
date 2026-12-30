// The menus under the tools of the drawing tab: the paper, the scale of all views and the layout of the automatic dimensions.
import { useMemo } from "react";
import type { Drawing } from "../../../document/types.ts";
import { SCALES } from "../../../drawing/paper.ts";
import { buildScene } from "../../../drawing/scene.ts";
import type { SheetInput } from "../../../drawing/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../../model/halfcube-model.ts";
import { FloatingMenu, MenuHeading, MenuItem, MenuNote, MenuSeparator } from "../../../ui/FloatingMenu.tsx";
import { Glyph } from "../../../ui/Glyph.tsx";
import type { DrawingEdit } from "./edit/use-drawing-edit.ts";
import { PaperPopover } from "./sheet-setup/PaperPopover.tsx";
import { ScalePopover } from "./sheet-setup/ScalePopover.tsx";
import { sheetRunner } from "./sheet-setup/sheet-run.ts";
import type { DrawingController, DrawingMenu } from "./use-drawing-workspace.ts";
import { ViewsMenu } from "./views/ViewsMenu.tsx";

const WAYS: readonly Drawing["way"][] = ["base", "chain", "table"];
/** The tool a menu belongs to and its group in the row. In a narrow row the tool is an entry of the menu under the name of its group and has no button. */
const TOOL: Readonly<Record<DrawingMenu, { tool: string; group: "sheet" | "measures" }>> = {
  paper: { tool: "drawingPaper", group: "sheet" },
  scale: { tool: "drawingScale", group: "sheet" },
  way: { tool: "drawingAuto", group: "measures" },
  views: { tool: "drawingViews", group: "sheet" },
};
const testId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

/** The largest usual scale at which the sheet as it is holds everything, or null: nothing does, or it cannot be said yet. */
function largestFitting(input: SheetInput | null): number | null {
  if (!input) return null;
  try {
    const scene = buildScene({ ...input, sheet: { ...input.sheet, scale: undefined } });
    if (scene.warnings.some((w) => w.kind === "doesNotFit")) return null;
    return SCALES.findIndex((s) => s.paper === scene.scale.paper && s.model === scene.scale.model);
  } catch {
    return null;
  }
}

export function DrawingMenus({ t, model, drawing: controller, edit }: { t: Translate; model: HalfCubeModelImpl; drawing: DrawingController; edit: DrawingEdit }) {
  const { menu, sheet, drawing, state, closeMenu } = controller;
  const input = state.input;
  const best = useMemo(() => (menu === "scale" ? largestFitting(input) : null), [menu, input]);
  if (!menu || !sheet || !drawing) return null;
  const button = testId(`tool-${TOOL[menu].tool}`) ?? testId(`toolgroup-${TOOL[menu].group}-menu`);
  if (!button) return null;
  const close = (focusBack: boolean) => {
    closeMenu();
    if (focusBack) button.focus();
  };
  const pick = (run: () => void) => () => {
    close(true);
    run();
  };

  /** The paper as it lies: "A3 quer", "A4 hoch". */
  const paperName = (paper: Drawing["sheets"][number]["paper"]) => t(sheet.landscape ? "main.drawingWorkspace.paper.landscape" : "main.drawingWorkspace.paper.portrait", { paper });

  if (menu === "paper") return <PaperPopover anchor={button} drawing={drawing} sheet={sheet} run={sheetRunner(model, t, drawing.id, sheet.id)} onClose={close} />;
  if (menu === "scale") {
    return <ScalePopover anchor={button} shown={state.scene?.scale} largest={best === null ? null : SCALES[best]!} paper={paperName(sheet.paper)} run={sheetRunner(model, t, drawing.id, sheet.id)} onClose={close} />;
  }

  if (menu === "views") {
    return <ViewsMenu t={t} button={button} edit={edit} sheet={sheet} single={(input?.answers.bodies.length ?? 0) < 2} onClose={close} />;
  }

  return (
    <FloatingMenu anchor={{ el: button }} label={t("main.drawingWorkspace.auto.label")} width={320} testId="drawing-way-menu" onClose={close}>
      <MenuHeading>{t("main.drawingWorkspace.auto.heading")}</MenuHeading>
      {WAYS.map((way) => (
        <MenuItem
          key={way}
          role="menuitemradio"
          checked={drawing.way === way}
          initial={drawing.way === way}
          label={t(`main.drawingWorkspace.auto.${way}`)}
          hint={t(`main.drawingWorkspace.auto.${way}Note`)}
          icon={<Glyph name="autoDimensions" />}
          testId={`drawing-way-${way}`}
          onSelect={pick(() => controller.setWay(way))}
        />
      ))}
      <MenuSeparator />
      <MenuItem label={t("main.drawingWorkspace.auto.renew")} hint={t("main.drawingWorkspace.auto.renewNote")} icon={<Glyph name="refresh" />} testId="drawing-renew" onSelect={pick(controller.renew)} />
      <MenuNote>{t("main.drawingWorkspace.auto.back")}</MenuNote>
    </FloatingMenu>
  );
}
