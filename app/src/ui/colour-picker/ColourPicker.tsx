// The colour picker of the program: hue, saturation and brightness as three gradient sliders with number fields, and the colour as hex text. It is built for
// the panel of a dialog (never the work area) and is controlled: `value` is the colour (#rrggbb), `onChange` runs for every change on the way (a live preview),
// `onCommit` once when a gesture or a typed value is done (the slider is released, a key is released, Enter or leaving a field). Every control works from the
// keyboard. A typed text is read on every keystroke: a text that is fine is applied at once, one that is not marks its field and says why in the one message
// line under the fields (its room is reserved, so nothing moves); nothing wrong is ever sent to the caller.
import { useEffect, useRef, useState } from "react";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../cx.ts";
import { checkHex, checkNumber, hexToHsv, hsvToHex, normaliseHex, trackEnds, type Hsv, type HexCheck, type NumberCheck } from "./colour-model.ts";
import { fieldClass } from "./fields.ts";
import { ReservedMessage } from "./ReservedMessage.tsx";
import { LABEL_COLUMN, SliderRow } from "./SliderRow.tsx";

export interface ColourPickerProps {
  /** The colour, #rrggbb. */
  value: string;
  /** A change on the way: a drag, a key, a typed colour that is complete. */
  onChange: (hex: string) => void;
  /** The change is done: the pointer or key was released, or a typed colour was confirmed. */
  onCommit: (hex: string) => void;
  /** The picker shows the colour and takes no change (a library entry). */
  disabled?: boolean;
  /** Prefix of the test ids. */
  testId?: string;
}

type Part = "h" | "s" | "v" | "hex";
type Drafts = Partial<Record<Part, string>>;

const HUE_TRACK = "linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)";
const gradient = ([a, b]: [string, string]): string => `linear-gradient(90deg,${a},${b})`;

/** The range and the wholeness of each number field. */
const RANGE: Record<Exclude<Part, "hex">, { max: number; whole: true }> = { h: { max: 360, whole: true }, s: { max: 100, whole: true }, v: { max: 100, whole: true } };

type Reading = { part: "hex"; hex: HexCheck } | { part: Exclude<Part, "hex">; number: NumberCheck };

function read(part: Part, text: string): Reading {
  if (part === "hex") return { part, hex: checkHex(text) };
  return { part, number: checkNumber(text, 0, RANGE[part].max, RANGE[part].whole) };
}

const isWrong = (r: Reading): boolean => ("hex" in r ? r.hex.state !== "ok" && r.hex.state !== "empty" : r.number.state !== "ok" && r.number.state !== "empty");

