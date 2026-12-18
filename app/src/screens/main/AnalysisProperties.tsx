// The properties of the selected analysis entry, under the browser tree: the title, the rows of its kind (analyses/<kind>/ui.tsx: the target, the
// settings, the accuracy) and the note that matters most right now. The layout is rigid: every row
// keeps its place and its height whatever is switched, so nothing moves under the pointer. Every edit is one undo step through the
// commands; a typed value is checked on every keystroke and only a valid one is sent.
import type { ReactNode } from "react";
import { analysisOf } from "../../analyses/registry.ts";
import { STOPPED } from "../../analyses/requests.ts";
import { rulesOf } from "../../analyses/rules.ts";
import { analysisUiOf } from "../../analyses/ui-registry.ts";
import { useT } from "../../i18n/runtime.ts";
import { Button } from "../../ui/Button.tsx";
import { ErrorNotice } from "../../ui/ErrorNotice.tsx";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { unbuiltHint } from "./analysis-unbuilt.ts";
import type { AnalysisPropertiesProps } from "./analyses-node-props.ts";

export function AnalysisProperties(props: AnalysisPropertiesProps) {
  const t = useT();
  const { entry } = props;
  // An entry of a kind this version does not offer keeps its name and says so; it has nothing to set.
  const ui = rulesOf(entry.kind).ready ? analysisUiOf(entry.kind) : undefined;
  // The section takes its own height up to what the tree leaves it (BrowserTree.tsx keeps room for a few rows there) and never less than the title, the first rows and the
  // note (198 px; 176 px in a window lower than 700 px, where the tree keeps four rows, 120 px, instead of three): the title and the note stay in view and the rows between them scroll in this one scroll area. The tree gives way first, the rows next (their shrink factors are huge against the note's), so the note is read in full as long as the window allows; in the smallest window the rows keep their first 76 px and the note scrolls. The kinds' rows have no scroll area of their own, so there is no frame inside a frame.
  return (
    <section aria-label={t("main.analysis.propertiesLabel", { name: entry.name })} data-testid="analysis-properties" className="relative flex min-h-[198px] [@media(max-height:700px)]:min-h-[176px] flex-[0_1_auto] flex-col border-t border-line-strong bg-surface">
      <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" />
      <div className="flex h-[34px] flex-none items-center gap-2 border-b border-line pr-2 pl-3.5 text-[13px] font-semibold">
        <span className="text-[18px]"><Glyph name={analysisOf(entry.kind).glyph} /></span>
        <span className="min-w-0 flex-1 truncate" data-testid="analysis-properties-name">{entry.name}</span>
        <span className="text-[12px] font-medium text-muted">{entry.visible ? t("main.analysis.state.properties") : t("main.analysis.state.hidden")}</span>
      </div>
      {ui ? (
        <ScrollArea className="min-h-[100px] [@media(max-height:700px)]:min-h-[76px] flex-[1_100000_auto]" data-testid="analysis-properties-rows">
          <ui.Target key={`target ${entry.id}`} {...props} />
          <ui.Settings key={entry.id} {...props} />
          {ui.More ? <ui.More key={`more ${entry.id}`} {...props} /> : null}
        </ScrollArea>
      ) : null}
      <Hint {...props} />
    </section>
  );
}

