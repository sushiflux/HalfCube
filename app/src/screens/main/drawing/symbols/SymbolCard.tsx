// The card at a tolerance frame, datum letter or surface sign: what it says, whether its arrow means the surface or the axis, and what has to be said about it. A new
// frame or surface sign starts empty. Hints concern the user's own entry only; nothing is refused or changed because of them.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { symbolHints, symbolNumber, typedNumber, typedTolerance } from "../../../../drawing/symbols/words.ts";
import { toleranceSize, type DimensionFormat } from "../../../../drawing/tolerance.ts";
import { TOLERANCE_SIGNS } from "../../../../drawing/symbols/glyphs.ts";
import type { SheetScene } from "../../../../drawing/types.ts";
import type { DrawingSymbol } from "../../../../engine/generated/protocol.ts";
import type { Drawing } from "../../../../document/types.ts";
import { lengthUnitInfo, lengthUnitOf } from "../../../../document/units.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { cx } from "../../../../ui/cx.ts";
import { FloatingMenu, MenuItem } from "../../../../ui/FloatingMenu.tsx";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Segmented } from "../../../../ui/Segmented.tsx";
import { Tip } from "../../../../ui/Tip.tsx";
import { applyingField } from "../../../../ui/typing-target.ts";
import type { SheetPlacement, Size } from "../sheet-view.ts";
import { placeCard } from "../tolerance/tolerance-model.ts";
import { SurfaceIcon, ToleranceIcon } from "./SymbolIcon.tsx";
import { draftBox, type SymbolFields, type SymbolsEdit } from "./use-symbols.ts";

const WIDTH = 460;

export interface SymbolCardProps {
  t: Translate;
  symbols: SymbolsEdit;
  scene: SheetScene;
  /** All sheets count: a frame may name a datum that stands on another one. */
  drawing: Drawing;
  place: SheetPlacement;
  size: Size;
  format: DimensionFormat;
}

export function SymbolCard(props: SymbolCardProps) {
  const { symbols, scene } = props;
  const own = symbols.symbols.find((s) => s.id === symbols.chosen);
  const box = symbols.draft ? draftBox(symbols.draft) : own ? scene.symbols?.get(own.id)?.box : undefined;
  if (!box || symbols.dragging || symbols.attaching !== null || (!own && !symbols.draft)) return null;
  // What is typed belongs to one symbol; the draft becomes the chosen one once it says enough.
  return <Card key={own?.id ?? "draft"} {...props} own={own} box={box} />;
}

