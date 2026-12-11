// The properties of an overlap entry: what it checks (every visible body, or bodies that are chosen), whether bodies that only touch are listed too, and the
// list of the pairs that overlap, each with its volume and the box around the overlap. Choosing a pair shows it in the view in the chosen look; the list
// explains in a few words what the tool shows, so an empty result is read as "nothing overlaps" and not as a failure.
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../i18n/runtime.ts";
import { Button } from "../../ui/Button.tsx";
import { Checkbox } from "../../ui/Checkbox.tsx";
import { cx } from "../../ui/cx.ts";
import { BodiesTargetRow, Row } from "../common/rows.tsx";
import { firstBodies } from "../common/targets.ts";
import { defineAnalysisUi, type AnalysisActiveProps, type AnalysisRowsProps } from "../ui-types.ts";
import type { SettingsOf } from "../types.ts";
import type { InterferenceFacts, PairChoice } from "./content.ts";
import { chipText, extentLine, pairName, volumeText, unitsOf, type OverlapFormat } from "./format.ts";

type Props = AnalysisRowsProps<"interference">;

/** "Körper" starts with the first two that are exact when the entry covers all of them; with fewer there is nothing to choose. */
function InterferenceTarget(props: Props) {
  const solids = firstBodies(props.doc, props.view, 2, (b) => b.kind !== "mesh");
  return <BodiesTargetRow {...props} choices={["all", "bodies"]} startBodies={solids.length < 2 ? [] : solids} />;
}

function InterferenceSettings({ entry, onSettings }: Props) {
  const t = useT();
  return (
    <Row label="">
      <Checkbox checked={entry.showTouching} onChange={(showTouching) => void onSettings({ showTouching })} label={t("main.analysis.interference.showTouching")} tone="text" data-testid="analysis-interference-touching" />
    </Row>
  );
}

/** A small heading of a part of the list. */
const Heading = ({ children, count }: { children: string; count?: string }) => (
  <div className="mt-1 mb-0.5 flex items-baseline justify-between text-[12px] font-semibold">
    <span>{children}</span>
    {count ? <span className="text-[11.5px] font-normal text-muted">{count}</span> : null}
  </div>
);

