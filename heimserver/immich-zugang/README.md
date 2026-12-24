# Foto-Zugang: Immich mit dem Hufbuch verbinden

Weg eines Fotos: iPhone → Hufbuch-Cloud (Supabase) → **Foto-Zugang** → Immich. Der Foto-Zugang ist ein kleiner
Caddy-Container vor Immich. Über Tailscale Funnel ist nur er aus dem Internet erreichbar. Er lässt ausschließlich die
Foto-Aufrufe der App durch, und nur mit geheimem Schlüssel. Die Anmeldeseite von Immich bleibt verborgen (404).

Auf dem iPhone ist nichts einzurichten, auch kein Tailscale.

## 1. Zwei Schlüssel anlegen

- **Zugangs-Schlüssel:** im Unraid-Terminal `openssl rand -hex 32`
- **Immich-API-Schlüssel:** Immich → Kontoeinstellungen → API-Schlüssel → neuer Schlüssel „Hufbuch“ mit genau diesen Rechten:
  `asset.upload`, `asset.read`, `asset.download`, `asset.delete`, `album.read`, `album.create`, `albumAsset.create`

Die Fotos gehören dem Immich-Konto, unter dem der API-Schlüssel angelegt wird. Beide Schlüssel nicht in Chats oder
ins Repo kopieren.

## 2. Container auf Unraid

`Caddyfile` aus diesem Ordner nach `/mnt/user/appdata/hufbuch-zugang/Caddyfile` legen. Dann Docker → Add Container:

| Feld | Wert |
| --- | --- |
| Name | `hufbuch-zugang` |
| Repository | `caddy:2-alpine` |
| WebUI (erweiterte Ansicht) | `http://[IP]:[PORT:8080]` |
| Port | Container `8080`, Host z. B. `8088` |
| Pfad (nur lesen) | Container `/etc/caddy/Caddyfile`, Host `/mnt/user/appdata/hufbuch-zugang/Caddyfile` |
| Variable `HUFBUCH_TOKEN` | Zugangs-Schlüssel (mindestens 32 Zeichen, sonst bleibt der Zugang zu) |
| Variable `IMMICH_ADRESSE` | Adresse von Immich im Heimnetz, z. B. `http://<IP des Servers>:2283` |
| Use Tailscale | an, Hostname `hufbuch-zugang`, Serve: **Funnel** |

Nach „Apply“ im Protokoll des Containers den Tailscale-Link öffnen und den Container bestätigen. In der
Tailscale-Verwaltung müssen MagicDNS, HTTPS-Zertifikate und Funnel erlaubt sein. Die Adresse lautet dann
`https://hufbuch-zugang.<dein-tailnet>.ts.net`. Bis sie von außen erreichbar ist, kann es rund 10 Minuten dauern.

Prüfen: Die Adresse im Browser zeigt eine leere Seite mit Fehler 404. Das ist richtig so.

## 3. Secrets in Supabase

Edge Functions → Secrets:

- `IMMICH_URL` = die `https://…ts.net`-Adresse
- `IMMICH_GATE_TOKEN` = Zugangs-Schlüssel
- `IMMICH_API_KEY` = Immich-API-Schlüssel

In der App zeigt Einstellungen → Fotoablage danach, wie viele Fotos in Immich liegen.

## Gut zu wissen

- Ist der Heimserver aus, bleiben neue Fotos in der Hufbuch-Cloud und ziehen beim nächsten Öffnen der App um.
  Fotos, die schon in Immich liegen, sind dann nur sichtbar, wenn das iPhone sie noch zwischengespeichert hat.
- Nach dem Umzug liegt das Foto nur noch in Immich. Es gehört also in die Sicherung des Heimservers.
- Löschen in der App verschiebt das Foto in Immich in den Papierkorb.
- Profilbilder, Belege und Paperless-Dokumente bleiben in der Hufbuch-Cloud.