function Card({ t, symbols, scene, drawing, place, size, format, own, box }: SymbolCardProps & { own: DrawingSymbol | undefined; box: { x: number; y: number; width: number; height: number } }) {
  const signButton = useRef<HTMLButtonElement>(null);
  /** The button the list of signs hangs on, while it is open. */
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const open = menu !== null;
  const [height, setHeight] = useState(0);
  const [spot, setSpot] = useState<{ view: string; left: number; top: number } | null>(null);
  const [textInstead, setTextInstead] = useState(false);
  /** The parameter chosen for a sign that still says a text; it comes with the value. */
  const [pending, setPending] = useState<"Ra" | "Rz" | null>(null);
  const measured = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const measure = () => setHeight(element.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // Placed when it comes and again when the sheet is moved or zoomed, never for what is typed.
  const width = Math.min(WIDTH, size.width - 16);
  const view = `${place.k} ${place.x} ${place.y} ${size.width} ${size.height}`;
  if (height > 0 && spot?.view !== view) setSpot({ view, ...placeCard(box, place, size, { width, height }) });

  const said = own ?? symbols.draft!;
  const kind = said.kind;
  const fields = said as SymbolFields;
  const state = own ? scene.symbols?.get(own.id)?.state : undefined;
  const all = drawing.sheets.flatMap((s) => s.symbols ?? []);
  const hints = own ? symbolHints(own, all) : [];
  const set = symbols.set;
  const number = (value: number | undefined) => (value === undefined ? "" : symbolNumber(value, format.decimalComma));
  const datums = fields.datums ?? [];
  const setDatum = (index: number, letter: string) => {
    const next = [0, 1, 2].map((i) => (i === index ? letter : (datums[i] ?? "")));
    set({ datums: next.filter((l) => l !== "") });
  };
  const letter = (typed: string) => (typed === "" || /^[A-Z]{1,2}$/.test(typed) ? null : t("main.drawingSymbols.card.badLetter"));
  const amount = (typed: string) => (typedNumber(typed) === null ? t("main.drawingSymbols.card.badNumber") : null);
  const zone = (typed: string) => (typedTolerance(typed, format) === null ? t("main.drawingSymbols.card.badNumber") : null);
  const words = textInstead || (fields.text !== undefined && pending === null);
  const parameter = fields.text === undefined ? fields.parameter : (pending ?? undefined);

  return (
    <div
      ref={measured}
      role="toolbar"
      aria-label={t("main.drawingSymbols.card.sign")}
      data-testid="sheet-symbol-card"
      data-kind={kind}
      className="absolute z-10 flex flex-col gap-2 rounded-card border border-line-strong bg-surface px-3 pt-1 pb-2.5 text-[13px] text-fg shadow-dialog"
      style={{ left: spot?.left ?? 0, top: spot ? Math.max(8, Math.min(spot.top, size.height - height - 8)) : 0, width, visibility: spot ? undefined : "hidden" }}
    >
      <div className="flex min-h-9 items-center gap-2.5">
        <b className="min-w-0 flex-1 text-[13.5px] font-semibold break-words">{t(`main.drawingSymbols.menu.${kind}`)}</b>
        {kind === "frame" ? (
          <>
            <button
              ref={signButton}
              type="button"
              aria-haspopup="menu"
              aria-expanded={open}
              aria-label={t("main.drawingSymbols.card.sign")}
              data-testid="symbol-sign"
              onClick={(e) => setMenu(open ? null : e.currentTarget)}
              className="inline-flex h-7 min-w-0 cursor-pointer items-center gap-1.5 rounded-ctl border border-line-strong px-2 hover:bg-surface-2"
            >
              {fields.sign ? <ToleranceIcon sign={fields.sign} size={16} /> : null}
              <span className={cx("truncate", fields.sign ? "" : "text-muted")}>{fields.sign ? t(`main.drawingSymbols.sign.${fields.sign}`) : t("main.drawingSymbols.card.chooseSign")}</span>
              <Glyph name="chevronDown" size={14} />
            </button>
            <Field label={t("main.drawingSymbols.card.value")} value={fields.value === undefined ? "" : toleranceSize(fields.value, format)} width="w-16" testId="symbol-value" problem={zone} onCommit={(typed) => set({ value: typedTolerance(typed, format)! })} />
            <span className="-ml-1.5 text-muted">{lengthUnitInfo(lengthUnitOf(format.settings)).label}</span>
          </>
        ) : null}
        {own ? (
          <Tip label={t("main.drawingSymbols.card.delete")} align="end" className="[--hc-tip-max:200px]">
            <button type="button" aria-label={t("main.drawingSymbols.card.delete")} data-testid="symbol-delete" onClick={() => symbols.remove()} className="inline-grid size-8 flex-none cursor-pointer place-items-center rounded-ctl text-[17px] text-destructive hover:bg-destructive/10">
              <Glyph name="trash" />
            </button>
          </Tip>
        ) : null}
      </div>

      {own && state === "lost" ? (
        <Note tone="destructive" testId="symbol-lost" text={t("main.drawingSymbols.card.lost")} action={t("main.drawingSymbols.card.reattach")} onAction={() => symbols.reattach(own.id)} />
      ) : null}
      {own && state === "changed" ? <Note testId="symbol-changed" text={t("main.drawingSymbols.card.changed")} action={t("main.drawingSymbols.card.confirm")} onAction={symbols.confirm} /> : null}
      {state === "noSize" || state === "unknown" ? <Note testId={`symbol-${state}`} text={t(`main.drawingSymbols.card.${state}`)} /> : null}

      {kind === "frame" ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <Checkbox tone="text" data-testid="symbol-round" checked={fields.round === true} onChange={(round) => set({ round })} label={t("main.drawingSymbols.card.round")} />
          <span className="flex items-center gap-2">
            <span className="text-muted">{t("main.drawingSymbols.card.datums")}</span>
            {[0, 1, 2].map((i) => (
              <Field
                key={i}
                label={t("main.drawingSymbols.card.datumNumber", { number: i + 1 })}
                value={datums[i] ?? ""}
                width="w-8"
                testId={`symbol-datum-${i}`}
                upper
                problem={letter}
                onCommit={(typed) => setDatum(i, typed)}
              />
            ))}
          </span>
        </div>
      ) : null}

      {kind === "datum" ? (
        <div className="flex items-center gap-2">
          <span className="text-muted">{t("main.drawingSymbols.card.letter")}</span>
          <Field label={t("main.drawingSymbols.card.letter")} value={fields.letter ?? ""} width="w-10" testId="symbol-letter" upper problem={(typed) => (typed === "" ? t("main.drawingSymbols.card.badLetter") : letter(typed))} onCommit={(next) => set({ letter: next })} />
        </div>
      ) : null}

      {kind === "surface" ? (
        <>
          <Row name={t("main.drawingSymbols.card.process")}>
            <Segmented
              size="sm"
              dense
              label={t("main.drawingSymbols.card.process")}
              value={fields.process ?? "any"}
              onChange={(process) => set({ process })}
              options={(["any", "removed", "kept"] as const).map((v) => ({
                value: v,
                testId: `symbol-process-${v}`,
                label: (
                  <span className="inline-flex items-center gap-1">
                    <SurfaceIcon symbol={{ process: v, older: true }} size={15} />
                    {t(`main.drawingSymbols.card.${v}`)}
                  </span>
                ),
              }))}
            />
          </Row>
          <Row name={t("main.drawingSymbols.card.says")}>
            <span className="flex items-center gap-2">
              <Segmented
                size="sm"
                dense
                label={t("main.drawingSymbols.card.says")}
                value={words ? "text" : (parameter ?? "Ra")}
                onChange={(next) => {
                  setTextInstead(next === "text");
                  if (next === "text") return;
                  // A sign with a text gets its parameter together with the value.
                  if (fields.text === undefined) set({ parameter: next });
                  else setPending(next);
                }}
                options={[
                  { value: "Ra", label: "Ra", testId: "symbol-ra" },
                  { value: "Rz", label: "Rz", testId: "symbol-rz" },
                  { value: "text", label: t("main.drawingSymbols.card.text"), testId: "symbol-text" },
                ]}
              />
              {words ? (
                <Field label={t("main.drawingSymbols.card.text")} value={fields.text ?? ""} width="w-32" testId="symbol-words" onCommit={(text) => {
                  if (text === "") return;
                  setPending(null);
                  set({ text });
                }} />
              ) : (
                <>
                  <Field label={t("main.drawingSymbols.card.roughness")} value={number(fields.value)} width="w-14" testId="symbol-roughness" problem={amount} onCommit={(typed) => set({ parameter: parameter ?? "Ra", value: typedNumber(typed)! })} />
                  <span className="-ml-1 text-muted">µm</span>
                </>
              )}
            </span>
          </Row>
          <Row name={t("main.drawingSymbols.card.form")}>
            <Segmented
              size="sm"
              dense
              label={t("main.drawingSymbols.card.form")}
              value={fields.older ? "old" : "new"}
              onChange={(next) => set({ older: next === "old" })}
              options={[
                { value: "new", label: t("main.drawingSymbols.card.newForm"), testId: "symbol-form-new" },
                { value: "old", label: t("main.drawingSymbols.card.oldForm"), testId: "symbol-form-old" },
              ]}
            />
          </Row>
        </>
      ) : (
        <Row name={t("main.drawingSymbols.card.target")}>
          <Segmented
            size="sm"
            dense
            label={t("main.drawingSymbols.card.target")}
            value={fields.axis ? "axis" : "face"}
            onChange={(next) => set({ axis: next === "axis" })}
            options={[
              { value: "face", label: t("main.drawingSymbols.card.face"), testId: "symbol-face" },
              { value: "axis", label: t("main.drawingSymbols.card.axis"), testId: "symbol-axis" },
            ]}
          />
        </Row>
      )}

      {hints.map((hint) => (
        <p key={hint.kind} role="status" data-testid="symbol-hint" className="m-0 flex items-start gap-2 text-[12.5px] leading-[18px]">
          <Glyph name="warning" size={17} className="flex-none text-warning" />
          <span>
            {t(`main.drawingSymbols.hint.${hint.kind}`, {
              sign: own?.kind === "frame" ? t(`main.drawingSymbols.sign.${own.sign}`) : "",
              letters: hint.kind === "datumUnknown" ? hint.letters : "",
              letter: hint.kind === "letterTwice" ? hint.letter : "",
            })}
          </span>
        </p>
      ))}

      {open ? (
        <FloatingMenu
          anchor={{ el: menu }}
          label={t("main.drawingSymbols.card.sign")}
          width={230}
          testId="symbol-sign-menu"
          onClose={(focusBack) => {
            if (focusBack) signButton.current?.focus();
            setMenu(null);
          }}
        >
          {TOLERANCE_SIGNS.map((sign) => (
            <MenuItem
              key={sign}
              role="menuitemradio"
              checked={fields.sign === sign}
              initial={fields.sign === sign}
              label={t(`main.drawingSymbols.sign.${sign}`)}
              icon={<ToleranceIcon sign={sign} />}
              testId={`symbol-sign-${sign}`}
              onSelect={() => {
                setMenu(null);
                signButton.current?.focus();
                set({ sign });
              }}
            />
          ))}
        </FloatingMenu>
      ) : null}
    </div>
  );
}

