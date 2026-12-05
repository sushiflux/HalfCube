// The dialog of the text tool, in the shared frame of the function dialogs (ui/feature-dialog): the text, the font, the weight and the height
// of the capital letters. It is a view on the tool (draw/text.ts keeps what is typed) and on text-form.ts (which says, on every key, whether
// the values make a text or what is wrong). The letters show in the sketch as outlines while the user types; OK or Enter makes the text, Esc
// or the close button throws it away.
//
// The dialog stands under the hint line of the sketch, in the same column as the line (SketchMode.tsx), so it follows the line's real height
// and never covers it.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { unitLabelOf } from "../../document/display.ts";
import { lengthUnitOf } from "../../document/units.ts";
import type { DocumentSettings } from "../../document/types.ts";
import { onTextFontState, textFontState } from "../../fonts/load.ts";
import { TEXT_FONTS, type TextFont } from "../../fonts/outline.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { FeatureDialog, useEscapeToCancel, type DialogMessage, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { unitName } from "../main/unit-labels.ts";
import type { SketchSession } from "./session.ts";
import { TextTool } from "./draw/text.ts";
import { heightText, textHintText, textProblemText } from "./text-form.ts";
import { textMessageCandidates } from "./text-reserve.ts";
import { useSessionState } from "./use-session.ts";

export interface TextToolDialogProps {
  session: SketchSession;
  /** The document settings: the unit the height is typed and shown in. */
  settings: DocumentSettings;
}

/** The dialog while the text tool has set the start of its baseline; nothing otherwise. */
export function TextToolDialog({ session, settings }: TextToolDialogProps) {
  // Every change of the session (a click, a key, an edit) draws this again, so the dialog goes away with the tool.
  useSessionState(session);
  const tool = session.activeTool;
  if (!(tool instanceof TextTool) || !tool.inProgress()) return null;
  return <TextDialog session={session} tool={tool} settings={settings} />;
}

const FONT_TEST_ID: Record<TextFont, string> = { Geist: "text-font-geist", "Geist Mono": "text-font-geist-mono" };

/** Selects the whole value when the field takes the keyboard, so typing replaces it at once. */
const selectAll = (event: { currentTarget: { select: () => void } }) => event.currentTarget.select();

/** The dialog itself, for a tool that has set the start of its baseline (exported for the tests of what it shows). */
export function TextDialog({ session, tool, settings }: { session: Pick<SketchSession, "refresh">; tool: TextTool; settings: DocumentSettings }) {
  const { t, language } = useI18n();
  const decimalComma = language === "de";
  const locale = { settings, decimalComma };
  // What the height is read with: set before the verdict is asked for, so the first one already knows the unit and the separator.
  tool.setLocale(locale);
  // The fonts arrive after the program started: the verdict (and the outlines in the view) are made again when they are in.
  const fonts = useSyncExternalStore(onTextFontState, textFontState, textFontState);
  useEffect(() => {
    session.refresh();
  }, [session, fonts]);
  const changed = useCallback(
    (apply: () => void) => {
      apply();
      session.refresh();
    },
    [session],
  );
  const cancel = useCallback(() => changed(() => tool.cancel()), [changed, tool]);
  const confirm = useCallback(() => {
    const made = tool.confirm();
    // The button shows its spinner while the editor works; the sketch changing (or the refusal) draws the dialog again after it.
    session.refresh();
    return made.then(() => session.refresh());
  }, [session, tool]);
  useEscapeToCancel(true, cancel);

  const verdict = tool.verdict();
  const form = tool.form;
  const problemIn = (field: "text" | "weight" | "height") => !verdict.ok && verdict.shown && verdict.field === field;
  const unit = lengthUnitOf(settings);
  const decimal = decimalComma ? "comma" : "point";

  const fields: FieldSpec[] = [
    {
      type: "text",
      id: "text",
      label: t("sketch.text.text"),
      value: form.text,
      onChange: (value) => changed(() => tool.setText(value)),
      ariaLabel: t("sketch.text.textLabel"),
      placeholder: t("sketch.text.textPlaceholder"),
      invalid: problemIn("text"),
      // The text is what the user types first, so it has the keyboard when the dialog opens; the height (a start value of 10 mm) is selected
      // as soon as it takes the keyboard, so typing replaces it at once.
      primary: true,
      testId: "text-text",
    },
    {
      type: "choice",
      id: "font",
      label: t("sketch.text.font"),
      ariaLabel: t("sketch.text.fontLabel"),
      value: form.font,
      onChange: (font) => changed(() => tool.setFont(font as TextFont)),
      options: TEXT_FONTS.map((font) => ({ value: font, label: font, testId: FONT_TEST_ID[font] })),
    },
    {
      type: "number",
      id: "weight",
      label: t("sketch.text.weight"),
      value: form.weight,
      onChange: (value) => changed(() => tool.setWeight(value)),
      unit: "",
      ariaLabel: t("sketch.text.weightLabel"),
      invalid: problemIn("weight"),
      extras: { onFocus: selectAll },
      testId: "text-weight",
      decimal,
    },
    {
      type: "length",
      id: "height",
      label: t("sketch.text.height"),
      tip: t("sketch.text.heightTip"),
      value: heightText(form, locale),
      onChange: (value) => changed(() => tool.setHeight(value)),
      unit: unitLabelOf(settings),
      ariaLabel: t("sketch.text.heightLabel", { unit: unitName(t, unit) }),
      invalid: problemIn("height"),
      extras: { onFocus: selectAll },
      testId: "text-height",
      decimal,
    },
  ];
  // The room under the fields is as tall as the longest message of this language at this width, so none of them moves a row.
  const reserve = useMemo(() => textMessageCandidates(t, { settings, decimalComma }), [t, settings, decimalComma]);
  const message: DialogMessage = verdict.ok
    ? { text: textHintText(t, verdict, locale), problem: false }
    : { text: textProblemText(t, verdict.problem, locale), problem: verdict.shown };

  return (
    <div data-overlay="" data-testid="text-panel" className="pointer-events-auto w-[372px] max-w-full">
      <FeatureDialog
        id="text"
        title={t("sketch.text.title")}
        glyph="toolText"
        ariaLabel={t("sketch.text.dialogLabel")}
        closeLabel={t("sketch.text.close")}
        fields={fields}
        message={message}
        messageAfter="height"
        messageReserve={reserve}
        focusKey=""
        canConfirm={verdict.ok && !tool.confirming}
        confirming={tool.confirming}
        mode="create"
        onConfirm={confirm}
        onCancel={cancel}
      />
    </div>
  );
}
