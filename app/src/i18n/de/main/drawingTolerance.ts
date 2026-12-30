// German texts of the card at a dimension: tolerance and fit, the further details of a dimension and copying a tolerance to other dimensions.
// Put into main.* of the catalogue (core.ts). English has to match this shape exactly.
const texts = {
  drawingTolerance: {
    kinds: { label: "Art der Toleranz", none: "Keine", even: "±", deviations: "Zwei Werte", limits: "Grenzen", fit: "Passung" },
    fitOnly: "Passungen gibt es nur für Abstände, Dicken und Durchmesser.",
    evenLabel: "Abweichung nach oben und unten",
    upper: "Nach oben",
    lower: "Nach unten",
    largest: "Größtes",
    smallest: "Kleinstes",
    class: "Klasse",
    partner: "Gegenstück",
    choose: "wählen",
    noPartner: "keins",
    onSheet: "Auf dem Blatt",
    showCode: "Kürzel",
    showDeviations: "Abmaße",
    titleTolerance: "Es gilt die Toleranz aus dem Schriftfeld: {text}",
    noTitleTolerance: "Im Schriftfeld steht keine Toleranz.",
    exactNote: "Genaues Maß im Rahmen, ohne Toleranz.",
    enterValue: "Trag die Werte ein. Enter übernimmt sie.",
    chooseClass: "Wähle eine Klasse. Die Liste sagt, was jede tut.",
    chamfer: "Die Toleranz gilt für die Länge der Fase, der Winkel steht dahinter.",
    fit: {
      deviations: "Abmaße {upper} / {lower} {unit}",
      clearance: "Mit {partner}: Spiel {from} bis {to} {unit}",
      transition: "Mit {partner}: Übergang, Spiel bis {play} oder Übermaß bis {tight} {unit}",
      interference: "Mit {partner}: Übermaß {from} bis {to} {unit}",
      untouched: "Am anderen Teil wird nichts geändert.",
    },
    rounded: {
      tolerance: "Dein Teil misst {value} {unit}, das Blatt rundet auf „{nominal}“. Mit dieser Toleranz passt das Teil nicht zur Zahl.",
      fit: "Dein Teil misst {value} {unit}, das Blatt rundet auf „{nominal}“. Die Passung zählt ab der gedruckten Zahl.",
      show: "{value} zeigen",
    },
    issue: {
      number: "Keine Zahl: bitte eine Zahl wie 0,1 eingeben.",
      positive: "Der Wert muss größer als 0 sein.",
      order: "Das obere Abmaß ist kleiner als das untere. Tausche die beiden.",
      limitsOrder: "Das Größte ist kleiner als das Kleinste. Tausche die beiden.",
      range: "Zu groß: die Abweichung darf höchstens {max} {unit} sein.",
      form: "So sieht eine Klasse aus: H7 oder g6.",
      unknownClass: "„{code}“ gibt es nicht. Beispiel: H7 oder g6.",
      tooLarge: "Für Maße über 500 mm hat {product} keine Passungswerte.",
      notForSize: "„{code}“ gibt es bei dieser Größe nicht.",
      partnerKind: "Das Gegenstück muss die andere Art sein: zum Loch ein Bolzen (klein), zum Bolzen ein Loch (groß).",
    },
    classes: {
      hole: "Klassen für ein Loch",
      shaft: "Klassen für einen Bolzen",
      partnerHole: "Loch als Gegenstück, nur zur Auskunft",
      partnerShaft: "Bolzen als Gegenstück, nur zur Auskunft",
      side: "Loch oder Bolzen",
      sideHole: "Loch",
      sideShaft: "Bolzen",
      atLeast: "Nie kleiner als {size}",
      atLeastNote: "geht nur nach oben",
      above: "Immer größer als {size}",
      aboveNote: "beginnt über dem Maß",
      around: "Um die {size} herum",
      aroundNote: "etwas darüber oder darunter",
      atMost: "Nie größer als {size}",
      atMostNote: "geht nur nach unten",
      below: "Immer kleiner als {size}",
      belowNote: "endet unter dem Maß",
      other: "Andere Klasse",
      without: "Ohne Gegenstück",
    },
    more: {
      decimals: "Nachkommastellen",
      auto: "Auto",
      exact: "Genaues Maß (im Rahmen)",
      full: "Ganze Lochangabe",
      alike: "Gleiche Fasen mitzählen",
      single: "Nur diese Fase bemaßen",
      copy: "Toleranz auf andere Maße übertragen",
    },
    hole: {
      changed: "Die Bohrung passt nicht mehr zu ihrem Schritt. Prüfe die Angabe.",
      unchecked: "Die Lochangabe konnte nicht am Teil geprüft werden.",
      unclear: "Nicht sicher, welche Bohrung gemeint ist. Es steht nur der Durchmesser.",
      differ: "Die Bohrungen sind nicht alle gleich. Es steht nur der Durchmesser.",
    },
    copy: {
      title: "Toleranz übertragen",
      text: "Klick die Maße einzeln an. Jedes bekommt die Toleranz von {source}.",
      count: "Übertragen: {count}",
      done: "Fertig",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    drawingTolerance: typeof texts;
  }
}

export default texts;
