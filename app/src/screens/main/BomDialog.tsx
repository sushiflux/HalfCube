// The window "Stückliste": the bill of materials as one table (columns Nr., Komponente, Körper, Anzahl, Material, Dichte, Volumen, Masse), a header row per
// component when there are several, a sum row, a note that the mass is that of a full body, and the buttons "Exportieren…" and "Schließen". A column
// sorts by a click on its head (a second click turns the order); only the order of the document groups the rows by component. A click on a row marks it,
// a double-click (or Enter) picks the body in the view and in the tree and closes the window, so the pick can be seen. The window only reads: the
// document and the model stay as they are, and it makes no undo step. The table itself is in materials/bom-model.ts.
// BomView is the drawn part (props only, tested by static markup); BomDialog holds the state; BomHost opens it on request of the toolbar.
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { answerReading } from "../../commands/dialog-request.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { DEFAULT_LENGTH_DECIMALS } from "../../document/units.ts";
import { useI18n } from "../../i18n/runtime.ts";
import type { Language, MessageKey } from "../../i18n/types.ts";
import { localeOf, usesDecimalComma } from "../../i18n/registry.ts";
import { requestExportDialog, OPEN_BOM_EVENT, type OpenBomRequest } from "../../materials/dialog-events.ts";
import {
  BOM_DEFAULT_SORT,
  buildBom,
  isDocumentOrder,
  sortBomRows,
  sumNote,
  type Bom,
  type BomColumn,
  type BomGroup,
  type BomModelView,
  type BomRow,
  type BomSort,
  type BomTotals,
} from "../../materials/bom-model.ts";
import { massNumber, NO_MASS, volumeNumber, type MassFormat } from "../../materials/physical.ts";
import type { HalfCubeModelImpl } from "../../model/halfcube-model.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { IconAlertTriangle, IconArrowDown, IconDownload } from "../../ui/icons.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { useDocument, useModelView } from "./hooks.ts";

const TH = "sticky top-0 z-10 h-7 border-b border-line bg-surface p-0 text-[12px] font-medium text-muted";
const TD = "px-3";

const COLUMN_KEY = {
  nr: "steps.bom.colNr",
  component: "steps.bom.colComponent",
  body: "steps.bom.colBody",
  quantity: "steps.bom.colQuantityShort",
  material: "steps.bom.colMaterial",
  density: "steps.bom.colDensity",
  volume: "steps.bom.colVolume",
  mass: "steps.bom.colMass",
} as const satisfies Record<BomColumn, MessageKey>;

/** The columns whose numbers stand against the right edge. */
const NUMERIC: ReadonlySet<BomColumn> = new Set(["nr", "quantity", "density", "volume", "mass"]);

export interface BomActions {
  onSort: (column: BomColumn) => void;
  /** A click on a row: marks it. */
  onMark: (bodyId: string) => void;
  /** A double-click (or Enter) on a row: picks the body in the view and the tree. */
  onPick: (bodyId: string) => void;
}

export interface BomViewProps {
  bom: Bom;
  sort: BomSort;
  /** The body whose row is marked (null: none). */
  markedBody: string | null;
  language: Language;
  /** The document's length decimals; the volume and the mass keep at least three significant digits (volumeNumber, massNumber). */
  decimals: number;
  actions: BomActions;
}

/** The head of a column, with the unit where it has one. */
function headText(t: (key: MessageKey) => string, column: BomColumn, bom: Bom): string {
  const label = t(COLUMN_KEY[column]);
  if (column === "density") return `${label} [g/cm³]`;
  if (column === "volume") return `${label} [cm³]`;
  if (column === "mass") return `${label} [${bom.unit}]`;
  return label;
}

const COLUMNS = (
  <colgroup>
    <col className="w-[48px]" />
    <col className="w-[112px]" />
    <col />
    <col className="w-[64px]" />
    <col className="w-[172px]" />
    <col className="w-[124px]" />
    <col className="w-[124px]" />
    <col className="w-[108px]" />
  </colgroup>
);

