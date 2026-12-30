// What went wrong with a light, in full and to be copied. The panel lays it over its top, so nothing in it moves.
import { useT } from "../../../../i18n/runtime.ts";
import { ErrorNotice } from "../../../../ui/ErrorNotice.tsx";
import type { RenderDesk } from "../render-desk.ts";
import { useLightDesk } from "./use-lights.ts";

export function LightsFailure({ desk }: { desk: RenderDesk }) {
  const t = useT();
  const { failure } = useLightDesk(desk);
  if (!failure) return null;
  return (
    <div data-testid="lights-failure">
      <ErrorNotice headline={failure.headline} code={failure.code} details={failure.details} reportable="small" close={{ label: t("main.render.dismiss"), onClick: () => desk.lights.fail(null), testId: "lights-failure-close" }} />
    </div>
  );
}
