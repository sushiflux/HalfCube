// English texts of the help in the program; typed against the German file of the same name.
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"help"> = {
  help: {
    button: "Manual",
    buttonTip: "Manual (F1)",
    buttonJump: "Manual, jumps to: {section}",
    panelName: "Manual",
    title: "Manual",
    toc: "Show contents",
    tocHide: "Hide contents",
    browser: "Open in browser",
    browserFailed: "The manual could not be opened in the browser: {message}",
    frameTitle: "Manual",
    resize: "Change the width of the manual panel",
    loading: "The manual is loading.",
    missingTitle: "The manual is missing",
    missingText: "The pages of the manual are missing: {address} does not answer. They are part of the program. Reinstall {product} and the manual is back. Your projects are kept.",
    searchName: "Open manual",
    searchAlias: "help guide documentation book F1 manual handbook",
    more: "More in the manual",
    playClip: "Play clip",
    pauseClip: "Pause clip",
    clipLabel: "Short clip: {name}",
    cardLabel: "Help for {name}",
    settings: {
      tab: "Help",
      cards: "Help cards at tools",
      cardsHelp: "On (default): if you point at a tool and wait a moment, a card appears with name, key and a short explanation. Off: only the small note with the name of the tool. The manual beside the view (key F1) is always reachable.",
      clips: "Clips in the help cards",
      clipsHelp: "On (default): if you stay on the tool a little longer, a short clip unfolds under the text. Off: the card shows text only. Only matters while the help cards are on.",
    },
  },
};

export default texts;
