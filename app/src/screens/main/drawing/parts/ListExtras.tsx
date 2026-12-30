// What the parts list says beside the sheet: the rows that are left out, with the way back.
import type { Translate } from "../../../../i18n/core.ts";
import { barLink } from "../small/FloatBar.tsx";
import type { PartsEdit } from "./use-parts.ts";

export function LeftOutRows({ t, parts, className }: { t: Translate; parts: PartsEdit; className: string }) {
  const off = parts.rows.filter((r) => r.off && r.part !== undefined);
  if (off.length === 0) return null;
  return (
    <div className={className} data-testid="drawing-left-out">
      <span className="text-muted">{t("main.drawingWorkspace.parts.leftOut")}</span>
      {off.map((row) => (
        <span key={row.key} className="inline-flex items-center gap-1">
          <span>{row.name}</span>
          <button type="button" className={barLink} data-testid="drawing-take-back" onClick={() => parts.leaveOut(row.part!, false)}>
            {t("main.drawingWorkspace.parts.takeBack")}
          </button>
        </span>
      ))}
    </div>
  );
}
