// English texts of the command search; typed against the German file of the same name.
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"search"> = {
  search: {
    label: "Command search",
    field: "Search commands",
    placeholder: "Search a command, menu entry or setting",
    list: "Command search results",
    groupRecent: "Recently used",
    groupTool: "Commands",
    groupMenu: "Menu",
    groupSetting: "Settings",
    recentMark: "Recently used",
    emptyTitle: "Nothing used yet",
    emptyHint: "Type the start of a command, a menu entry or a setting.",
    noneTitle: "Nothing found",
    noneHint: "Try the start of a word, for example \"fil\" for Fillet.",
    resultsOne: "1 result",
    resultsMany: "{count} results",
    hintMove: "choose",
    hintRun: "run",
    hintClose: "close",
    keyEnter: "Enter",
    keyEsc: "Esc",
    needsSketch: "Needs an open sketch.",
    noFiles: "File functions are only available in the desktop program.",
    nothingToSave: "There is nothing to save.",
    nothingToUndo: "There is nothing to undo.",
    nothingToRedo: "There is nothing to redo.",
    locSettings: "Settings",
    locTitleBar: "Title bar",
    undoKeys: "Ctrl+Z",
    redoKeys: "Ctrl+Y",
    unavailableName: "{name}, not available: {reason}",
    ringEntry: "Search all commands",
  },
};

export default texts;
