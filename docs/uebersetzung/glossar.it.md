# Glossar Italiano · Glossary Italiano

Die Fachbegriffe des Programms. Deutsch und Englisch kommen aus der Oberfläche und werden erzeugt (`npm run translations:glossary`); nur die Spalten „Italiano“ und „Notiz“ werden von Hand ausgefüllt und bleiben erhalten. Zuerst dieses Glossar ausfüllen, dann übersetzen: Anleitung in [README.md](README.md).

The terms of the program. German and English come from the interface and are generated (`npm run translations:glossary`); only the columns "Italiano" and "Notiz" (note) are written by hand and are kept. Fill in this glossary first, then translate: instructions in [README.md](README.md).

## Grundbegriffe · Basics

| Schlüssel · Key | Deutsch | English | Italiano | Notiz |
|---|---|---|---|---|
| `main.toolbar.sketch` | Skizze | Sketch | Schizzo | Fusion/Inventor: Schizzo |
| `steps.bom.colBody` | Körper | Body | Corpo |  |
| `steps.component.defaultName` | Komponente | Component | Componente |  |
| `steps.component.toolGroup` | Baugruppe | Assembly | Assieme | Termine CAD usuale |
| `model.names.root` | Teil | Part | Parte |  |
| `sketch.element.step` | Schritt | Step | Passaggio | Passaggio della cronologia (Passo = Steigung) |
| `main.timeline.label` | Zeitleiste | Timeline | Cronologia |  |
| `main.tree.label` | Browser | Browser | Browser |  |
| `main.tree.origin` | Ursprung | Origin | Origine |  |
| `main.tree.construction` | Konstruktion | Construction | Costruzione |  |
| `main.tree.units` | Einheiten | Units | Unità |  |
| `main.tree.views` | Ansichten | Views | Viste | Disegno (ISO/UNI): Halbschnitt = semisezione; Ausbruch = spaccato; Hilfsansicht = vista ausiliaria; Explosionsansicht = vista esplosa; Einzelheit = dettaglio; Schrägbild = vista prospettica; Kürzung = interruzione. |
| `main.tree.analyses` | Analysen | Analyses | Analisi |  |
| `main.brokenReferences.colReference` | Bezug | Reference | Riferimento | Disegno: Bezug di tolleranza (datum) = riferimento. Stato della superficie: Rauheit = rugosità. Form und Lage: rettilineità, planarità, circolarità, cilindricità, forma di linea/superficie, parallelismo, perpendicolarità, inclinazione, posizione, coassialità, simmetria, oscillazione (totale). |
| `main.toolbar.parameters` | Parameter ändern | Change parameters | Modifica parametri |  |
| `main.parameters.colExpression` | Ausdruck | Expression | Espressione |  |
| `main.sets.baseName` | Auswahlsatz | Selection set | Set di selezione |  |
| `main.panels.palette` | Skizzen-Palette | Sketch palette | Tavolozza schizzo |  |
| `main.toolbar.label` | Werkzeugleiste | Toolbar | Barra degli strumenti |  |
| `main.nav.label` | Ansichtsleiste | View bar | Barra delle viste |  |
| `main.toolbar.recompute` | Alle berechnen | Recompute all | Ricalcola tutto |  |
| `model.names.sketch` | Skizze{n} | Sketch{n} | Schizzo{n} |  |
| `model.names.body` | Körper{n} | Body{n} | Corpo{n} |  |

## Geometrie · Geometry

