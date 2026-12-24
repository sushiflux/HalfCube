// English texts of the tools of the animation workspace; typed against the German file of the same name.
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"animationTools"> = {
  animationTools: {
    openClose: {
      label: "Open and close",
      tip: "The chosen connection opens and closes again",
      noJoints: "Open and close needs a connection that can move. Make one in Design with “Connect”.",
      choose: "First click the part that shall open and close.",
      notMovable: "{name} has no connection that can move.",
    },
    explode: { label: "Explode", tip: "The parts move apart", nothing: "There is nothing here that can move apart." },
    assemble: { label: "Assemble", tip: "The parts come together" },
    turntable: { label: "Turntable", tip: "The camera goes once around" },
    view: {
      label: "View",
      tip: "The camera goes to a saved view",
      menu: "Saved views",
      none: "Save a view first. You can then choose it here.",
      field: "View: {name}",
    },
    text: {
      label: "Text",
      tip: "A line of text over the view",
      new: "New text",
      field: "Words of the text",
      empty: "A text needs at least one character.",
      quoted: "“{text}”",
    },
    fade: {
      label: "Fade",
      tip: "The chosen parts disappear or come back",
      choose: "First click the part that shall disappear.",
      field: "Fade out or in",
      out: "Fade out",
      in: "Fade in",
    },
    added: "{name} added.",
    full: "There is no room for another movement in this animation.",
    trail: {
      label: "Motion trail",
      of: "The way of {name}. Click another part to see its way.",
      none: "Nothing moves yet whose way could be shown.",
    },
    tree: {
      node: "Animations",
      nodeLabel: "Animations ({count})",
      add: "New animation",
      rowTip: "{name}: double-click to open",
      lost: "A movement has lost what it moves",
      menu: "Animation",
      rename: "Rename",
      duplicate: "Duplicate",
      delete: "Delete",
      renameAction: "Rename {name}",
      duplicateAction: "Duplicate {name}",
      deleteAction: "Delete {name}",
      renameLabel: "New name for {name}",
      duplicated: "“{name}” added.",
      deleted: "“{name}” deleted.",
      deleteTitle: "Delete “{name}”?",
      deleteText: "The animation and all its movements are removed, the model stays as it is. Undo brings it back.",
      deleteConfirm: "Delete",
    },
  },
};

export default texts;
