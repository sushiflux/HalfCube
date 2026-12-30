# Glossar Français · Glossary Français

Die Fachbegriffe des Programms. Deutsch und Englisch kommen aus der Oberfläche und werden erzeugt (`npm run translations:glossary`); nur die Spalten „Français“ und „Notiz“ werden von Hand ausgefüllt und bleiben erhalten. Zuerst dieses Glossar ausfüllen, dann übersetzen: Anleitung in [README.md](README.md).

The terms of the program. German and English come from the interface and are generated (`npm run translations:glossary`); only the columns "Français" and "Notiz" (note) are written by hand and are kept. Fill in this glossary first, then translate: instructions in [README.md](README.md).

## Grundbegriffe · Basics

| Schlüssel · Key | Deutsch | English | Français | Notiz |
|---|---|---|---|---|
| `main.toolbar.sketch` | Skizze | Sketch | Esquisse |  |
| `steps.bom.colBody` | Körper | Body | Corps |  |
| `steps.component.defaultName` | Komponente | Component | Composant |  |
| `steps.component.toolGroup` | Baugruppe | Assembly | Assemblage |  |
| `model.names.root` | Teil | Part | Pièce |  |
| `sketch.element.step` | Schritt | Step | Étape |  |
| `main.timeline.label` | Zeitleiste | Timeline | Chronologie |  |
| `main.tree.label` | Browser | Browser | Navigateur |  |
| `main.tree.origin` | Ursprung | Origin | Origine |  |
| `main.tree.construction` | Konstruktion | Construction | Construction |  |
| `main.tree.units` | Einheiten | Units | Unités |  |
| `main.tree.views` | Ansichten | Views | Vues |  |
| `main.tree.analyses` | Analysen | Analyses | Analyses |  |
| `main.brokenReferences.colReference` | Bezug | Reference | Référence |  |
| `main.toolbar.parameters` | Parameter ändern | Change parameters | Modifier les paramètres |  |
| `main.parameters.colExpression` | Ausdruck | Expression | Expression |  |
| `main.sets.baseName` | Auswahlsatz | Selection set | Jeu de sélection |  |
| `main.panels.palette` | Skizzen-Palette | Sketch palette | Palette d’esquisse |  |
| `main.toolbar.label` | Werkzeugleiste | Toolbar | Barre d’outils |  |
| `main.nav.label` | Ansichtsleiste | View bar | Barre de vue |  |
| `main.toolbar.recompute` | Alle berechnen | Recompute all | Tout recalculer |  |
| `model.names.sketch` | Skizze{n} | Sketch{n} | Esquisse{n} | Garder {n} collé : Esquisse1 |
| `model.names.body` | Körper{n} | Body{n} | Corps{n} |  |

## Geometrie · Geometry

| Schlüssel · Key | Deutsch | English | Français | Notiz |
|---|---|---|---|---|
| `main.select.filterFace` | Fläche | Face | Face |  |
| `main.select.filterEdge` | Kante | Edge | Arête |  |
| `main.select.filterVertex` | Ecke | Vertex | Sommet |  |
| `sketch.palette.profile` | Profil | Profile | Profil | Même mot qu’en allemand, voulu (terme CAO) |
| `sketch.element.point` | Punkt | Point | Point |  |
| `sketch.element.line` | Linie | Line | Ligne |  |
| `sketch.element.circle` | Kreis | Circle | Cercle |  |
| `sketch.element.arc` | Bogen | Arc | Arc |  |
| `sketch.element.ellipse` | Ellipse | Ellipse | Ellipse |  |
| `sketch.element.spline` | Spline | Spline | Spline |  |
| `sketch.element.conic` | Kegelschnitt | Conic | Conique |  |
| `sketch.tools.rectangle` | Rechteck | Rectangle | Rectangle |  |
| `sketch.tools.centerline` | Mittellinie | Centre line | Ligne d’axe |  |
| `sketch.palette.lineTypeConstruction` | Hilfslinie | Construction line | Ligne de construction |  |
| `sketch.palette.helpers` | Hilfsgeometrie | Construction geometry | Géométrie de construction |  |
| `sketch.palette.projected` | Projizierte Geometrie | Projected geometry | Géométrie projetée |  |
| `steps.coil.plane` | Ebene | Plane | Plan |  |
| `steps.revolve.axis` | Achse | Axis | Axe |  |
| `steps.sweep.path` | Pfad | Path | Chemin |  |
| `steps.loft.sections` | Querschnitte | Sections | Sections |  |
| `steps.loft.guideRails` | Schienen | Rails | Rails | Rails = courbes guides du lissage |
| `steps.extrude.roleSide` | Seitenfläche | Side face | Face latérale |  |

