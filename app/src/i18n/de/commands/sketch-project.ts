// German titles of the projection commands of the sketch (sketch.project, sketch.intersect, sketch.projection.unlink,
// sketch.projection.remove; defined in commands/builtin-sketch-project.ts).
const texts = {
  sketch: {
    project: "Projizieren",
    intersect: "Schnittmenge",
    projection: { unlink: "Verknüpfung lösen", remove: "Projektion entfernen" },
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    "sketch-project": typeof texts;
  }
}
