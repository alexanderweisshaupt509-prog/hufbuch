// Hufbalance: Winkel und Höhen aus Messpunkten auf dem Seiten- und dem Frontfoto. Reine Geometrie ohne KI.
//
// Messgrößen und Zielgenauigkeit (5° bei Winkeln, 10 % bei Verhältnissen) nach White et al. 2008 und der
// zugehörigen Dissertation (Univ. Glasgow, theses.gla.ac.uk/1559); untergeschobene Trachten ab 5° Unterschied
// zur Zehe nach T. Turner (American Farriers Journal). Alle Winkel beziehen sich auf die markierte Bodenlinie,
// ein leicht schief gehaltenes Handy verfälscht sie deshalb nicht. Schräges Fotografieren dagegen schon.

export type BalanceView = "seitlich" | "vorne";
/** Bildkoordinaten, jeweils 0 bis 1 */
export type Pt = [number, number];
export type Marks = { ratio: number; points: Record<string, Pt> };
export type Balance = Partial<Record<BalanceView, Marks>>;
type Hoof = "vl" | "vr" | "hl" | "hr";

export const POINTS: Record<BalanceView, { id: string; name: string; how: string }[]> = {
  seitlich: [
    { id: "zehe", name: "Zehe am Boden", how: "Vorderster Punkt, an dem der Huf den Boden berührt" },
    { id: "trachte", name: "Trachte am Boden", how: "Hinterster Punkt, an dem der Huf den Boden berührt" },
    { id: "krone_vorn", name: "Kronrand vorne", how: "Wo vorne das Fell in das Horn übergeht" },
    { id: "krone_hinten", name: "Kronrand hinten", how: "Wo hinten am Ballen das Horn beginnt" },
    { id: "fessel", name: "Fessel vorne", how: "Vorderkante der Fessel, knapp unter dem Fesselkopf" },
  ],
  vorne: [
    { id: "boden_l", name: "Boden links", how: "Linke Hufwand am Boden (links im Bild)" },
    { id: "boden_r", name: "Boden rechts", how: "Rechte Hufwand am Boden (rechts im Bild)" },
    { id: "krone_l", name: "Kronrand links", how: "Linkes Ende des Kronrands (links im Bild)" },
    { id: "krone_r", name: "Kronrand rechts", how: "Rechtes Ende des Kronrands (rechts im Bild)" },
    { id: "fessel", name: "Mitte der Fessel", how: "Mitte des Beins, knapp unter dem Fesselkopf" },
  ],
};
/** Verbindungslinien der Punkte in der Anzeige */
export const LINES: Record<BalanceView, [string, string][]> = {
  seitlich: [["zehe", "trachte"], ["zehe", "krone_vorn"], ["krone_vorn", "fessel"], ["trachte", "krone_hinten"], ["krone_vorn", "krone_hinten"]],
  vorne: [["boden_l", "boden_r"], ["boden_l", "krone_l"], ["boden_r", "krone_r"], ["krone_l", "krone_r"]],
};

export type Value = {
  id: string; view: BalanceView; name: string; value: number; unit: "°" | "%";
  /** Vorzeichen anzeigen (Abweichung statt Absolutwert) */
  signed?: boolean;
  /** Ab dieser Änderung liegt der Unterschied über der Messgenauigkeit */
  tolerance: number;
  /** true/false: auffällig oder nicht; fehlt bei reinen Verlaufswerten */
  hint?: boolean; text: string;
};

const deg = (r: number) => (r * 180) / Math.PI;
const complete = (view: BalanceView, m: Marks | undefined): m is Marks => !!m && POINTS[view].every((p) => m.points[p.id]);

/** Koordinaten relativ zur Bodenlinie: x entlang des Bodens von a nach b, y senkrecht nach oben. */
function frame(m: Marks, a: string, b: string) {
  const px = (id: string) => [m.points[id][0] * m.ratio, m.points[id][1]] as const;
  const [ax, ay] = px(a), [bx, by] = px(b);
  const len = Math.hypot(bx - ax, by - ay) || 1e-9;
  const gx = (bx - ax) / len, gy = (by - ay) / len;
  // Von den beiden Senkrechten die nach oben zeigende (im Bild wächst y nach unten)
  const s = gx >= 0 ? 1 : -1;
  const ux = gy * s, uy = -gx * s;
  return (id: string) => {
    const [x, y] = px(id);
    return { x: (x - ax) * gx + (y - ay) * gy, y: (x - ax) * ux + (y - ay) * uy };
  };
}