export function BomView({ bom, sort, markedBody, language, decimals, actions }: BomViewProps) {
  const { t } = useI18n();
  const density = useMemo(() => new Intl.NumberFormat(localeOf(language), { minimumFractionDigits: 2, maximumFractionDigits: 3 }), [language]);
  // A mass is written like everywhere else in the program (the material dialog, measuring, the centre of mass): the document's unit, never rounded to 0. The
  // volume follows the same rule (the document's length decimals, at least three significant digits), so a very small body does not show 0 cm³ either.
  const massFormat = useMemo((): MassFormat => ({ settings: { massUnit: bom.unit, lengthDecimals: decimals }, decimalComma: usesDecimalComma(language) }), [bom.unit, decimals, language]);

  if (bom.rows.length === 0) {
    return (
      <div data-testid="bom-empty" className="mt-5 mb-3 text-center">
        <p className="font-semibold">{t("steps.bom.empty")}</p>
        <p className="text-muted">{t("steps.bom.emptyHint")}</p>
      </div>
    );
  }

  const grouped = isDocumentOrder(sort) && bom.groups.length > 1;
  const sorted = grouped ? bom.rows : sortBomRows(bom.rows, sort, language);
  const text = (key: MessageKey): string => t(key);

  const head = (column: BomColumn) => {
    const on = sort.column === column;
    const label = headText(text, column, bom);
    return (
      <th key={column} scope="col" aria-sort={on ? (sort.direction === 1 ? "ascending" : "descending") : "none"} className={cx(TH, NUMERIC.has(column) ? "text-right" : "text-left")}>
        <button
          type="button"
          aria-label={t("steps.bom.sortBy", { column: label })}
          data-testid={`bom-sort-${column}`}
          onClick={() => actions.onSort(column)}
          className={cx(
            "relative flex h-7 w-full cursor-pointer items-center gap-1 px-3 font-medium hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
            NUMERIC.has(column) && "flex-row-reverse",
            on && "text-fg",
          )}
        >
          <span className="min-w-0 truncate">{label}</span>
          {/* The arrow stands in the padding of the cell, on the side away from the text, so it takes no room from the head: a head is never cut for it. */}
          <IconArrowDown size={12} aria-hidden="true" className={cx("absolute top-1/2 -translate-y-1/2", NUMERIC.has(column) ? "left-0" : "right-0", !on && "invisible", on && sort.direction === 1 && "rotate-180")} />
        </button>
      </th>
    );
  };

  const onRowKey = (event: KeyboardEvent<HTMLTableRowElement>, row: BomRow) => {
    if (event.key === "Enter") {
      event.preventDefault();
      actions.onPick(row.bodyId);
    } else if (event.key === " ") {
      event.preventDefault();
      actions.onMark(row.bodyId);
    }
  };

  const bodyRow = (row: BomRow) => {
    const marked = row.bodyId === markedBody;
    return (
      <tr
        key={row.bodyId}
        tabIndex={0}
        aria-selected={marked}
        data-testid={`bom-row-${row.bodyId}`}
        data-hidden={row.hidden || undefined}
        className={cx("h-9 cursor-default border-b border-line outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary", marked && "bg-primary-soft")}
        onClick={() => actions.onMark(row.bodyId)}
        onDoubleClick={() => actions.onPick(row.bodyId)}
        onKeyDown={(event) => onRowKey(event, row)}
      >
        <td className={cx(TD, "text-right tabular-nums", marked && "shadow-[inset_3px_0_0_var(--c-primary)]")}>{row.nr}</td>
        <td className={cx(TD, "truncate")} title={row.path.join(" / ")}>
          {row.component}
        </td>
        <td className={cx(TD, "truncate")}>
          <span className="inline-flex max-w-full items-center gap-2">
            <span className="min-w-0 truncate">{row.body}</span>
            {row.hidden ? <span className="flex-none rounded-ctl border border-line px-1.5 text-[11px] leading-[18px] text-muted">{t("steps.bom.hiddenTag")}</span> : null}
          </span>
        </td>
        <td className={cx(TD, "text-right tabular-nums")}>{row.quantity}</td>
        <td className={cx(TD, "truncate")}>
          {row.material !== null ? (
            row.material
          ) : (
            <span className="inline-flex items-center gap-1.5 font-semibold text-warning">
              <IconAlertTriangle size={14} aria-hidden="true" />
              {t("steps.bom.noMaterial")}
            </span>
          )}
        </td>
        <td className={cx(TD, "text-right tabular-nums")}>{row.density === null ? "–" : density.format(row.density)}</td>
        <td className={cx(TD, "text-right tabular-nums")}>{volumeNumber(row.volume, massFormat)}</td>
        <td className={cx(TD, "text-right tabular-nums")}>
          {row.grams !== null ? (
            massNumber(row.grams, massFormat)
          ) : row.materialId !== null ? (
            <span title={t("steps.bom.noVolume")} data-testid={`bom-no-volume-${row.bodyId}`}>
              {NO_MASS}
            </span>
          ) : (
            NO_MASS
          )}
        </td>
      </tr>
    );
  };

  // Where a sum is left empty (a body without a material or a volume), the sum row says how many bodies are the reason.
  const missingNote = (totals: BomTotals, testId: string) => {
    const note = sumNote(totals, t);
    return note === "" ? null : (
      <span data-testid={testId} className="inline-flex max-w-full items-center gap-1.5 font-semibold text-warning">
        <IconAlertTriangle size={14} aria-hidden="true" className="flex-none" />
        <span className="min-w-0 truncate">{note}</span>
      </span>
    );
  };

  const groupRow = (group: BomGroup) => (
    <tr key={`group-${group.componentId}`} data-testid={`bom-group-${group.componentId}`} data-level={group.level} className="h-8 border-b border-line bg-surface-2 font-semibold">
      <td colSpan={4} className={cx(TD, "truncate")} style={{ paddingLeft: 12 + Math.min(group.level, 8) * 16 }}>
        {group.component}
      </td>
      <td colSpan={2} className={cx(TD, "truncate")}>
        {missingNote(group.totals, `bom-group-missing-${group.componentId}`)}
      </td>
      <td className={cx(TD, "text-right font-normal whitespace-nowrap text-muted")}>{t(group.nested ? "steps.bom.sumNested" : "steps.bom.sum")}</td>
      <td className={cx(TD, "text-right tabular-nums")}>{massNumber(group.totals.grams, massFormat)}</td>
    </tr>
  );

  const rows = grouped
    ? bom.groups.flatMap((group) => [groupRow(group), ...group.rows.map(bodyRow)])
    : sorted.map(bodyRow);

  return (
    <table aria-label={t("steps.bom.tableLabel")} data-testid="bom-table" className="w-full table-fixed border-collapse text-[13.5px]">
      {COLUMNS}
      <thead>
        <tr>{(["nr", "component", "body", "quantity", "material", "density", "volume", "mass"] as const).map(head)}</tr>
      </thead>
      <tbody>{rows}</tbody>
      <tfoot>
        <tr data-testid="bom-sum" className="h-9 font-semibold">
          <td />
          <td />
          <td className={TD}>{t("steps.bom.sum")}</td>
          <td className={cx(TD, "text-right tabular-nums")}>{bom.totals.quantity}</td>
          <td colSpan={3} className={cx(TD, "truncate")}>
            {missingNote(bom.totals, "bom-sum-missing")}
          </td>
          <td className={cx(TD, "text-right tabular-nums")} data-testid="bom-sum-mass">
            {massNumber(bom.totals.grams, massFormat)}
          </td>
        </tr>
      </tfoot>
    </table>
  );
}