/** The reserved area at the end: always the same height, with the one note that matters most right now. */
function Hint(props: AnalysisPropertiesProps) {
  const t = useT();
  const { entry, status } = props;
  let body: ReactNode;
  let tone: "plain" | "note" = "note";
  const kind = analysisOf(entry.kind);
  const pick = props.pickMode === null ? undefined : kind.picks?.[props.pickMode];
  if (!entry.visible) {
    body = <NoteRow glyph="eyeOff" text={t("main.analysis.hint.hidden")} />;
  } else if (status.state === "unsupported") {
    body = <NoteRow glyph="info" text={t("main.analysis.hint.unsupported")} testId="analysis-hint-unsupported" />;
  } else if (kind.needsFaces && !props.shaded) {
    body = (
      <>
        <NoteRow glyph="info" text={t("main.analysis.hint.wireframe")} />
        <Button size="sm" className="mt-1.5" onClick={props.onShowShaded} data-testid="analysis-show-shaded">
          {t("main.analysis.hint.showShaded")}
        </Button>
      </>
    );
  } else if (pick) {
    body = <NoteRow glyph="info" text={t(pick.hint)} />;
  } else if (status.state === "failed" && status.code === STOPPED) {
    // What the user cancelled is no failure: the kind says how it goes on (the button that computes it again).
    body = <NoteRow glyph="info" text={status.message ?? ""} testId="analysis-hint-stopped" />;
  } else if (status.state === "failed" && status.code === "unknown_body") {
    // The engine has not built the body yet: no failure and nothing for the user to do, the request is repeated with the next model. A note, no error code.
    body = <NoteRow glyph="warning" text={t("main.analysis.hint.unknownBody")} testId="analysis-hint-unknown-body" />;
  } else if (status.state === "failed") {
    // A real failure: the standard error notice (headline with the code, what to do, folded technical line, Copy).
    body = (
      <div data-testid="analysis-hint-failed">
        <ErrorNotice
          reportable="small"
          headline={t("main.analysis.hint.failedTitle")}
          code="HC-MAIN-022"
          details={[
            { kind: "text", text: t("main.analysis.hint.failedText") },
            { kind: "code", text: `${status.code}: ${status.message ?? ""}` },
          ]}
        />
      </div>
    );
  } else if (status.unbuilt) {
    // The target has bodies that are not built (their step is suppressed, behind the marker or failed): the entry says which case it is.
    const doc = props.doc;
    const named = unbuiltHint(status.unbuilt, {
      body: (id) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id,
      step: (id) => doc.timeline.find((f) => f.id === id)?.name ?? id,
    });
    // A step that failed (also among several) is a problem to look at; a step that was switched off or rolled back on purpose is only a note.
    const onPurpose = status.unbuilt.reason === "suppressed" || status.unbuilt.reason === "rolledBack";
    body = <NoteRow glyph={onPurpose ? "info" : "warning"} text={t(`main.analysis.hint.${named.key}`, named.params)} testId="analysis-hint-unbuilt" />;
  } else if (status.state === "empty") {
    body = <NoteRow glyph="info" text={t("main.analysis.hint.empty")} />;
  } else if (status.missing > 0) {
    body = <NoteRow glyph="warning" text={t("main.analysis.hint.missing", { count: status.missing })} />;
  } else if (status.note) {
    body = <NoteRow glyph="warning" text={status.note} testId="analysis-hint-note" />;
  } else {
    tone = "plain";
    body = <span>{t(`main.analysis.hint.${entry.kind}`)}</span>;
  }
  return (
    // The area keeps the height of the kind's own description in every state (the invisible copy in ::before sizes it; a longer note grows it), so nothing above it jumps when a note comes and goes.
    // In a low window it gives way before the rows above do (and scrolls: nothing is cut).
    <ScrollArea className="min-h-[64px] flex-[0_1_auto] border-t border-line" viewportClassName={tone === "plain" ? "text-muted" : "text-fg"} data-testid="analysis-hint" data-state={status.state}>
      <div
        className="grid px-3.5 pt-2 pb-2 text-[12px] leading-[1.4] before:invisible before:[grid-area:1/1] before:content-[attr(data-sizer)]"
        data-sizer={t(`main.analysis.hint.${entry.kind}`)}
      >
        <div className="[grid-area:1/1]">{body}</div>
      </div>
    </ScrollArea>
  );
}

function NoteRow({ glyph, text, testId }: { glyph: GlyphName; text: string; testId?: string }) {
  return (
    <div className="flex gap-1.5" data-testid={testId}>
      {/* The glyph row is as high as one line of text, so a note never grows past the area its kind's own description sizes. */}
      <span className="relative top-px flex h-[16.8px] flex-none items-center text-[17px] text-primary">
        <Glyph name={glyph} />
      </span>
      <span>{text}</span>
    </div>
  );
}

