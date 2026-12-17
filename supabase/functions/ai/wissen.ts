// Wissen für den Zahn-Check und den Haltungs-Check (Körperhaltung und Figur).
// Wie hufwissen.ts: reines TypeScript, von App (Nachschlageteil) und Edge Function (KI-Kontext) genutzt.
//
// Quellen (Stand Dez. 2026): TiHo Hannover, Flyer Zahnerkrankungen; DocCheck Flexikon
// (Zahnmedizinische Untersuchung, Zahnhaken); Universität Leipzig, Informationsblatt Störungen des
// Energiestoffwechsels (EMS/PPID); Henneke Body Condition Score (1–9); Cresty Neck Score (0–5).
// Kein Ersatz für Tierarzt oder Pferdezahnarzt.

export type Dringlichkeit = "notfall" | "tierarzt" | "fachmann" | "beobachten";

export type WissensEintrag = {
  id: string;
  name: string;
  auch: string | null;
  kategorie: string;
  dringlichkeit: Dringlichkeit;
  kurz: string;
  sichtbar: string[];
  weitere_zeichen: string[];
  ursachen: string;
  was_tun: string;
  beste_perspektive: string;
};

export type Wissensbereich = {
  kategorien: Record<string, string>;
  dringlichkeit: Record<Dringlichkeit, string>;
  eintraege: WissensEintrag[];
};

// ---------- Zähne ----------

