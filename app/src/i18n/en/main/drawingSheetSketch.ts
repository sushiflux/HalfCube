// English words of the sketches on a sheet; the same shape as the German file.
import type de from "../../de/main/drawingSheetSketch.ts";

const texts: typeof de = {
  drawingSheetSketch: {
    name: "Sketch {number}",
    menu: "Sketch",
    menuNote: "Click a view or beside it",
    badge: "Editing sketch",
    place: {
      view: "on: {view}",
      section: "on: {view}",
      paper: "on the paper",
      viewTag: "On: {view}",
      sectionTag: "On: {view}",
      paperTag: "On the paper",
    },
    pick: {
      hint: "Click a view, or beside it on the paper",
      canvas: "Where does the sketch go? Arrows choose a view or the paper, Enter begins.",
      pictorial: "“{view}” shows the part at a slant. The sketch goes on the paper.",
      exploded: "“{view}” shows the parts pulled apart. The sketch goes on the paper.",
      shortened: "“{view}” leaves a piece out. The sketch goes on the paper.",
      bent: "“{view}” follows a cutting line with a bend. The sketch goes on the paper.",
    },
    thing: "{name}. Enter selects it, Enter again opens it.",
    bar: {
      edit: "Edit",
      wide: "Wide",
      dashed: "Dashed",
      showDimensions: "Print dimensions",
      delete: "Delete sketch",
    },
    // In the small bar while the dimensions are shown: how many cannot be, such as a distance of 0.
    undrawn: "Dimensions without a length, not drawn: {count}",
    // The state "fully defined" in the palette of the sketch.
    fullWhy: "Every line is fixed.",
    helpersOnly: "Only construction lines or points, not printed",
    table: "Drawing table with an open sketch. Arrows move the pointer, with Shift farther, Enter clicks there. Plus and minus zoom, 0 shows the whole sheet.",
    notices: {
      lost: "{view}: An edge a sketch is attached to is gone. The sketch is red and is not printed.",
      unknown: "{view}: The body of a sketch is not calculated right now. The sketch is not printed.",
      unsolved: "{view}: A sketch no longer matches the edges it is attached to. It is red and is not printed.",
      noView: "{view}: This view can no longer carry a sketch. The sketch is still there but is not drawn.",
    },
  },
};

export default texts;