| Schlüssel · Key | Deutsch | English | Italiano | Notiz |
|---|---|---|---|---|
| `main.select.filterFace` | Fläche | Face | Faccia |  |
| `main.select.filterEdge` | Kante | Edge | Spigolo |  |
| `main.select.filterVertex` | Ecke | Vertex | Vertice |  |
| `sketch.palette.profile` | Profil | Profile | Profilo |  |
| `sketch.element.point` | Punkt | Point | Punto |  |
| `sketch.element.line` | Linie | Line | Linea |  |
| `sketch.element.circle` | Kreis | Circle | Cerchio |  |
| `sketch.element.arc` | Bogen | Arc | Arco |  |
| `sketch.element.ellipse` | Ellipse | Ellipse | Ellisse |  |
| `sketch.element.spline` | Spline | Spline | Spline |  |
| `sketch.element.conic` | Kegelschnitt | Conic | Conica |  |
| `sketch.tools.rectangle` | Rechteck | Rectangle | Rettangolo |  |
| `sketch.tools.centerline` | Mittellinie | Centre line | Linea d'asse | Disegno: Schriftfeld = cartiglio; Änderungstabelle = tabella revisioni; Stand = revisione (Rev.). |
| `sketch.palette.lineTypeConstruction` | Hilfslinie | Construction line | Linea di costruzione |  |
| `sketch.palette.helpers` | Hilfsgeometrie | Construction geometry | Geometria di costruzione |  |
| `sketch.palette.projected` | Projizierte Geometrie | Projected geometry | Geometria proiettata |  |
| `steps.coil.plane` | Ebene | Plane | Piano |  |
| `steps.revolve.axis` | Achse | Axis | Asse |  |
| `steps.sweep.path` | Pfad | Path | Percorso |  |
| `steps.loft.sections` | Querschnitte | Sections | Sezioni |  |
| `steps.loft.guideRails` | Schienen | Rails | Guide |  |
| `steps.extrude.roleSide` | Seitenfläche | Side face | Faccia laterale |  |

## Werkzeuge der Skizze · Sketch tools

| Schlüssel · Key | Deutsch | English | Italiano | Notiz |
|---|---|---|---|---|
| `sketch.tools.dimension` | Maß | Dimension | Quota | Passung = accoppiamento; Abmaß = scostamento; Spiel = gioco; Übergang = incerto; Übermaß = interferenza; Allgemeintoleranz = tolleranze generali; Kettenmaße = quote in serie; Bezugsmaße = quote in parallelo; Welle/Bolzen = albero. |
| `sketch.tools.trim` | Stutzen | Trim | Taglia |  |
| `sketch.tools.extend` | Dehnen | Extend | Estendi |  |
| `sketch.tools.break` | Unterbrechen | Break | Spezza |  |
| `sketch.tools.offset` | Versatz | Offset | Offset |  |
| `sketch.tools.fillet` | Abrunden | Fillet | Raccordo |  |
| `sketch.tools.chamferEqual` | Fase (gleich lang) | Chamfer (equal legs) | Smusso (lati uguali) |  |
| `sketch.tools.blend` | Verschmelzkurve | Blend curve | Curva di raccordo |  |
| `sketch.tools.mirror` | Spiegeln | Mirror | Specchio |  |
| `sketch.tools.patternRect` | Rechteckige Anordnung | Rectangular pattern | Matrice rettangolare |  |
| `sketch.tools.patternCirc` | Runde Anordnung | Circular pattern | Matrice circolare |  |
| `sketch.tools.project` | Projizieren | Project | Proietta |  |
| `sketch.tools.intersect` | Schnittmenge | Intersect | Interseca |  |
| `sketch.tools.slotCenters` | Langloch über Mittelpunkte | Slot by centres | Asola da centri |  |
| `sketch.tools.arcTangent` | Tangentialbogen | Tangent arc | Arco tangente |  |
| `sketch.tools.splineFit` | Spline durch Punkte | Fit point spline | Spline per punti |  |
| `sketch.tools.splineCtrl` | Spline mit Kontrollpunkten | Control point spline | Spline con punti di controllo |  |

## Abhängigkeiten · Constraints

| Schlüssel · Key | Deutsch | English | Italiano | Notiz |
|---|---|---|---|---|
| `sketch.element.constraint` | Abhängigkeit | Constraint | Vincolo |  |
| `sketch.tools.coincident` | Koinzident | Coincident | Coincidente |  |
| `sketch.tools.horizontal` | Horizontal | Horizontal | Orizzontale |  |
| `sketch.tools.vertical` | Vertikal | Vertical | Verticale |  |
| `sketch.tools.parallel` | Parallel | Parallel | Parallelo |  |
| `sketch.tools.perpendicular` | Senkrecht | Perpendicular | Perpendicolare |  |
| `sketch.tools.equal` | Gleich | Equal | Uguale |  |
| `sketch.tools.tangent` | Tangential | Tangent | Tangente |  |
| `sketch.tools.midpoint` | Mittelpunkt | Midpoint | Punto medio |  |
| `sketch.tools.concentric` | Konzentrisch | Concentric | Concentrico |  |
| `sketch.tools.collinear` | Kollinear | Collinear | Collineare |  |
| `sketch.tools.symmetric` | Symmetrie | Symmetry | Simmetria |  |
| `sketch.tools.curvature` | Krümmung | Curvature | Curvatura |  |
| `sketch.tools.fix` | Fest | Fix | Fisso |  |
| `sketch.tools.pointOnCurve` | Punkt auf Kurve | Point on curve | Punto su curva |  |