export const ZAHNWISSEN: Wissensbereich = {
  kategorien: { normal: "Gesundes Gebiss", akut: "Dringend", backen: "Backenzähne", schneide: "Schneidezähne", stellung: "Gebissstellung" },
  dringlichkeit: { notfall: "Notfall: sofort Tierarzt", tierarzt: "Tierarzt zeitnah", fachmann: "Zahnkontrolle (Tierarzt/Pferdezahnarzt)", beobachten: "Beobachten" },
  eintraege: [
    {
      id: "gesund", name: "Gesundes Gebiss", auch: "Vergleichsmaßstab", kategorie: "normal", dringlichkeit: "beobachten",
      kurz: "So sieht ein gesundes Gebiss aus. Pferdezähne wachsen lebenslang nach und nutzen sich beim Kauen ab, deshalb braucht es regelmäßige Kontrollen.",
      sichtbar: [
        "Schneidezähne oben und unten treffen gerade aufeinander, Kauflächen gleichmäßig",
        "Zahnfleisch blassrosa, eng anliegend, ohne Schwellung, Rötung oder Eiter",
        "Keine abgebrochenen Zähne, keine dunklen Löcher, kein dicker Zahnstein",
        "Gesicht und Unterkiefer beidseits gleich, ohne Beulen",
      ],
      weitere_zeichen: ["Frisst zügig, lässt kein Futter fallen, Kot ohne lange Fasern oder ganze Körner", "Kein Mundgeruch, kein Nasenausfluss"],
      ursachen: "Genug Raufutter (lange Kauzeiten), jährliche Zahnkontrolle; ältere Pferde und Ponys oft halbjährlich.",
      was_tun: "Einmal im Jahr Maulhöhle und Zähne vom Tierarzt oder Pferdezahnarzt kontrollieren lassen.",
      beste_perspektive: "Schneidezähne von vorn und seitlich",
    },
    {
      id: "zahnwurzel", name: "Zahnwurzel- oder Zahnfachentzündung", auch: "Wurzelabszess, Kieferfistel, Zahn-Sinusitis", kategorie: "akut", dringlichkeit: "tierarzt",
      kurz: "Entzündung an der Wurzel eines Backenzahns. Kann in den Kieferknochen oder in die Nasennebenhöhle durchbrechen.",
      sichtbar: [
        "Harte oder weiche Schwellung am Unterkiefer oder im Gesicht, oft nur auf einer Seite",
        "Kleine Öffnung (Fistel) am Unterkiefer, aus der Eiter austritt",
        "Einseitiger, oft übelriechender, eitriger Nasenausfluss",
      ],
      weitere_zeichen: ["Starker Mundgeruch", "Frisst schlechter, kaut einseitig"],
      ursachen: "Zahnfrakturen, Diastemen mit Futterresten, Karies, Fehlstellungen.",
      was_tun: "Tierarzt zeitnah, oft Röntgen oder CT nötig. Nicht selbst behandeln.",
      beste_perspektive: "Kopf von vorn und beide Seiten",
    },
    {
      id: "fressstoerung", name: "Futterverweigerung oder Schluckstörung", auch: "Frisst nicht mehr", kategorie: "akut", dringlichkeit: "notfall",
      kurz: "Wenn ein Pferd gar nicht mehr frisst, Futter aus Nase oder Maul kommt oder es würgt, kann das neben Zahnschmerzen auch eine Schlundverstopfung oder Kolik sein.",
      sichtbar: ["Futterbrei aus den Nüstern", "Speichelfluss, Würgen, gestreckter Hals"],
      weitere_zeichen: ["Frisst gar nicht", "Unruhe, Schwitzen, Kolikzeichen"],
      ursachen: "Schlundverstopfung, starke Zahnschmerzen, Verletzung in der Maulhöhle, Kolik.",
      was_tun: "Sofort Tierarzt anrufen, Futter und Wasser bis dahin wegnehmen.",
      beste_perspektive: "Kopf von vorn",
    },
    {
      id: "haken_kanten", name: "Scharfe Kanten und Haken", auch: "Zahnspitzen, Zahnhaken", kategorie: "backen", dringlichkeit: "fachmann",
      kurz: "Die häufigste Zahnveränderung: Oberkieferzähne bilden außen, Unterkieferzähne innen scharfe Kanten. Haken am ersten oder letzten Backenzahn behindern das Kauen.",
      sichtbar: ["Auf Fotos von außen meist nicht sichtbar", "Evtl. Wunden an Backe oder Zunge, wenn die Lippe zurückgezogen wird"],
      weitere_zeichen: ["Futter fällt aus dem Maul, Wickelkauen (Heuwickel liegen herum)", "Kopfschlagen beim Fressen, Probleme mit dem Gebiss beim Reiten", "Gewichtsverlust, lange Fasern im Kot"],
      ursachen: "Natürliche Abnutzung, weil Ober- und Unterkiefer unterschiedlich breit sind; zu wenig Raufutter.",
      was_tun: "Zahnkontrolle und Raspeln durch Tierarzt oder Pferdezahnarzt.",
      beste_perspektive: "Heuwickel oder Kot fotografieren",
    },
    {
      id: "wellengebiss", name: "Wellen-, Treppen- oder Rampengebiss", auch: "Unebene Kaufläche", kategorie: "backen", dringlichkeit: "fachmann",
      kurz: "Die Kauflächen der Backenzähne sind ungleich hoch abgenutzt. Das Kauen wird mühsam, Futter wird schlechter zerkleinert.",
      sichtbar: ["Von außen nicht sichtbar", "Indirekt: lange Fasern, ganze Körner im Kot"],
      weitere_zeichen: ["Langsames Fressen, Gewichtsverlust trotz genug Futter"],
      ursachen: "Fehlende Gegenzähne, Zahnverlust, ungleiche Abnutzung, Fehlstellungen.",
      was_tun: "Zahnbehandlung über mehrere Termine durch Tierarzt oder Pferdezahnarzt.",
      beste_perspektive: "Kot und Heuwickel",
    },
    {
      id: "diastema", name: "Diastema", auch: "Zahnlücke mit Futterresten", kategorie: "backen", dringlichkeit: "tierarzt",
      kurz: "Lücke zwischen zwei Backenzähnen, in der sich Futter festsetzt und fault. Sehr schmerzhaft, führt zu Zahnfleischentzündung.",
      sichtbar: ["Von außen meist nicht sichtbar"],
      weitere_zeichen: ["Starker, fauliger Mundgeruch", "Wickelkauen, Kopfschiefhaltung beim Kauen, Futter bleibt in der Backe"],
      ursachen: "Zahnfehlstellungen, Alter, Platzmangel im Kiefer (häufiger bei Ponys und Kleinpferden).",
      was_tun: "Tierarzt oder Pferdezahnarzt: Lücke spülen, ggf. erweitern; regelmäßige Kontrollen.",
      beste_perspektive: "keine, Fragebogen entscheidet",
    },
    {
      id: "zahnfraktur", name: "Zahnbruch", auch: "Zahnfraktur", kategorie: "backen", dringlichkeit: "tierarzt",
      kurz: "Abgebrochener Schneide- oder Backenzahn, z. B. durch Tritt, Biss in Hartes oder Karies.",
      sichtbar: ["Abgebrochene Ecke oder Spalt an einem Schneidezahn", "Blutendes Zahnfleisch"],
      weitere_zeichen: ["Plötzlich schlechtes Fressen, Mundgeruch"],
      ursachen: "Unfälle, Karies, Infundibulumkaries im Oberkiefer.",
      was_tun: "Tierarzt: bei offener Pulpa droht eine Wurzelentzündung.",
      beste_perspektive: "Schneidezähne von vorn",
    },
    {
      id: "eotrh", name: "EOTRH", auch: "Schneidezahnerkrankung älterer Pferde", kategorie: "schneide", dringlichkeit: "tierarzt",
      kurz: "Schmerzhafte Auflösung und Wucherung an den Wurzeln der Schneide- und Hakenzähne, typisch ab etwa 15 Jahren.",
      sichtbar: [
        "Zahnfleisch über den Schneidezähnen gerötet, geschwollen oder zurückgezogen",
        "Knollige Verdickungen über den Zahnwurzeln, Fisteln mit Eiter",
        "Zähne wirken länger, gelockert oder schief, Zahnstein",
      ],
      weitere_zeichen: ["Beißt nicht mehr ab (Äpfel, Möhren), rupft Gras vorsichtig", "Lippe wird hochgezogen, Kopfschütteln"],
      ursachen: "Ursache noch unklar; tritt bei älteren Pferden auf.",
      was_tun: "Tierarzt mit Röntgen. Betroffene Zähne müssen oft gezogen werden; danach fressen die Pferde meist deutlich besser.",
      beste_perspektive: "Schneidezähne von vorn mit hochgezogener Lippe",
    },
    {
      id: "zahnstein", name: "Zahnstein und Zahnfleischentzündung", auch: "Gingivitis", kategorie: "schneide", dringlichkeit: "fachmann",
      kurz: "Belag vor allem an den Hakenzähnen (bei Wallachen und Hengsten) mit Entzündung des Zahnfleischs.",
      sichtbar: ["Gelblich-braune Beläge an Haken- oder Schneidezähnen", "Rotes, geschwollenes Zahnfleisch am Zahnrand"],
      weitere_zeichen: ["Mundgeruch"],
      ursachen: "Beläge, Futterreste, Zahnfehlstellungen.",
      was_tun: "Bei der nächsten Zahnkontrolle entfernen lassen; bei starker Entzündung früher.",
      beste_perspektive: "Schneidezähne seitlich",
    },
    {
      id: "milchzahnkappen", name: "Milchzahnkappen und Wolfszähne", auch: "Zahnwechsel", kategorie: "schneide", dringlichkeit: "fachmann",
      kurz: "Beim Zahnwechsel (etwa 2,5 bis 5 Jahre) bleiben Milchzahnreste als Kappen hängen. Wolfszähne sind kleine Zähne vor den Backenzähnen, die beim Reiten stören können.",
      sichtbar: ["Schief sitzende, lockere Milchzähne vor oder hinter den bleibenden Schneidezähnen", "Doppelte Zahnreihe"],
      weitere_zeichen: ["Junges Pferd frisst schlechter, Probleme mit dem Gebiss"],
      ursachen: "Normaler Zahnwechsel, der nicht ganz glatt verläuft.",
      was_tun: "Zahnkontrolle, Kappen oder störende Wolfszähne ziehen lassen.",
      beste_perspektive: "Schneidezähne von vorn",
    },
    {
      id: "fehlstellung_kiefer", name: "Über- oder Unterbiss", auch: "Karpfengebiss, Hechtgebiss, Brachygnathie", kategorie: "stellung", dringlichkeit: "fachmann",
      kurz: "Ober- und Unterkiefer sind unterschiedlich lang. Die Schneidezähne treffen nicht aufeinander und nutzen sich ungleich ab. Bei Shetlandponys und Minis häufiger.",
      sichtbar: [
        "Karpfengebiss (Überbiss): obere Schneidezähne stehen vor den unteren",
        "Hechtgebiss (Unterbiss): untere Schneidezähne stehen vor",
        "Schräge Schneidezahnreihe (Diagonalgebiss) oder Smile/Frown-Form",
      ],
      weitere_zeichen: ["Rupft Gras schlecht ab", "Haken an den Backenzähnen bilden sich schneller"],
      ursachen: "Veranlagung, Zuchtfehler, einseitiges Kauen.",
      was_tun: "Regelmäßige Korrektur durch Tierarzt oder Pferdezahnarzt, meist alle 6 Monate.",
      beste_perspektive: "Schneidezähne seitlich bei geschlossenem Maul",
    },
  ],
};

