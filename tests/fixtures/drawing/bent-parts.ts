// Turned and drilled parts made of simple steps, and the lines with a bend they are cut along: for the stored answers (bent-answers.ts) and for asking the real engine.
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import type { PlainViewKind } from "../../../app/src/document/drawings.ts";
import type { DrawingCut, Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { ViewPoint } from "../../../app/src/drawing/viewspace.ts";

type Place = readonly [number, number];
const mm = (value: number) => ({ value, unit: "mm" as const });

/** A document made of cylinders, boxes, balls and rings that stand on the ground. */
export class PartMaker {
  private count = 0;
  private readonly timeline: Feature[] = [];
  readonly bodies: string[] = [];

  private add(step: Record<string, unknown>, body: string | undefined): string {
    const id = `f${++this.count}`, own = body ?? `b${++this.count}`;
    if (!body) this.bodies.push(own);
    this.timeline.push({ id, name: id, component: "root", body: own, plane: { kind: "originPlane", plane: "xy" }, operation: body ? "cut" : "newBody", ...step } as unknown as Feature);
    return own;
  }
  /** `on`: the body it is cut out of, or joined to with `operation`. */
  cylinder(d: number, h: number, [x, y]: Place = [0, 0], on?: string, operation?: "join"): string {
    return this.add({ type: "cylinder", center: { x, y }, diameter: mm(d), height: mm(h), ...(operation ? { operation } : {}) }, on);
  }
  box(width: number, depth: number, height: number, [x, y]: Place = [0, 0]): string {
    return this.add({ type: "box", center: { x, y }, width: mm(width), depth: mm(depth), height: mm(height) }, undefined);
  }
  sphere(d: number, on?: string): string {
    return this.add({ type: "sphere", center: { x: 0, y: 0 }, diameter: mm(d), ...(on ? { operation: "join" } : {}) }, on);
  }
  document(): HalfCubeDocument {
    const by = (body: string): string => this.timeline.find((f) => (f as { body?: string }).body === body)!.id;
    return withCurrentFormat({
      ...createEmptyDocument({ rootName: "Teil", documentId: "bent" }),
      nextId: this.count + 1,
      timeline: this.timeline,
      components: [{ id: "root", name: "Teil", bodies: this.bodies.map((id) => ({ id, name: id, createdBy: by(id), visible: true })) }],
    });
  }
}

/** A place on a circle around the origin. */
export const onCircle = (radius: number, degrees: number): Place => [radius * Math.cos((degrees * Math.PI) / 180), radius * Math.sin((degrees * Math.PI) / 180)];
const at = ([u, v]: Place): ViewPoint => ({ u, v });

/** A disc of 120 with a hub of 60 and a bore of 30, six holes of 11 on a circle of 90 and one of 8 between them, 30 degrees up unless said otherwise. */
export function flange(own = 30): HalfCubeDocument {
  const m = new PartMaker(), body = m.cylinder(120, 12);
  m.cylinder(60, 30, [0, 0], body, "join");
  m.cylinder(30, 30, [0, 0], body);
  for (let i = 0; i < 6; i++) m.cylinder(11, 12, onCircle(45, i * 60), body);
  m.cylinder(8, 12, onCircle(45, own), body);
  return m.document();
}

/** The cut face of the flange from its middle outwards, by hand: the disc and the hub without the bore and without a hole of this width. */
export const flangeHalf = (hole: number): number => (60 - 15 - hole) * 12 + (30 - 15) * 18;

/** From the left through the middle of the part and on through a place. */
export const throughMiddle = (to: Place, more: Partial<DrawingCut> = {}): DrawingCut => ({ along: { u: 1, v: 0 }, legs: [{ at: 0 }], bend: { at: 0, to: at(to) }, ...more });

/** A block with a blind hole in the middle and a stepped one through it at 40 degrees. */
export function block(): HalfCubeDocument {
  const m = new PartMaker(), body = m.box(100, 80, 30);
  m.cylinder(16, 20, [0, 0], body);
  m.cylinder(10, 30, onCircle(30, 40), body);
  m.cylinder(18, 8, onCircle(30, 40), body);
  return m.document();
}

/** A disc with a ball in its middle. */
export function ball(): HalfCubeDocument {
  const m = new PartMaker();
  m.sphere(50, m.cylinder(80, 10));
  return m.document();
}

/** A plate, a bush in its middle, a screw through that and a pin at 50 degrees and one on the right. */
export function assembly(): HalfCubeDocument {
  const m = new PartMaker(), plate = m.box(140, 100, 16), beside = onCircle(45, 50);
  m.cylinder(24, 16, [0, 0], plate);
  m.cylinder(10, 16, beside, plate);
  m.cylinder(10, 16, [45, 0], plate);
  const bush = m.cylinder(24, 22);
  m.cylinder(10, 22, [0, 0], bush);
  m.cylinder(20, -6, [0, 0], m.cylinder(10, 34), "join");
  m.cylinder(10, 26, beside);
  m.cylinder(10, 26, [45, 0]);
  return m.document();
}

export interface BentCase {
  readonly name: string;
  readonly document: HalfCubeDocument;
  readonly from: PlainViewKind;
  readonly cut: DrawingCut;
  /** The bodies that stay whole, by their place in the list. */
  readonly whole: readonly number[];
}

const flat = (name: string, document: HalfCubeDocument, cut: DrawingCut, whole: readonly number[] = []): BentCase => ({ name, document, from: "top", cut, whole });

export const BENT_CASES: readonly BentCase[] = [
  flat("flange", flange(), throughMiddle(onCircle(45, 30))),
  flat("flange from the other side", flange(), throughMiddle(onCircle(45, 60), { flip: true })),
  flat("hole at the bend", block(), throughMiddle(onCircle(30, 40))),
  { name: "from the front", document: block(), from: "front", cut: { along: { u: 0, v: 1 }, legs: [{ at: 0 }], bend: { at: 15, to: { u: 30, v: 25 } } }, whole: [] },
  flat("ball beside its middle", ball(), { along: { u: 1, v: 0 }, legs: [{ at: 0 }], bend: { at: 11.7, to: { u: 41.7, v: 40 } } }),
  flat("screw at the bend", assembly(), throughMiddle(onCircle(45, 50)), [2, 3, 4]),
  flat("pin over the bend", assembly(), { along: { u: 1, v: 0 }, legs: [{ at: 0 }], bend: { at: 43, to: { u: 60, v: 40 } } }, [2, 3, 4]),
];
