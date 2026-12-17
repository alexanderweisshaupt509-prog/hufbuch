# Hufbuch

Training, Tagebuch und Gesundheit für Pferd und Pony – als Web-App (PWA) fürs iPhone.

- **Heute:** Wochenziel, fällige Termine, Ziele, letzte Einträge, „Training beginnen“
- **Training:** Ziele mit Vorlagen (4/8/12 Wochen, Abzeichen), Übungsbibliothek mit 24 Übungen,
  Timer, Treffer x/10, Stimmung, Fotos. Übung wird automatisch „sicher“ bei 8 von 10 an 3 Tagen.
- **Tagebuch:** Feed aus Trainings, Notizen, Gesundheit und Fotos; ältere Fotos aus der Mediathek
  werden nach Aufnahmedatum einsortiert
- **Gesundheit:** Tierarzt, Hufpflege (Schmied/selbst, Befund je Huf), Rechnungsscan mit Claude,
  Gewicht/Bauchumfang, Chat zur Historie, Musteranalyse (kein Ersatz für den Tierarzt)
- **Ausgaben:** Käufe von Heu, Stroh, Pellets & Co. mit Menge, Einzel- und Gesamtpreis, Händler und
  optionalem Beleg, auch per Spracheingabe („Ansagen“, Claude füllt die Felder); Monatsbalken, Summen je Art mit Durchschnittspreis, Jahresgesamt inkl. Tierarzt
  und Hufpflege

## Technik

- Vite + React + TypeScript, `vite-plugin-pwa` (installierbar, App-Shell offline)
- Supabase (Projekt `hufbuch`, eu-central-1): Auth, Postgres mit Row Level Security, privater Storage-Bucket `media`
- Edge Function `ai`: Rechnungsscan (Structured Output), Chat, Musteranalyse mit `claude-opus-5-5`
- Edge Function `kauf`: liest einen diktierten Futter-/Einstreukauf in Formularfelder aus
- Edge Function `immich` (vorbereitet, nicht deployt): Proxy zu Immich
- Hosting: GitHub Pages über `.github/workflows/pages.yml`

## Einrichtung

1. Supabase → Edge Functions → Secrets: `ANTHROPIC_API_KEY` setzen.
2. Supabase → Authentication → URL Configuration: Site URL auf die GitHub-Pages-Adresse setzen.
3. GitHub → Settings → Pages → Source: „GitHub Actions“.

## Lokal

```bash
npm install
npm run dev
```