## Werkzeuge für Körper · Body tools

| Schlüssel · Key | Deutsch | English | Italiano | Notiz |
|---|---|---|---|---|
| `steps.extrude.title` | Extrudieren | Extrude | Estrudi | Comandi in imperativo (tu) |
| `steps.revolve.title` | Drehen | Revolve | Rivoluzione |  |
| `steps.sweep.title` | Entlang Pfad | Sweep | Sweep | Termine CAD usuale; alternativa: Lungo percorso |
| `steps.loft.title` | Erhebung | Loft | Loft |  |
| `steps.coil.title` | Spirale | Coil | Spirale | Il tool crea elica (con passo) e spirale piatta: «spirale» copre entrambe; Autodesk usa Bobina/Elicoide (Einschätzung) |
| `steps.pipe.title` | Leitung | Pipe | Tubo |  |
| `steps.rib.title` | Rippe | Rib | Nervatura |  |
| `steps.web.title` | Steg | Web | Anima | Parete tra le curve scelte, come la nervatura ma una per curva; Autodesk traduce «Maglia» (ambiguo con mesh) |
| `steps.emboss.title` | Prägen | Emboss | Rilievo |  |
| `steps.hole.title` | Bohrung | Hole | Foro |  |
| `steps.thread.title` | Gewinde | Thread | Filettatura |  |
| `steps.box.title` | Quader | Box | Parallelepipedo |  |
| `steps.cylinder.title` | Zylinder | Cylinder | Cilindro |  |
| `steps.sphere.title` | Kugel | Sphere | Sfera |  |
| `steps.torus.title` | Torus | Torus | Toro |  |
| `main.toolbar.pressPull` | Drücken/Ziehen | Press/Pull | Premi/Tira |  |
| `steps.fillet.title` | Abrunden | Fillet | Raccordo |  |
| `steps.chamfer.title` | Fase | Chamfer | Smusso |  |
| `steps.shell.title` | Schale | Shell | Guscio | Comando Guscio (Einschätzung); «svuotare» resta il verbo nei testi |
| `steps.draft.title` | Formschräge | Draft | Sformo |  |
| `steps.scale.title` | Skalieren | Scale | Scala |  |
| `steps.combine.title` | Kombinieren | Combine | Combina |  |
| `steps.combine.opJoin` | Verbinden | Join | Unisci |  |
| `steps.combine.opCut` | Abziehen | Cut | Sottrai |  |
| `steps.combine.opIntersect` | Schneiden | Intersect | Interseca |  |
| `steps.offsetFace.title` | Fläche versetzen | Offset face | Offset faccia |  |
| `steps.replaceFace.title` | Fläche ersetzen | Replace face | Sostituisci faccia |  |
| `steps.splitFace.title` | Fläche teilen | Split face | Dividi faccia |  |
| `steps.splitBody.title` | Körper teilen | Split body | Dividi corpo |  |
| `steps.splitSilhouette.title` | Silhouette teilen | Split silhouette | Dividi sagoma |  |
| `steps.move.title` | Verschieben/Kopieren | Move/Copy | Sposta/Copia |  |
| `steps.align.title` | Ausrichten | Align | Allinea |  |
| `steps.thicken.title` | Verdicken | Thicken | Ispessisci |  |
| `steps.remove.title` | Entfernen | Remove | Rimuovi |  |
| `steps.mirror.title` | Spiegeln | Mirror | Specchio | Come lo strumento di schizzo; «specchiare» è il verbo |
| `steps.pattern.title` | Muster | Pattern | Matrice |  |
| `steps.measure.title` | Messen | Measure | Misura |  |
| `steps.meshImport.title` | Netz einfügen | Insert mesh | Inserisci mesh |  |
| `steps.curve3d.title` | 3D-Kurve | 3D curve | Curva 3D |  |
| `steps.coordinateSystem.title` | Koordinatensystem | Coordinate system | Sistema di coordinate |  |
| `steps.constructionPlane.title` | Konstruktionsebene | Construction plane | Piano di costruzione |  |
| `steps.constructionAxis.title` | Konstruktionsachse | Construction axis | Asse di costruzione |  |
| `steps.constructionPoint.title` | Konstruktionspunkt | Construction point | Punto di costruzione |  |

