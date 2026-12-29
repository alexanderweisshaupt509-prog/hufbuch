# Hufbuch

Training, Tagebuch und Gesundheit für Pferd und Pony – als Web-App (PWA) fürs iPhone.

- **Heute:** Wochenziel, fällige Termine, Ziele, letzte Einträge, „Training beginnen“
- **Training:** Ziele mit Vorlagen (4/8/12 Wochen, Abzeichen), Übungsbibliothek mit 24 Übungen,
  Timer, Treffer x/10, Stimmung, Fotos. Übung wird automatisch „sicher“ bei 8 von 10 an 3 Tagen.
- **Tagebuch:** Feed aus Trainings, Notizen, Gesundheit und Fotos; ältere Fotos aus der Mediathek
  werden nach Aufnahmedatum einsortiert
- **Gesundheit:** Tierarzt, Hufpflege (Schmied/selbst, Befund je Huf), Rechnungen aus Paperless mit Claude auslesen,
  Gewicht/Bauchumfang, Chat zur Historie, Musteranalyse (kein Ersatz für den Tierarzt)
- **Wurmkur:** Einträge und nächster Termin für alle Pferde, Richtwert nach ESCCAP (ab 5 Jahren alle 6, jünger alle
  3 Monate), Termin überschreibbar; gespeichert als `health_records` mit `type = wurmkur`
- **Teilen:** Huf-Checks, Haltungs-/Zahn-Checks, Hufpflege, Tierarzt-Einträge, Tagebuch und Huf-Vergleich
  direkt übers iPhone-Teilen-Menü (Fotos + Text, z. B. WhatsApp) oder als Freigabelink (1/7/30 Tage,
  256-Bit-Token nur hinter `#`, in der DB nur als SHA-256-Hash, jederzeit beendbar unter Einstellungen)
- **Offline:** Einträge (Training, Notiz, Hufpflege, Tierarzt, Gewicht, Käufe) samt Fotos landen ohne Netz
  in einer Warteschlange (IndexedDB) und werden automatisch übertragen; zuletzt gesehene Daten und Fotos
  bleiben über den Service Worker lesbar. KI-Funktionen brauchen Netz.
- **Kamera-Schablone:** Der Huf-Check blendet beim Fotografieren das letzte Foto desselben Hufs und derselben
  Perspektive halbtransparent ein, damit Abstand und Winkel zusammenpassen
- **Hufbalance:** fünf Punkte auf dem Seiten- bzw. Frontfoto markieren (mit Lupe), die App berechnet Hufwinkel, Zehenachse,
  Trachten, Kronrand und Seitenhöhen, vergleicht das Hufpaar und zeigt den Verlauf. Ohne KI, auch für ältere Fotos.
  Die Punkte liegen in `hoof_checks.answers.balance`, die Rechnung in `src/lib/balance.ts`
- **Huf-Vergleich:** zwei Huf-Fotos gleicher Perspektive nebeneinander oder per Schieberegler
- **Ausgaben:** Käufe von Heu, Stroh, Pellets & Co. mit Menge, Einzel- und Gesamtpreis, Händler,
  auch per Spracheingabe („Ansagen“, Claude füllt die Felder); Monatsbalken, Summen je Art mit Durchschnittspreis, Jahresgesamt inkl. Tierarzt
  und Hufpflege

## Technik

- Vite + React + TypeScript, `vite-plugin-pwa` (installierbar, App-Shell offline)
- Supabase (Projekt `hufbuch`, eu-central-1): Auth, Postgres mit Row Level Security, privater Storage-Bucket `media`
- Edge Function `ai`: Rechnungsscan (Structured Output), Chat, Musteranalyse mit `claude-opus-5-5`
- Edge Function `kauf`: liest einen diktierten Futter-/Einstreukauf in Formularfelder aus
- Edge Function `freigabe` (verify_jwt = false): liefert eine Freigabe nur bei gültigem, nicht abgelaufenem Link,
  Bild-Links 15 Minuten gültig. Migration `20261217130000_shares.sql`
- Edge Function `paperless` (verify_jwt = false): nimmt Dokumente aus einem
  Paperless-ngx-Workflow an und legt sie unter „Dokumente“ zum Prüfen ab
- Edge Function `immich` (verify_jwt = false, prüft die Anmeldung selbst): zieht App-Fotos aus dem Bucket nach Immich um,
  liefert sie über signierte Links (6 Stunden, in Freigaben 15 Minuten) und löscht sie. Secrets `IMMICH_URL`,
  `IMMICH_API_KEY`, `IMMICH_GATE_TOKEN`; ohne sie bleiben die Fotos im Bucket. Zuordnung in der Tabelle `immich_photos`
- Hosting: GitHub Pages über `.github/workflows/pages.yml`

## Einrichtung

1. Supabase → Edge Functions → Secrets: `ANTHROPIC_API_KEY` setzen.
2. Supabase → Authentication → URL Configuration: Site URL auf die GitHub-Pages-Adresse setzen.
3. GitHub → Settings → Pages → Source: „GitHub Actions“.

### Paperless-ngx anbinden (optional)

1. Supabase → Edge Functions → Secrets: `PAPERLESS_TOKEN` (Zufallswert, mind. 32 Zeichen) und `PAPERLESS_HORSE_ID`.
2. Function `paperless` mit `verify_jwt = false` ausrollen.
3. Paperless → Workflows: Auslöser „Dokument aktualisiert“ und „Dokument hinzugefügt“, Filter auf ein Schlagwort
   (z. B. `Hufbuch`). Aktion „Webhook“: URL `https://<projekt>.supabase.co/functions/v1/paperless`,
   Parameter `id` = `{{ doc_id }}` (als Formulardaten, nicht JSON), Header `X-Hufbuch-Token` = Token, „Dokument einbeziehen“ an.
4. Weiteres Tier: eigenes Schlagwort und zweiter Workflow mit demselben Token und dem zusätzlichen Parameter
   `tier` = Name des Tiers im Hufbuch. Ohne `tier` geht das Dokument an das Tier aus `PAPERLESS_HORSE_ID`.

### Immich anbinden (optional)

Siehe [heimserver/immich-zugang/README.md](heimserver/immich-zugang/README.md). Ausrollen: Migration
`20261224190000_immich_photos.sql`, dann die Functions `immich`, `freigabe` (beide verify_jwt = false) und `ai`.

## Lokal

```bash
npm install
npm run dev
```
