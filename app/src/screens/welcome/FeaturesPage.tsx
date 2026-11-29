// Page 2 of the welcome screen, "What this version can do": one card per product area with a short summary, the version line and the
// link that opens the whole overview. A card opens the dialog "Was kann HalfCube?" on its area (mockup variant 3 of the feature overview).
import { motion } from "motion/react";
import { catalogueSize } from "../../features/search.ts";
import { features, pick } from "../../features/data.ts";
import { featuresStore } from "../../features/state.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { IconChevronRight, IconFileText } from "../../ui/icons.tsx";
import { currentVersion } from "../../version.ts";

export function FeaturesPage({ titleId }: { titleId: string }) {
  const { t, language } = useI18n();
  const size = catalogueSize(features);
  const entries = size.entries === 1 ? t("features.entriesOne") : t("features.entries", { count: size.entries });
  return (
    <section aria-labelledby={titleId} data-testid="welcome-features">
      <div className="text-[11.5px] font-semibold tracking-[0.16em] text-primary uppercase">{t("welcome.featuresKicker")}</div>
      <h2 id={titleId} className="mt-2 text-[27px] leading-[1.2] font-semibold tracking-[-0.015em]">
        {t("welcome.featuresTitle")}
      </h2>
      <p className="mt-2.5 text-[13.5px] text-muted">{t("welcome.featuresLead")}</p>
      <p className="mt-1 text-[12.5px] text-muted" data-testid="welcome-features-version">
        {t("features.versionLabel")} <span className="mono text-fg">{currentVersion().display}</span> · {t("welcome.featuresTotal", { entries, count: size.areas })}
      </p>
      <div className="mt-[18px] grid grid-cols-2 gap-2.5">
        {features.areas.map((area, index) => (
          <motion.button
            key={area.id}
            type="button"
            onClick={() => featuresStore.open(area.id)}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.04 + index * 0.04, duration: 0.25 }}
            data-testid={`welcome-area-${area.id}`}
            className="grid min-h-[84px] cursor-pointer grid-cols-[1fr_auto] content-start items-start gap-x-2 gap-y-[3px] rounded-card border border-line bg-surface-2 py-3 pr-3 pl-4 text-left hover:border-line-strong"
          >
            <b className="text-[14.5px] leading-[1.3] font-semibold">{pick(area.title, language)}</b>
            <span className="inline-flex text-lg text-muted" aria-hidden="true">
              <IconChevronRight />
            </span>
            <span className="col-span-2 mt-[3px] text-[12.5px] leading-[1.4] text-muted">{pick(area.summary, language)}</span>
          </motion.button>
        ))}
      </div>
      <div className="mt-3">
        <button
          type="button"
          onClick={() => featuresStore.open()}
          data-testid="welcome-all-features"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-ctl px-1 text-[13px] font-medium text-primary hover:underline"
        >
          <span className="inline-flex text-base">
            <IconFileText />
          </span>
          {t("welcome.allFeatures")}
        </button>
      </div>
    </section>
  );
}