## Werkzeuge der Skizze · Sketch tools

| Schlüssel · Key | Deutsch | English | Français | Notiz |
|---|---|---|---|---|
| `sketch.tools.dimension` | Maß | Dimension | Cote |  |
| `sketch.tools.trim` | Stutzen | Trim | Ajuster |  |
| `sketch.tools.extend` | Dehnen | Extend | Prolonger |  |
| `sketch.tools.break` | Unterbrechen | Break | Scinder |  |
| `sketch.tools.offset` | Versatz | Offset | Décalage |  |
| `sketch.tools.fillet` | Abrunden | Fillet | Congé |  |
| `sketch.tools.chamferEqual` | Fase (gleich lang) | Chamfer (equal legs) | Chanfrein (longueurs égales) |  |
| `sketch.tools.blend` | Verschmelzkurve | Blend curve | Courbe de raccordement |  |
| `sketch.tools.mirror` | Spiegeln | Mirror | Miroir | Voir steps.mirror.title |
| `sketch.tools.patternRect` | Rechteckige Anordnung | Rectangular pattern | Répétition rectangulaire |  |
| `sketch.tools.patternCirc` | Runde Anordnung | Circular pattern | Répétition circulaire |  |
| `sketch.tools.project` | Projizieren | Project | Projeter |  |
| `sketch.tools.intersect` | Schnittmenge | Intersect | Intersection |  |
| `sketch.tools.slotCenters` | Langloch über Mittelpunkte | Slot by centres | Trou oblong par centres | Trou oblong, comme dans les FAO/CAO courantes |
| `sketch.tools.arcTangent` | Tangentialbogen | Tangent arc | Arc tangent |  |
| `sketch.tools.splineFit` | Spline durch Punkte | Fit point spline | Spline par points |  |
| `sketch.tools.splineCtrl` | Spline mit Kontrollpunkten | Control point spline | Spline à points de contrôle |  |

## Abhängigkeiten · Constraints

| Schlüssel · Key | Deutsch | English | Français | Notiz |
|---|---|---|---|---|
| `sketch.element.constraint` | Abhängigkeit | Constraint | Contrainte |  |
| `sketch.tools.coincident` | Koinzident | Coincident | Coïncidence |  |
| `sketch.tools.horizontal` | Horizontal | Horizontal | Horizontale |  |
| `sketch.tools.vertical` | Vertikal | Vertical | Verticale |  |
| `sketch.tools.parallel` | Parallel | Parallel | Parallèle |  |
| `sketch.tools.perpendicular` | Senkrecht | Perpendicular | Perpendiculaire |  |
| `sketch.tools.equal` | Gleich | Equal | Égale | Nom de la contrainte, comme « Parallèle », « Tangente » (eigene Einschätzung) |
| `sketch.tools.tangent` | Tangential | Tangent | Tangente |  |
| `sketch.tools.midpoint` | Mittelpunkt | Midpoint | Point milieu |  |
| `sketch.tools.concentric` | Konzentrisch | Concentric | Concentrique |  |
| `sketch.tools.collinear` | Kollinear | Collinear | Colinéaire |  |
| `sketch.tools.symmetric` | Symmetrie | Symmetry | Symétrie | Contrainte « Symétrique » dans la chronologie |
| `sketch.tools.curvature` | Krümmung | Curvature | Courbure |  |
| `sketch.tools.fix` | Fest | Fix | Fixe |  |
| `sketch.tools.pointOnCurve` | Punkt auf Kurve | Point on curve | Point sur courbe |  |