export function ColourPicker({ value, onChange, onCommit, disabled = false, testId = "colour" }: ColourPickerProps) {
  const t = useT();
  const [hsv, setHsvState] = useState<Hsv>(() => hexToHsv(value) ?? [0, 0, 0]);
  // The latest colour, for a commit that comes before React has drawn the change.
  const latest = useRef<Hsv>(hsv);
  const [drafts, setDrafts] = useState<Drafts>({});
  const messageId = `${testId}-message`;

  // After every drawing the ref holds what is shown (a colour that came from outside included).
  useEffect(() => {
    latest.current = hsv;
  });

  const setHsv = (next: Hsv) => {
    latest.current = next;
    setHsvState(next);
  };
  // The colour was changed from outside (another entry was chosen, an undo): follow it. A colour that this picker made itself is the same hex, so the
  // hue of a grey or a black, which the hex cannot hold, stays where the user put it.
  if (hsvToHex(hsv) !== normaliseHex(value)) {
    const next = hexToHsv(value);
    if (next) {
      setHsvState(next);
      if (Object.keys(drafts).length > 0) setDrafts({});
    }
  }

  const live = (next: Hsv) => {
    setHsv(next);
    setDrafts({});
    onChange(hsvToHex(next));
  };
  const finish = () => onCommit(hsvToHex(latest.current));

  const shown = (part: Part): string => {
    const draft = drafts[part];
    if (draft !== undefined) return draft;
    if (part === "hex") return hsvToHex(hsv).toUpperCase();
    return String(Math.round(part === "h" ? hsv[0] : (part === "s" ? hsv[1] : hsv[2]) * 100));
  };
  const reading = (part: Part): Reading | null => {
    const draft = drafts[part];
    return draft === undefined ? null : read(part, draft);
  };

  const type = (part: Part, text: string) => {
    setDrafts((d) => ({ ...d, [part]: text }));
    const r = read(part, text);
    if ("hex" in r) {
      if (r.hex.state !== "ok") return;
      const next = hexToHsv(r.hex.hex);
      if (!next) return;
      // A typed colour that is the one shown keeps the hue the sliders have (a grey has none in its hex).
      if (r.hex.hex !== hsvToHex(latest.current)) {
        setHsv(next);
        onChange(r.hex.hex);
      }
      return;
    }
    if (r.number.state !== "ok") return;
    const [h, s, v] = latest.current;
    const n = r.number.value;
    const next: Hsv = part === "h" ? [n, s, v] : part === "s" ? [h, n / 100, v] : [h, s, n / 100];
    if (hsvToHex(next) !== hsvToHex(latest.current)) {
      setHsv(next);
      onChange(hsvToHex(next));
    }
  };
  const apply = (part: Part) => {
    const draft = drafts[part];
    if (draft === undefined) return;
    const r = read(part, draft);
    const empty = "hex" in r ? r.hex.state === "empty" : r.number.state === "empty";
    if (empty) return revert(part);
    if (isWrong(r)) return;
    setDrafts((d) => {
      const { [part]: _gone, ...rest } = d;
      return rest;
    });
    finish();
  };
  const revert = (part: Part) =>
    setDrafts((d) => {
      const { [part]: _gone, ...rest } = d;
      return rest;
    });

  // The first problem among the typed texts, in the order of the fields, as the words of the one message line.
  const problem = (["h", "s", "v", "hex"] as const).map((p) => reading(p)).find((r) => r !== null && isWrong(r)) ?? null;
  const message = problem === null ? "" : problemText(t, problem);

  const units = { h: t("steps.materials.colour.unitDegrees"), s: t("steps.materials.colour.unitPercent"), v: t("steps.materials.colour.unitPercent") };
  const row = (part: Exclude<Part, "hex">, label: string, sliderValue: number, max: number, track: string) => {
    const r = reading(part);
    return (
      <SliderRow
        key={part}
        label={label}
        fieldLabel={t("steps.materials.colour.fieldOf", { label, unit: units[part] })}
        valueText={`${Math.round(sliderValue)} ${units[part]}`}
        value={sliderValue}
        min={0}
        max={max}
        track={track}
        disabled={disabled}
        text={shown(part)}
        invalid={r !== null && isWrong(r)}
        describedBy={messageId}
        dirty={drafts[part] !== undefined}
        onChange={(n) => {
          const [h, s, v] = latest.current;
          live(part === "h" ? [n, s, v] : part === "s" ? [h, n / 100, v] : [h, s, n / 100]);
        }}
        onCommit={finish}
        onText={(text) => type(part, text)}
        onApply={() => apply(part)}
        onRevert={() => revert(part)}
        testId={`${testId}-${part}`}
      />
    );
  };

  const hexReading = reading("hex");
  const hexInvalid = hexReading !== null && isWrong(hexReading);
  return (
    <div data-testid={testId} data-disabled={disabled || undefined}>
      {row("h", t("steps.materials.colour.hue"), hsv[0], 360, HUE_TRACK)}
      {row("s", t("steps.materials.colour.saturation"), hsv[1] * 100, 100, gradient(trackEnds("saturation", hsv)))}
      {row("v", t("steps.materials.colour.value"), hsv[2] * 100, 100, gradient(trackEnds("value", hsv)))}
      <div className={cx("grid items-center gap-2", LABEL_COLUMN)}>
        <span className="text-[13px] font-medium">{t("steps.materials.colour.hex")}</span>
        <input
          value={shown("hex")}
          readOnly={disabled}
          tabIndex={disabled ? -1 : undefined}
          aria-label={t("steps.materials.colour.hexLabel")}
          aria-invalid={hexInvalid}
          aria-describedby={hexInvalid ? messageId : undefined}
          aria-readonly={disabled || undefined}
          data-testid={`${testId}-hex`}
          maxLength={32}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => type("hex", event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              apply("hex");
            } else if (event.key === "Escape" && drafts.hex !== undefined) {
              event.preventDefault();
              event.stopPropagation();
              revert("hex");
            }
          }}
          onBlur={() => apply("hex")}
          className={fieldClass({ invalid: hexInvalid, locked: disabled, mono: true, className: "col-span-2 w-[112px]" })}
        />
      </div>
      {/* The one message line of the picker. Its room is reserved for two lines, so a message never moves the fields below. */}
      <ReservedMessage id={messageId} text={message} testId={`${testId}-message`} className="mt-1 mb-2" />
    </div>
  );
}

/** The words of a typed text that cannot be applied: the rule with the state of the text. */
export function problemText(t: ReturnType<typeof useT>, problem: Reading): string {
  if ("hex" in problem) {
    const check = problem.hex;
    if (check.state === "char") return t("steps.materials.colour.hexChar", { char: check.char });
    if (check.state === "short") return t("steps.materials.colour.hexShort", { current: check.length });
    if (check.state === "long") return t("steps.materials.colour.hexLong", { current: check.length });
    return "";
  }
  const check = problem.number;
  if (check.state === "notNumber") return t("rules.notANumber");
  if (check.state === "range") return t("rules.outOfRange", { value: check.value, min: 0, max: RANGE[problem.part].max });
  return "";
}
