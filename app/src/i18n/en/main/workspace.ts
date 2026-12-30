// English texts of the workspaces; typed against the German file of the same name.
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"workspace"> = {
  workspace: {
    label: "Workspace",
    buttonTip: "Workspace: {name}",
    design: "Design",
    designHint: "Sketch and build parts",
    animation: "Animation",
    animationHint: "Show parts in motion",
    render: "Render",
    renderHint: "Make a picture like a photo",
    drawing: "Drawing",
    drawingHint: "A sheet with dimensions to pass on",
    locked: "Available in Design",
    lockedSketch: "Finish the sketch first",
    lockedCommand: "Confirm or cancel the command first",
    tabMove: "Move",
    groupTemplates: "Templates",
    groupAdd: "Add",
    timeline: "Animation timeline",
    timelineEmpty: "Click a part and move it, or pick a template.",
    keyScope: "Animation",
    keyScopeTip: "Works in the animation workspace",
    keyGroup: "Animation",
    keyPlay: "Play or pause",
  },
};

export default texts;
