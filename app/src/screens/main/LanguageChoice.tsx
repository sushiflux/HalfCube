// The choice of the interface language in the settings: every offered language under its own name. Up to three stand side by side like the other choices of
// the page; more are one connected vertical list, like the colour themes.
import { languageInfo, offeredLanguages, type Language } from "../../i18n/registry.ts";
import { Segmented } from "../../ui/Segmented.tsx";

/** How many names fit in one row of the settings dialog at its smallest width. */
const IN_A_ROW = 3;

export interface LanguageChoiceProps {
  label: string;
  value: Language;
  onChange: (language: Language) => void;
  /** Tests hand in a longer list than the program offers today. */
  offered?: readonly Language[];
}

export function LanguageChoice({ label, value, onChange, offered = offeredLanguages }: LanguageChoiceProps) {
  const list = offered.length > IN_A_ROW;
  return (
    <Segmented<Language>
      label={label}
      value={value}
      onChange={onChange}
      options={offered.map((id) => ({ value: id, testId: `language-${id}`, label: languageInfo[id].name }))}
      {...(list ? { orientation: "vertical" as const, className: "min-w-[220px]" } : {})}
    />
  );
}