## Werkzeuge für Körper · Body tools

| Schlüssel · Key | Deutsch | English | Français | Notiz |
|---|---|---|---|---|
| `steps.extrude.title` | Extrudieren | Extrude | Extrusion |  |
| `steps.revolve.title` | Drehen | Revolve | Révolution |  |
| `steps.sweep.title` | Entlang Pfad | Sweep | Balayage |  |
| `steps.loft.title` | Erhebung | Loft | Lissage |  |
| `steps.coil.title` | Spirale | Coil | Hélice | Hélice (ressort, vis sans fin) |
| `steps.pipe.title` | Leitung | Pipe | Tuyau |  |
| `steps.rib.title` | Rippe | Rib | Nervure |  |
| `steps.web.title` | Steg | Web | Voile | Terme CAO pour une nervure mince (Web) ; eigene Einschätzung, keine Quelle gefunden (Web-Suche ohne Treffer) ; à faire vérifier |
| `steps.emboss.title` | Prägen | Emboss | Gaufrage | Eigene Einschätzung (Gaufrage = embossage, aussi en tôlerie) ; die Web-Suche fand keine Fusion- oder Inventor-Quelle ; à faire vérifier |
| `steps.hole.title` | Bohrung | Hole | Trou |  |
| `steps.thread.title` | Gewinde | Thread | Filetage |  |
| `steps.box.title` | Quader | Box | Boîte | « Créer une boîte » (pas « parallélépipède ») |
| `steps.cylinder.title` | Zylinder | Cylinder | Cylindre |  |
| `steps.sphere.title` | Kugel | Sphere | Sphère |  |
| `steps.torus.title` | Torus | Torus | Tore |  |
| `main.toolbar.pressPull` | Drücken/Ziehen | Press/Pull | Appuyer/Tirer |  |
| `steps.fillet.title` | Abrunden | Fillet | Congé |  |
| `steps.chamfer.title` | Fase | Chamfer | Chanfrein |  |
| `steps.shell.title` | Schale | Shell | Coque |  |
| `steps.draft.title` | Formschräge | Draft | Dépouille |  |
| `steps.scale.title` | Skalieren | Scale | Échelle | Nom de l’outil : « Échelle » ; dans les phrases, le verbe « mettre à l’échelle » |
| `steps.combine.title` | Kombinieren | Combine | Combiner |  |
| `steps.combine.opJoin` | Verbinden | Join | Joindre |  |
| `steps.combine.opCut` | Abziehen | Cut | Soustraire | Soustraire = Abziehen (Booléen) |
| `steps.combine.opIntersect` | Schneiden | Intersect | Intersection |  |
| `steps.offsetFace.title` | Fläche versetzen | Offset face | Décaler la face |  |
| `steps.replaceFace.title` | Fläche ersetzen | Replace face | Remplacer la face |  |
| `steps.splitFace.title` | Fläche teilen | Split face | Fractionner la face |  |
| `steps.splitBody.title` | Körper teilen | Split body | Fractionner le corps |  |
| `steps.splitSilhouette.title` | Silhouette teilen | Split silhouette | Fractionner selon la silhouette |  |
| `steps.move.title` | Verschieben/Kopieren | Move/Copy | Déplacer/Copier |  |
| `steps.align.title` | Ausrichten | Align | Aligner |  |
| `steps.thicken.title` | Verdicken | Thicken | Épaissir |  |
| `steps.remove.title` | Entfernen | Remove | Retirer |  |
| `steps.mirror.title` | Spiegeln | Mirror | Miroir | Un seul mot partout : « Miroir » (outil, commandes, aide), pas « Symétrie » ; la contrainte reste « Symétrique » |
| `steps.pattern.title` | Muster | Pattern | Répétition | Répétition (réseau) |
| `steps.measure.title` | Messen | Measure | Mesurer |  |
| `steps.meshImport.title` | Netz einfügen | Insert mesh | Insérer un maillage |  |
| `steps.curve3d.title` | 3D-Kurve | 3D curve | Courbe 3D |  |
| `steps.coordinateSystem.title` | Koordinatensystem | Coordinate system | Système de coordonnées |  |
| `steps.constructionPlane.title` | Konstruktionsebene | Construction plane | Plan de construction |  |
| `steps.constructionAxis.title` | Konstruktionsachse | Construction axis | Axe de construction |  |
| `steps.constructionPoint.title` | Konstruktionspunkt | Construction point | Point de construction |  |

