// What has been clicked for the tools that count from an origin (ordinate dimensions), for the pitch circle and for the sign at a changed place. Nothing of it is in the
// drawing until "Fertig" or the click that places the sign; each of those is one command and so one undo step.
import { useEffect, useMemo, useState } from "react";
import { targetOfSheet } from "../../../../document/drawings.ts";
import type { Drawing, DrawingRevisionMark } from "../../../../document/types.ts";
import { commandErrorWords } from "../../../../commands/common.ts";
import { readCentre } from "../../../../drawing/by-hand/centre-lines.ts";
import { frameOf } from "../../../../drawing/frames.ts";
import { leftOutRefs } from "../../../../drawing/shown.ts";
import type { FlatPoint } from "../../../../drawing/curves.ts";
import { MAX_DRAWING_HOLE_ROWS } from "../../../../engine/generated/protocol.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { HalfCubeModelImpl } from "../../../../model/halfcube-model.ts";
import type { StatusMessage } from "../../use-status-line.ts";
import type { DrawingController } from "../use-drawing-workspace.ts";
import { originDone, originWith, type Target, type TargetKind } from "./pick.ts";

export type CoordinateTool = "ordinate" | "pitch" | "mark";
export const isCoordinateTool = (tool: string | null): tool is CoordinateTool => tool === "ordinate" || tool === "pitch" || tool === "mark";

/** A set of ordinate dimensions takes twice as many clicks as a table has rows: both rims of a hole count once. */
const MOST_HOLES = 2 * MAX_DRAWING_HOLE_ROWS;

interface Work {
  readonly key: string;
  readonly origin: readonly Target[];
  readonly holes: readonly Target[];
  readonly table: boolean;
  /** Automatic dimensions that would say the same as the new ones are left out. */
  readonly replace: boolean;
  /** The row a new sign names, or the last one. */
  readonly row: number | null;
  readonly refusal: string | null;
  /** The reference the refusal is about. */
  readonly wrong: string | null;
  readonly busy: boolean;
}

const fresh = (key: string): Work => ({ key, origin: [], holes: [], table: false, replace: true, row: null, refusal: null, wrong: null, busy: false });

/** The pitch circle through the picked holes as it would be, on the paper; `refusal` says why there is none. */
export interface PitchPreview {
  readonly refusal: string | null;
  readonly circle: { readonly x: number; readonly y: number; readonly r: number } | null;
}

export interface CoordinateTools {
  readonly origin: readonly Target[];
  readonly originDone: boolean;
  readonly holes: readonly Target[];
  /** Which kinds of target the next click takes, in one view once a first target has been taken. */
  readonly wanted: (target: Target) => boolean;
  readonly pick: (target: Target) => void;
  readonly table: boolean;
  readonly setTable: (table: boolean) => void;
  /** The view of the origin has automatic dimensions, so some of them could stand there twice. */
  readonly replaceable: boolean;
  readonly replace: boolean;
  readonly setReplace: (replace: boolean) => void;
  /** The rows a sign can name, and the one a new sign gets. */
  readonly rows: NonNullable<Drawing["revisions"]>;
  readonly row: number;
  readonly setRow: (row: number) => void;
  /** Why the last try did not work, or what is wrong with the pitch circle as picked. */
  readonly refusal: string | null;
  readonly wrong: string | null;
  readonly pitch: PitchPreview | null;
  readonly canFinish: boolean;
  readonly busy: boolean;
  readonly finish: () => void;
  /** Sets a sign at this place of the paper; `placed` gets its id. */
  readonly placeMark: (at: FlatPoint) => void;
  /** Something is clicked and not yet confirmed; `reset` drops it. */
  readonly picked: boolean;
  readonly reset: () => void;
}

export interface CoordinateToolsOptions {
  t: Translate;
  model: HalfCubeModelImpl;
  drawing: DrawingController;
  /** The drawing and sheet that are shown. */
  sheetKey: string;
  tool: CoordinateTool | null;
  /** The tool did its work: it ends, and with an id the sign made is chosen. */
  done: (mark?: string) => void;
  show: (message: StatusMessage) => void;
}