/** The note under the table: that the mass is that of a full body, and why the sum is left empty (bodies without a material, bodies without a volume). */
export function BomNote({ totals }: { totals: BomTotals }) {
  const { t } = useI18n();
  return (
    <span data-testid="bom-note" className="mr-auto block max-w-[560px] text-left text-[12px] leading-snug text-muted">
      {t("steps.bom.noteFullBody")}
      {totals.withoutMaterial > 0 ? (
        <span data-testid="bom-missing" className="mt-1 flex items-center gap-1.5 font-semibold text-warning">
          <IconAlertTriangle size={14} aria-hidden="true" />
          {t(totals.withoutMaterial === 1 ? "steps.bom.missingOne" : "steps.bom.missingMany", { count: totals.withoutMaterial })}
        </span>
      ) : null}
      {totals.withoutVolume > 0 ? (
        <span data-testid="bom-missing-volume" className="mt-1 flex items-center gap-1.5 font-semibold text-warning">
          <IconAlertTriangle size={14} aria-hidden="true" />
          {t(totals.withoutVolume === 1 ? "steps.bom.missingVolumeOne" : "steps.bom.missingVolumeMany", { count: totals.withoutVolume })}
        </span>
      ) : null}
    </span>
  );
}

export interface BomDialogProps {
  open: boolean;
  onClose: () => void;
  doc: HalfCubeDocument;
  /** The bodies of the model as the last rebuild made them. */
  model: BomModelView;
  /** Picks a body in the view and in the tree (the main window knows how). */
  onPickBody: (bodyId: string) => void;
}

