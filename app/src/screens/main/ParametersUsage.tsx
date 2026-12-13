// The side panel "Wird benutzt von" of the parameter dialog (roadmap 2.3, Konzept E148, mockup 46 variant 2 "Seitenfeld"): a fixed field at the right of the table for the
// chosen row. It shows the name, the formula and the value, the number of direct uses with what they are, every use as an entry (dimension, field of a step or
// formula of another parameter) with the name of the parameter marked in the formula, the uses through another formula in groups below, and for a value of the
// model the parameters its own formula uses. It fills the height of the table and the message line beside it and scrolls its list inside, so it never changes the
// size of the dialog. A drawing only: the entries are buttons that tell their click upwards (onGo); parameters-usage-model.ts makes the content.
import type { ReactNode } from "react";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { IconCornerDownRight, IconDimension, IconExternal, IconStepBox } from "../../ui/icons.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { UsageEntry, UsageGroupView, UsagePanel as UsagePanelModel, UsageReference } from "./parameters-usage-model.ts";

export interface UsagePanelProps {
  panel: UsagePanelModel;
  /** A click on an entry: a place of the model (the dialog closes) or another row of the table (the dialog stays). */
  onGo: (entry: UsageEntry) => void;
  /** A click on a parameter that a value of the model uses: its row is chosen. */
  onRow: (rowKey: string) => void;
}

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

/** The icon in front of an entry: a dimension, a step, or the formula of a parameter (typeset f(x), as the parameter tool's own symbol is). */
function KindMark({ kind }: { kind: UsageEntry["kind"] }): ReactNode {
  if (kind === "dimension") return <IconDimension size={16} />;
  if (kind === "field") return <IconStepBox size={16} />;
  return <i className="text-[11.5px] leading-none font-semibold tracking-[-0.02em] italic">f(x)</i>;
}

function Entry({ entry, onGo }: { entry: UsageEntry; onGo: (entry: UsageEntry) => void }) {
  const toRow = entry.go.kind === "row";
  const formula = entry.parts.map((p) => p.text).join("");
  return (
    <Tip label={entry.tip} fixed align="start" className="w-full min-w-0">
      <button
        type="button"
        data-testid="param-usage-entry"
        data-kind={entry.kind}
        data-key={entry.key}
        data-go={toRow ? "row" : "place"}
        aria-label={`${entry.title}: ${formula} = ${entry.result}. ${entry.tip}`}
        onClick={() => onGo(entry)}
        className={cx("group/entry grid w-full cursor-pointer grid-cols-[20px_minmax(0,1fr)_18px] items-start gap-x-2 rounded-sm px-1.5 py-1.5 text-left hover:bg-surface-2", FOCUS)}
      >
        <span className="mt-px flex justify-center text-[16px] text-muted">
          <KindMark kind={entry.kind} />
        </span>
        <span className="min-w-0">
          <span className="block text-[13px] leading-[1.3] font-medium [overflow-wrap:anywhere]">{entry.title}</span>
          <span className="mt-px block text-[12.5px] leading-[1.35] [overflow-wrap:anywhere] whitespace-normal text-muted">
            {entry.parts.map((p, i) =>
              p.mark ? (
                <mark key={i} data-testid="param-usage-mark" className="bg-transparent font-semibold text-usage-mark">
                  {p.text}
                </mark>
              ) : (
                <span key={i}>{p.text}</span>
              ),
            )}{" "}
            = {entry.result}
          </span>
        </span>
        <span className="mt-0.5 flex justify-center text-[15px] text-muted group-hover/entry:text-primary">{toRow ? <IconCornerDownRight size={15} /> : <IconExternal size={15} />}</span>
      </button>
    </Tip>
  );
}

