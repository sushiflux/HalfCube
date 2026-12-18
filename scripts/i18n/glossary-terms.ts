// The terms of the glossary, by the key of the interface text that is the term. Each stands once; a term that several texts share is taken from the
// place where a user meets it first.
export const GLOSSARY_TERMS: readonly { title: string; keys: readonly string[] }[] = [
  {
    title: "Grundbegriffe · Basics",
    keys: [
      "main.toolbar.sketch", "steps.bom.colBody", "steps.component.defaultName", "steps.component.toolGroup", "model.names.root", "sketch.element.step", "main.timeline.label", "main.tree.label",
      "main.tree.origin", "main.tree.construction", "main.tree.units", "main.tree.views", "main.tree.analyses", "main.brokenReferences.colReference", "main.toolbar.parameters", "main.parameters.colExpression",
      "main.sets.baseName", "main.panels.palette", "main.toolbar.label", "main.nav.label", "main.toolbar.recompute", "model.names.sketch", "model.names.body",
    ],
  },
  {
    title: "Geometrie · Geometry",
    keys: [
      "main.select.filterFace", "main.select.filterEdge", "main.select.filterVertex", "sketch.palette.profile", "sketch.element.point", "sketch.element.line", "sketch.element.circle", "sketch.element.arc",
      "sketch.element.ellipse", "sketch.element.spline", "sketch.element.conic", "sketch.tools.rectangle", "sketch.tools.centerline", "sketch.palette.lineTypeConstruction", "sketch.palette.helpers",
      "sketch.palette.projected", "steps.coil.plane", "steps.revolve.axis", "steps.sweep.path", "steps.loft.sections", "steps.loft.guideRails", "steps.extrude.roleSide",
    ],
  },
  {
    title: "Werkzeuge der Skizze · Sketch tools",
    keys: [
      "sketch.tools.dimension", "sketch.tools.trim", "sketch.tools.extend", "sketch.tools.break", "sketch.tools.offset", "sketch.tools.fillet", "sketch.tools.chamferEqual", "sketch.tools.blend", "sketch.tools.mirror",
      "sketch.tools.patternRect", "sketch.tools.patternCirc", "sketch.tools.project", "sketch.tools.intersect", "sketch.tools.slotCenters", "sketch.tools.arcTangent", "sketch.tools.splineFit", "sketch.tools.splineCtrl",
    ],
  },
  {
    title: "Abhängigkeiten · Constraints",
    keys: [
      "sketch.element.constraint", "sketch.tools.coincident", "sketch.tools.horizontal", "sketch.tools.vertical", "sketch.tools.parallel", "sketch.tools.perpendicular", "sketch.tools.equal", "sketch.tools.tangent",
      "sketch.tools.midpoint", "sketch.tools.concentric", "sketch.tools.collinear", "sketch.tools.symmetric", "sketch.tools.curvature", "sketch.tools.fix", "sketch.tools.pointOnCurve",
    ],
  },
  {
    title: "Werkzeuge für Körper · Body tools",
    keys: [
      "steps.extrude.title", "steps.revolve.title", "steps.sweep.title", "steps.loft.title", "steps.coil.title", "steps.pipe.title", "steps.rib.title", "steps.web.title", "steps.emboss.title", "steps.hole.title",
      "steps.thread.title", "steps.box.title", "steps.cylinder.title", "steps.sphere.title", "steps.torus.title", "main.toolbar.pressPull", "steps.fillet.title", "steps.chamfer.title", "steps.shell.title",
      "steps.draft.title", "steps.scale.title", "steps.combine.title", "steps.combine.opJoin", "steps.combine.opCut", "steps.combine.opIntersect", "steps.offsetFace.title", "steps.replaceFace.title", "steps.splitFace.title",
      "steps.splitBody.title", "steps.splitSilhouette.title", "steps.move.title", "steps.align.title", "steps.thicken.title", "steps.remove.title", "steps.mirror.title", "steps.pattern.title", "steps.measure.title",
      "steps.meshImport.title", "steps.curve3d.title", "steps.coordinateSystem.title", "steps.constructionPlane.title", "steps.constructionAxis.title", "steps.constructionPoint.title",
    ],
  },
  {
    title: "Felder und Maße · Fields and dimensions",
    keys: [
      "steps.extrude.distance", "steps.extrude.direction", "steps.extrude.symmetric", "steps.extrude.taper", "steps.extrude.startOffset", "steps.extrude.toObject", "steps.draft.angle", "steps.draft.pull", "steps.draft.neutral",
      "steps.fillet.radius", "steps.hole.diameter", "steps.hole.depth", "steps.hole.typeCounterbore", "steps.hole.typeCountersink", "steps.hole.endBlind", "steps.hole.endThrough", "steps.hole.fit", "steps.coil.revolutions",
      "steps.coil.height", "steps.coil.pitch", "steps.coil.section", "steps.shell.thickness", "steps.sweep.twist", "steps.sweep.orientation", "steps.thread.standard", "steps.thread.sideOuter", "steps.thread.sideInner",
      "steps.thread.minorDiameter", "steps.thread.majorDiameter", "steps.pattern.spacing1", "steps.pattern.count1", "steps.pattern.distribution",
    ],
  },
  {
    title: "Material, Prüfen und Ausgabe · Material, inspection and output",
    keys: [
      "steps.material.title", "steps.appearance.title", "steps.bom.title", "steps.bom.colMass", "steps.bom.colDensity", "steps.bom.colVolume", "steps.material.list.library", "main.analysis.kind.centerOfMass", "main.analysis.kind.section",
      "main.analysis.kind.interference", "main.analysis.kind.minRadius", "main.analysis.kind.curvatureMap", "main.analysis.kind.curvatureComb", "main.analysis.kind.accessibility", "main.analysis.kind.isocurves",
      "steps.export.title", "steps.import.title", "steps.export.formats.stl.fileKind", "steps.export.mesh.quality", "steps.print.title",
    ],
  },
  {
    title: "Ansicht · View",
    keys: [
      "main.nav.orbit", "main.nav.pan", "main.nav.zoom", "main.nav.fit", "main.nav.grid", "main.nav.shaded", "main.nav.wireframe", "main.nav.projPerspective", "main.nav.projOrthographic", "main.tree.planeXy", "main.tree.planeXz",
      "main.tree.planeYz", "steps.component.menuIsolate", "steps.component.menuShow", "steps.component.menuHide",
    ],
  },
  {
    title: "Bedienung · Controls",
    keys: [
      "common.copy", "common.cancel", "common.close", "main.title.undo", "main.title.redo", "main.title.settings", "steps.component.apply", "steps.component.create", "main.toolbar.delete", "main.views.rename",
      "main.toolbar.finishSketch", "main.status.earlyAccess",
    ],
  },
];
