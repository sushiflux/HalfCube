// German titles of the commands of the rendered pictures (commands.render.*).
const texts = {
  render: {
    start: "Bild rendern",
    cancel: "Rendern abbrechen",
    setLight: "Licht für Bilder ändern",
    loadLight: "Eigenes Licht laden",
    removeLight: "Eigenes Licht entfernen",
    setGround: "Untergrund für Bilder ändern",
    setCamera: "Format und Objektiv ändern",
    image: {
      list: "Gerenderte Bilder auflisten",
      delete: "Gerendertes Bild löschen",
    },
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    render: typeof texts;
  }
}

export default texts;