// ---------- Haltung und Figur ----------

export const HALTUNGSWISSEN: Wissensbereich = {
  kategorien: { normal: "Gute Kondition", akut: "Schonhaltung und Warnzeichen", figur: "Figur und Stoffwechsel", oberlinie: "Rücken und Bemuskelung", stellung: "Gliedmaßenstellung" },
  dringlichkeit: { notfall: "Notfall: sofort Tierarzt", tierarzt: "Tierarzt zeitnah", fachmann: "Trainer, Physio oder Sattler", beobachten: "Beobachten" },
  eintraege: [
    {
      id: "gesund", name: "Gute Kondition", auch: "Vergleichsmaßstab", kategorie: "normal", dringlichkeit: "beobachten",
      kurz: "Ein Pferd in guter Kondition steht entspannt auf allen vier Beinen, die Rippen sind fühlbar, aber nicht sichtbar, die Oberlinie ist gleichmäßig bemuskelt.",
      sichtbar: [
        "Body Condition Score (Henneke, 1–9) etwa 4–6: Rippen fühlbar, nicht sichtbar; kein Fettkamm, keine Rinne auf dem Rücken",
        "Cresty Neck Score 0–2: Mähnenkamm weich und flach",
        "Gleichmäßige Muskulatur an Hals, Rücken und Kruppe, keine Kuhle hinter dem Widerrist",
        "Steht gerade, Gewicht gleichmäßig verteilt; das Entlasten eines Hinterbeins im Wechsel ist normal",
        "Glattes, glänzendes Fell, Fellwechsel im Frühjahr und Herbst",
      ],
      weitere_zeichen: ["Aufmerksam, frisst normal, bewegt sich gern"],
      ursachen: "Passende Fütterung (vor allem Raufutter), tägliche Bewegung, Gesundheitsvorsorge.",
      was_tun: "Alle paar Wochen Fotos aus denselben Perspektiven machen und Gewicht oder Bauchumfang messen.",
      beste_perspektive: "ganzes Pferd seitlich",
    },
    {
      id: "rehe_haltung", name: "Sägebockstellung (Hufrehe-Verdacht)", auch: "Rehehaltung", kategorie: "akut", dringlichkeit: "notfall",
      kurz: "Das Pferd stellt die Vorderbeine nach vorn und schiebt die Hinterbeine unter den Bauch, um die Zehen vorne zu entlasten. Typisches Zeichen einer akuten Hufrehe.",
      sichtbar: ["Vorderbeine vor die Senkrechte gestellt, Gewicht nach hinten verlagert", "Hinterbeine weit untergeschoben", "Pferd liegt auffällig viel"],
      weitere_zeichen: ["Pochende Pulsation, warme Hufe, Trippeln, will nicht laufen"],
      ursachen: "Akute Hufrehe, oft bei Ponys mit EMS, nach Weidegang oder Kraftfutter.",
      was_tun: "Sofort Tierarzt rufen. Von der Weide holen, nur Heu, weicher Boden, nicht bewegen.",
      beste_perspektive: "ganzes Pferd seitlich",
    },
    {
      id: "kolik_haltung", name: "Kolikhaltung", auch: "Bauchschmerzen", kategorie: "akut", dringlichkeit: "notfall",
      kurz: "Bauchschmerzen zeigen sich oft zuerst an der Haltung: Schauen zum Bauch, Scharren, häufiges Hinlegen und Wälzen, Strecken wie zum Urinieren.",
      sichtbar: ["Pferd schaut zum Bauch, steht gestreckt (Sägebockähnlich, aber mit Unruhe)", "Liegt flach auf der Seite, wälzt sich", "Schwitzen, aufgezogener Bauch"],
      weitere_zeichen: ["Frisst nicht, kein Kot, Scharren, Flehmen"],
      ursachen: "Viele: Verstopfung, Gas, Futterumstellung, Darmverlagerung.",
      was_tun: "Sofort Tierarzt anrufen. Futter wegnehmen, ruhig führen, wenn das Pferd sich wälzen will.",
      beste_perspektive: "ganzes Pferd",
    },
    {
      id: "entlastung_bein", name: "Dauerhaftes Entlasten eines Beins", auch: "Schonhaltung", kategorie: "akut", dringlichkeit: "tierarzt",
      kurz: "Ein Vorderbein wird dauernd entlastet oder vorgestellt, oder immer dasselbe Hinterbein wird geschont. Hinweis auf Schmerzen in Huf, Gelenk oder Sehne.",
      sichtbar: ["Ein Vorderbein vorgestellt oder nur mit der Zehe aufgesetzt", "Immer dasselbe Hinterbein entlastet", "Schwellung an Gelenk oder Sehne"],
      weitere_zeichen: ["Lahmheit, Wärme oder Schwellung am Bein"],
      ursachen: "Hufabszess, Hufrollenschmerz, Sehnen- oder Gelenkverletzung.",
      was_tun: "Tierarzt zur Lahmheitsuntersuchung. Ein Huf-Check des betroffenen Beins kann helfen.",
      beste_perspektive: "ganzes Pferd seitlich und von vorn",
    },
    {
      id: "uebergewicht", name: "Übergewicht", auch: "Adipositas, BCS 7–9", kategorie: "figur", dringlichkeit: "fachmann",
      kurz: "Zu viele Fettreserven. Erhöht stark das Risiko für Hufrehe und EMS, gerade bei Ponys und Shetlandponys.",
      sichtbar: [
        "Rippen nicht mehr zu fühlen, Rücken mit Rinne entlang der Wirbelsäule",
        "Fettpolster an Schweifansatz, hinter der Schulter und über den Augen",
        "Runder, breiter Rumpf, Hals dick",
      ],
      weitere_zeichen: ["Schwitzt schnell, wenig Ausdauer"],
      ursachen: "Zu viel Energie (Weide, Kraftfutter, Leckerlis), zu wenig Bewegung.",
      was_tun: "Fütterung umstellen (Heu abwiegen, Weidezeit begrenzen, Fressbremse), mehr Bewegung. Bei BCS ab 7 Tierarzt auf EMS testen lassen.",
      beste_perspektive: "ganzes Pferd seitlich und von hinten",
    },
    {
      id: "ems", name: "Equines Metabolisches Syndrom (EMS)", auch: "Insulindysregulation", kategorie: "figur", dringlichkeit: "tierarzt",
      kurz: "Stoffwechselstörung mit gestörtem Insulinhaushalt. Häufigste Ursache für Hufrehe. Ponys sind besonders oft betroffen.",
      sichtbar: [
        "Harter, dicker Mähnenkamm (Fettkamm, Cresty Neck Score 3 und mehr)",
        "Regionale Fettpolster an Schweifansatz, über den Augen, an der Schulter, am Schlauch oder Euter",
        "Pferd kann insgesamt normal wirken und trotzdem einen Fettkamm haben",
      ],
      weitere_zeichen: ["Wiederkehrende Hufrehe-Schübe, Rehe-Ringe an den Hufen", "Nimmt schwer ab"],
      ursachen: "Veranlagung (Ponys, Robustrassen), Übergewicht, Bewegungsmangel, zucker- und stärkereiches Futter.",
      was_tun: "Tierarzt: Bluttest (Insulin). Konsequentes Futter- und Bewegungsmanagement.",
      beste_perspektive: "Hals seitlich, ganzes Pferd",
    },
    {
      id: "ppid", name: "Cushing (PPID)", auch: "Equines Cushing-Syndrom", kategorie: "figur", dringlichkeit: "tierarzt",
      kurz: "Erkrankung der Hirnanhangdrüse bei älteren Pferden, meist ab etwa 15 Jahren. Kann Hufrehe auslösen.",
      sichtbar: [
        "Langes, lockiges oder welliges Fell, das im Frühjahr nicht oder spät ausfällt",
        "Muskelabbau an Rücken und Kruppe bei gleichzeitigem Hängebauch",
        "Fettpolster über den Augen",
      ],
      weitere_zeichen: ["Viel Trinken und Urinieren, Schwitzen, Lethargie, häufige Infekte"],
      ursachen: "Altersbedingte Veränderung der Hirnanhangdrüse.",
      was_tun: "Tierarzt: Bluttest (ACTH). Gut behandelbar mit Medikamenten.",
      beste_perspektive: "ganzes Pferd seitlich, Fell nah",
    },
    {
      id: "untergewicht", name: "Untergewicht", auch: "Abmagerung, BCS 1–3", kategorie: "figur", dringlichkeit: "tierarzt",
      kurz: "Zu wenig Fettreserven. Rippen, Wirbelsäule, Hüfthöcker oder Schweifansatz zeichnen sich ab.",
      sichtbar: ["Rippen deutlich sichtbar", "Wirbelsäule und Hüfthöcker stehen vor", "Hals dünn, Kuhle vor dem Widerrist"],
      weitere_zeichen: ["Frisst schlecht oder langsam, lange Fasern im Kot"],
      ursachen: "Zahnprobleme, Wurmbefall, zu wenig oder schlechtes Futter, Rangordnung, Krankheit, Alter.",
      was_tun: "Tierarzt: Zähne, Würmer, Blutbild prüfen. Fütterung anpassen. Ein Zahn-Check kann helfen.",
      beste_perspektive: "ganzes Pferd seitlich",
    },
    {
      id: "oberlinie", name: "Schwache Oberlinie", auch: "Muskelabbau am Rücken, Senkrücken", kategorie: "oberlinie", dringlichkeit: "fachmann",
      kurz: "Wenig Muskulatur an Hals, Rücken und Kruppe. Der Rücken hängt durch, hinter dem Widerrist entstehen Kuhlen.",
      sichtbar: ["Kuhlen hinter dem Widerrist", "Rücken hängt durch, Wirbelsäule tritt hervor bei normalem Gewicht", "Unterhals stärker bemuskelt als der Oberhals"],
      weitere_zeichen: ["Rücken empfindlich beim Putzen oder Satteln", "Läuft mit hohem Kopf und weggedrücktem Rücken"],
      ursachen: "Fehlendes oder falsches Training, unpassender Sattel, Alter, Cushing, Schmerzen.",
      was_tun: "Trainer oder Pferdephysiotherapeut, Sattel prüfen lassen. Bei plötzlichem Muskelabbau Tierarzt (Cushing?).",
      beste_perspektive: "ganzes Pferd seitlich, Rücken von schräg oben",
    },
    {
      id: "ruecken_schmerz", name: "Rückenschmerzen", auch: "Kissing Spines, Satteldruck", kategorie: "oberlinie", dringlichkeit: "tierarzt",
      kurz: "Schmerzen im Rücken zeigen sich oft durch Abwehr beim Putzen, Satteln oder Aufsteigen und eine verspannte Haltung.",
      sichtbar: ["Weiße Haare oder kahle Stellen in der Sattellage (alte Druckstellen)", "Verspannter, weggedrückter Rücken, Schweif geklemmt"],
      weitere_zeichen: ["Zuckt oder legt die Ohren an beim Putzen, Satteln, Gurten", "Buckeln, Steigen, Taktfehler"],
      ursachen: "Unpassender Sattel, Fehlbelastung, Erkrankungen der Wirbelsäule, Lahmheiten.",
      was_tun: "Tierarzt, ggf. Röntgen; Sattel prüfen lassen.",
      beste_perspektive: "Rücken von schräg oben",
    },
    {
      id: "gliedmassen", name: "Gliedmaßenfehlstellungen", auch: "zehenweit, zeheneng, kuhhessig, säbelbeinig", kategorie: "stellung", dringlichkeit: "fachmann",
      kurz: "Abweichungen der Beinstellung von der geraden Linie. Meist angeboren; sie beeinflussen Abnutzung der Hufe und Belastung der Gelenke.",
      sichtbar: [
        "Von vorn: Hufe zeigen nach außen (zehenweit) oder innen (zeheneng)",
        "Von hinten: Sprunggelenke zueinander gedreht (kuhhessig)",
        "Von der Seite: Hinterbein stark gewinkelt (säbelbeinig) oder sehr gerade; Vorderbein vor- oder rückbiegig",
      ],
      weitere_zeichen: ["Ungleich abgenutzte Hufe, Streichen (Beine berühren sich)"],
      ursachen: "Veranlagung, Wachstum, Hufbearbeitung.",
      was_tun: "Mit dem Hufschmied besprechen, bei jungen Pferden mit dem Tierarzt. Training anpassen.",
      beste_perspektive: "von vorn und von hinten",
    },
  ],
};

export function wissenAlsText(b: Wissensbereich): string {
  return b.eintraege.map((e) =>
    [
      `### ${e.name} (id: ${e.id}${e.auch ? `; auch: ${e.auch}` : ""})`,
      `Kategorie: ${b.kategorien[e.kategorie] ?? e.kategorie}. Dringlichkeit: ${b.dringlichkeit[e.dringlichkeit]}.`,
      e.kurz,
      `Sichtbar: ${e.sichtbar.join("; ")}.`,
      e.weitere_zeichen.length ? `Weitere Zeichen: ${e.weitere_zeichen.join("; ")}.` : "",
      `Ursachen: ${e.ursachen}`,
      `Was tun: ${e.was_tun}`,
      `Beste Perspektive: ${e.beste_perspektive}.`,
    ].filter(Boolean).join("\n")
  ).join("\n\n");
}
