// The parts of the import dialog that a project file (.hcube) has instead of those of a foreign file: on the left whether it comes in as a copy or stays
// connected to its file, and the new component (its name and where it lies), on the right what the file holds and what is different about it here. The frame, the file and the buttons are the dialog's own
// (ImportDialog.tsx). Drawn from props only.
import { useMemo } from "react";
import { inTreeOrder, ROOT_COMPONENT, subtreeHeight } from "../../document/components.ts";
import { appearancesOf, materialsOf } from "../../document/materials.ts";
import type { Body, HalfCubeDocument } from "../../document/types.ts";
import type { InsertFacts, InsertPlace } from "../../files/insert-project.ts";
import type { WrittenPlace } from "../../files/link-place.ts";
import { useT } from "../../i18n/runtime.ts";
import { Button } from "../../ui/Button.tsx";
import type { Translate } from "../../i18n/core.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { ComponentPlaceFields } from "./ComponentPlaceFields.tsx";
import type { ComponentChoice } from "./component-model.ts";
import { placeText } from "./linked-part-model.ts";
import { ChoiceRow, SectionHead, choiceKeys } from "./ExportDialog.tsx";

/** The most rows of the content list that are drawn; a line below them says how many there are more. */
const MAX_ROWS = 1000;
/** The most renamed parameters that are named; the others are counted. */
const MAX_NAMES = 6;

export interface ImportProjectTargetProps {
  /** The open document, for the names that are taken and the depth. */
  doc: HalfCubeDocument;
  file: HalfCubeDocument;
  choices: readonly ComponentChoice[];
  place: InsertPlace;
  busy: boolean;
  onPlace: (place: InsertPlace) => void;
  /** The part stays connected to the file (else it is a copy, which is preselected). */
  linked: boolean;
  onLinked: (linked: boolean) => void;
  /** Parts of the same project the document takes from a file already, or null. */
  already: AlreadyHere | null;
}

export interface AlreadyHere {
  /** What the parts are called here. */
  names: readonly string[];
  /** How their state stands to the one of this file; null: it is the same. */
  state: "older" | "newer" | null;
  /** Puts the first of them in once more instead of reading the file a second time. */
  onPlaceAgain: () => void;
}

type Mode = "copy" | "linked";
const MODES: readonly Mode[] = ["copy", "linked"];
// The copy keeps the id of the one target a project had before there was a choice.
const MODE_TEST_ID: Record<Mode, string> = { copy: "import-target-insert", linked: "import-target-linked" };

/** Below the file on the left: where the project goes. */
export function ImportProjectTarget({ doc, file, choices, place, busy, onPlace, linked, onLinked, already }: ImportProjectTargetProps) {
  const t = useT();
  const levels = useMemo(() => subtreeHeight(file, ROOT_COMPONENT), [file]);
  const parent = choices.find((c) => c.id === place.parent) ?? choices[0]!;
  return (
    <>
      <SectionHead>{t("main.linkedPart.importHeading")}</SectionHead>
      <div role="radiogroup" aria-label={t("main.linkedPart.importHeading")} className="mt-1.5">
        {MODES.map((mode, index) => (
          <ChoiceRow
            key={mode}
            active={linked === (mode === "linked")}
            busy={busy}
            testId={MODE_TEST_ID[mode]}
            onPick={() => onLinked(mode === "linked")}
            onKeyDown={(event) => choiceKeys(event, MODES, index, (next) => onLinked(next === "linked"), (next) => MODE_TEST_ID[next])}
            hint={t(mode === "copy" ? "main.linkedPart.asCopyHint" : "main.linkedPart.asLinkedHint")}
          >
            {t(mode === "copy" ? "main.linkedPart.asCopy" : "main.linkedPart.asLinked")}
          </ChoiceRow>
        ))}
      </div>
      {already ? (
        <div className="mt-1.5 flex flex-col items-start gap-1.5 px-1 text-[12px]" data-testid="import-already">
          <p className="m-0 [overflow-wrap:anywhere]">
            {t("main.linkedPart.already", { names: already.names.join(", ") })}
            {already.state === null ? "" : ` ${t(already.state === "older" ? "main.linkedPart.olderState" : "main.linkedPart.newerState")}`}
          </p>
          <Button variant="neutral" size="sm" disabled={busy} onClick={already.onPlaceAgain} data-testid="import-place-again">
            {t("main.linkedPart.placeAgain", { name: already.names[0]! })}
          </Button>
        </div>
      ) : null}
      <p className="mt-1.5 mb-0 px-1 text-[12px] text-muted" data-testid="import-project-open">
        {t("steps.import.project.openInstead")}
      </p>
      <SectionHead className="mt-3">{t("steps.import.project.placeHeading")}</SectionHead>
      <div className="mt-1.5 flex flex-col px-1">
        <ComponentPlaceFields
          doc={doc}
          choices={choices}
          name={place.name}
          parent={parent}
          levels={levels}
          disabled={busy}
          testId="import-component"
          onName={(name) => onPlace({ ...place, name })}
          onParent={(id) => onPlace({ ...place, parent: id })}
        />
      </div>
    </>
  );
}

