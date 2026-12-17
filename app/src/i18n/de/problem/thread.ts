// German problem texts of the thread step; put into model.problem of the catalogue (core.ts). English has to match this shape exactly
// (en/problem/thread.ts is typed against it).
//
// The engine reports three cases with the one code thread_not_cylinder and tells them apart by the problem's values (model/problem-variants.ts):
// none (the face is no cylinder), `internal` (the face lies on the other side than the step stores) and `faceLength` with `offset` (the offset
// reaches past the face; both lengths in the unit of the document). A modelled thread adds thread_size_mismatch (it names the three diameters,
// mm values shown in the unit of the document: model/texts.ts LENGTH_VALUES) and thread_too_long ({turns}). With `allowed` thread_size_mismatch is
// about the pitch, of a cosmetic thread and the thread of a hole too.
const texts = {
  thread_not_cylinder: "Die Fläche des Gewindes ist nicht (mehr) zylindrisch. Ein Gewinde liegt auf einer zylindrischen Fläche. Wähle die Fläche neu.",
  thread_not_cylinder_inner: "Die Fläche ist jetzt die Wand einer Bohrung, das Gewinde ist aber als Außengewinde gespeichert. Wähle die Fläche neu.",
  thread_not_cylinder_outer: "Die Fläche ist jetzt die Außenseite eines Bolzens, das Gewinde ist aber als Innengewinde gespeichert. Wähle die Fläche neu.",
  thread_not_cylinder_offset: "Der Abstand von {offset} ist so lang wie die Fläche ({faceLength}) oder länger, also liegt nichts vom Gewinde auf ihr. Wähle einen kleineren Abstand.",
  thread_size_mismatch:
    "Das modellierte Gewinde passt nicht zu seiner Fläche: Ihr Durchmesser {faceDiameter} liegt nicht zwischen Kerndurchmesser {minorDiameter} und Nenndurchmesser {majorDiameter} der Größe. Wähle die passende Größe oder ein kosmetisches Gewinde.",
  thread_size_mismatch_pitch: "Die Steigung {pitch} ist zu groß für den Nenndurchmesser {majorDiameter}: Es bliebe kein Kern stehen. Möglich sind höchstens {allowed}.",
  thread_too_long: "Ein modelliertes Gewinde hat höchstens 96 Gänge, dieses hätte {turns}. Kürze es, nimm eine größere Steigung oder wähle ein kosmetisches Gewinde.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    thread: typeof texts;
  }
}

export default texts;