function Group({ group, onGo }: { group: UsageGroupView; onGo: (entry: UsageEntry) => void }) {
  return (
    <div data-testid="param-usage-group" data-via={group.key}>
      <div className="px-1.5 pt-2.5 pb-0.5 text-[12px] font-semibold text-muted">{group.label}</div>
      <div className="ml-[9px] border-l border-line-strong pl-2">
        {group.entries.map((entry) => (
          <Entry key={entry.key} entry={entry} onGo={onGo} />
        ))}
      </div>
    </div>
  );
}

function Reference({ item, onRow }: { item: UsageReference; onRow: (rowKey: string) => void }) {
  return (
    <Tip label={item.tip} fixed align="start">
      <button
        type="button"
        data-testid="param-usage-ref"
        data-row={item.rowKey}
        aria-label={`${item.name}. ${item.tip}`}
        onClick={() => onRow(item.rowKey)}
        className={cx("inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-ctl border border-line px-2.5 text-[13px] font-medium hover:border-line-strong hover:bg-surface-2", FOCUS)}
      >
        <IconCornerDownRight size={14} className="text-muted" />
        {item.name}
      </button>
    </Tip>
  );
}

export function UsagePanel({ panel, onGo, onRow }: UsagePanelProps) {
  return (
    <aside aria-label={panel.title} data-testid="param-usage" data-state={panel.kind === "none" ? "none" : panel.unused ? "unused" : "used"} className="relative ml-4 w-[288px] flex-none">
      <div className="absolute inset-0 flex min-h-0 flex-col border-l border-line pl-4">
        <div className="pt-0.5 pb-1.5 text-[12px] font-medium text-muted" data-testid="param-usage-title">
          {panel.title}
        </div>
        {panel.kind === "none" ? (
          <div className="mt-9 text-[13px] leading-normal text-muted" data-testid="param-usage-none">
            <Glyph name="info" className="mb-2 block text-[26px] text-line-strong" />
            {panel.text}
          </div>
        ) : (
          <>
            <div className="text-[15px] leading-[1.3] font-semibold [overflow-wrap:anywhere]" data-testid="param-usage-name">
              {panel.name}
            </div>
            <div className="mt-0.5 text-[12.5px] text-muted tabular-nums [overflow-wrap:anywhere]" data-testid="param-usage-formula">
              {panel.formula}
            </div>
            {panel.references ? (
              <>
                <div className="mt-2.5 border-t border-line pt-2 text-[12.5px] font-semibold" data-testid="param-usage-refs-heading">
                  {panel.references.heading}
                </div>
                <div className="flex flex-wrap gap-1.5 py-1.5" data-testid="param-usage-refs">
                  {panel.references.items.map((item) => (
                    <Reference key={item.key} item={item} onRow={onRow} />
                  ))}
                  {panel.references.none ? <div className="text-[13px] text-muted">{panel.references.none}</div> : null}
                </div>
              </>
            ) : null}
            <div className="mt-2.5 mb-1.5 border-t border-line pt-2 text-[12.5px] font-semibold" data-testid="param-usage-count">
              {panel.count ? (
                <>
                  {panel.count.total} <span className="font-normal text-muted">· {panel.count.detail}</span>
                </>
              ) : (
                <>{panel.unused?.head}</>
              )}
            </div>
            <ScrollArea className="min-h-0 flex-1" viewportClassName="h-full pr-1">
              {panel.unused ? (
                <div className="py-1 pr-2 text-[13px] text-muted" data-testid="param-usage-unused">
                  {panel.unused.text}
                </div>
              ) : (
                <>
                  {panel.direct.map((entry) => (
                    <Entry key={entry.key} entry={entry} onGo={onGo} />
                  ))}
                  {panel.groups.map((group) => (
                    <Group key={group.key} group={group} onGo={onGo} />
                  ))}
                </>
              )}
            </ScrollArea>
            <div className="border-t border-line pt-2 text-[12px] leading-[1.4] text-muted">{panel.footer}</div>
          </>
        )}
      </div>
    </aside>
  );
}
