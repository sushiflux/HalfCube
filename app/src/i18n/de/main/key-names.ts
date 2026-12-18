// German names of the keys as they are printed on a German keyboard, for shortcuts in tooltips, lists and key caps (keys/chord-label.ts). Put into main.* of
// the catalogue (i18n/core.ts). English has to match this shape exactly (en/main/key-names.ts is typed against it).
const texts = {
  keyNames: {
    Ctrl: "Strg",
    Shift: "Umschalt",
    Alt: "Alt",
    Space: "Leertaste",
    Escape: "Esc",
    Enter: "Enter",
    Tab: "Tab",
    Delete: "Entf",
    Backspace: "Rücktaste",
    Insert: "Einfg",
    Home: "Pos1",
    End: "Ende",
    PageUp: "Bild auf",
    PageDown: "Bild ab",
  },
};

export default texts;

declare module "../../types.ts" {
  interface MainMessages {
    "key-names": typeof texts;
  }
}
