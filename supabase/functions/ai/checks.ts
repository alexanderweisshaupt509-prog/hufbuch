// Gemeinsame Definition der KI-Checks "Haltung" (Körperhaltung und Figur) und "Zähne".
// Wird von der App (Fotoanleitung, Fragebogen) und der Edge Function (Prompt, Mindest-Ampel) genutzt.
import { HALTUNGSWISSEN, Wissensbereich, ZAHNWISSEN } from "./wissen.ts";

export type CheckKind = "haltung" | "zaehne";
export type Ampel = "gruen" | "gelb" | "rot";

export type CheckView = { id: string; title: string; how: string; optional?: boolean; icon: string };
export type CheckQuestion = {
  id: string;
  label: string;
  options: [string, string][];
  /** Antwortwerte, die die Ampel mindestens auf Rot bzw. Gelb setzen, mit Begründung */
  rot?: Record<string, string>;
  gelb?: Record<string, string>;
};

export type CheckDef = {
  kind: CheckKind;
  title: string;
  short: string;
  intro: string;
  alarm: string;
  tips: [string, string][];
  views: CheckView[];
  questions: CheckQuestion[];
  /** Datumsfrage: z. B. letzte Zahnkontrolle; überfällig nach so vielen Monaten -> Gelb */
  dateQuestion?: { id: string; label: string; overdueMonths?: number; overdueText?: string };
  wissen: Wissensbereich;
  focus: string;
  kennzahlen: string;
};

export const ANSPRECHPARTNER: Record<string, string> = {
  keiner: "Kein Handlungsbedarf, weiter beobachten",
  hufschmied: "Mit dem Hufschmied/Hufpfleger besprechen",
  pferdezahnarzt: "Zahnkontrolle beim Tierarzt oder Pferdezahnarzt",
  trainer_physio: "Mit Trainer oder Pferdephysiotherapeut besprechen",
  sattler: "Sattel prüfen lassen",
  tierarzt: "Tierarzt anrufen",
  tierarzt_sofort: "Sofort Tierarzt anrufen",
};

