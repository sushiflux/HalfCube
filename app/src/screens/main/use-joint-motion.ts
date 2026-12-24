// Moving the chosen connection in the main window: the parts follow a slider or a grip live (a preview of the view, no undo step), and on release or Enter the
// new position is one command, one undo step. "Ruhelage", "Bewegung prüfen" and "Abspielen" run from here too. Checking and playing move the view only; the
// document never changes, and afterwards the parts stand where they stood before. Both can be cancelled and never run while something is dragged.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { JointFrames } from "../../assembly/joint-frames.ts";
import { reachableRange, restValuesOf, shownRange, valueKindsOf, type ValueRange } from "../../assembly/joint-drive.ts";
import type { PlacedBody } from "../../assembly/placed-bodies.ts";
import { occurrenceNames, occurrencesOf } from "../../document/occurrences.ts";
import { jointsOf } from "../../document/joints.ts";
import type { HalfCubeDocument, Joint, LengthUnit } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import type { HalfCubeModelImpl, ModelView } from "../../model/index.ts";
import { previewValues } from "../../model/joint-edit.ts";
import { checkMotion, type MotionCheckResult } from "../../model/motion-check.ts";
import type { Failure } from "./failure.ts";
import { movingPartSize } from "./joint-motion-marks.ts";
import { valueText } from "./joint-motion-text.ts";
import type { StatusMessage } from "./use-status-line.ts";

/** A run of the view that changes nothing: the check or the playback, with how far it has come (0 to 1). */
export interface MotionRun {
  readonly what: "check" | "play";
  readonly progress: number;
}

/** The settings of "Abspielen": from, to (in the units of the document) and the duration in seconds. Window state only, never in the document. */
export interface PlaySettings {
  readonly from: number;
  readonly to: number;
  readonly seconds: number;
}

export interface JointMotion {
  /** The connection the bar is about, as the document has it; undefined when none is chosen. */
  readonly joint: Joint | undefined;
  /** The document the view draws while a value is dragged, checked or played; null otherwise. */
  readonly previewDoc: HalfCubeDocument | null;
  /** The values the bar shows: those being dragged, those of the run, else the stored ones. */
  readonly values: readonly number[];
  /** The stretch each value of the bar shows, and the one it can really take (its limits, and those of the connections linked to it). */
  readonly shown: readonly ValueRange[];
  readonly reachable: readonly ValueRange[];
  readonly run: MotionRun | null;
  /** The quiet line of the bar: the result of the last check, where a value stopped, or a problem; null for none. */
  readonly message: { readonly text: string; readonly tone: "info" | "warning" | "error" } | null;
  readonly play: PlaySettings | null;
  /** Shows the parts at these values, without an undo step. */
  readonly drag: (values: readonly number[]) => void;
  /** Ends a drag: the parts go back to where the document has them. */
  readonly cancel: () => void;
  /** Writes the values: one undo step. */
  readonly commit: (values: readonly number[]) => Promise<void>;
  readonly toRest: () => Promise<void>;
  /** Sets or (null) removes one limit of one value: one undo step; a value outside the new limits moves to the nearest one. False when it was not written. */
  readonly setLimit: (index: number, end: "min" | "max", value: number | null) => Promise<boolean>;
  readonly check: () => Promise<void>;
  readonly startPlay: (settings?: PlaySettings) => void;
  readonly setPlay: (settings: PlaySettings) => void;
  readonly stop: () => void;
  readonly say: (message: JointMotion["message"]) => void;
}

interface Input {
  t: Translate;
  model: Pick<HalfCubeModelImpl, "analysis" | "commands">;
  doc: HalfCubeDocument;
  frames: ReadonlyMap<string, JointFrames>;
  modelView: Pick<ModelView, "bodies">;
  jointId: string | null;
  unit: LengthUnit;
  unitLabel: string;
  decimalComma: boolean;
  show: (message: StatusMessage) => void;
  report: (failure: Failure) => unknown;
}

const NO_VALUES: readonly number[] = [];

