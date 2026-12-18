// The properties of a face group entry: the bodies it colours, the angle of a crease, and the list of the groups with their number, colour and area.
import { useI18n, useT } from "../../i18n/runtime.ts";
import { localeOf } from "../../i18n/registry.ts";
import { measuredNumber, measuredUnit } from "../../document/measured.ts";
import { bodyNameOf } from "../../screens/main/view-bridge.ts";
import { groupColours, inkOn } from "../../theme/group-colours.ts";
import { useTheme } from "../../theme/runtime.ts";
import { BodiesTargetRow, NumberRow } from "../common/rows.tsx";
import { firstBodies } from "../common/targets.ts";
import { defineAnalysisUi, type AnalysisRowsProps } from "../ui-types.ts";
import type { MeshGroupsFacts } from "./content.ts";

type Props = AnalysisRowsProps<"meshFaceGroups">;

const CREASE_RULE = { kind: "angle", min: 0, max: 180 } as const;

function GroupsTarget(props: Props) {
  return <BodiesTargetRow {...props} choices={["component", "all", "bodies"]} startBodies={firstBodies(props.doc, props.view, 1, (b) => b.kind === "mesh")} />;
}

function GroupsSettings(props: Props) {
  const t = useT();
  return <NumberRow props={props} label={t("main.analysis.meshFaceGroups.crease")} rule={CREASE_RULE} value={props.entry.creaseDeg} testId="analysis-mesh-crease" onValue={(creaseDeg) => void props.onSettings({ creaseDeg })} />;
}

/** The list of the groups. It scrolls with the rest of the properties (one scroll area, AnalysisProperties.tsx). */
function GroupsList({ status, doc, decimalComma }: Props) {
  const { t, language } = useI18n();
  const { theme, mode } = useTheme();
  const facts = status.facts as MeshGroupsFacts | undefined;
  if (!facts) return null;
  const colours = groupColours(theme, mode);
  const count = (n: number) => new Intl.NumberFormat(localeOf(language)).format(n);
  return (
    <div className="border-t border-line px-3.5 pt-2 pb-1.5" data-testid="analysis-mesh-groups" data-state={status.state} data-groups={facts.groups}>
      <div className="flex h-6 items-center justify-between">
        <span className="text-[12px] font-semibold">{t("main.analysis.meshFaceGroups.list")}</span>
        <span className="text-[11.5px] text-muted">
          {facts.groups > facts.rows.length ? t("main.analysis.meshFaceGroups.countOf", { shown: count(facts.rows.length), n: count(facts.groups) }) : count(facts.groups)}
        </span>
      </div>
      <div role="list" aria-label={t("main.analysis.meshFaceGroups.list")}>
        {facts.rows.map((row) => {
          const colour = colours[(row.number - 1) % colours.length]!;
          return (
            <div key={row.number} role="listitem" data-testid="analysis-mesh-group" className="flex h-[24px] items-center gap-2 text-[12.5px]">
              <span className="mono inline-grid h-[18px] min-w-[18px] flex-none place-items-center rounded-[3px] px-[3px] text-[11px] font-bold" style={{ background: colour, color: inkOn(colour) }}>
                {row.number}
              </span>
              <span className="min-w-0 flex-1 truncate text-[12px] text-muted">{facts.bodies > 1 ? bodyNameOf(doc, row.body) : ""}</span>
              <span className="mono flex-none font-medium">{measuredNumber("area", row.area, { settings: doc.settings, decimalComma })}</span>
              <span className="w-[28px] flex-none text-[11px] text-muted">{measuredUnit("area", doc.settings)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default defineAnalysisUi<"meshFaceGroups">({ kind: "meshFaceGroups", Target: GroupsTarget, Settings: GroupsSettings, More: GroupsList });
