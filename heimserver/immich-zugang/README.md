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

## 2. Caddyfile auf den Server holen

Die Datei `Caddyfile` liegt im Repo neben dieser Anleitung. Sie muss auf dem Server liegen, **bevor** der Container
angelegt wird. Sonst legt Docker an der Stelle einen leeren Ordner an, und der Container startet nicht.
Im Unraid-Terminal:

```bash
mkdir -p /mnt/user/appdata/hufbuch-zugang
wget -O /mnt/user/appdata/hufbuch-zugang/Caddyfile https://raw.githubusercontent.com/alexanderweisshaupt509-prog/hufbuch/fadc559dfc565122b5ff0d6e2d46e1ce7c5d38b1/heimserver/immich-zugang/Caddyfile
cat /mnt/user/appdata/hufbuch-zugang/Caddyfile
```

Der letzte Befehl zeigt den Inhalt, die erste Zeile beginnt mit „# Hufbuch – Foto-Zugang“. In der Datei ist nichts zu ändern.

## 3. Container auf Unraid anlegen

Docker → Add Container:

- **Name:** `hufbuch-zugang`
- **Repository:** `caddy:2-alpine`
- **Network Type:** Bridge
- **Privileged:** aus

Dann ganz unten viermal auf „Add another Path, Port, Variable, Label or Device“ klicken, jeweils oben den
„Config Type“ wählen, ausfüllen und mit „Add“ bestätigen:

| Config Type | Name | Feld im Container | Wert |
| --- | --- | --- | --- |
| Port | Web | Container Port `8080` | Host Port `8088`, TCP |
| Path | Caddyfile | Container Path `/etc/caddy/Caddyfile` | Host Path `/mnt/user/appdata/hufbuch-zugang/Caddyfile`, Access Mode Read Only |
| Variable | Token | Key `HUFBUCH_TOKEN` | Zugangs-Schlüssel (mindestens 32 Zeichen, sonst bleibt der Zugang zu) |
| Variable | Immich | Key `IMMICH_ADRESSE` | Adresse von Immich im Heimnetz, z. B. `http://<IP des Servers>:2283` |

Ein WebUI-Feld ist nicht nötig, es wäre nur eine Verknüpfung. Mit „Apply“ starten und
`http://<IP des Servers>:8088` öffnen: Eine leere Seite mit Fehler 404 ist richtig.

## 4. Über Tailscale Funnel erreichbar machen

In der Tailscale-Verwaltung müssen MagicDNS, HTTPS-Zertifikate und Funnel erlaubt sein. Dann einer der beiden Wege:

**A. Vorhandener Tailscale-Container** (Name hier `tailscale`, Netzwerk `host`). Im Unraid-Terminal:

```bash
docker exec tailscale tailscale funnel --bg --https=8443 8088
docker exec tailscale tailscale funnel status
```

Erscheint ein Link zum Freischalten von Funnel, diesen öffnen und bestätigen. Der zweite Befehl zeigt die Adresse,
z. B. `https://<server>.<tailnet>.ts.net:8443`. Das `:8443` gehört dazu. Port 8443 statt 443, damit eine vorhandene
Tailscale-Freigabe auf 443 privat bleibt. Wieder abschalten: `docker exec tailscale tailscale funnel --https=8443 off`

**B. Schalter „Use Tailscale“** im Container-Formular, falls dein Unraid ihn anbietet: einschalten, Hostname
`hufbuch-zugang`, Serve auf **Funnel**. Nach „Apply“ den Tailscale-Link im Protokoll des Containers bestätigen.
Die Adresse lautet `https://hufbuch-zugang.<tailnet>.ts.net`.

Bis die Adresse von außen erreichbar ist, kann es rund 10 Minuten dauern. Im Browser zeigt auch sie Fehler 404.

## 5. Secrets in Supabase

Edge Functions → Secrets:

- `IMMICH_URL` = die `https://…ts.net`-Adresse, bei Weg A mit `:8443`
- `IMMICH_GATE_TOKEN` = Zugangs-Schlüssel
- `IMMICH_API_KEY` = Immich-API-Schlüssel

In der App zeigt Einstellungen → Fotoablage danach, wie viele Fotos in Immich liegen.

## Gut zu wissen

- Ist der Heimserver aus, bleiben neue Fotos in der Hufbuch-Cloud und ziehen beim nächsten Öffnen der App um.
  Fotos, die schon in Immich liegen, sind dann nur sichtbar, wenn das iPhone sie noch zwischengespeichert hat.
- Nach dem Umzug liegt das Foto nur noch in Immich. Es gehört also in die Sicherung des Heimservers.
- Löschen in der App verschiebt das Foto in Immich in den Papierkorb.
- Profilbilder, Belege und Paperless-Dokumente bleiben in der Hufbuch-Cloud.