export function measure(b: Balance | undefined, hoof: Hoof): Value[] {
  const out: Value[] = [];
  if (complete("seitlich", b?.seitlich)) {
    const at = frame(b!.seitlich!, "zehe", "trachte");
    const angle = (from: string, to: string) => { const p = at(from), q = at(to); return deg(Math.atan2(q.y - p.y, q.x - p.x)); };
    const huf = angle("zehe", "krone_vorn"), fessel = angle("krone_vorn", "fessel"), trachte = angle("trachte", "krone_hinten");
    const axis = huf - fessel, heel = trachte - huf;
    const v = (x: Omit<Value, "view">) => out.push({ view: "seitlich", ...x });
    v({ id: "hufwinkel", name: "Hufwinkel", value: huf, unit: "°", tolerance: 5,
      text: `Vorderwand zum Boden. Üblich sind ${hoof[0] === "v" ? "vorne etwa 45–55°" : "hinten etwa 50–60°"}, wichtiger ist, dass er zur Fessel passt.` });
    v({ id: "zehenachse", name: "Zehenachse", value: axis, unit: "°", signed: true, tolerance: 5, hint: Math.abs(axis) > 5,
      text: Math.abs(axis) <= 5 ? "Huf und Fessel verlaufen in einer Linie."
        : axis < 0 ? "Der Huf ist flacher als die Fessel (nach hinten gebrochen)." : "Der Huf ist steiler als die Fessel (nach vorn gebrochen)." });
    v({ id: "trachten", name: "Trachten zur Zehe", value: heel, unit: "°", signed: true, tolerance: 5, hint: heel <= -5,
      text: heel <= -5 ? "Die Trachten sind deutlich flacher als die Vorderwand. Das kann auf untergeschobene Trachten hinweisen." : "Die Trachten sind nicht deutlich flacher als die Vorderwand." });
    v({ id: "hoehe", name: "Trachtenhöhe", value: (at("krone_hinten").y / at("krone_vorn").y) * 100, unit: "%", tolerance: 10,
      text: "Höhe hinten im Verhältnis zur Höhe vorne. Für den Verlauf." });
    const k = at("krone_vorn"), h = at("krone_hinten");
    v({ id: "kronrand", name: "Kronrandwinkel", value: deg(Math.atan2(k.y - h.y, h.x - k.x)), unit: "°", tolerance: 5,
      text: "Gefälle des Kronrands von vorne nach hinten. Für den Verlauf." });
  }
  if (complete("vorne", b?.vorne)) {
    const at = frame(b!.vorne!, "boden_l", "boden_r");
    // Von vorne gesehen liegt bei linken Hufen die Außenseite rechts im Bild.
    const outer = hoof[1] === "l" ? "r" : "l", inner = outer === "r" ? "l" : "r";
    const ho = at(`krone_${outer}`).y, hi = at(`krone_${inner}`).y;
    const heights = ((ho - hi) / ((ho + hi) / 2)) * 100;
    const mid = (p: string) => { const l = at(`${p}_l`), r = at(`${p}_r`); return { x: (l.x + r.x) / 2, y: (l.y + r.y) / 2 }; };
    const g = mid("boden"), c = mid("krone"), f = at("fessel");
    // Neigung gegen die Senkrechte, positiv = nach rechts im Bild
    const lean = (p: { x: number; y: number }, q: { x: number; y: number }) => deg(Math.atan2(q.x - p.x, q.y - p.y));
    const axis = (lean(c, f) - lean(g, c)) * (outer === "r" ? 1 : -1);
    const v = (x: Omit<Value, "view">) => out.push({ view: "vorne", ...x });
    v({ id: "seiten", name: "Außen zu innen", value: heights, unit: "%", signed: true, tolerance: 10, hint: Math.abs(heights) > 10,
      text: Math.abs(heights) <= 10 ? "Beide Seitenwände sind etwa gleich hoch." : `Die ${heights > 0 ? "äußere" : "innere"} Seitenwand ist höher, der Kronrand steht schief.` });
    v({ id: "mittelachse", name: "Huf zum Bein", value: axis, unit: "°", signed: true, tolerance: 5, hint: Math.abs(axis) > 5,
      text: Math.abs(axis) <= 5 ? "Der Huf steht von vorne gerade unter der Fessel." : `Von vorne knickt die Fessel gegenüber dem Huf nach ${axis > 0 ? "außen" : "innen"} ab.` });
  }
  return out;
}

/** Offensichtlich vertauschte oder verrutschte Punkte erkennen. */
export function implausible(view: BalanceView, m: Marks): boolean {
  if (!complete(view, m)) return false;
  const [a, b] = view === "seitlich" ? ["zehe", "trachte"] : ["boden_l", "boden_r"];
  const at = frame(m, a, b);
  const width = at(b).x;
  if (width < 0.05) return true;
  if (view === "vorne") {
    return m.points.boden_l[0] >= m.points.boden_r[0] || at("krone_l").x >= at("krone_r").x
      || Math.min(at("krone_l").y, at("krone_r").y) < width * 0.15 || at("fessel").y <= Math.max(at("krone_l").y, at("krone_r").y);
  }
  const v = Object.fromEntries(measure({ seitlich: m }, "vl").map((x) => [x.id, x.value]));
  return v.hufwinkel < 25 || v.hufwinkel > 85 || Math.abs(v.zehenachse) > 40 || at("krone_hinten").y <= 0
    || at("krone_hinten").x <= at("krone_vorn").x || at("fessel").y <= at("krone_vorn").y;
}

export const fmtValue = (v: Pick<Value, "value" | "unit" | "signed">) => {
  const n = Math.round(v.value);
  return `${v.signed && n > 0 ? "+" : ""}${n === 0 ? 0 : n}`.replace("-", "−") + (v.unit === "%" ? " %" : "°");
};

export const balanceText = (b: Balance | undefined, hoof: Hoof) =>
  measure(b, hoof).map((v) => `${v.name} ${fmtValue(v)}`).join(", ");