## Felder und Maße · Fields and dimensions

| Schlüssel · Key | Deutsch | English | Français | Notiz |
|---|---|---|---|---|
| `steps.extrude.distance` | Abstand | Distance | Distance |  |
| `steps.extrude.direction` | Richtung | Direction | Direction |  |
| `steps.extrude.symmetric` | Symmetrisch | Symmetric | Symétrique |  |
| `steps.extrude.taper` | Verjüngung | Taper | Conicité |  |
| `steps.extrude.startOffset` | Startversatz | Start offset | Décalage de départ |  |
| `steps.extrude.toObject` | Bis Objekt | Up to object | Jusqu’à l’objet |  |
| `steps.draft.angle` | Winkel | Angle | Angle |  |
| `steps.draft.pull` | Zugrichtung | Pull direction | Direction de démoulage |  |
| `steps.draft.neutral` | Neutrale Ebene | Neutral plane | Plan neutre |  |
| `steps.fillet.radius` | Radius | Radius | Rayon |  |
| `steps.hole.diameter` | Durchmesser | Diameter | Diamètre |  |
| `steps.hole.depth` | Tiefe | Depth | Profondeur |  |
| `steps.hole.typeCounterbore` | Zylindersenkung | Counterbore | Lamage |  |
| `steps.hole.typeCountersink` | Kegelsenkung | Countersink | Fraisure | Fraisure = fraisage conique |
| `steps.hole.endBlind` | Sackloch | Blind | Borgne |  |
| `steps.hole.endThrough` | Durchgehend | Through all | Débouchant | « trou débouchant » |
| `steps.hole.fit` | Spiel | Clearance | Jeu |  |
| `steps.coil.revolutions` | Windungen | Revolutions | Tours |  |
| `steps.coil.height` | Höhe | Height | Hauteur |  |
| `steps.coil.pitch` | Steigung | Pitch | Pas |  |
| `steps.coil.section` | Querschnitt | Cross-section | Section |  |
| `steps.shell.thickness` | Wandstärke | Wall thickness | Épaisseur de paroi |  |
| `steps.sweep.twist` | Verdrehung | Twist | Torsion |  |
| `steps.sweep.orientation` | Ausrichtung | Orientation | Orientation |  |
| `steps.thread.standard` | Norm | Standard | Norme |  |
| `steps.thread.sideOuter` | Außengewinde | External thread | Filetage extérieur |  |
| `steps.thread.sideInner` | Innengewinde | Internal thread | Taraudage | Filetage dans un trou ; « Filetage » pour l’extérieur |
| `steps.thread.minorDiameter` | Kerndurchmesser | Minor diameter | Diamètre de fond | Fond de filet (diamètre intérieur) |
| `steps.thread.majorDiameter` | Nenndurchmesser | Major diameter | Diamètre nominal |  |
| `steps.pattern.spacing1` | Abstand | Spacing | Espacement |  |
| `steps.pattern.count1` | Anzahl | Count | Nombre |  |
| `steps.pattern.distribution` | Verteilung | Spread | Répartition |  |

## Material, Prüfen und Ausgabe · Material, inspection and output