export const CHECKS: Record<CheckKind, CheckDef> = {
  haltung: {
    kind: "haltung",
    title: "Haltungs-Check",
    short: "Haltung",
    intro: "Fotografiere dein Pferd aus festen Perspektiven und beantworte ein paar Fragen. Claude schätzt Figur (Body Condition Score), Fettkamm, Bemuskelung und Stellung ein, erkennt Schonhaltungen und vergleicht mit früheren Fotos.",
    alarm: "Sofort Tierarzt bei Sägebockstellung, Kolikanzeichen (Scharren, Wälzen, Schauen zum Bauch), deutlicher Lahmheit oder wenn das Pferd nicht aufstehen will.",
    tips: [
      ["Ort", "Ebener, fester Boden, ruhiger Hintergrund (Wand, Zaun), kein hohes Gras."],
      ["Stellung", "Pferd steht möglichst gerade und geschlossen, alle vier Beine sichtbar, Kopf in normaler Höhe. Eine zweite Person hält das Pferd."],
      ["Abstand", "Ca. 4–5 Schritte weg, Handy auf Höhe der Bauchmitte, genau im rechten Winkel zum Pferd. Das ganze Pferd ist im Bild."],
      ["Licht", "Gleichmäßiges Tageslicht, keine harte Mittagssonne, kein Gegenlicht."],
      ["Fell", "Ohne Decke. Bei dickem Winterfell lieber zusätzlich Rippen und Mähnenkamm abtasten und im Fragebogen angeben."],
      ["Immer gleich", "Gleicher Ort, gleiche Perspektiven, möglichst gleiche Tageszeit. Dann sind Veränderungen gut zu sehen."],
    ],
    views: [
      { id: "seitlich", title: "Seitlich (links)", how: "Ganzes Pferd von der linken Seite, Handy auf Höhe der Bauchmitte, alle vier Beine sichtbar.", icon: "pferd" },
      { id: "hals", title: "Hals und Mähnenkamm", how: "Hals von der Seite, etwas näher, damit der Mähnenkamm gut zu sehen ist (Fettkamm).", icon: "hals" },
      { id: "hinten", title: "Von hinten", how: "Gerade von hinten mit etwas Abstand: Kruppe, Schweifansatz und Hinterbeine.", icon: "hinten" },
      { id: "vorne", title: "Von vorne", how: "Gerade von vorn: Brust und Stellung der Vorderbeine.", icon: "vorne" },
      { id: "ruecken", title: "Rücken", how: "Optional: Rücken schräg von oben (z. B. von einem Hocker), Widerrist bis Kruppe.", optional: true, icon: "ruecken" },
    ],
    questions: [
      { id: "stand", label: "Wie steht dein Pferd gerade?", options: [["normal", "Normal, entspannt"], ["entlastet", "Entlastet immer dasselbe Bein"], ["saegebock", "Vorderbeine nach vorn gestellt"], ["liegt_viel", "Liegt auffällig viel"]], rot: { saegebock: "Sägebockstellung (Hufrehe-Verdacht)" }, gelb: { entlastet: "entlastet dauerhaft ein Bein", liegt_viel: "liegt auffällig viel" } },
      { id: "kolik", label: "Kolikanzeichen (Scharren, Wälzen, Schauen zum Bauch, frisst nicht)?", options: [["nein", "Nein"], ["ja", "Ja"]], rot: { ja: "Kolikanzeichen" } },
      { id: "lahmheit", label: "Lahmt das Pferd?", options: [["nein", "Nein"], ["leicht", "Leicht"], ["deutlich", "Deutlich"]], rot: { deutlich: "deutliche Lahmheit" }, gelb: { leicht: "leichte Lahmheit" } },
      { id: "kamm", label: "Mähnenkamm beim Anfassen", options: [["weich", "Weich, flach"], ["fest", "Fest, etwas dick"], ["hart", "Hart, dick oder kippt zur Seite"], ["unbekannt", "Weiß nicht"]], gelb: { hart: "harter Fettkamm (EMS-Hinweis)" } },
      { id: "rippen", label: "Rippen beim Darüberstreichen", options: [["leicht", "Leicht zu fühlen"], ["schwer", "Kaum zu fühlen"], ["sichtbar", "Deutlich sichtbar"], ["unbekannt", "Weiß nicht"]], gelb: { sichtbar: "Rippen sichtbar (Untergewicht?)" } },
      { id: "gewicht", label: "Gewicht in den letzten Wochen", options: [["stabil", "Stabil"], ["zugenommen", "Zugenommen"], ["abgenommen", "Abgenommen"], ["unbekannt", "Weiß nicht"]], gelb: { abgenommen: "Gewichtsverlust" } },
      { id: "ruecken", label: "Rücken beim Putzen oder Satteln", options: [["normal", "Unauffällig"], ["empfindlich", "Empfindlich, weicht aus"], ["nicht_geritten", "Wird nicht geritten"]], gelb: { empfindlich: "Rücken empfindlich" } },
      { id: "fell", label: "Fell", options: [["normal", "Normal"], ["lang", "Auffällig lang, lockig oder Fellwechsel verzögert"]], gelb: { lang: "auffälliges Fell (Cushing-Hinweis)" } },
      { id: "trinken", label: "Trinkt oder uriniert auffällig viel?", options: [["nein", "Nein"], ["ja", "Ja"]], gelb: { ja: "trinkt/uriniert viel" } },
      { id: "futter", label: "Hauptfutter zurzeit", options: [["weide_ganztags", "Weide ganztags"], ["weide_stunden", "Weide stundenweise"], ["heu", "Nur Heu"], ["heu_kraft", "Heu und Kraftfutter"]] },
      { id: "bewegung", label: "Bewegung pro Tag", options: [["viel", "Viel (Offenstall/Training)"], ["mittel", "Etwas"], ["wenig", "Kaum"]] },
    ],
    wissen: HALTUNGSWISSEN,
    focus:
      "Beurteile Körperhaltung, Stellung, Figur und Bemuskelung. Schätze den Body Condition Score nach Henneke (1–9) und den Cresty Neck Score (0–5), " +
      "soweit die Fotos das zulassen; bei dickem Winterfell oder fehlender Perspektive sag, wie unsicher die Schätzung ist, und nutze die Tast-Angaben " +
      "aus dem Fragebogen. Achte auf Schonhaltungen (Sägebock, Entlasten eines Beins), Fettpolster (Mähnenkamm, Schweifansatz, über den Augen, Schulter), " +
      "Muskelabbau an Rücken und Kruppe, Hängebauch, Fell (Cushing), Gliedmaßenstellung von vorn und hinten. Bei Ponys und Shetlandponys besonders auf " +
      "EMS- und Hufrehe-Hinweise achten. Gewichtseinträge aus dem Hufbuch (Gewicht, Bauchumfang) einbeziehen.",
    kennzahlen: "Gib unter kennzahlen 'Body Condition Score' (z. B. '6 von 9') und 'Cresty Neck Score' (z. B. '2 von 5') an, sofern abschätzbar, mit kurzer Erklärung.",
  },
  zaehne: {
    kind: "zaehne",
    title: "Zahn-Check",
    short: "Zähne",
    intro: "Fotografiere Schneidezähne und Kopf und beantworte Fragen zum Fressverhalten. Die Backenzähne kann man auf Fotos nicht sehen, deshalb zählt hier das Verhalten besonders. Claude schätzt ein, ob eine Zahnkontrolle fällig ist.",
    alarm: "Sofort Tierarzt, wenn das Pferd gar nicht mehr frisst, Futter aus der Nase kommt, es würgt oder Kolikanzeichen zeigt.",
    tips: [
      ["Sicherheit", "Pferd gut halten lassen. Lippen nur kurz mit flacher Hand hochschieben, nie die Finger zwischen die Backenzähne stecken."],
      ["Schneidezähne", "Oberlippe hoch- und Unterlippe herunterschieben, Handy auf Höhe der Zähne, Zähne aufeinander."],
      ["Licht", "Helles Tageslicht von vorn. Notfalls Blitz verwenden."],
      ["Kopf", "Für Schwellungen den ganzen Kopf gerade von vorn fotografieren, beide Seiten gleich im Bild."],
      ["Hinweise", "Heuwickel (gekaute Heubällchen) oder Kot mit langen Fasern ruhig fotografieren, das hilft bei der Einschätzung."],
    ],
    views: [
      { id: "schneide_vorn", title: "Schneidezähne von vorn", how: "Lippen hochschieben, Zähne aufeinander, Handy gerade vor die Zähne.", icon: "zaehne_vorn" },
      { id: "schneide_seite", title: "Schneidezähne seitlich", how: "Von der Seite bei geschlossenem Maul und hochgeschobener Lippe: zeigt Über- oder Unterbiss und den Winkel.", icon: "zaehne_seite" },
      { id: "kopf_vorn", title: "Kopf von vorn", how: "Ganzer Kopf gerade von vorn, um Schwellungen oder Ungleichheiten zu sehen.", icon: "kopf" },
      { id: "kiefer", title: "Unterkiefer / Auffälligkeit", how: "Optional: Beule, Fistel, Nasenausfluss oder eine andere Stelle nah fotografieren.", optional: true, icon: "kiefer" },
      { id: "futterreste", title: "Heuwickel oder Kot", how: "Optional: fallen gelassene Heuwickel oder Kot mit langen Fasern.", optional: true, icon: "heu" },
    ],
    questions: [
      { id: "fressen", label: "Wie frisst dein Pferd?", options: [["normal", "Normal"], ["langsam", "Langsamer als sonst"], ["faellt", "Lässt Futter fallen / Heuwickel"], ["frisst_nicht", "Frisst gar nicht"]], rot: { frisst_nicht: "frisst gar nicht" }, gelb: { langsam: "frisst langsam", faellt: "lässt Futter fallen" } },
      { id: "kauen", label: "Auffälligkeiten beim Kauen", options: [["nein", "Keine"], ["schief", "Kaut schief/einseitig"], ["kopfschlagen", "Kopfschlagen, Kopfschütteln"], ["speichel", "Speichelt viel"]], gelb: { schief: "kaut einseitig", kopfschlagen: "Kopfschlagen beim Fressen", speichel: "starkes Speicheln" } },
      { id: "mundgeruch", label: "Mundgeruch", options: [["nein", "Nein"], ["leicht", "Leicht"], ["faulig", "Stark, faulig"]], gelb: { faulig: "fauliger Mundgeruch" } },
      { id: "nase", label: "Nasenausfluss", options: [["nein", "Nein"], ["klar", "Klar, beidseitig"], ["einseitig", "Einseitig, gelblich oder stinkend"], ["futter", "Futterbrei aus der Nase"]], rot: { futter: "Futterbrei aus der Nase (Schlundverstopfung?)" }, gelb: { einseitig: "einseitiger, eitriger Nasenausfluss" } },
      { id: "schwellung", label: "Schwellung an Kopf oder Unterkiefer", options: [["nein", "Nein"], ["beule", "Beule/Schwellung"], ["fistel", "Offene Stelle mit Eiter"]], gelb: { beule: "Schwellung am Kiefer", fistel: "Fistel mit Eiter" } },
      { id: "gewicht", label: "Gewicht", options: [["stabil", "Stabil"], ["abgenommen", "Abgenommen"], ["unbekannt", "Weiß nicht"]], gelb: { abgenommen: "Gewichtsverlust" } },
      { id: "kot", label: "Kot", options: [["normal", "Normal"], ["fasern", "Lange Fasern oder ganze Körner"]], gelb: { fasern: "unverdaute Fasern im Kot" } },
      { id: "reiten", label: "Beim Reiten oder Fahren", options: [["normal", "Unauffällig"], ["gebiss", "Wehrt sich gegen das Gebiss, Kopfschlagen"], ["nicht", "Wird nicht geritten/gefahren"]], gelb: { gebiss: "Probleme mit dem Gebiss" } },
    ],
    dateQuestion: { id: "letzte_kontrolle", label: "Letzte Zahnkontrolle", overdueMonths: 12, overdueText: "Zahnkontrolle länger als 12 Monate her" },
    wissen: ZAHNWISSEN,
    focus:
      "Beurteile Schneidezähne, Zahnfleisch, Gebissstellung und Kopfsymmetrie auf den Fotos. Backenzähne sind auf Fotos nicht zu sehen; " +
      "schließe auf sie nur indirekt über Fressverhalten, Kot, Heuwickel, Gewicht und Mundgeruch, und sag das ausdrücklich. Schätze das Alter " +
      "anhand der Schneidezähne nur, wenn die Fotos es zulassen, und vergleiche mit dem angegebenen Alter. Bei Ponys und Shetlandponys auf Über-/" +
      "Unterbiss und Platzmangel achten, bei Pferden ab etwa 15 Jahren auf EOTRH. Empfiehl bei längerer Zeit seit der letzten Kontrolle eine Zahnkontrolle.",
    kennzahlen: "Gib unter kennzahlen 'Gebissform' (z. B. 'gerade', 'leichter Überbiss') und, falls abschätzbar, 'Alter laut Schneidezähnen' an, jeweils mit kurzer Erklärung.",
  },
};