export function BomDialog({ open, onClose, doc, model, onPickBody }: BomDialogProps) {
  const { t, language } = useI18n();
  const bom = useMemo(() => buildBom(doc, model), [doc, model]);
  const [sort, setSort] = useState<BomSort>(BOM_DEFAULT_SORT);
  const [marked, setMarked] = useState<string | null>(null);
  const [exportNote, setExportNote] = useState<string | null>(null);

  // Closed: the next opening starts as the first one did.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setSort(BOM_DEFAULT_SORT);
      setMarked(null);
      setExportNote(null);
    }
  }

  const onSort = useCallback((column: BomColumn) => {
    setSort((s) => (s.column === column ? { column, direction: s.direction === 1 ? -1 : 1 } : { column, direction: 1 }));
  }, []);
  const onPick = useCallback(
    (bodyId: string) => {
      onPickBody(bodyId);
      onClose();
    },
    [onPickBody, onClose],
  );
  const onExport = useCallback(() => {
    const answer = requestExportDialog({ format: "bom-csv" });
    setExportNote(answer.ok ? null : t("steps.bom.exportNoWindow"));
    // The export dialog opens over this one; this one has done its part.
    if (answer.ok) onClose();
  }, [onClose, t]);

  const footer = (
    <>
      <BomNote totals={bom.totals} />
      {exportNote !== null ? (
        <span role="status" data-testid="bom-export-note" className="text-[12px] text-muted">
          {exportNote}
        </span>
      ) : null}
      <Tip label={t("steps.bom.exportTip")} fixed>
        <Button icon={<IconDownload />} onClick={onExport} disabled={bom.rows.length === 0} data-testid="bom-export">
          {t("steps.bom.export")}
        </Button>
      </Tip>
      <Button variant="primary" onClick={onClose} data-testid="bom-close">
        {t("steps.bom.close")}
      </Button>
    </>
  );

  return (
    <Dialog open={open} onClose={onClose} title={t("steps.bom.title")} size="xl" footer={footer}>
      <BomView bom={bom} sort={sort} markedBody={marked} language={language} decimals={doc.settings.lengthDecimals ?? DEFAULT_LENGTH_DECIMALS} actions={{ onSort, onMark: setMarked, onPick }} />
    </Dialog>
  );
}

export interface BomHostProps {
  model: HalfCubeModelImpl;
  /** Picks a body in the view and in the tree; the main window passes what a click on that body's tree row does. */
  onPickBody: (bodyId: string) => void;
}

/** The dialog as the main window hosts it: opened by the toolbar entry through OPEN_BOM_EVENT. */
export function BomHost({ model, onPickBody }: BomHostProps) {
  const [open, setOpen] = useState(false);
  const doc = useDocument(model);
  const view = useModelView(model);
  useEffect(() => {
    const onOpen = (event: Event) => {
      const request = (event as CustomEvent<OpenBomRequest>).detail;
      // A dialog or a function (an extrusion) that holds the preview owns the model until it is confirmed or cancelled; the list would show the preview.
      if (answerReading(request, model.commands.workspace)) setOpen(true);
    };
    window.addEventListener(OPEN_BOM_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_BOM_EVENT, onOpen);
  }, [model]);
  const close = useCallback(() => setOpen(false), []);
  return <BomDialog open={open} onClose={close} doc={doc} model={view} onPickBody={onPickBody} />;
}