| Schlüssel · Key | Deutsch | English | Français | Notiz |
|---|---|---|---|---|
| `steps.material.title` | Physisches Material | Physical material | Matériau physique |  |
| `steps.appearance.title` | Erscheinungsbild | Appearance | Aspect |  |
| `steps.bom.title` | Stückliste | Bill of materials | Nomenclature |  |
| `steps.bom.colMass` | Masse | Mass | Masse |  |
| `steps.bom.colDensity` | Dichte | Density | Masse volumique |  |
| `steps.bom.colVolume` | Volumen | Volume | Volume |  |
| `steps.material.list.library` | Bibliothek | Library | Bibliothèque |  |
| `main.analysis.kind.centerOfMass` | Schwerpunkt | Centre of mass | Centre de gravité |  |
| `main.analysis.kind.section` | Schnitt | Section | Coupe |  |
| `main.analysis.kind.interference` | Überlappung finden | Find overlap | Rechercher les chevauchements |  |
| `main.analysis.kind.minRadius` | Mindestradius | Minimum radius | Rayon minimal |  |
| `main.analysis.kind.curvatureMap` | Krümmungskarte | Curvature map | Carte de courbure |  |
| `main.analysis.kind.curvatureComb` | Krümmungskamm | Curvature comb | Peigne de courbure |  |
| `main.analysis.kind.accessibility` | Zugänglichkeit | Accessibility | Accessibilité |  |
| `main.analysis.kind.isocurves` | Isokurven | Isocurves | Isocourbes |  |
| `steps.export.title` | Exportieren | Export | Exporter |  |
| `steps.import.title` | Importieren | Import | Importer |  |
| `steps.export.formats.stl.fileKind` | Netz | mesh | Maillage |  |
| `steps.export.mesh.quality` | Netzqualität | Mesh quality | Qualité du maillage |  |
| `steps.print.title` | 3D drucken | 3D print | Imprimer en 3D |  |

## Ansicht · View

| Schlüssel · Key | Deutsch | English | Français | Notiz |
|---|---|---|---|---|
| `main.nav.orbit` | Drehen | Orbit | Orbite |  |
| `main.nav.pan` | Verschieben | Pan | Panoramique |  |
| `main.nav.zoom` | Zoomen | Zoom | Zoom |  |
| `main.nav.fit` | Alles zeigen | Fit all | Tout afficher |  |
| `main.nav.grid` | Raster | Grid | Grille |  |
| `main.nav.shaded` | Schattiert | Shaded | Ombré |  |
| `main.nav.wireframe` | Drahtgitter | Wireframe | Filaire |  |
| `main.nav.projPerspective` | Perspektivisch | Perspective | Perspective |  |
| `main.nav.projOrthographic` | Orthografisch | Orthographic | Orthographique | Eigene Einschätzung ; « Orthogonale » peut se confondre avec « perpendiculaire » |
| `main.tree.planeXy` | Oben (XY) | Top (XY) | Dessus (XY) | Vues standard : Dessus / Avant / Droite |
| `main.tree.planeXz` | Vorne (XZ) | Front (XZ) | Avant (XZ) |  |
| `main.tree.planeYz` | Rechts (YZ) | Right (YZ) | Droite (YZ) |  |
| `steps.component.menuIsolate` | Isolieren | Isolate | Isoler |  |
| `steps.component.menuShow` | Einblenden | Show | Afficher |  |
| `steps.component.menuHide` | Ausblenden | Hide | Masquer |  |

## Bedienung · Controls

| Schlüssel · Key | Deutsch | English | Français | Notiz |
|---|---|---|---|---|
| `common.copy` | Kopieren | Copy | Copier | Anrede durchgehend « vous »; Knöpfe im Infinitiv; U+00A0 vor : ; ? ! und innen in « » |
| `common.cancel` | Abbrechen | Cancel | Annuler |  |
| `common.close` | Schließen | Close | Fermer |  |
| `main.title.undo` | Rückgängig | Undo | Défaire | Défaire/Rétablir, pour ne pas confondre avec « Annuler » (fermer sans appliquer) |
| `main.title.redo` | Wiederholen | Redo | Rétablir |  |
| `main.title.settings` | Einstellungen | Settings | Paramètres |  |
| `steps.component.apply` | Übernehmen | Apply | Appliquer |  |
| `steps.component.create` | Anlegen | Create | Créer |  |
| `main.toolbar.delete` | Löschen | Delete | Supprimer | Supprimer = effacer ; « Retirer » = Entfernen (étape) |
| `main.views.rename` | Umbenennen | Rename | Renommer |  |
| `main.toolbar.finishSketch` | Skizze beenden | Finish sketch | Terminer l’esquisse |  |
| `main.status.earlyAccess` | Frühphase | Early access | Accès anticipé | Phase de développement précoce |