const Row = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-2">
    <span className="min-w-[96px] text-muted">{name}</span>
    {children}
  </div>
);

function Note({ text, action, onAction, testId, tone }: { text: string; action?: string; onAction?: () => void; testId: string; tone?: "destructive" }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1" data-testid={testId}>
      <span className={tone ? "text-destructive" : "text-muted"}>{text}</span>
      {action ? (
        <button type="button" data-testid={`${testId}-action`} onClick={onAction} className="cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline">
          {action}
        </button>
      ) : null}
    </div>
  );
}

/** Enter or leaving the field keeps what is typed, Esc and the right button put the old one back. What cannot be kept says why and stays for correcting. */
function Field({ label, value, width, testId, onCommit, problem, upper = false }: { label: string; value: string; width: string; testId: string; onCommit: (next: string) => void; problem?: (typed: string) => string | null; upper?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  // A new value, as after an undo, takes the place of what was typed; the field itself stays, and with it the focus.
  const [of, setOf] = useState(value);
  if (of !== value) {
    setOf(value);
    setDraft(null);
  }
  const shown = draft ?? value;
  const issue = draft === null ? null : (problem?.(draft.trim()) ?? null);
  const dropped = useRef(false);
  const open = draft !== null;
  useEffect(() => {
    if (!open) return;
    const drop = (event: globalThis.PointerEvent) => {
      if (event.button !== 2) return;
      dropped.current = true;
      setDraft(null);
    };
    window.addEventListener("pointerdown", drop, true);
    return () => window.removeEventListener("pointerdown", drop, true);
  }, [open]);
  const keep = () => {
    if (dropped.current || draft === null) return;
    const typed = draft.trim();
    if (typed !== value && problem?.(typed)) return;
    setDraft(null);
    if (typed !== value) onCommit(typed);
  };
  return (
    <span className="inline-flex min-w-0 flex-col">
      <input
        type="text"
        value={shown}
        aria-label={label}
        aria-invalid={issue !== null}
        data-testid={testId}
        {...applyingField(draft !== null && draft.trim() !== value)}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => {
          dropped.current = false;
          setDraft(upper ? e.currentTarget.value.toUpperCase() : e.currentTarget.value);
        }}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            keep();
          } else if (e.key === "Escape" && draft !== null) {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
          }
        }}
        className={cx("h-7 border-b bg-transparent px-0.5 text-center text-[13px] text-fg outline-none focus:border-primary", width, issue ? "border-destructive" : "border-line-strong")}
      />
      {issue ? (
        <span role="alert" className="mt-0.5 max-w-[190px] text-[12px] whitespace-normal text-error">
          {issue}
        </span>
      ) : null}
    </span>
  );
}
