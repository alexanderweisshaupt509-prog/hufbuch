#!/bin/bash
# Hufbuch → Paperless: holt in der App hochgeladene Rechnungen und Kaufbelege ab und legt sie in den
# Consume-Ordner von Paperless. Unraid: Plugin „User Scripts“, Zeitplan „*/10 * * * *“.
# Der Server baut die Verbindung nach außen auf, es muss kein Port geöffnet werden.

# Dasselbe Token wie im Paperless-Workflow (Header X-Hufbuch-Token). Diese Datei nicht weitergeben.
TOKEN="${HUFBUCH_TOKEN:-HIER_TOKEN_EINTRAGEN}"
# Ordner auf dem Server, der im Paperless-Container unter /usr/src/paperless/consume eingebunden ist.
CONSUME="${HUFBUCH_CONSUME:-/mnt/user/appdata/paperless-ngx/consume}"
URL="${HUFBUCH_URL:-https://zsmtkjwtimhcalngtycx.supabase.co/functions/v1/paperless}"

set -uo pipefail

if [[ "$TOKEN" == HIER_* ]]; then echo "Bitte oben im Skript das Token eintragen."; exit 1; fi
if [[ ! -d "$CONSUME" ]]; then echo "Consume-Ordner nicht gefunden: $CONSUME"; exit 1; fi

# Nie zwei Läufe gleichzeitig, sonst landet ein Dokument doppelt in Paperless.
exec 9>/tmp/hufbuch-paperless.lock
flock -n 9 || exit 0

# Das Token geht über eine Konfiguration an curl, damit es nicht in der Prozessliste steht.
api() { curl -fsS --retry 3 --max-time 120 --config <(printf 'header = "X-Hufbuch-Token: %s"\n' "$TOKEN") "$@"; }

liste=$(api "$URL") || { echo "Hufbuch nicht erreichbar oder Token falsch."; exit 1; }
fehler=0
while IFS=$'\t' read -r id name; do
  [[ -n "$id" ]] || continue
  if [[ ! "$id" =~ ^[0-9a-f-]{36}$ || "$name" == */* || "$name" == .* ]]; then echo "Übersprungen: unerwarteter Eintrag"; fehler=1; continue; fi
  # Erst unter „.part“ laden (kennt Paperless nicht), dann umbenennen: So liest Paperless nie eine halbe Datei.
  teil="$CONSUME/.$name.part"
  if api -o "$teil" "$URL?datei=$id" && chown --reference="$CONSUME" "$teil" && chmod 664 "$teil" && mv "$teil" "$CONSUME/$name"; then
    echo "Übertragen: $name"
    api -o /dev/null -X POST "$URL?fertig=$id" || { echo "Konnte $name nicht als abgeholt vermerken."; fehler=1; }
  else
    rm -f "$teil"
    echo "Fehlgeschlagen: $name (nächster Versuch beim nächsten Lauf)"; fehler=1
  fi
done <<< "$liste"
exit $fehler
