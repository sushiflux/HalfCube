// The titles of the commands of the construction planes, axes and points (S-key search, menus); put into commands.* of the catalogue (core.ts).
const texts = {
  constructionPlane: {
    create: "Konstruktionsebene anlegen",
    edit: "Konstruktionsebene bearbeiten",
  },
  constructionAxis: {
    create: "Konstruktionsachse anlegen",
    edit: "Konstruktionsachse bearbeiten",
  },
  constructionPoint: {
    create: "Konstruktionspunkt anlegen",
    edit: "Konstruktionspunkt bearbeiten",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    construction: typeof texts;
  }
}

export default texts;
