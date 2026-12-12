// English texts of the ring menu; typed against the German file of the same name.
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"ring"> = {
  ring: {
    label: "Ring menu",
    centre: "Repeat last action",
    centreKey: "Space",
    repeatNothing: "There is no action to repeat yet.",
    repeatBusy: "A command is running: confirm or end it first.",
    repeatAlready: "\"{name}\" is already active.",
    repeatUnavailable: "\"{name}\" is not possible now.",
    listLabel: "Menu for {name}",
    listLabelSketch: "Sketch menu",
    headBody: "Body",
    headBodies: "Bodies",
    headComponent: "Component",
    listBusy: "This is not possible while a function uses the view: confirm or end it first.",
    construction: "Construction line",
    constructionOff: "Remove construction line",
    constructionNone: "Select lines or curves of the sketch first.",
    align: "Look at sketch",
    undoKeys: "Ctrl + Z",
    unavailableName: "{name}, not available: {reason}",
  },
};

export default texts;