type Row = { kind: "component"; id: string; name: string; level: number } | { kind: "body"; id: string; name: string; level: number; colour: string | undefined; mesh: boolean };

/** The components and bodies of the file in the order of its tree. What lies in its top component is at the top: that one becomes the new component. */
function rowsOf(file: HalfCubeDocument): Row[] {
  const appearances = new Map(appearancesOf(file).map((a) => [a.id, a.baseColor]));
  const looks = new Map(materialsOf(file).map((m) => [m.id, m.appearance]));
  const meshes = new Set(file.timeline.filter((f) => f.type === "meshImport").map((f) => f.id));
  const colourOf = (b: Body): string | undefined => appearances.get(b.appearance ?? (b.material === undefined ? undefined : looks.get(b.material)) ?? "");
  return inTreeOrder(file).flatMap(({ component, level }): Row[] => [
    ...(component.id === ROOT_COMPONENT ? [] : [{ kind: "component" as const, id: component.id, name: component.name, level: level - 1 }]),
    ...component.bodies.map((b) => ({ kind: "body" as const, id: b.id, name: b.name, level, colour: colourOf(b), mesh: meshes.has(b.createdBy) })),
  ]);
}

/** What is different in the document from what the file has, a line each. */
export function projectRemarks(t: Translate, facts: InsertFacts): string[] {
  const out: string[] = [];
  if (facts.renamed.length > 0) {
    const named = facts.renamed.slice(0, MAX_NAMES).map((r) => t("steps.import.project.renamedPair", r)).join(", ");
    const more = facts.renamed.length - MAX_NAMES;
    out.push(t("steps.import.project.renamed", { names: more > 0 ? t("steps.import.project.renamedMore", { names: named, count: more }) : named }));
  }
  if (facts.rolledBack > 0) out.push(t("steps.import.project.rolledBack", { count: facts.rolledBack }));
  if (facts.analyses > 0) out.push(t("steps.import.project.analyses", { count: facts.analyses }));
  if (facts.animations > 0) out.push(t("steps.animation.stayBehind", { count: facts.animations }));
  if (facts.drawings > 0) out.push(t("main.drawingWorkspace.stayBehind", { count: facts.drawings }));
  if (facts.setsLeftOut) out.push(t("steps.import.project.setsLeftOut"));
  return out;
}

/**
 * The right column: the content, what becomes of it and what is different here. facts: null while the document has no room for it (the fields on the left or the
 * failure say why). place: what the project would say about the place of the file; linked: the part stays connected to it, and the note says that with it.
 */
