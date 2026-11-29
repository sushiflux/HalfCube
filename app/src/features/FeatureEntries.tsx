// The entries of an area: title with key caps, the note as quieter second text, sub-entries indented on a thin line. While a query is
// typed the hit words carry a marker. Text is never cut: notes wrap.
import type { Language } from "../i18n/types.ts";
import { keyCaps, pick, type FeatureItem } from "./data.ts";
import { highlight } from "./search.ts";

/** A key cap in the style of the key badge of the saved views in the browser tree. */
export function KeyCap({ label }: { label: string }) {
  return (
    <kbd
      data-testid="feature-key"
      className="mono inline-grid h-[17px] min-w-[17px] place-items-center rounded-[3px] border border-line-strong bg-surface px-1 text-[11px] leading-none font-semibold whitespace-nowrap text-muted"
    >
      {label}
    </kbd>
  );
}

function Marked({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlight(text, query).map((part, index) =>
        part.hit ? (
          <mark key={index} data-testid="feature-hit" className="rounded-[2px] bg-primary-soft text-fg shadow-[0_0_0_1px_var(--c-primary-soft)]">
            {part.text}
          </mark>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

function Entry({ item, level, query, language }: { item: FeatureItem; level: 0 | 1; query: string; language: Language }) {
  return (
    <div className={level === 0 ? "border-t border-line py-[11px] pb-3 first:border-t-0" : "py-1 pb-[5px]"} data-testid={level === 0 ? "feature-entry" : "feature-subentry"}>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <span className={level === 0 ? "text-[13.5px] font-semibold" : "text-[13px] font-medium"}>
          <Marked text={pick(item.title, language)} query={query} />
        </span>
        {item.key ? keyCaps(item.key, language).map((label) => <KeyCap key={label} label={label} />) : null}
      </div>
      {item.note ? (
        <p className={`m-0 text-[12.5px] leading-[1.5] text-muted ${level === 0 ? "mt-[3px]" : "mt-px"}`}>
          <Marked text={pick(item.note, language)} query={query} />
        </p>
      ) : null}
      {item.items && item.items.length > 0 ? (
        <div className="mt-2 ml-[3px] border-l border-line pl-3.5">
          {item.items.map((child, index) => (
            <Entry key={index} item={child} level={1} query={query} language={language} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function FeatureEntries({ items, query, language }: { items: readonly FeatureItem[]; query: string; language: Language }) {
  return (
    <>
      {items.map((item, index) => (
        <Entry key={index} item={item} level={0} query={query} language={language} />
      ))}
    </>
  );
}
