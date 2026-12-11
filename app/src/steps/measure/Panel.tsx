// The words of a measurement in the view, in the three looks of the settings dialog's "Messen: Darstellung": the palette at the top right (ruler, the
// default), a strip above the navigation bar (dimension line) and a card on a leader line (leader; Layer.tsx places it at the measured line). All three
// show the same rows of MeasureView, the same plain-word notes and the same two buttons ("Kopieren" copies every row, "Neu wählen" clears the picks).
import type { CSSProperties, Ref } from "react";
import { useT } from "../../i18n/runtime.ts";
import type { MeasureLook } from "../../prefs/settings.ts";
import { Button } from "../../ui/Button.tsx";
import { LEGEND_LIFT_PROPERTY, NAVBAR_ZONE_PX, STRIP_BOTTOM_PX } from "../../screens/main/AnalysisLegend.tsx";
import { CopyButton } from "../../ui/CopyButton.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import type { MeasureView, ResultRow } from "./format.ts";

export interface MeasurePanelProps {
  view: MeasureView;
  look: MeasureLook;
  /** The text "Kopieren" puts on the clipboard (every value, whatever the look shows). */
  getCopy: () => string;
  onReset: () => void;
}

/** Top and right of the column under the axis navigator, the place the sketch palette has. The width holds the two buttons of the foot side by side in both languages. */
const COLUMN_TOP = 152;
const COLUMN_RIGHT = 12;
const COLUMN: CSSProperties = { top: COLUMN_TOP, right: COLUMN_RIGHT, width: 264, maxWidth: "calc(100% - 24px)" };
/** The width of the card of the leader look, px: what Layer.tsx places (the card is as high as its rows are). */
export const CARD_WIDTH = 216;
/** The distance of the strip of the dimension look from the bottom edge: above the navigation bar, and above a legend when one stands there. */
const STRIP_BOTTOM = `calc(${STRIP_BOTTOM_PX}px + var(${LEGEND_LIFT_PROPERTY}, 0px))`;

/** What a value of a row is made of: the number with its unit never parts, and a list of them (a position) breaks only between its entries. */
function Value({ text }: { text: string }) {
  const parts = text.split(" · ");
  return parts.map((part, i) => (
    <span key={i} className="whitespace-nowrap">
      {i > 0 ? " " : ""}
      {part}
      {i < parts.length - 1 ? " ·" : ""}
    </span>
  ));
}

/** A list of several numbers (a position) is long: its row puts the value under the label, where the whole width is its own. */
const stacked = (text: string): boolean => text.includes(" · ") && text.length > 16;

function Picked({ view, plain }: { view: MeasureView; plain?: boolean }) {
  const t = useT();
  if (view.picked.length === 0) return null;
  return (
    <ul className={cx("m-0 list-none p-0", plain ? "mb-1.5" : "border-b border-line py-1.5 pr-3 pl-3.5")} data-testid="measure-picked">
      {view.picked.map((p) => (
        <li key={p.tag} className="flex items-baseline gap-2 py-px text-[12.5px]">
          <span
            className="mono grid h-4 w-4 flex-none place-items-center rounded-[3px] bg-primary text-[10px] leading-none font-bold text-on-primary"
            title={p.tag === "A" ? t("steps.measure.firstPicked") : t("steps.measure.secondPicked")}
          >
            {p.tag}
          </span>
          <span className="min-w-0 break-words">{p.text}</span>
        </li>
      ))}
    </ul>
  );
}