export function ImportProjectContent({ file, facts, place, linked = false }: { file: HalfCubeDocument; facts: InsertFacts | null; place: WrittenPlace; linked?: boolean }) {
  const t = useT();
  const rows = useMemo(() => rowsOf(file), [file]);
  const bodies = rows.filter((r) => r.kind === "body").length;
  const remarks = facts === null ? [] : projectRemarks(t, facts);
  return (
    <>
      <SectionHead right={<span className="text-[11px] font-medium text-muted">{t(bodies === 1 ? "steps.import.countBodiesOne" : "steps.import.countBodies", { count: bodies })}</span>}>
        {t("steps.import.contentHeading")}
      </SectionHead>
      <ScrollArea className="mt-1.5 rounded-card border border-line" viewportClassName="max-h-[181px] min-h-[181px]" data-testid="import-content">
        {rows.length === 0 ? <p className="m-0 p-3 text-[12px] text-muted">{t("steps.import.project.noBodies")}</p> : null}
        {rows.slice(0, MAX_ROWS).map((row) => (
          <div
            key={row.id}
            style={{ paddingLeft: 10 + Math.min(row.level, 8) * 14 }}
            className={cx("flex min-h-[30px] items-center gap-2 border-b border-line py-1 pr-2.5 text-[13px] last:border-b-0", row.kind === "component" && "bg-surface-2 font-semibold")}
            data-testid={`import-${row.kind}`}
            data-level={row.level}
          >
            <span aria-hidden="true" className="flex text-[15px] text-muted">
              <Glyph name={row.kind === "component" ? "component" : row.mesh ? "bodyMesh" : "body"} strokeWidth={1.8} />
            </span>
            {row.kind === "body" ? (
              <i
                aria-hidden="true"
                className={cx("size-2.5 flex-none rounded-full border border-line-strong", row.colour === undefined && "border-dashed")}
                {...(row.colour === undefined ? {} : { style: { background: row.colour } })}
              />
            ) : null}
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{row.name}</span>
          </div>
        ))}
        {rows.length > MAX_ROWS ? (
          <p className="m-0 px-2.5 py-1.5 text-[12px] text-muted" data-testid="import-content-more">
            {t("steps.import.contentMore", { count: rows.length - MAX_ROWS })}
          </p>
        ) : null}
      </ScrollArea>
      <p className="mt-1.5 mb-0 text-[12px] text-muted" data-testid="import-project-counts">
        {t("steps.import.project.countSteps", { count: file.timeline.length })} · {t("steps.import.project.countParameters", { count: file.parameters.length })}
      </p>
      {/* Both notes share one place, so the choice between copy and connected moves nothing below. */}
      <div
        className="relative mt-2 grid bg-surface-2 py-2 pr-3 pl-3.5 text-[12px] before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']"
        data-testid="import-note"
      >
        <p className={cx("col-start-1 row-start-1 m-0", linked && "invisible")} aria-hidden={linked}>
          {t("steps.import.project.note")}
        </p>
        <div className={cx("col-start-1 row-start-1 [overflow-wrap:anywhere]", !linked && "invisible")} aria-hidden={!linked}>
          <p className="m-0">{t("main.linkedPart.linkedNote", { file: place.file })}</p>
          <p className="m-0 mt-1.5" data-testid="import-written-place" data-why={place.why}>
            {placeText(t, place)} {t("main.linkedPart.place.passedOn")}
          </p>
        </div>
      </div>
      <SectionHead className="mt-2">{t("steps.import.reportHeading")}</SectionHead>
      <ScrollArea className="mt-1.5 rounded-card border border-line" viewportClassName="max-h-[112px] min-h-[112px]" data-testid="import-report">
        {(facts !== null && remarks.length === 0 ? [t("steps.import.project.clean")] : remarks).map((line) => (
          <div key={line} data-testid="import-report-line" className="flex items-start gap-2 border-b border-line px-2.5 py-1.5 text-[12px] last:border-b-0">
            <span aria-hidden="true" className="mt-px flex flex-none text-[14px] text-muted">
              <Glyph name="info" strokeWidth={1.8} />
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
          </div>
        ))}
      </ScrollArea>
    </>
  );
}
