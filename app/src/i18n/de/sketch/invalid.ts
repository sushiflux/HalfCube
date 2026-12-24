// German texts of the refusals the sketch editor words itself (an Invalid with a code, model/sketch-shape.ts). They follow "Diese Änderung ist
// nicht möglich: …" under the title of what the user was making ("Ellipse nicht übernommen", "Spiegeln nicht möglich"), so a sentence does not
// repeat what was made. A text names only whole numbers ({min}, {max}, {got}): a length would need the document unit and the decimal comma.
// English has to match this shape exactly (en/sketch/invalid.ts is typed against it); the codes themselves are the keys of INVALID_CODES.
import type { InvalidCode } from "../../../model/sketch-shape.ts";

const texts = {
  reject: {
    invalidCode: {
      // Points and places
      pointsSame: "Die Punkte müssen an verschiedenen Stellen liegen. Wähle oder setze Punkte, die nicht aufeinanderfallen.",
      onCentre: "Dieser Punkt darf nicht im Mittelpunkt liegen.",
      pointExists: "An dieser Stelle gibt es schon einen Punkt.",
      // Dimensions and the editor
      dimensionParallel: "Die beiden Linien sind parallel, zwischen ihnen gibt es keinen Winkel zu bemaßen.",
      dimensionNoDirection: "Zwischen diesen beiden Elementen gibt es nichts zu messen: Der Abstand hat keine Richtung.",
      circlesCross: "Die beiden Kreise schneiden sich, zwischen ihnen gibt es keinen Abstand zu messen.",
      angleRange: "Ein Winkel zwischen zwei Linien liegt zwischen 0° und 180°.",
      dimensionNotPositive: "Dieses Maß muss größer als 0 sein.",
      projectedArc: "Diese projizierte Kurve lässt sich hier nicht verwenden, nur ihre Endpunkte und ihr Mittelpunkt.",
      noSuchDimension: "Dieses Maß gibt es nicht mehr.",
      sketchGone: "Die Skizze gibt es im Dokument nicht mehr.",
      editorFinished: "Die Skizze ist schon beendet.",
      dragRunning: "Es läuft schon ein Verschieben. Beende oder brich es zuerst ab.",
      dragOver: "Das Verschieben ist schon beendet.",
      dragProjected: "Projizierte Geometrie ist fest und lässt sich nicht verschieben.",
      // Lines, rectangles, circles, arcs, slots
      centerlineNotLine: "Nur eine Linie kann eine Mittellinie sein.",
      rectangleFlat: "Die beiden Ecken müssen sich waagerecht und senkrecht unterscheiden, sonst hat das Rechteck keine Fläche.",
      rectangleNoWidth: "Die Breite des Rechtecks darf nicht 0 sein.",
      circleCollinear: "Die drei Punkte liegen auf einer Geraden, durch sie geht kein Kreis.",
      noTangentCircle: "Es gibt keinen Kreis, der diese drei Kurven berührt.",
      noTangentCircleRadius: "Es gibt keinen Kreis mit diesem Radius, der diese Kurven berührt. Wähle einen anderen Radius.",
      arcRadiiDiffer: "Start und Ende des Bogens müssen gleich weit vom Mittelpunkt entfernt sein.",
      arcTangentStart: "Der Bogen muss dort beginnen oder enden, wo das Element endet, an das er tangential anschließen soll.",
      slotTooWide: "Das Langloch ist für seinen Bogen zu breit: Die Breite muss kleiner sein als der doppelte Radius des Bogens durch die Kappenmittelpunkte.",
      slotCapsDiffer: "Die beiden Kappenmittelpunkte müssen gleich weit vom Mittelpunkt entfernt liegen.",
      polygonSides: "Ein Polygon hat {min} bis {max} Seiten, nicht {got}.",
      // Ellipses, conics, splines, text
      ellipseMajorOnCentre: "Das Ende der Hauptachse muss vom Mittelpunkt entfernt liegen.",
      ellipseMinorSmall: "Der Nebenradius ist zu klein: Die Ellipse wäre kaum noch von einer Linie zu unterscheiden.",
      ellipseRadiiEqual: "Hauptradius und Nebenradius dürfen nicht gleich sein: Gleiche Radien ergeben einen Kreis, den du mit dem Kreis-Werkzeug zeichnest.",
      ellipseMinorLarger: "Der Hauptradius muss größer sein als der Nebenradius.",
      conicCollinear: "Start, Scheitel und Ende dürfen nicht auf einer Geraden liegen.",
      conicFullness: "Der Kegelschnitt lässt sich so nicht zeichnen: Seine Fülle muss zwischen 0 und 1 liegen. Verschiebe den Punkt, durch den er läuft.",
      splineFewFit: "Ein Spline durch Punkte braucht mindestens {min} Punkte, du hast {got}.",
      splineFewControl: "Ein Spline mit Kontrollpunkten braucht mindestens {min} Punkte, du hast {got}.",
      splineNoFit: "Durch diese Punkte lässt sich kein Spline legen. Prüfe, ob zwei Punkte aufeinanderliegen.",
      splineFewClosed: "Ein geschlossener Spline braucht mindestens {min} Punkte, hier sind es {got}.",
      splineCloseShape: "Dieser Spline wurde gestutzt, versetzt oder projiziert. Beim Schließen oder Öffnen würde sich seine Form ändern.",
      textOutline: "Aus diesem Text lassen sich keine Umrisse bilden. Prüfe Schrift und Zeichen.",
      // Mirror and patterns
      copyNothing: "Es ist nichts zum Kopieren gewählt.",
      copyTwice: "Ein Element ist doppelt gewählt.",
      mirrorLineZero: "Die Spiegellinie hat keine Länge, ihre beiden Endpunkte liegen aufeinander.",
      mirrorLineSource: "Die Spiegellinie kann nicht selbst mitgespiegelt werden. Wähle eine andere Linie oder nimm sie aus der Auswahl.",
      mirrorNothing: "Alles Gewählte liegt auf der Spiegellinie oder ist sein eigenes Spiegelbild. Es gibt nichts, was sich auf die andere Seite kopieren ließe.",
      mirrorText: "Text lässt sich nicht spiegeln, seine Buchstaben stünden sonst verkehrt herum.",
      mirrorPatternCopy: "Kopien einer Anordnung lassen sich nicht spiegeln. Spiegle die Quelle und lege auf der anderen Seite eine eigene Anordnung an.",
      patternPatternCopy: "Kopien einer Anordnung lassen sich nicht erneut anordnen. Ordne stattdessen die Quellen an.",
      patternTooFew: "Eine Anordnung braucht mindestens 2 Plätze.",
      patternTooMany: "Eine Anordnung hat höchstens {max} Plätze, du hast {got}.",
      patternValues: "Mit dieser Quelle gehen höchstens {places} Plätze (jeder Platz kopiert {perPlace} Werte, höchstens {max} je Skizze). Verkleinere die Anordnung oder verteile sie auf mehrere Skizzen.",
      patternNoRoom: "Mit dieser Quelle ist in dieser Skizze kein Platz mehr für eine Anordnung (höchstens {max} kopierte Werte je Skizze). Verteile die Anordnungen auf mehrere Skizzen.",
      patternAngleRange: "Der Winkel einer runden Anordnung ist größer als 0° und höchstens 360°.",
      patternCentreSource: "Der Mittelpunkt einer runden Anordnung darf keiner der kopierten Punkte sein.",
      // Changing what is there
      modifyPatternCopy: "Kopien einer Anordnung lassen sich nicht ändern. Ändere die Quelle, die Kopien folgen.",
      modifyProjected: "Die projizierte Geometrie der Fläche ist fest und lässt sich nicht ändern.",
      modifyText: "Ein Text lässt sich mit diesem Werkzeug nicht ändern.",
      modifyFormulaInUse: "Das Maß {name} wird von Formeln benutzt und würde durch diese Änderung wegfallen. Ändere oder entferne zuerst diese Formeln.",
      trimNoCut: "Diese Kurve wird von keiner anderen geschnitten, es gibt nichts zu stutzen. Wähle ein Stück, das an eine andere Kurve grenzt.",
      extendNoHit: "Verlängert trifft dieses Ende auf keine andere Kurve. Wähle ein Ende, hinter dem eine Kurve liegt.",
      filletTangent: "Die beiden Kurven berühren sich dort schon tangential, an dieser Ecke gibt es nichts abzurunden.",
      filletTooLarge: "Der Radius ist zu groß für diese Ecke. Wähle einen kleineren Radius.",
      chamferNotLines: "Eine Fase gibt es nur zwischen zwei Linien. Wähle zwei Linien.",
      blendNoEnds: "Eine Verschmelzkurve verbindet die Enden zweier offener Kurven. Kreise, Ellipsen und geschlossene Splines haben keine Enden.",
      offsetTooLarge: "Der Versatz ist zu groß: Eine Kurve würde sich umkehren oder verschwinden. Wähle einen kleineren Abstand.",
      offsetTooLargeMax: "Der Versatz ist zu groß: Die Kurve ist auf dieser Seite so eng gebogen, dass sich die Kopie umkehren würde. Wähle einen Abstand unter {limit}.",
      offsetApproxFailed: "Der Versatz dieser Kurve lässt sich nicht genau genug berechnen. Wähle einen anderen Abstand oder eine andere Kurve.",
      scaleFormula: "Das Maß {name} hängt von einer Formel ab, die sich beim Skalieren nicht mitändern ließe. Ersetze die Formel durch einen festen Wert und skaliere dann.",
      moveBound: "Die Auswahl lässt sich so nicht ändern. Festgehalten wird sie von: {name}. Lösche oder ändere, was sie hält, oder mache ein Maß zum Referenzmaß.",
      moveNoArrival: "Die Skizze lässt die Auswahl nicht dorthin.",
      copyNoMove: "Eine Kopie braucht eine Verschiebung oder Drehung.",
      curveCutsLimit: "In dieser Skizze treffen sich Kurven an mindestens {found} Stellen, erlaubt sind {allowed}. Entferne Kurven oder teile die Skizze auf mehrere Skizzen auf.",
      curveOpsFailed: "Die Stellen, an denen sich die Kurven schneiden, lassen sich nicht berechnen. Probiere es mit einer anderen Kurve oder einer einfacheren Skizze.",
      conicRhoFormula: "Die Fülle dieses Kegelschnitts ist eine Formel und würde sich beim Stutzen ändern. Ersetze die Formel durch einen festen Wert.",
      breakNoCut: "Diese Kurve wird von keiner anderen geschnitten, es gibt nichts zu unterbrechen. Wähle ein Stück, das an eine andere Kurve grenzt.",
      cornerNoCorner: "Diese beiden Kurven bilden keine Ecke zum Abrunden oder Fasen. Wähle zwei verschiedene Kurven, deren Enden sich treffen oder deren Verlängerungen sich an den Enden schneiden. Gekreuzte Kurven stutze zuerst; parallele Linien, Kreise und Ellipsen gehen nicht.",
      chamferNoFit: "Die Fase passt nicht an diese Ecke: Eine Linie ist zu kurz, oder der Winkel führt nicht auf die zweite Linie. Wähle kleinere Werte oder einen anderen Winkel.",
      breakGap: "Beim Unterbrechen bleibt die ganze Kurve erhalten: Die Stücke müssen lückenlos aneinander anschließen und die ganze Kurve abdecken.",
      blendSameCurve: "Eine Verschmelzkurve verbindet zwei verschiedene Kurven. Wähle die Enden zweier Kurven.",
      // Constraints that join several elements
      curvatureNoJoint: "Krümmung geht nur zwischen zwei Kurven, die an einem gemeinsamen Endpunkt zusammentreffen.",
      curvatureNoEnds: "Ein Kreis, eine Ellipse und ein geschlossener Spline haben keine Enden; Krümmung braucht einen gemeinsamen Endpunkt.",
      curvatureTwoLines: "Zwei Linien haben keine Krümmung. Sollen sie in einer Flucht weiterlaufen, nimm „Kollinear“.",
      curvatureLineCurved: "Eine Linie hat keine Krümmung, ein Bogen, Ellipsenbogen oder Kegelschnitt dagegen an jeder Stelle. An der Stoßstelle können sie nicht gleich gekrümmt sein.",
      curvatureSelf: "Eine Kurve kann nicht mit sich selbst krümmungsstetig verbunden werden.",
      polygonChain: "Ein Polygon braucht mindestens drei Linien, die der Reihe nach eine geschlossene Kette bilden.",
      polygonCircle: "Das erste Element eines Polygons ist der Kreis, auf dem die Ecken liegen.",
      projectMesh: "Ein Netzkörper lässt sich nicht projizieren: Er besteht aus Dreiecken und hat keine exakten Kanten und Flächen.",
      projectLate: "Dieser Körper entsteht erst nach der Skizze in der Zeitleiste. Projizieren lässt sich nur, was vor der Skizze schon da ist.",
      projectNothing: "Daraus entsteht in der Skizze nichts Neues: Es trifft die Skizzenebene nicht oder liegt schon in der Skizze.",
      unlinkNotLinked: "Nur projizierte Geometrie lässt sich lösen. Die Kanten der Fläche, auf der die Skizze liegt, gehören zur Skizzenebene.",
      removeNotProjected: "Nur Geometrie, die eine Projektion in die Skizze gebracht hat, lässt sich so entfernen. Die Kanten der Fläche, auf der die Skizze liegt, gehören zur Skizzenebene.",
      unlinkRational: "Diese projizierte Kurve hat keine genaue Form als eigene Skizzengeometrie, ihre Verknüpfung bleibt.",
      copyRational: "Diese Kurve hat keine genaue Form als eigene Skizzengeometrie und lässt sich nicht als Kopie übernehmen.",
    } satisfies Record<InvalidCode, string>,
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    invalid: typeof texts;
  }
}
