// The file of a part and what is known about it, in words: in the properties and in the small windows of a part that comes from a file. The room for two lines of
// text is kept, so that what a look finds moves nothing below it.
import type { PartFile } from "../../files/link-watch.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { fileStateText, type FileStateText } from "./linked-part-model.ts";

const COLOUR: Record<FileStateText["tone"], string> = { new: "text-primary", warn: "text-warning", quiet: "text-muted" };

export interface LinkedFileLineProps {
  file: string;
  /** Null for a part inside another one and where the program cannot look: only the file is named then. */
  watch: PartFile | null;
  /** A look the user asked for is under way. */
  looking: boolean;
  testId: string;
}

export function LinkedFileLine({ file, watch, looking, testId }: LinkedFileLineProps) {
  const { t, language } = useI18n();
  const said = watch === null ? null : fileStateText(t, language, watch);
  const tone = said?.tone ?? "quiet";
  return (
    <div className="flex items-start gap-2.5">
      <span aria-hidden="true" className={cx("mt-0.5 flex flex-none text-[20px]", COLOUR[tone])}>
        <Glyph name={tone === "warn" ? "warning" : tone === "new" ? "linkedFileNew" : "linkedFile"} />
      </span>
      <p className="m-0 min-w-0">
        <b className="block font-semibold [overflow-wrap:anywhere]" data-testid={`${testId}-name`}>
          {file}
        </b>
        {said === null ? null : (
          <span role="status" data-testid={`${testId}-state`} data-tone={tone} className="block min-h-[2.8em] text-[12.5px] leading-[1.4] [overflow-wrap:anywhere] text-muted">
            {looking ? t("main.linkedPart.state.looking") : said.text}
          </span>
        )}
      </p>
    </div>
  );
}
