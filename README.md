# Roborock Station Card

Dashboard-Karte für Home Assistant und Roborock-Saugroboter mit Station, zum Beispiel den Qrevo S Pro. Sie nutzt die offizielle Roborock-Integration.

![Räume auf der Karte antippen](bilder/raeume-antippen.png)

- **Reinigen:** Räume direkt auf der Karte antippen, Modus, Saugkraft, Wassermenge und Route einstellen
- **Station:** Wasser, Mopptrocknung und Störungen sehen, Absaugen, Waschen und Trocknen starten
- **Pflege:** Restlaufzeit von Bürsten, Filter und Sensoren

Die Bilder zeigen Beispieldaten. An einem echten Gerät ist die Karte noch nicht getestet.

![Station und Pflege](bilder/station-und-pflege.png)

## Installation

**Mit HACS:** *HACS → ⋮ → Benutzerdefinierte Repositories*, die Adresse dieses Repositorys eintragen, Typ *Dashboard* wählen und die Karte herunterladen. Das Repository muss dafür öffentlich sein.

**Von Hand:** `roborock-station-card.js` nach `/config/www/` kopieren und `/local/roborock-station-card.js` unter *Einstellungen → Dashboards → ⋮ → Ressourcen* als JavaScript-Modul hinzufügen.

## Konfiguration

```yaml
type: custom:roborock-station-card
entity: vacuum.qrevo_s_pro
```

| Option | Bedeutung |
|---|---|
| `entity` | Saugroboter (Pflicht) |
| `name` | Anzeigename |
| `map` | Kartenbild, falls das falsche gefunden wird |
| `accent` | Akzentfarbe, zum Beispiel `"#0f8b8d"` |
| `rooms` | Eigene Raumliste mit `id`, `name` und `icon` |
| `entities` | Einzelne Entitäten überschreiben, zum Beispiel `sensor.status: sensor.mein_status` |

Räume, Kartenbild und Sensoren findet die Karte sonst selbst.

## Raumerkennung

Die Roborock-Integration malt jede Raum-ID in einer festen Farbe, daran erkennt die Karte die Räume. Dafür muss in den Optionen der Integration die Anzeige der Räume eingeschaltet sein. Haben zwei Räume dieselbe Farbe, erscheinen sie als Knöpfe unter der Karte.

## Entwicklung

`vorschau/karte.py` erzeugt die Beispielkarten (braucht `vacuum-map-parser-roborock`). `vorschau/render.js` rendert die Bilder und prüft die Bedienung (braucht `playwright` und `@mdi/js`):

```bash
node vorschau/render.js "$(node -p "require.resolve('@mdi/js')")"
```

## Lizenz

[MIT](LICENSE)