## Felder und Maße · Fields and dimensions

| Schlüssel · Key | Deutsch | English | Italiano | Notiz |
|---|---|---|---|---|
| `steps.extrude.distance` | Abstand | Distance | Distanza |  |
| `steps.extrude.direction` | Richtung | Direction | Direzione |  |
| `steps.extrude.symmetric` | Symmetrisch | Symmetric | Simmetrico |  |
| `steps.extrude.taper` | Verjüngung | Taper | Rastremazione |  |
| `steps.extrude.startOffset` | Startversatz | Start offset | Offset iniziale |  |
| `steps.extrude.toObject` | Bis Objekt | Up to object | Fino a oggetto |  |
| `steps.draft.angle` | Winkel | Angle | Angolo |  |
| `steps.draft.pull` | Zugrichtung | Pull direction | Direzione di estrazione |  |
| `steps.draft.neutral` | Neutrale Ebene | Neutral plane | Piano neutro |  |
| `steps.fillet.radius` | Radius | Radius | Raggio |  |
| `steps.hole.diameter` | Durchmesser | Diameter | Diametro |  |
| `steps.hole.depth` | Tiefe | Depth | Profondità |  |
| `steps.hole.typeCounterbore` | Zylindersenkung | Counterbore | Lamatura | Disegno: Kernloch = preforo. |
| `steps.hole.typeCountersink` | Kegelsenkung | Countersink | Svasatura |  |
| `steps.hole.endBlind` | Sackloch | Blind | Foro cieco |  |
| `steps.hole.endThrough` | Durchgehend | Through all | Passante |  |
| `steps.hole.fit` | Spiel | Clearance | Gioco |  |
| `steps.coil.revolutions` | Windungen | Revolutions | Spire |  |
| `steps.coil.height` | Höhe | Height | Altezza |  |
| `steps.coil.pitch` | Steigung | Pitch | Passo |  |
| `steps.coil.section` | Querschnitt | Cross-section | Sezione trasversale |  |
| `steps.shell.thickness` | Wandstärke | Wall thickness | Spessore parete |  |
| `steps.sweep.twist` | Verdrehung | Twist | Torsione |  |
| `steps.sweep.orientation` | Ausrichtung | Orientation | Orientamento |  |
| `steps.thread.standard` | Norm | Standard | Norma |  |
| `steps.thread.sideOuter` | Außengewinde | External thread | Filettatura esterna |  |
| `steps.thread.sideInner` | Innengewinde | Internal thread | Filettatura interna |  |
| `steps.thread.minorDiameter` | Kerndurchmesser | Minor diameter | Diametro di nocciolo |  |
| `steps.thread.majorDiameter` | Nenndurchmesser | Major diameter | Diametro nominale |  |
| `steps.pattern.spacing1` | Abstand | Spacing | Distanza | Come «Distanza 2» e «Distanza iniziale» |
| `steps.pattern.count1` | Anzahl | Count | Numero |  |
| `steps.pattern.distribution` | Verteilung | Spread | Distribuzione |  |

## Material, Prüfen und Ausgabe · Material, inspection and output

