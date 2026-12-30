// What the tool that is on waits for, said at the upper edge of the sheet like the hints of the other tools. There too: that the kept template for new drawings is
// damaged and left unused.
import { useT } from "../../../../i18n/runtime.ts";
import { cx } from "../../../../ui/cx.ts";
import { CoordinateHint, isCoordinateTool } from "../coordinates/index.ts";
import { TemplateNotice } from "../sheet-setup/TemplateNotice.tsx";
import { viewTitle } from "../drawing-words.ts";
import type { ByHand } from "./use-by-hand.ts";

export function ByHandHint({ byHand, className }: { byHand: ByHand; className?: string }) {
  return (
    <>
      <TemplateNotice byHand={byHand} className={className} />
      <ToolHint byHand={byHand} className={className} />
    </>
  );
}

function ToolHint({ byHand, className }: { byHand: ByHand; className?: string | undefined }) {
  const t = useT();
  const { tool, points } = byHand;
  if (!tool) return null;
  // One hint per tool, so that what it holds itself starts anew with another tool.
  if (isCoordinateTool(tool)) return <CoordinateHint key={tool} byHand={byHand} tool={tool} className={className} />;
  const chip = cx(className, "flex min-h-[30px] items-center gap-3 border-l-[3px] border-l-primary px-3 py-1");
  if (tool === "sketch") {
    const { refused, drawing } = byHand;
    const view = refused && drawing?.sheets.flatMap((s) => s.views).find((v) => v.id === refused.view);
    return (
      <div className={chip} data-testid="drawing-hand-hint" data-refused={refused?.reason} role="status">
        <b className="font-semibold">{refused && view ? t(`main.drawingSheetSketch.pick.${refused.reason}`, { view: viewTitle(t, view) }) : t("main.drawingSheetSketch.pick.hint")}</b>
        <span className="text-muted">{t("main.drawingSheetSetup.hint.escape")}</span>
      </div>
    );
  }
  const first = points.length === 0;
  const key =
    tool === "chain" || tool === "baseline" ? (points.length < 2 ? "points" : "place")
    : tool === "centre" ? (first ? "centreFirst" : "centreSecond")
    : (`${tool}${first ? "Start" : "End"}` as const);
  return (
    <div className={chip} data-testid="drawing-hand-hint" role="status">
      <b className="font-semibold">{t(`main.drawingSheetSetup.hint.${key}`)}</b>
      <span className="text-muted">{t("main.drawingSheetSetup.hint.escape")}</span>
    </div>
  );
}
