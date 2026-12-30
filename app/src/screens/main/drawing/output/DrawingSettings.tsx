// The settings page "Zeichnungen": own name, own logo, the default tolerance and the kept template. New drawings take them over; drawings there are keep what they have.
import { useEffect, useState } from "react";
import { MAX_DRAWING_TEXT_CHARS } from "../../../../engine/generated/protocol.ts";
import { drawingTextIssue } from "../../../../document/drawings.ts";
import { useI18n, useT } from "../../../../i18n/runtime.ts";
import { usesDecimalComma } from "../../../../i18n/registry.ts";
import { getDesktopBridge } from "../../../../platform.ts";
import { DRAWING_NAME_KEY, DRAWING_TOLERANCE_KEY } from "../../../../prefs/setting-keys.ts";
import { Button } from "../../../../ui/Button.tsx";
import { cx } from "../../../../ui/cx.ts";
import { Field } from "../../../../ui/Field.tsx";
import { maxLength, type Rule } from "../../../../ui/rules.ts";
import { Row } from "../../SettingsRow.tsx";
import { templateWords } from "../sheet-setup/template-words.ts";
import { forgetTemplate, keepOwnText, ownText, readTemplate, type OwnTextKey } from "./drawing-prefs.ts";
import { LogoPicker, type LogoFailure } from "./LogoPicker.tsx";

const noHidden: Rule = {
  id: "hidden",
  check: (value) => (drawingTextIssue(value) === "hidden" ? { key: "main.drawingOutput.settings.hidden" } : undefined),
  reserve: { key: "main.drawingOutput.settings.hidden" },
};
const RULES = [maxLength(MAX_DRAWING_TEXT_CHARS), noHidden];

function OwnText({ storeKey, label, hint, placeholder, testId }: { storeKey: OwnTextKey; label: string; hint: string; placeholder?: string; testId: string }) {
  const [value, setValue] = useState(() => ownText(storeKey));
  return (
    <div data-testid={testId}>
      <Field
        label={label}
        hint={hint}
        value={value}
        rules={RULES}
        autoComplete="off"
        {...(placeholder ? { placeholder } : {})}
        onChange={(next) => {
          setValue(next);
          keepOwnText(storeKey, next);
        }}
        className="max-w-[420px]"
      />
    </div>
  );
}

/** What the kept template holds, and the way to forget it. It is kept from a sheet, in the paper window. */
function Template() {
  const { t, language } = useI18n();
  const [stored, setStored] = useState(readTemplate);
  const w = "main.drawingSheetSetup.template";
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2" data-testid="drawing-own-template">
      <p data-testid="drawing-own-template-holds" className={cx("m-0 min-w-0 flex-1 basis-[240px] pt-1.5 text-[13px] leading-[1.45] select-text", stored.state === "damaged" ? "text-destructive" : "text-muted")}>
        {stored.state === "kept" ? t(`${w}.kept`, { what: templateWords(t, usesDecimalComma(language), stored.template) }) : stored.state === "damaged" ? t(`${w}.damaged`) : t(`${w}.none`)}
      </p>
      <Button
        size="sm"
        disabled={stored.state === "none"}
        data-testid="drawing-own-template-forget"
        onClick={() => {
          forgetTemplate();
          setStored(readTemplate());
        }}
      >
        {t(`${w}.forget`)}
      </Button>
    </div>
  );
}

export function DrawingSettings() {
  const t = useT();
  const bridge = getDesktopBridge()?.drawingLogo;
  const [logo, setLogo] = useState<Uint8Array | null>(null);
  useEffect(() => {
    let gone = false;
    void bridge?.load().then(
      (bytes) => {
        if (!gone) setLogo(bytes);
      },
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [bridge]);

  const failed = (detail: string): LogoFailure => ({ headline: t("main.drawingOutput.logo.notStored"), code: "HC-DRAWING-LOGO", detail });
  const keep = async (bytes: Uint8Array): Promise<LogoFailure | null> => {
    if (!bridge) return failed("");
    const answer = await bridge.save(bytes);
    if (!answer.ok) return failed(answer.message);
    setLogo(bytes);
    return null;
  };
  const remove = async (): Promise<LogoFailure | null> => {
    const answer = await bridge?.remove();
    if (answer && !answer.ok) return failed(answer.message);
    setLogo(null);
    return null;
  };

  return (
    <>
      <p className="pt-1 pb-1 text-[12.5px] leading-snug text-muted">{t("main.drawingOutput.settings.intro")}</p>
      <Row label={t("main.drawingOutput.settings.name")} testId="setting-drawing-name">
        <OwnText storeKey={DRAWING_NAME_KEY} label={t("main.drawingOutput.settings.nameLabel")} hint={t("main.drawingOutput.settings.nameHint")} testId="drawing-own-name" />
      </Row>
      <Row label={t("main.drawingOutput.settings.logo")} testId="setting-drawing-logo">
        <LogoPicker bytes={logo} onChoose={keep} onRemove={remove} disabled={!bridge} testId="drawing-own-logo" />
        <p className="mt-1.5 text-[12.5px] leading-[1.4] text-muted">{t("main.drawingOutput.settings.logoHint")}</p>
      </Row>
      <Row label={t("main.drawingOutput.settings.tolerance")} testId="setting-drawing-tolerance">
        <OwnText storeKey={DRAWING_TOLERANCE_KEY} label={t("main.drawingOutput.settings.toleranceLabel")} hint={t("main.drawingOutput.settings.toleranceHint")} placeholder={t("main.drawingOutput.settings.tolerancePlaceholder")} testId="drawing-own-tolerance" />
      </Row>
      <Row label={t("main.drawingSheetSetup.template.title")} testId="setting-drawing-template">
        <Template />
      </Row>
    </>
  );
}