/** The list of the overlaps and what was not checked. It scrolls with the rest of the properties (one scroll area, AnalysisProperties.tsx). */
function InterferenceList({ status, doc, decimalComma, onPreview, onRecompute }: Props) {
  const t = useT();
  const facts = status.facts as InterferenceFacts | undefined;
  const format: OverlapFormat = { t, decimalComma, settings: doc.settings };
  const units = unitsOf(doc.settings);
  // Choosing a pair is a look at it, no change of the document: it goes to the view as a preview of the entry.
  // The look at a pair ends with the list: when the entry is left, its pair is not highlighted any more.
  const latestPreview = useRef(onPreview);
  useEffect(() => {
    latestPreview.current = onPreview;
  });
  useEffect(() => () => latestPreview.current(null), []);
  const choose = useCallback((id: string | null) => onPreview(id === null ? null : ({ chosen: id } satisfies PairChoice as unknown as Partial<SettingsOf<"interference">>)), [onPreview]);
  if (!facts) return null;
  const checking = status.state === "loading";
  const open = facts.answered;
  return (
    <div className="border-t border-line px-3.5 pt-2 pb-1.5" data-testid="analysis-interference-list" data-state={status.state}>
      <div className="flex h-6 items-center justify-between">
        <span className="text-[12px] font-semibold">{t("main.analysis.interference.listHeading")}</span>
        {open && facts.pairs.length > 0 ? <span className="text-[11.5px] text-muted">{t("main.analysis.interference.listCount", { count: facts.pairs.length })}</span> : null}
      </div>
      <div>
        {checking ? <div className="text-[12px] leading-[18px] text-muted" data-testid="analysis-interference-checking">{t("main.analysis.interference.checking")}</div> : null}
        {facts.stopped ? (
          <Button size="sm" onClick={onRecompute} data-testid="analysis-interference-recompute">{t("main.analysis.recompute")}</Button>
        ) : null}
        {!checking && facts.checked < 2 ? <div className="text-[12px] leading-[18px] text-muted" data-testid="analysis-interference-toofew">{t("main.analysis.interference.tooFew")}</div> : null}
        {open && facts.pairs.length === 0 ? <div className="text-[12px] leading-[18px] text-muted" data-testid="analysis-interference-none">{t("main.analysis.interference.none")}</div> : null}
        {open && facts.pairs.length > 0 ? (
          <>
            <div className="mb-1 text-[11.5px] leading-[1.35] text-muted">{t("main.analysis.interference.explain")}</div>
            {facts.pairs.map((p) => {
              const chosen = p.id === facts.chosen;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={chosen}
                  title={t("main.analysis.interference.choose")}
                  data-testid="analysis-interference-pair"
                  data-pair={p.id}
                  onClick={() => choose(chosen ? null : p.id)}
                  className={cx(
                    "relative block w-full cursor-pointer rounded-[3px] px-2 py-1 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-primary",
                    chosen && "bg-primary-soft before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']",
                  )}
                >
                  <span className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-2 text-[12.5px] leading-[18px]">
                    <span className={cx("truncate", chosen ? "font-semibold" : "font-medium")}>{pairName(format, p.aName, p.bName)}</span>
                    <span className="mono text-right font-medium">{volumeText(format, p.volume)}</span>
                    <span className="min-w-[28px] text-[11px] text-muted">{units.volume}</span>
                  </span>
                  <span className="mono block truncate text-[11.5px] leading-[16px] text-muted">{extentLine(format, p.extent)}</span>
                </button>
              );
            })}
            <div className="mt-1 text-[11.5px] leading-[1.35] text-muted" data-testid="analysis-interference-summary">
              {t("main.analysis.interference.summary", { checked: facts.checked, candidates: facts.candidates ?? 0 })}
            </div>
          </>
        ) : null}
        {open && facts.touching.length > 0 ? (
          <div data-testid="analysis-interference-touching-list">
            <Heading>{t("main.analysis.interference.touchingHeading")}</Heading>
            {facts.touching.map((p) => (
              <div key={p.id} className="truncate text-[12px] leading-[18px]">{pairName(format, p.aName, p.bName)}</div>
            ))}
            <div className="text-[11.5px] leading-[1.35] text-muted">{t("main.analysis.interference.touchingNote")}</div>
          </div>
        ) : null}
        {open && facts.failed.length > 0 ? (
          <div data-testid="analysis-interference-failed">
            <Heading>{t("main.analysis.interference.failedHeading")}</Heading>
            {facts.failed.map((p) => (
              <div key={p.id} className="truncate text-[12px] leading-[18px]">{pairName(format, p.aName, p.bName)}</div>
            ))}
            <div className="text-[11.5px] leading-[1.35] text-muted">{t("main.analysis.interference.failedNote")}</div>
          </div>
        ) : null}
        {facts.skipped.length > 0 ? (
          <div data-testid="analysis-interference-skipped">
            <Heading>{t("main.analysis.interference.skippedHeading")}</Heading>
            {facts.skipped.map((s) => (
              <div key={s.id} className="text-[12px] leading-[17px]">
                <span className="font-medium">{s.name}</span>
                <span className="text-muted"> · {t("main.analysis.interference.reasonMesh")}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** How far the label stands from the place it belongs to, CSS px. */
const CHIP_OFFSET = { x: 30, y: -44 };

/** The label beside the overlap that is chosen, with a thin line to a point of it. It follows the camera. */
function InterferenceActive({ status, doc, viewport, decimalComma }: AnalysisActiveProps<"interference">) {
  const t = useT();
  const facts = status.facts as InterferenceFacts | undefined;
  const pair = facts?.chosen ? facts.pairs.find((p) => p.id === facts.chosen) : undefined;
  const layer = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const anchor = pair?.anchor;
  const latest = useRef(anchor);
  useEffect(() => {
    latest.current = anchor;
  });
  const put = useCallback(() => {
    const box = layer.current?.getBoundingClientRect();
    const a = latest.current;
    const p = a ? viewport.worldToClient([a[0], a[1], a[2]]) : null;
    const next = p && box ? { x: Math.round(p.x - box.left), y: Math.round(p.y - box.top) } : null;
    setAt((old) => (old?.x === next?.x && old?.y === next?.y ? old : next));
  }, [viewport]);
  useEffect(() => put(), [put, anchor]);
  useEffect(() => {
    const el = layer.current;
    if (!el) return;
    const off = viewport.on("view", put);
    const observer = new ResizeObserver(put);
    observer.observe(el);
    put();
    return () => {
      off();
      observer.disconnect();
    };
  }, [viewport, put]);
  const format: OverlapFormat = { t, decimalComma, settings: doc.settings };
  const chip = { x: (at?.x ?? 0) + CHIP_OFFSET.x, y: (at?.y ?? 0) + CHIP_OFFSET.y };
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="interference-layer">
      {pair && at ? (
        <>
          <svg className="absolute inset-0 size-full text-primary" aria-hidden="true">
            <line x1={at.x} y1={at.y} x2={chip.x} y2={chip.y} stroke="currentColor" strokeWidth={1.2} />
            <circle cx={at.x} cy={at.y} r={2.5} fill="currentColor" />
          </svg>
          <div
            data-testid="interference-chip"
            className="absolute -translate-y-1/2 rounded-ctl border border-primary bg-surface px-2 py-1 text-[12px] font-medium whitespace-nowrap text-fg shadow-card"
            style={{ left: chip.x, top: chip.y }}
          >
            {chipText(format, pair.volume)}
          </div>
        </>
      ) : null}
    </div>
  );
}

export default defineAnalysisUi<"interference">({ kind: "interference", Target: InterferenceTarget, Settings: InterferenceSettings, More: InterferenceList, Active: InterferenceActive });