function Rows({ rows, compact }: { rows: readonly ResultRow[]; compact?: boolean }) {
  return (
    <dl className={cx("m-0 grid grid-cols-[auto_minmax(max-content,1fr)] gap-x-3", compact ? "gap-y-0.5 text-[12px]" : "gap-y-1 text-[13px]")} data-testid="measure-rows">
      {rows.map((r) => {
        const long = stacked(r.value);
        return (
          <div key={r.id} className="contents" data-testid={`measure-row-${r.id}`}>
            <dt className={cx("text-muted", long && "col-span-2")}>{r.label}</dt>
            <dd className={cx("mono m-0", long ? "col-span-2 text-left" : "text-right", r.primary && "font-semibold")}>
              <Value text={r.value} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function Notes({ notes, className }: { notes: readonly string[]; className?: string }) {
  if (notes.length === 0) return null;
  return (
    <div className={cx("space-y-1 text-[12px] leading-snug text-muted", className)} data-testid="measure-notes">
      {notes.map((n) => (
        <p key={n} className="m-0">
          {n}
        </p>
      ))}
    </div>
  );
}

function Status({ view }: { view: MeasureView }) {
  const t = useT();
  if (view.status === "waiting") return <p role="status" className="m-0 text-[12.5px] text-muted" data-testid="measure-waiting">{t("steps.measure.waiting")}</p>;
  if (view.status === "failed") return <p role="alert" className="m-0 text-[12.5px] text-destructive" data-testid="measure-failed">{view.failure}</p>;
  return null;
}

function Buttons({ view, getCopy, onReset }: Pick<MeasurePanelProps, "view" | "getCopy" | "onReset">) {
  const t = useT();
  return (
    // The two buttons share the width; when a longer word does not leave room for both, the second goes below the first, never out of the panel.
    <div className="flex flex-wrap items-center gap-2">
      <CopyButton size="sm" getText={getCopy} className="flex-auto" disabled={view.rows.length === 0} />
      <Button size="sm" variant="neutral" className="flex-auto" onClick={onReset} disabled={view.picked.length === 0} data-testid="measure-reset">
        {t("steps.measure.again")}
      </Button>
    </div>
  );
}

/** Ruler look: the palette. */
export function MeasurePalette(props: MeasurePanelProps) {
  const t = useT();
  const { view } = props;
  return (
    // It ends above the navigation bar: in a low window the rows scroll between the title and the buttons.
    <div className="pointer-events-none absolute z-[3] flex flex-col" style={{ ...COLUMN, maxHeight: `calc(100% - ${COLUMN_TOP}px - ${NAVBAR_ZONE_PX + 12}px)` }}>
      <div role="group" aria-label={t("steps.measure.title")} data-overlay="" data-testid="measure-palette" data-look="ruler" className="pointer-events-auto relative flex min-h-0 flex-col overflow-hidden rounded-card border border-line-strong bg-surface text-[13px]">
        <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
        <div className="flex min-h-9 flex-none items-center gap-2 border-b border-line py-1 pr-3 pl-3.5 font-semibold">
          <span className="text-[18px] text-primary">
            <Glyph name="fnMeasure" />
          </span>
          <span className="min-w-0 flex-1">{t("steps.measure.title")}</span>
          <span className="flex-none text-[12px] font-medium text-muted" data-testid="measure-subtitle">{view.subtitle}</span>
        </div>
        <ScrollArea className="min-h-0 flex-[1_1_auto]">
          <Picked view={view} />
          {view.status !== "none" || view.notes.length > 0 ? (
            <div className="space-y-2 border-b border-line py-2 pr-3 pl-3.5">
              <Status view={view} />
              {view.rows.length > 0 ? <Rows rows={view.rows} /> : null}
              <Notes notes={view.notes} />
            </div>
          ) : null}
        </ScrollArea>
        <div className="flex-none py-2 pr-3 pl-3.5">
          <Buttons {...props} />
        </div>
      </div>
    </div>
  );
}

/** Dimension look: a strip above the navigation bar. It shows nothing until something is picked. */
export function MeasureStrip(props: MeasurePanelProps) {
  const t = useT();
  const { view } = props;
  if (view.picked.length === 0 && view.notes.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-x-3 z-[3] flex justify-center" style={{ bottom: STRIP_BOTTOM }}>
      <div role="group" aria-label={t("steps.measure.title")} data-overlay="" data-testid="measure-strip" data-look="dimension" className="pointer-events-auto flex max-w-full flex-col gap-1.5 rounded-ctl border border-line-strong bg-surface px-3 py-2 text-[13px] shadow-card">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="flex items-center gap-1.5 font-semibold">
            <span className="text-[16px] text-primary">
              <Glyph name="fnMeasure" />
            </span>
            {view.picked.map((p) => `${p.tag}: ${p.text}`).join("  ·  ")}
          </span>
          <Status view={view} />
          {view.rows.map((r) => (
            <span key={r.id} className="flex items-baseline gap-1.5" data-testid={`measure-row-${r.id}`}>
              <span className="text-muted">{r.label}</span>
              <span className={cx("mono", r.primary && "font-semibold")}>{r.value}</span>
            </span>
          ))}
          <span className="ml-auto flex flex-none items-center gap-2">
            <Buttons {...props} />
          </span>
        </div>
        <Notes notes={view.notes} />
      </div>
    </div>
  );
}

/** Whether the leader look has anything to say: with nothing picked and nothing to note it shows no card (the hint bar says what to do). */
export const hasMeasureWords = (view: MeasureView): boolean => view.picked.length > 0 || view.notes.length > 0 || view.status === "failed" || view.status === "waiting";

/** Leader look: the card. `style` places it (Layer.tsx puts it beside the leader line where it covers nothing), `cardRef` lets the layer read its height. */
export function MeasureCard(props: MeasurePanelProps & { style: CSSProperties; cardRef?: Ref<HTMLDivElement> }) {
  const t = useT();
  const { view } = props;
  const [first, ...rest] = view.rows;
  return (
    <div ref={props.cardRef} role="group" aria-label={t("steps.measure.title")} data-overlay="" data-testid="measure-card" data-look="leader" className="pointer-events-auto absolute z-[3] flex flex-col rounded-card border border-accent-2 bg-surface p-2.5 text-[13px] shadow-card" style={props.style}>
      {/* A card taller than the room the view leaves (a small window, a long note) scrolls its words; the buttons stay in view. */}
      <ScrollArea className="min-h-0 flex-[1_1_auto]">
      <div className="mb-1 text-[11.5px] font-semibold text-muted" data-testid="measure-subtitle">{view.subtitle}</div>
      <Picked view={view} plain />
      <Status view={view} />
      {first ? (
        <div className="mb-1" data-testid={`measure-row-${first.id}`}>
          <div className="text-[11.5px] text-muted">{first.label}</div>
          <div className="mono text-[20px] leading-tight font-semibold">
            <Value text={first.value} />
          </div>
        </div>
      ) : null}
      {rest.length > 0 ? <Rows rows={rest} compact /> : null}
      <Notes notes={view.notes} className="mt-1.5" />
      </ScrollArea>
      <div className="mt-2 flex-none">
        <Buttons {...props} />
      </div>
    </div>
  );
}

/** The card's place while nothing in the view gives it a better one (the ends not on the screen): the palette's place, as far as the card is wide. */
export const CARD_FALLBACK: { top: number; right: number } = { top: COLUMN_TOP, right: COLUMN_RIGHT };