| Schlüssel · Key | Deutsch | English | Italiano | Notiz |
|---|---|---|---|---|
| `steps.material.title` | Physisches Material | Physical material | Materiale fisico |  |
| `steps.appearance.title` | Erscheinungsbild | Appearance | Aspetto |  |
| `steps.bom.title` | Stückliste | Bill of materials | Distinta base |  |
| `steps.bom.colMass` | Masse | Mass | Massa |  |
| `steps.bom.colDensity` | Dichte | Density | Densità |  |
| `steps.bom.colVolume` | Volumen | Volume | Volume |  |
| `steps.material.list.library` | Bibliothek | Library | Libreria |  |
| `main.analysis.kind.centerOfMass` | Schwerpunkt | Centre of mass | Baricentro |  |
| `main.analysis.kind.section` | Schnitt | Section | Sezione |  |
| `main.analysis.kind.interference` | Überlappung finden | Find overlap | Trova sovrapposizioni |  |
| `main.analysis.kind.minRadius` | Mindestradius | Minimum radius | Raggio minimo |  |
| `main.analysis.kind.curvatureMap` | Krümmungskarte | Curvature map | Mappa di curvatura |  |
| `main.analysis.kind.curvatureComb` | Krümmungskamm | Curvature comb | Pettine di curvatura |  |
| `main.analysis.kind.accessibility` | Zugänglichkeit | Accessibility | Accessibilità |  |
| `main.analysis.kind.isocurves` | Isokurven | Isocurves | Isocurve |  |
| `steps.export.title` | Exportieren | Export | Esporta |  |
| `steps.import.title` | Importieren | Import | Importa |  |
| `steps.export.formats.stl.fileKind` | Netz | mesh | mesh |  |
| `steps.export.mesh.quality` | Netzqualität | Mesh quality | Qualità della mesh |  |
| `steps.print.title` | 3D drucken | 3D print | Stampa 3D |  |

## Ansicht · View

| Schlüssel · Key | Deutsch | English | Italiano | Notiz |
|---|---|---|---|---|
| `main.nav.orbit` | Drehen | Orbit | Orbita |  |
| `main.nav.pan` | Verschieben | Pan | Panoramica |  |
| `main.nav.zoom` | Zoomen | Zoom | Zoom |  |
| `main.nav.fit` | Alles zeigen | Fit all | Mostra tutto |  |
| `main.nav.grid` | Raster | Grid | Griglia |  |
| `main.nav.shaded` | Schattiert | Shaded | Ombreggiato |  |
| `main.nav.wireframe` | Drahtgitter | Wireframe | Modello a fili |  |
| `main.nav.projPerspective` | Perspektivisch | Perspective | Prospettica |  |
| `main.nav.projOrthographic` | Orthografisch | Orthographic | Ortogonale |  |
| `main.tree.planeXy` | Oben (XY) | Top (XY) | Superiore (XY) | Iniziali: S, I, F, P, Dx, Sx |
| `main.tree.planeXz` | Vorne (XZ) | Front (XZ) | Frontale (XZ) | Viste: Superiore, Inferiore, Frontale, Posteriore, Destra, Sinistra (come Onshape/SolidWorks) |
| `main.tree.planeYz` | Rechts (YZ) | Right (YZ) | Destra (YZ) |  |
| `steps.component.menuIsolate` | Isolieren | Isolate | Isola |  |
| `steps.component.menuShow` | Einblenden | Show | Mostra |  |
| `steps.component.menuHide` | Ausblenden | Hide | Nascondi |  |

## Bedienung · Controls

| Schlüssel · Key | Deutsch | English | Italiano | Notiz |
|---|---|---|---|---|
| `common.copy` | Kopieren | Copy | Copia |  |
| `common.cancel` | Abbrechen | Cancel | Annulla |  |
| `common.close` | Schließen | Close | Chiudi |  |
| `main.title.undo` | Rückgängig | Undo | Annulla | Verbo: "Annulla" anche per Abbrechen |
| `main.title.redo` | Wiederholen | Redo | Ripeti |  |
| `main.title.settings` | Einstellungen | Settings | Impostazioni |  |
| `steps.component.apply` | Übernehmen | Apply | Applica |  |
| `steps.component.create` | Anlegen | Create | Crea |  |
| `main.toolbar.delete` | Löschen | Delete | Elimina |  |
| `main.views.rename` | Umbenennen | Rename | Rinomina |  |
| `main.toolbar.finishSketch` | Skizze beenden | Finish sketch | Termina schizzo |  |
| `main.status.earlyAccess` | Frühphase | Early access | Fase iniziale |  |