export function useCoordinateTools({ t, model, drawing: controller, sheetKey, tool, done, show }: CoordinateToolsOptions): CoordinateTools {
  const { drawing, sheet, state } = controller;
  const key = `${sheetKey}:${tool ?? ""}`;
  const [work, setWork] = useState<Work>(() => fresh(key));
  const now = work.key === key ? work : fresh(key);
  const patch = (change: Partial<Work>) => setWork((old) => ({ ...(old.key === key ? old : fresh(key)), ...change }));

  const complete = originDone(now.origin);
  const view = now.origin[0]?.view ?? now.holes[0]?.view;
  const wanted = (target: Target): boolean => {
    if (tool === "pitch") return target.kind === "circle" && (view === undefined || target.view === view);
    if (tool !== "ordinate") return false;
    if (complete) return target.kind === "circle" && target.view === view;
    const first = now.origin[0];
    if (!first) return true;
    const other: TargetKind = first.kind === "upright" ? "level" : "upright";
    // A corner or circle of any view starts the origin anew.
    return target.kind === "corner" || target.kind === "circle" || (target.kind === other && target.view === first.view);
  };

  const pick = (target: Target) => {
    if (tool === "ordinate" && !complete) return patch({ origin: originWith(now.origin, target), refusal: null, wrong: null });
    if (now.holes.some((h) => h.key === target.key)) return patch({ holes: now.holes.filter((h) => h.key !== target.key), refusal: null, wrong: null });
    const most = tool === "pitch" ? MAX_DRAWING_HOLE_ROWS : MOST_HOLES;
    if (now.holes.length >= most) return patch({ refusal: t("main.drawing.refused.tooManyHoles", { limit: most }) });
    patch({ holes: [...now.holes, target], refusal: null, wrong: null });
  };

  // The pitch circle is read while the holes are picked, with what the command reads them with, so that the reason stands there at once.
  const picked = tool === "pitch" && now.holes.length >= 3 ? now.holes.map((h) => h.key).join("|") : "";
  const [preview, setPreview] = useState<({ readonly of: string } & PitchPreview) | null>(null);
  const service = model.drawings;
  const input = state.input, scene = state.scene, holes = now.holes;
  useEffect(() => {
    if (!picked || !service || !drawing || !sheet || !input || !scene) return;
    let current = true;
    const [a, ...more] = holes.map((h) => h.anchor);
    service.measureAnchors(targetOfSheet(drawing, sheet), [a!, ...more], leftOutRefs(sheet)).then(
      ({ results }) => {
        const frame = current ? frameOf(input, scene, holes[0]!.view) : null;
        if (!frame) return;
        const reading = readCentre({ id: "", view: frame.view.id, a: a!, more }, { basis: frame.basis, lines: [], bodies: input.answers.bodies }, { a: results[0]!, more: results.slice(1) });
        const geometry = reading.geometry ?? reading.stray;
        const paper = frame.papers.model;
        setPreview({
          of: picked,
          refusal: reading.refusal ? t(`main.drawing.refused.${reading.refusal === "tooFew" ? "pitchTooFew" : reading.refusal === "notStraight" ? "centreNotStraight" : reading.refusal}`) : null,
          circle: geometry?.kind === "circle" ? { ...paper.at(geometry.u, geometry.v), r: geometry.r * paper.factor } : null,
        });
      },
      // The command says why in its own words.
      (error: unknown) => console.warn("The pitch circle could not be read.", error),
    );
    return () => {
      current = false;
    };
    // The holes are named by `picked`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, service, drawing, sheet, input, scene, t]);
  const pitch = preview && preview.of === picked ? preview : null;

  const rows = useMemo(() => drawing?.revisions ?? [], [drawing]);
  const row = now.row !== null && now.row < rows.length ? now.row : rows.length - 1;

  const replaceable = tool === "ordinate" && sheet?.dimensions.some((d) => d.view === view && d.automatic && d.kind === "distance" && !d.ordinate) === true;

  const canFinish = !now.busy && (tool === "ordinate" ? complete && now.holes.length > 0 : tool === "pitch" ? now.holes.length >= 3 && !pitch?.refusal : false);

  /** Runs one command of the tool; says why in the hint when it was refused. */
  const run = async (command: string, params: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
    if (!drawing) return null;
    patch({ busy: true, refusal: null, wrong: null });
    const answer = await model.commands.run(command, { id: drawing.id, ...params }, { source: "ui" });
    if (answer.ok) {
      patch({ busy: false });
      return (answer.result ?? {}) as Record<string, unknown>;
    }
    const at = answer.error.details?.["at"];
    const list = answer.error.details?.["drawing"] === "ordinateNotHole" ? now.holes : answer.error.details?.["drawing"] === "ordinateOrigin" ? now.origin : undefined;
    const words = commandErrorWords(t, answer.error);
    if (words === null) console.warn(answer.error.message);
    patch({ busy: false, refusal: words ?? t("main.drawingWorkspace.tree.failed"), wrong: (typeof at === "number" ? list?.[at]?.key : undefined) ?? null });
    return null;
  };

  const finish = () => {
    if (!canFinish || !view) return;
    const [first, ...others] = now.holes;
    const sent =
      tool === "ordinate"
        ? run("drawing.dimension.addOrdinate", {
            view,
            origin: now.origin.map((o) => o.anchor),
            refs: now.holes.map((h) => h.anchor),
            ...(now.table ? { table: true } : {}),
            ...(replaceable && now.replace ? { replaceSame: true } : {}),
          })
        : run("drawing.centre.add", { view, a: first!.anchor, more: others.map((h) => h.anchor) });
    void sent.then((result) => {
      if (!result) return;
      done();
      const left = result["replaced"];
      if (typeof left === "number" && left > 0) show({ text: t(left === 1 ? "main.drawingSheetSetup.ordinate.replacedOne" : "main.drawingSheetSetup.ordinate.replacedMany", { count: left }), tone: "info" });
    });
  };

  const placeMark = (at: FlatPoint) => {
    if (now.busy || !sheet || rows.length === 0) return;
    void run("drawing.revisionMark.add", { sheet: sheet.id, at: { x: at.x, y: at.y }, row }).then((result) => {
      if (result) done((result["mark"] as DrawingRevisionMark | undefined)?.id);
    });
  };

  return {
    origin: now.origin,
    originDone: complete,
    holes: now.holes,
    wanted,
    pick,
    table: now.table,
    setTable: (table) => patch({ table, refusal: null }),
    replaceable,
    replace: now.replace,
    setReplace: (replace) => patch({ replace, refusal: null }),
    rows,
    row,
    setRow: (next) => patch({ row: next }),
    refusal: now.refusal ?? pitch?.refusal ?? null,
    wrong: now.wrong,
    pitch,
    canFinish,
    busy: now.busy,
    finish,
    placeMark,
    picked: now.origin.length > 0 || now.holes.length > 0,
    reset: () => patch({ origin: [], holes: [], refusal: null, wrong: null }),
  };
}
