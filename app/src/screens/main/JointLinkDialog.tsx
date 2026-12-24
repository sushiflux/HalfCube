// "Verknüpfen …": one connection follows another one in a ratio (two doors that open together). Our own dialog: the connections it can follow as a list to choose
// from, the ratio as a number, "Verknüpfen" and "Abbrechen". Only connections with one value (Drehen, Schieben) that follow no other one can be chosen; the
// command checks the same and refuses everything else.
import { useState } from "react";
import { valueKindsOf } from "../../assembly/joint-drive.ts";
import type { Joint } from "../../document/types.ts";
import { useT } from "../../i18n/runtime.ts";
import { KIND_GLYPH } from "../../steps/joint/JointWindow.tsx";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { Field } from "../../ui/Field.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { parseNumber, type Rule } from "../../ui/rules.ts";

export interface JointLinkDialogProps {
  /** The connection that is to follow. */
  joint: Joint;
  /** The connections it can follow. */
  candidates: readonly Joint[];
  decimalComma: boolean;
  onConfirm: (leader: string, ratio: number) => Promise<boolean>;
  onClose: () => void;
}

const ratioRule: Rule = {
  id: "ratio",
  check: (value) => {
    const n = parseNumber(value.replace("−", "-"));
    if (n === undefined) return { key: "rules.notANumber" };
    if (n === 0) return { key: "steps.joint.motion.linkRatioZero" };
    return undefined;
  },
  appliesToEmpty: true,
  reserve: { key: "steps.joint.motion.linkRatioZero" },
};

export function JointLinkDialog({ joint, candidates, decimalComma, onConfirm, onClose }: JointLinkDialogProps) {
  const t = useT();
  const [leader, setLeader] = useState<string | null>(candidates[0]?.id ?? null);
  const [ratio, setRatio] = useState(decimalComma ? "1" : "1");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const n = parseNumber(ratio.replace("−", "-"));
  const valid = leader !== null && n !== undefined && n !== 0;
  const unitOf = (j: Joint) => t(valueKindsOf(j)[0] === "angle" ? "steps.joint.motion.valueAngle" : "steps.joint.motion.valueLength");
  const chosen = candidates.find((c) => c.id === leader);
  const confirm = async () => {
    setTried(true);
    if (!valid || busy) return;
    setBusy(true);
    const done = leader !== null && n !== undefined ? await onConfirm(leader, n) : false;
    setBusy(false);
    if (done) onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("steps.joint.motion.linkTitle")}
      size="sm"
      footer={
        <>
          <Button variant="neutral" onClick={onClose} data-testid="joint-link-cancel">
            {t("steps.joint.motion.linkCancel")}
          </Button>
          {candidates.length > 0 ? (
            <Button variant="primary" loading={busy} disabled={!valid && tried} onClick={() => void confirm()} data-testid="joint-link-confirm">
              {t("steps.joint.motion.linkConfirm")}
            </Button>
          ) : null}
        </>
      }
    >
      <div data-testid="joint-link-dialog" className="grid gap-3 pb-1">
        <p>{t(candidates.length > 0 ? "steps.joint.motion.linkText" : "steps.joint.motion.linkNone", { name: joint.name })}</p>
        {candidates.length > 0 ? (
          <>
            <div role="radiogroup" aria-label={t("steps.joint.motion.linkLeader")} className="grid gap-1">
              <span className="text-[13px] font-medium text-muted">{t("steps.joint.motion.linkLeader")}</span>
              {candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={leader === c.id}
                  data-testid={`joint-link-option-${c.id}`}
                  onClick={() => setLeader(c.id)}
                  className={cx(
                    "flex h-9 cursor-pointer items-center gap-2 rounded-ctl border px-3 text-left text-[13.5px] font-medium focus-visible:outline-2 focus-visible:outline-primary",
                    leader === c.id ? "border-primary bg-primary-soft text-fg" : "border-line-strong bg-surface text-fg hover:bg-surface-2",
                  )}
                >
                  <span aria-hidden="true" className="flex text-[18px]">
                    <Glyph name={KIND_GLYPH[c.kind]} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="text-[12px] text-muted">{t(`steps.joint.kind.${c.kind}`)}</span>
                </button>
              ))}
            </div>
            <Field
              label={t("steps.joint.motion.linkRatio")}
              value={ratio}
              onChange={setRatio}
              rules={[ratioRule]}
              submitAttempted={tried}
              inputMode="decimal"
              hint={chosen ? `${t("steps.joint.motion.linkUnits", { follower: unitOf(joint), leader: unitOf(chosen) })} · ${t("steps.joint.motion.linkRatioHint")}` : t("steps.joint.motion.linkRatioHint")}
            />
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
