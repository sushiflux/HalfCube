// "Zurück zu Defekte Bezüge": the way back after "Zeigen" or "Neu wählen" in the list of broken references (roadmap 3.2, Konzept E150), the same control as the parameter
// dialog's (ViewBack.tsx). It names the step the user came from and opens the list again with that row chosen; when the step is repaired by then, the row at its place is chosen.
import { requestBrokenReferencesDialog } from "../../commands/builtin-broken-references.ts";
import { useT } from "../../i18n/runtime.ts";
import type { BrokenBackStore } from "./BrokenReferencesDialog.tsx";
import { ViewBack } from "./ViewBack.tsx";

export function BrokenReferencesBack({ store, onRefused }: { store: BrokenBackStore; onRefused?: (reason: string) => void }) {
  const t = useT();
  return (
    <ViewBack
      store={store}
      testId="broken-back"
      label={t("main.brokenReferences.backLabel")}
      context={(jump) => t("main.brokenReferences.backContext", { name: jump.label })}
      dismissLabel={t("main.brokenReferences.backDismiss")}
      onBack={(jump) => {
        // The list's host clears the control when it opens; a refusal (another dialog holds the preview) keeps it and says why.
        const answer = requestBrokenReferencesDialog({ step: jump.featureId, index: jump.index });
        if (!answer.ok) onRefused?.(answer.reason);
      }}
    />
  );
}