export function useJointMotion({ t, model, doc, frames, modelView, jointId, unit, unitLabel, decimalComma, show, report }: Input): JointMotion {
  const joint = useMemo(() => (jointId === null ? undefined : jointsOf(doc).find((j) => j.id === jointId)), [doc, jointId]);
  const [preview, setPreview] = useState<{ doc: HalfCubeDocument; source: HalfCubeDocument; values: readonly number[] } | null>(null);
  const [run, setRun] = useState<MotionRun | null>(null);
  // The line belongs to the connection it was said about.
  const [said, setMessage] = useState<{ joint: string | null; message: JointMotion["message"] }>({ joint: null, message: null });
  const message = said.joint === jointId ? said.message : null;
  const [playByJoint, setPlayByJoint] = useState<ReadonlyMap<string, PlaySettings>>(new Map());
  // The newest asked values and whether a preview is being worked out: one request at a time, the newest one wins.
  const asked = useRef<{ values: readonly number[]; generation: number } | null>(null);
  const busy = useRef(false);
  const generation = useRef(0);
  const stopRun = useRef<(() => void) | null>(null);

  const boxOf = useCallback((body: string) => modelView.bodies.find((b) => b.id === body)?.bbox, [modelView]);
  const size = useMemo(() => (joint ? movingPartSize(doc, joint, boxOf) : 100), [doc, joint, boxOf]);
  const shown = useMemo(() => (joint ? joint.values.map((_, i) => shownRange(joint, i, size)) : []), [joint, size]);
  const reachable = useMemo(() => (joint ? joint.values.map((_, i) => reachableRange(doc, joint, i)) : []), [doc, joint]);
  const link = model.analysis?.requests ?? null;

  // Another connection, or a change of the document (an undo, a rebuild): what was dragged or run belongs to the old one.
  useEffect(() => {
    generation.current++;
    asked.current = null;
    stopRun.current?.();
  }, [jointId, doc]);

  const text = useCallback((value: number, index: number) => (joint ? valueText(value, valueKindsOf(joint)[index] ?? "length", unit, unitLabel, decimalComma) : ""), [joint, unit, unitLabel, decimalComma]);

  const pump = useCallback(async () => {
    if (busy.current || !joint || !link) return;
    busy.current = true;
    try {
      while (asked.current) {
        const { values, generation: g } = asked.current;
        asked.current = null;
        const source = doc;
        try {
          const { doc: moved } = await previewValues(source, frames, new Map([[joint.id, values]]), link);
          if (g === generation.current) setPreview({ doc: moved, source, values });
        } catch (error) {
          // A preview that cannot be worked out leaves the parts where they are; the release still writes the values and reports what went wrong.
          console.warn("The motion preview failed:", error);
        }
      }
    } finally {
      busy.current = false;
    }
  }, [joint, link, doc, frames]);

  const drag = useCallback(
    (values: readonly number[]) => {
      if (run) return;
      asked.current = { values, generation: generation.current };
      void pump();
    },
    [run, pump],
  );

  const cancel = useCallback(() => {
    generation.current++;
    asked.current = null;
    setPreview(null);
  }, []);

  const failure = useCallback((error: Error): Failure => ({ title: t("steps.joint.motion.moveFailedTitle"), code: "HC-MAIN-053", text: t("steps.component.failedText"), error }), [t]);

  const commit = useCallback(
    async (values: readonly number[]) => {
      if (!joint) return;
      if (run) {
        setMessage({ joint: jointId, message: { text: t("steps.joint.motion.busy"), tone: "warning" } });
        return;
      }
      generation.current++;
      asked.current = null;
      const answer = await model.commands.run("joint.move", { joint: joint.id, values: [...values] });
      setPreview(null);
      if (!answer.ok) {
        void report(failure(new Error(answer.error.message)));
        return;
      }
      const result = answer.result as { values?: number[] } | undefined;
      const stood = result?.values ?? [];
      const stopped = stood.findIndex((v, i) => Math.abs(v - (values[i] ?? v)) > 1e-6);
      setMessage({ joint: jointId, message: stopped < 0 ? null : { text: t("steps.joint.motion.stoppedAt", { value: text(stood[stopped]!, stopped) }), tone: "info" } });
    },
    [joint, jointId, run, model, report, failure, t, text],
  );

  const toRest = useCallback(async () => {
    if (!joint || run) return;
    const answer = await model.commands.run("joint.toRest", { joints: [joint.id] });
    if (!answer.ok) {
      void report(failure(new Error(answer.error.message)));
      return;
    }
    setMessage({ joint: jointId, message: null });
    show({ text: t("steps.joint.motion.restDone", { name: joint.name }), tone: "info" });
  }, [joint, jointId, run, model, report, failure, show, t]);

  const setLimit = useCallback(
    async (index: number, end: "min" | "max", value: number | null): Promise<boolean> => {
      if (!joint || run) return false;
      const limits = joint.values.map((_, i) => ({ ...(joint.limits?.[i] ?? {}) }));
      const own = limits[index];
      if (!own) return false;
      if (value === null) delete own[end];
      else own[end] = value;
      if (own.min !== undefined && own.max !== undefined && own.min >= own.max) {
        setMessage({ joint: jointId, message: { text: t("steps.joint.motion.limitOrder"), tone: "error" } });
        return false;
      }
      const answer = await model.commands.run("joint.setLimits", { joint: joint.id, limits });
      if (!answer.ok) {
        void report(failure(new Error(answer.error.message)));
        return false;
      }
      const which = t(end === "min" ? "steps.joint.motion.limitLower" : "steps.joint.motion.limitUpper");
      setMessage({ joint: jointId, message: null });
      show({ text: value === null ? t("steps.joint.motion.limitCleared", { which, name: joint.name }) : t("steps.joint.motion.limitSet", { which, name: joint.name, value: text(value, index) }), tone: "info" });
      return true;
    },
    [joint, jointId, run, model, report, failure, show, t, text],
  );

  const stop = useCallback(() => stopRun.current?.(), []);

  const check = useCallback(async () => {
    if (!joint || !link || run) return;
    const g = ++generation.current;
    let stopped = false;
    stopRun.current = () => {
      stopped = true;
    };
    setRun({ what: "check", progress: 0 });
    setMessage({ joint: jointId, message: null });
    const ranges = joint.values.map((_, i) => {
      const r = reachable[i]!;
      const s = shown[i]!;
      return { min: Number.isFinite(r.min) ? r.min : s.min, max: Number.isFinite(r.max) ? r.max : s.max };
    });
    let last: readonly number[] = joint.values;
    try {
      const solidIds = new Set(modelView.bodies.filter((b) => b.kind !== "mesh").map((b) => b.id));
      const result: MotionCheckResult = await checkMotion({
        doc,
        frames,
        joint: joint.id,
        ranges,
        link,
        solid: (id) => solidIds.has(id),
        stopped: () => stopped || g !== generation.current,
        onStep: (step) => {
          if (g !== generation.current) return;
          last = step.values;
          setPreview({ doc: step.doc, source: doc, values: step.values });
          setRun({ what: "check", progress: step.count > 1 ? step.index / (step.count - 1) : 1 });
        },
      });
      if (g !== generation.current && !stopped) return;
      // A part by the name its row in the browser has: its own name, else that of its component, numbered only when the component is there more than once.
      const numbered = occurrenceNames(doc);
      const nameOf = (place: PlacedBody): string => {
        const last = place.path.split("/").pop() ?? "";
        const occ = occurrencesOf(doc).find((o) => o.id === last);
        if (!occ) return doc.components.flatMap((c) => c.bodies).find((b) => b.id === place.body)?.name ?? place.body;
        const times = occurrencesOf(doc).filter((o) => o.component === occ.component).length;
        return occ.name ?? (times > 1 ? (numbered.get(occ.id) ?? occ.id) : (doc.components.find((c) => c.id === occ.component)?.name ?? occ.id));
      };
      const first = result.overlaps[0];
      const index = first?.value ?? 0;
      const from = text(ranges[index]?.min ?? 0, index);
      const to = text(ranges[index]?.max ?? 0, index);
      const found = first
        ? t(result.overlaps.length === 1 ? "steps.joint.motion.checkFoundOne" : "steps.joint.motion.checkFound", {
            count: result.overlaps.length,
            a: nameOf(first.a),
            b: nameOf(first.b),
            from: text(Math.min(first.from, first.to), first.value),
            to: text(Math.max(first.from, first.to), first.value),
          })
        : t("steps.joint.motion.checkNone", { from, to });
      const sentence = result.stopped ? t("steps.joint.motion.checkStopped", { value: text(last[index] ?? 0, index), result: found }) : found;
      setMessage({ joint: jointId, message: { text: sentence, tone: first ? "warning" : "info" } });
      show({ text: sentence, tone: first ? "warning" : "info" });
    } catch (error) {
      if (g === generation.current) void report({ title: t("steps.joint.motion.checkFailedTitle"), code: "HC-MAIN-054", text: t("steps.joint.motion.checkFailedText"), error });
    } finally {
      stopRun.current = null;
      if (g === generation.current || stopped) {
        setPreview(null);
        setRun(null);
      }
    }
  }, [joint, jointId, link, run, reachable, shown, modelView, doc, frames, show, report, t, text]);

  const playOf = useCallback(
    (j: Joint): PlaySettings => {
      const own = playByJoint.get(j.id);
      if (own) return own;
      const r = reachable[0] ?? { min: -Infinity, max: Infinity };
      const s = shown[0] ?? { min: 0, max: 0 };
      return { from: Number.isFinite(r.min) ? r.min : s.min, to: Number.isFinite(r.max) ? r.max : s.max, seconds: 2 };
    },
    [playByJoint, reachable, shown],
  );

  const setPlay = useCallback((settings: PlaySettings) => {
    if (!jointId) return;
    setPlayByJoint((before) => new Map([...before, [jointId, settings]]));
  }, [jointId]);

  const startPlay = useCallback(
    (settings?: PlaySettings) => {
      if (!joint || !link || run) return;
      const { from, to, seconds } = settings ?? playOf(joint);
      if (settings) setPlay(settings);
      const g = ++generation.current;
      const win = globalThis as typeof globalThis & { requestAnimationFrame: (cb: (t: number) => void) => number; cancelAnimationFrame: (id: number) => void };
      let frame = 0;
      const startedAt = performance.now();
      const total = Math.max(0.5, seconds) * 1000;
      const end = () => {
        win.cancelAnimationFrame(frame);
        stopRun.current = null;
        generation.current++;
        asked.current = null;
        setPreview(null);
        setRun(null);
      };
      stopRun.current = end;
      setRun({ what: "play", progress: 0 });
      setMessage({ joint: jointId, message: null });
      const rest = joint.values;
      const tick = (now: number) => {
        if (g !== generation.current) return;
        const p = Math.min(1, (now - startedAt) / total);
        // There and back: the first half from "from" to "to", the second half back.
        const k = p < 0.5 ? p * 2 : 2 - p * 2;
        const eased = 0.5 - Math.cos(k * Math.PI) / 2;
        const values = rest.map((v, i) => (i === 0 ? from + (to - from) * eased : v));
        asked.current = { values, generation: g };
        void pump();
        setRun({ what: "play", progress: p });
        if (p >= 1) end();
        else frame = win.requestAnimationFrame(tick);
      };
      frame = win.requestAnimationFrame(tick);
    },
    [joint, jointId, link, run, playOf, setPlay, pump],
  );

  const values = preview && joint ? preview.values : (joint?.values ?? NO_VALUES);
  return {
    joint,
    previewDoc: preview && preview.source === doc ? preview.doc : null,
    values,
    shown,
    reachable,
    run,
    message,
    play: joint ? playOf(joint) : null,
    drag,
    cancel,
    commit,
    toRest,
    setLimit,
    check,
    startPlay,
    setPlay,
    stop,
    say: (message) => setMessage({ joint: jointId, message }),
  };
}

/** The rest values of a connection, for the button's tip. */
export const restOf = (joint: Joint): number[] => restValuesOf(joint);