/** Mindest-Ampel aus dem Fragebogen. Warnzeichen zählen immer, egal was auf den Fotos zu sehen ist. */
export function ruleAmpel(def: CheckDef, a: Record<string, unknown>, today = new Date()): { ampel: Ampel; gruende: string[] } {
  const rot: string[] = [], gelb: string[] = [];
  for (const q of def.questions) {
    const v = a[q.id];
    if (typeof v !== "string") continue;
    if (q.rot?.[v]) rot.push(q.rot[v]);
    else if (q.gelb?.[v]) gelb.push(q.gelb[v]);
  }
  const dq = def.dateQuestion;
  if (dq?.overdueMonths) {
    const d = a[dq.id];
    if (typeof d === "string" && d) {
      const months = (today.getTime() - new Date(d + "T12:00:00").getTime()) / (1000 * 60 * 60 * 24 * 30.4);
      if (months > dq.overdueMonths) gelb.push(dq.overdueText ?? `${dq.label} überfällig`);
    }
  }
  if (rot.length) return { ampel: "rot", gruende: rot };
  if (gelb.length) return { ampel: "gelb", gruende: gelb };
  return { ampel: "gruen", gruende: [] };
}

export function answersAlsText(def: CheckDef, a: Record<string, unknown>): string {
  const lines = def.questions.map((q) => {
    const v = a[q.id];
    const label = q.options.find(([k]) => k === v)?.[1];
    return `${q.label} ${label ?? "keine Angabe"}`;
  });
  if (def.dateQuestion) lines.push(`${def.dateQuestion.label}: ${a[def.dateQuestion.id] || "keine Angabe"}`);
  lines.push(`Notiz der Besitzerin: ${a.notiz || "keine"}`);
  return lines.join("\n");
}
