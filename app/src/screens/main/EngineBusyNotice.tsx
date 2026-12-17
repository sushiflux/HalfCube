// The "still computing" notice: floats over the bottom of the 3D view, above the navigation bar, once a request
// the user may cancel has run for 2 s; counts the seconds and offers "Abbrechen". A cancel the engine cannot carry out at once
// ends with a restart of the engine (main process, CANCEL_GRACE_MS); onRestarted lets the window say so in the status line.
// A save that takes longer than a second is shown in the same place: on its own (nothing to cancel), or as a line of the running computation it
// waits for.
// Existing look of the view's hints (no own design); the words come from engine-busy.ts.
import { useEffect, useRef, useState } from "react";
import type { EngineClient } from "../../engine/client.ts";
import { savingNoticeText } from "../../files/saving-text.ts";
import { useT } from "../../i18n/runtime.ts";
import { Button } from "../../ui/Button.tsx";
import { busyNoticeText } from "./engine-busy.ts";

/** How often the seconds are counted on while work runs. */
const TICK_MS = 250;

export function EngineBusyNotice({
  client,
  documentName,
  dirty,
  savingSince,
  onRestarted,
}: {
  client: EngineClient;
  documentName: string;
  dirty: boolean;
  /** Since when a save has been at work (performance.now), null when none is. */
  savingSince: number | null;
  onRestarted: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(() => client.getBusy());
  const [now, setNow] = useState(() => client.now());
  const restarts = useRef(client.cancelRestarts);
  const restartedRef = useRef(onRestarted);
  useEffect(() => {
    restartedRef.current = onRestarted;
  }, [onRestarted]);

  useEffect(() => {
    const update = () => {
      setBusy(client.getBusy());
      setNow(client.now());
      if (client.cancelRestarts !== restarts.current) {
        restarts.current = client.cancelRestarts;
        restartedRef.current();
      }
    };
    update();
    return client.subscribeBusy(update);
  }, [client]);

  // The clock only runs while there is work; otherwise nothing ticks.
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setNow(client.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [busy, client]);

  const [clock, setClock] = useState(() => performance.now());
  useEffect(() => {
    if (savingSince === null) return;
    const timer = setInterval(() => setClock(performance.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [savingSince]);

  const text = busyNoticeText(t, busy, now, { documentName, dirty });
  const saving = savingNoticeText(t, savingSince, clock, documentName);
  if (!text && !saving) return null;
  if (!text) {
    return (
      <div
        role="status"
        data-overlay=""
        data-testid="saving-notice"
        className="absolute bottom-16 left-1/2 z-[3] -translate-x-1/2 rounded-ctl border border-line-strong bg-surface px-3 py-2 text-[12.5px] font-medium tabular-nums shadow-card"
      >
        {saving}
      </div>
    );
  }
  return (
    <div
      role="status"
      data-overlay=""
      data-testid="engine-busy-notice"
      className="absolute bottom-16 left-1/2 z-[3] flex -translate-x-1/2 items-center gap-3 rounded-ctl border border-line-strong bg-surface px-3 py-2 text-[12.5px] shadow-card"
    >
      <div className="flex flex-col">
        <span className="font-medium tabular-nums" data-testid="engine-busy-title">
          {text.cancelling ? t("engineWatch.busy.cancelling") : text.title}
        </span>
        {text.hint && !text.cancelling ? <span className="text-muted">{text.hint}</span> : null}
        {saving ? <span className="text-muted" data-testid="engine-busy-saving">{t("files.saving.waits")}</span> : null}
      </div>
      <Button
        size="sm"
        data-testid="engine-busy-cancel"
        disabled={text.cancelling}
        title={text.cancelling ? t("engineWatch.busy.cancellingTooltip") : undefined}
        onClick={() => client.cancelBusy()}
      >
        {t("engineWatch.busy.cancel")}
      </Button>
    </div>
  );
}
