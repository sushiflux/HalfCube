// The properties of a centre-of-mass entry: what it covers (a component, every body, chosen bodies), the two display settings, and the numbers with a button
// that copies them. The numbers are always listed here; "Werte in der Ansicht" only decides whether they stand beside the mark in the 3D view.
import { useT } from "../../i18n/runtime.ts";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { CopyButton } from "../../ui/CopyButton.tsx";
import { BodiesTargetRow, Row } from "../common/rows.tsx";
import { firstBodies } from "../common/targets.ts";
import { defineAnalysisUi, type AnalysisRowsProps } from "../ui-types.ts";
import { showsEach, type MassFacts } from "./content.ts";
import type { MassFormat } from "./format.ts";
import { reportSections, reportText } from "./report.ts";

type Props = AnalysisRowsProps<"centerOfMass">;

function MassTarget(props: Props) {
  return <BodiesTargetRow {...props} choices={["component", "all", "bodies"]} startBodies={firstBodies(props.doc, props.view, 1)} />;
}

function MassSettings({ entry, onSettings }: Props) {
  const t = useT();
  return (
    <>
      <Row label="">
        <Checkbox checked={showsEach(entry)} onChange={(showEach) => void onSettings({ showEach })} label={t("main.analysis.mass.showEach")} tone="text" data-testid="analysis-mass-show-each" />
      </Row>
      <Row label="">
        <Checkbox checked={entry.showValues} onChange={(showValues) => void onSettings({ showValues })} label={t("main.analysis.mass.showValues")} tone="text" data-testid="analysis-mass-show-values" />
      </Row>
      <Row label="">
        <Checkbox checked={entry.showInertia} onChange={(showInertia) => void onSettings({ showInertia })} label={t("main.analysis.mass.showInertia")} tone="text" data-testid="analysis-mass-show-inertia" />
      </Row>
    </>
  );
}

/** The numbers of the entry in sections, with the button that copies them as text. */
function MassValues({ entry, status, doc, decimalComma }: Props) {
  const t = useT();
  const facts = status.facts as MassFacts | undefined;
  const format: MassFormat = { t, decimalComma, settings: doc.settings };
  const sections = facts ? reportSections(format, entry, facts) : [];
  return (
    <div className="border-t border-line px-3.5 pt-2 pb-1" data-testid="analysis-mass-values">
      <div className="mb-1 flex h-7 items-center justify-between">
        <span className="text-[12px] font-semibold">{t("main.analysis.mass.valuesHeading")}</span>
        {sections.length > 0 ? <CopyButton size="sm" label={t("main.analysis.mass.copy")} getText={() => reportText(format, entry.name, sections, facts?.mode)} /> : null}
      </div>
      {sections.length === 0 ? (
        <div className="text-[12px] text-muted">{t("main.analysis.mass.noValues")}</div>
      ) : (
        <div>
          {sections.map((s, i) => (
            <div key={i} className="mb-1.5" data-testid="analysis-mass-section">
              <div className="truncate text-[11.5px] font-semibold text-muted">{s.heading}</div>
              {s.rows.map((r, j) => (
                <div key={j} className="mono grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-2 text-[12px] leading-[17px]">
                  <span className="truncate text-muted">
                    {r.label}
                    {r.note ? <span className="ml-2">{r.note}</span> : null}
                  </span>
                  <span className="text-right font-medium">{r.value}</span>
                  <span className="min-w-[28px] text-[11px] text-muted">{r.unit}</span>
                </div>
              ))}
              {s.remark ? <div className="text-[11.5px] leading-[1.35] text-muted">{s.remark}</div> : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default defineAnalysisUi<"centerOfMass">({ kind: "centerOfMass", Target: MassTarget, Settings: MassSettings, More: MassValues });
