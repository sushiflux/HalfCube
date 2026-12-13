// "Zurück zu „Parameter ändern“": the way back after a click on a dimension or a field in the panel "Wird benutzt von" of the parameter dialog (roadmap 2.3, Konzept E148).
// The dialog closed and the window shows the place; the control (ViewBack.tsx) names the row the user came from and opens the dialog again with that row chosen.
import { requestParametersDialog } from "../../commands/builtin-parameters.ts";
import { useT } from "../../i18n/runtime.ts";
import type { ParametersBackStore } from "./parameters-return.ts";
import { ViewBack } from "./ViewBack.tsx";

export function ParametersBack({ store, onRefused }: { store: ParametersBackStore; onRefused?: (reason: string) => void }) {
  const t = useT();
  return (
    <ViewBack
      store={store}
      testId="param-back"
      label={t("main.parameters.backLabel")}
      context={(jump) => t("main.parameters.backContext", { name: jump.label })}
      dismissLabel={t("main.parameters.backDismiss")}
      onBack={(jump) => {
        // The dialog's host clears the control when it opens; a refusal (another dialog holds the preview) keeps it and says why.
        const answer = requestParametersDialog(jump.rowKey);
        if (!answer.ok) onRefused?.(answer.reason);
      }}
    />
  );
}
