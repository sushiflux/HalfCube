// The classes to pick a fit from: those in common use, grouped by what each group does at this size, and a field for any other. These are facts from the tables;
// none is proposed and none is chosen ahead.
import { useState } from "react";
import type { Translate } from "../../../../i18n/core.ts";
import { cx } from "../../../../ui/cx.ts";
import { Segmented } from "../../../../ui/Segmented.tsx";
import { classGroups, classIssue, classTexts, sizeText, type ClassIssue, type Measure } from "./tolerance-model.ts";

export function classIssueText(t: Translate, issue: ClassIssue, code: string): string {
  return t(`main.drawingTolerance.issue.${issue}`, { code });
}

export interface ClassListProps {
  t: Translate;
  measure: Measure;
  /** The class of this part; absent while it is picked. With it, the list is of the other kind. */
  against?: string;
  chosen: string;
  onPick: (code: string) => void;
}

export function ClassList({ t, measure, against, chosen, onPick }: ClassListProps) {
  const partner = against !== undefined;
  // Which kind a list shows follows what is chosen; for the other part it is always the opposite of this one.
  const [side, setSide] = useState<"hole" | "shaft">(() => (chosen ? (chosen[0] === chosen[0]!.toUpperCase() ? "hole" : "shaft") : "hole"));
  const hole = partner ? !(against[0] === against[0]!.toUpperCase()) : side === "hole";
  const [typed, setTyped] = useState("");
  const code = typed.trim();
  // Half a class is not wrong yet: letters without their number stay calm until Enter.
  const [tried, setTried] = useState(false);
  const issue = code ? classIssue(code, measure.nominal, against) : null;
  const shown = issue && (tried || issue !== "form" || !/^[A-Za-z]{0,2}\d?$/.test(code)) ? issue : null;
  const groups = classGroups(hole, measure.nominal);
  const size = sizeText(measure.nominal, measure);
  return (
    <div className="pb-1">
      <div className="flex min-h-9 items-center justify-between gap-3 border-b border-line px-3 py-1">
        <b className="font-semibold">{t(`main.drawingTolerance.classes.${partner ? (hole ? "partnerHole" : "partnerShaft") : hole ? "hole" : "shaft"}`)}</b>
        {partner ? null : (
          <Segmented
            size="sm"
            orientation="horizontal"
            label={t("main.drawingTolerance.classes.side")}
            value={side}
            onChange={setSide}
            options={[
              { value: "hole", label: t("main.drawingTolerance.classes.sideHole"), testId: "tol-side-hole" },
              { value: "shaft", label: t("main.drawingTolerance.classes.sideShaft"), testId: "tol-side-shaft" },
            ]}
          />
        )}
      </div>
      {measure.nominal > 500 ? <p className="m-0 px-3 py-2 text-error">{t("main.drawingTolerance.issue.tooLarge")}</p> : null}
      {groups.map((group) => (
        <div key={group.zone} role="group" aria-label={t(`main.drawingTolerance.classes.${group.zone}`, { size })} className="grid grid-cols-[148px_1fr] items-center gap-2 border-b border-line px-3 py-1.5">
          <p className="m-0 leading-[16px]">
            <b className="block font-semibold">{t(`main.drawingTolerance.classes.${group.zone}`, { size })}</b>
            <span className="text-[12px] text-muted">{t(`main.drawingTolerance.classes.${group.zone}Note`)}</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {group.classes.map((c) => (
              <button
                key={c.code}
                type="button"
                aria-pressed={c.code === chosen}
                data-testid={`tol-class-${c.code}`}
                onClick={() => onPick(c.code)}
                className={cx("flex w-[54px] cursor-pointer flex-col items-center rounded-ctl border py-0.5 leading-[14px]", c.code === chosen ? "border-primary bg-primary-soft" : "border-line-strong hover:bg-surface-2")}
              >
                <b className="text-[13px] leading-[18px] font-semibold">{c.code}</b>
                {classTexts(c.upper, c.lower, measure).map((text, i) => (
                  <small key={i === 0 ? "upper" : "lower"} className="text-[10.5px] text-muted tabular-nums">
                    {text}
                  </small>
                ))}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="px-3 pt-1.5 pb-1">
        <label className="flex items-center gap-2">
          <span className="text-muted">{t("main.drawingTolerance.classes.other")}</span>
          <input
            type="text"
            value={typed}
            size={5}
            maxLength={4}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={shown !== null}
            data-testid="tol-class-other"
            onChange={(e) => {
              setTyped(e.currentTarget.value);
              setTried(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (code && !issue) onPick(code);
                else setTried(true);
              } else if (e.key === "Escape" && typed !== "") {
                e.preventDefault();
                e.stopPropagation();
                setTyped("");
                setTried(false);
              }
            }}
            className={cx("h-7 w-[64px] rounded-ctl border bg-surface px-2 text-[13px] text-fg outline-none focus:border-primary", shown ? "border-error" : "border-line-strong")}
          />
        </label>
        {/* The room for the reason is kept, so the list does not grow while a class is typed. */}
        <p role="alert" data-testid="tol-class-issue" className="m-0 mt-1 min-h-[34px] text-[12px] leading-[17px] text-error">
          {shown ? classIssueText(t, shown, code) : null}
        </p>
      </div>
      {partner && chosen ? (
        <div className="border-t border-line px-3 py-1">
          <button type="button" data-testid="tol-class-without" onClick={() => onPick("")} className="cursor-pointer rounded-sm px-1 font-semibold text-primary hover:underline">
            {t("main.drawingTolerance.classes.without")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
