// A hovered constraint symbol lights up everything it refers to (setRelated), in the hover look and below the selection; the layer tells
// which element is under the pointer (hoveredId) and notifies its subscribers when that changes.
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { DEFAULT_FOV_Y, defaultView } from "../../../app/src/viewport/camera.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";
import { hoverGroupIds, ThreeSketchLayer, type SketchHost } from "../../../app/src/viewport/sketch/three-sketch-layer.ts";
import { rectangleView } from "./sketch-fixtures.ts";

describe("hoverGroupIds", () => {
  it("is empty without hover and related ids", () => {
    expect(hoverGroupIds(null, [], new Set())).toEqual([]);
  });
  it("puts the hovered element first, then the related ones, each once", () => {
    expect(hoverGroupIds("l1", ["l2", "l1", "p3", "l2"], new Set())).toEqual(["l1", "l2", "p3"]);
  });
  it("leaves out the selected ones, so the selection look stays", () => {
    expect(hoverGroupIds("l1", ["l2", "p3"], new Set(["l2", "l1"]))).toEqual(["p3"]);
  });
  it("works with related ids only", () => {
    expect(hoverGroupIds(null, ["l2"], new Set())).toEqual(["l2"]);
  });
});

function makeLayer() {
  const group = new THREE.Group();
  let renders = 0;
  const host: SketchHost = {
    group,
    getView: () => defaultView(),
    getLens: () => ({ fovY: DEFAULT_FOV_Y, width: 900, height: 600 }),
    getStyle: () => styleFromTheme("praezision", "light"),
    requestRender: () => { renders++; },
    moveTo: () => {},
    setGridFrame: () => {},
  };
  const layer = new ThreeSketchLayer(host);
  layer.setSketch(rectangleView(), { highlight: "band", colour: "green", showConstraints: true, showDimensions: true });
  let notices = 0;
  layer.subscribe(() => { notices++; });
  layer.beforeRender();
  notices = 0;
  const priv = layer as unknown as { haloHover: { mesh: THREE.Object3D }; haloSelected: { mesh: THREE.Object3D }; pointHalos: { group: THREE.Group } };
  const frame = () => layer.beforeRender();
  return { layer, frame, hoverShown: () => priv.haloHover.mesh.visible, selectedShown: () => priv.haloSelected.mesh.visible, renders: () => renders, notices: () => notices };
}

describe("ThreeSketchLayer.setRelated", () => {
  it("lights up the related curves in the hover look, replaces them and switches them off", () => {
    const t = makeLayer();
    expect(t.hoverShown()).toBe(false);
    t.layer.setRelated(["l1", "l2"]);
    t.frame();
    expect(t.hoverShown()).toBe(true);
    t.layer.setRelated(["l3"]);
    t.frame();
    expect(t.hoverShown()).toBe(true);
    t.layer.setRelated([]);
    t.frame();
    expect(t.hoverShown()).toBe(false);
  });

  it("asks for a frame only when the list really changed", () => {
    const t = makeLayer();
    const before = t.renders();
    t.layer.setRelated(["l1", "l2"]);
    expect(t.renders()).toBe(before + 1);
    t.layer.setRelated(["l1", "l2", "l1"]);
    expect(t.renders()).toBe(before + 1);
    t.layer.setRelated([]);
    t.layer.setRelated([]);
    expect(t.renders()).toBe(before + 2);
  });

  it("does not cover the selection: a selected related element stays in the selection look only", () => {
    const t = makeLayer();
    t.layer.setSelection(["l1"]);
    t.layer.setRelated(["l1"]);
    t.frame();
    expect(t.selectedShown()).toBe(true);
    expect(t.hoverShown()).toBe(false);
    t.layer.setRelated(["l1", "l2"]);
    t.frame();
    expect(t.selectedShown()).toBe(true);
    expect(t.hoverShown()).toBe(true);
  });

  it("works together with the hover of the pointer and keeps it when cleared", () => {
    const t = makeLayer();
    t.layer.setHover({ kind: "line", id: "l1", u: 0, v: 0 });
    t.layer.setRelated(["l2"]);
    t.frame();
    expect(t.hoverShown()).toBe(true);
    t.layer.setRelated([]);
    t.frame();
    expect(t.hoverShown()).toBe(true);
    t.layer.setHover(null);
    t.frame();
    expect(t.hoverShown()).toBe(false);
  });

  it("is cleared when the sketch closes", () => {
    const t = makeLayer();
    t.layer.setRelated(["l1"]);
    t.layer.setSketch(null, { highlight: "band", colour: "green", showConstraints: true, showDimensions: true });
    t.layer.setSketch(rectangleView(), { highlight: "band", colour: "green", showConstraints: true, showDimensions: true });
    t.frame();
    expect(t.hoverShown()).toBe(false);
  });
});

describe("ThreeSketchLayer.hoveredId", () => {
  it("names the element under the pointer and notifies subscribers when it changes", () => {
    const t = makeLayer();
    expect(t.layer.hoveredId()).toBeNull();
    t.layer.setHover({ kind: "point", id: "p1" });
    expect(t.layer.hoveredId()).toBe("p1");
    t.frame();
    expect(t.notices()).toBe(1);
    t.layer.setHover({ kind: "point", id: "p1" });
    t.frame();
    expect(t.notices()).toBe(1);
    t.layer.setHover(null);
    t.frame();
    expect(t.layer.hoveredId()).toBeNull();
    expect(t.notices()).toBe(2);
  });
});
