// Which section of the user manual explains which part of the program. Code that opens the manual (or shows help for a tool) names a
// topic from here, never a section number of its own: when the manual is reorganised, this one table is edited.
//
// A section id is "s-" plus the section number with hyphens (section 7.12 is "s-7-12"); a chapter is "s-7". The same id exists in the
// German and the English manual because both number their sections alike (rule and generator: scripts/docs-html/anchors.mjs). The
// unit test tests/unit/docs/manual-anchors.test.ts and "npm run check:manual-anchors" fail when an id here is missing in either language.
//
// This file must stay plain data (no imports): the check scripts load it directly.

/** Help topic key -> section id of the manual. */
export const MANUAL_ANCHORS = {
  /** The main window at a glance. 3.1 */
  mainWindow: "s-3-1",
  /** The title bar, with the book that opens the manual. 3.2 */
  titleBar: "s-3-2",
  /** The toolbar and its tabs. 3.3 */
  toolbar: "s-3-3",
  /** Help in the program: the book, the key F1, the panel and the cards at the tools. 3.9 */
  help: "s-3-9",
  /** Sketch: create one on a plane or a face. 4.1 "Eine Skizze anlegen" / "Creating a sketch". */
  sketch: "s-4-1",
  /** The tools of the sketch tab. 4.4 */
  sketchTools: "s-4-4",
  /** Drawing: how the tools are used. 4.5 */
  drawing: "s-4-5",
  /** Centerline and line from the centre. 4.15 */
  centerline: "s-4-15",
  /** Rectangle by 3 points and rectangle from the centre. 4.16 */
  rectangleVariants: "s-4-16",
  /** Circles by 2 points, 3 points and tangents. 4.17 */
  circles: "s-4-17",
  /** Polygons. 4.19 */
  polygons: "s-4-19",
  /** Slots. 4.20 */
  slots: "s-4-20",
  /** Ellipse. 4.21 */
  ellipse: "s-4-21",
  /** Splines. 4.22 */
  splines: "s-4-22",
  /** Conic. 4.23 */
  conic: "s-4-23",
  /** Point. 4.24 */
  point: "s-4-24",
  /** Text in a sketch. 4.25 */
  text: "s-4-25",
  /** Line. 4.6 */
  line: "s-4-6",
  /** Rectangle. 4.7 */
  rectangle: "s-4-7",
  /** Circle. 4.8 */
  circle: "s-4-8",
  /** Dimensions in a sketch. 5.2 */
  dimension: "s-5-2",
  /** Constraints in a sketch. 5.5 */
  constraints: "s-5-5",
  /** Trim. 6.2 */
  sketchTrim: "s-6-2",
  /** Extend. 6.3 */
  sketchExtend: "s-6-3",
  /** Break. 6.4 */
  sketchBreak: "s-6-4",
  /** Chamfer of a sketch corner. 6.6 */
  sketchChamfer: "s-6-6",
  /** Blend curve. 6.7 */
  sketchBlend: "s-6-7",
  /** Move and copy in a sketch. 6.9 */
  sketchMove: "s-6-9",
  /** Scale in a sketch. 6.10 */
  sketchScale: "s-6-10",
  /** Edit a pattern. 6.11 */
  sketchPatternEdit: "s-6-11",
  /** Project and intersect a body into a sketch. 8.7 */
  projectBody: "s-8-7",
  /** Fillet of a sketch corner. 6.5 */
  sketchFillet: "s-6-5",
  /** Arcs and the tangent arc in a sketch. 4.18 */
  sketchArcs: "s-4-18",
  /** Mirror in a sketch. 4.26 */
  sketchMirror: "s-4-26",
  /** Patterns in a sketch: rectangular and circular. 4.27 */
  sketchPattern: "s-4-27",
  /** Offset of a sketch curve. 6.8 */
  sketchOffset: "s-6-8",
  /** Parameters: the chapter "Parameter ändern". */
  parameters: "s-7",
  /** If-then in formulas with "if". 7.12 */
  ifFormulas: "s-7-12",
  /** Extrude: start the command. 9.1 */
  extrude: "s-9-1",
  /** The timeline of steps. 9.10 */
  timeline: "s-9-10",
  /** The functions of the group "Create" at a glance. 9.14 */
  bodyFunctions: "s-9-14",
  /** Sweep along a path. 9.19 */
  sweep: "s-9-19",
  /** Loft. 9.20 */
  loft: "s-9-20",
  /** Box, cylinder, sphere and torus. 9.21 */
  primitives: "s-9-21",
  /** Coil. 9.22 */
  coil: "s-9-22",
  /** Pipe. 9.23 */
  pipe: "s-9-23",
  /** Rib and web. 9.26 */
  ribWeb: "s-9-26",
  /** Emboss. 9.27 */
  emboss: "s-9-27",
  /** Thread. 9.28 */
  thread: "s-9-28",
  /** Thicken. 9.29 */
  thicken: "s-9-29",
  /** Construction geometry: planes, axes, points, coordinate systems and 3D curves. 9.30 */
  construction: "s-9-30",
  /** Draft. 9.37 */
  draft: "s-9-37",
  /** Scale of bodies. 9.38 */
  scale: "s-9-38",
  /** Combine. 9.39 */
  combine: "s-9-39",
  /** Offset face. 9.40 */
  offsetFace: "s-9-40",
  /** Replace face. 9.41 */
  replaceFace: "s-9-41",
  /** Split body. 9.42 */
  splitBody: "s-9-42",
  /** Split face. 9.43 */
  splitFace: "s-9-43",
  /** Split silhouette. 9.44 */
  splitSilhouette: "s-9-44",
  /** Move and copy bodies. 9.45 */
  moveBodies: "s-9-45",
  /** Align. 9.46 */
  align: "s-9-46",
  /** Remove. 9.47 */
  remove: "s-9-47",
  /** Delete. 9.48 */
  deleteBodies: "s-9-48",
  /** Recompute all. 9.49 */
  recompute: "s-9-49",
  /** Revolve. 9.17 */
  revolve: "s-9-17",
  /** Hole. 9.18 */
  hole: "s-9-18",
  /** Mesh bodies from STL and OBJ files. 9.51 */
  meshImport: "s-9-51",
  /** Components: a device made of several parts. 9.52 */
  components: "s-9-52",
  /** Connections between parts: the tool "Verbinden" and the folder "Verbindungen". 9.53 */
  joints: "s-9-53",
  /** The exploded view: the button in the view bar, the slider and the arrows. 9.55 */
  explode: "s-9-55",
  /** The animation workspace: switching, what is locked. 9.56 */
  animation: "s-9-56",
  /** The render workspace: the light, the button that makes a picture, the pictures. 9.62 */
  rendering: "s-9-62",
  /** The ready-made movements of the animation workspace and view, text and fade. 9.58 */
  animationTemplates: "s-9-58",
  /** The video of an animation: the button, the window and the file. 9.60 */
  animationVideo: "s-9-60",
  /** Parts that come from a file: copy or connected, new states, detaching. 9.61 */
  linkedParts: "s-9-61",
  /** Pattern of bodies or steps. 9.24 */
  pattern: "s-9-24",
  /** Mirror of bodies or steps. 9.25 */
  mirror: "s-9-25",
  /** Press/pull. 9.33 */
  pressPull: "s-9-33",
  /** Fillet of a body. 9.34 */
  fillet: "s-9-34",
  /** Chamfer. 9.35 */
  chamfer: "s-9-35",
  /** Shell. 9.36 */
  shell: "s-9-36",
  /** Analyses: create and manage one. 13.1 */
  analysis: "s-13-1",
  /** Measure. 13.5 */
  measure: "s-13-5",
  /** Export of bodies and sketches to a file format. 14.8 */
  export: "s-14-8",
  /** Import of STEP, IGES, 3MF, STL and OBJ files. 14.9 */
  import: "s-14-9",
  /** Assign a physical material. 14.2 */
  material: "s-14-2",
  /** Set the appearance. 14.4 */
  appearance: "s-14-4",
  /** Manage materials. 14.5 */
  materials: "s-14-5",
  /** Bill of materials. 14.7 */
  bom: "s-14-7",
  /** 3D printing: the button and its menu. 14.10 */
  print: "s-14-10",
  /** The drawing workspace: making a sheet and what is on it. 15.2 */
  technicalDrawing: "s-15-2",
  /** Settings dialog: opening it. 16.1 */
  settings: "s-16-1",
} as const satisfies Record<string, string>;

/** A key of MANUAL_ANCHORS. */
export type HelpTopic = keyof typeof MANUAL_ANCHORS;

/** The section id of a help topic. */
export function manualAnchor(topic: HelpTopic): string {
  return MANUAL_ANCHORS[topic];
}
