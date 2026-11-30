# /record: Beweis- und Demo-Videos per Claude

Ein Claude-Skill, der Videos einer Web-App aufnimmt: als Beweis (Bug reproduziert, Ablauf
funktioniert) oder als Demo (Walkthrough, Feature für den Rollout). Mit Kapitelkarten,
Action-Callouts, Highlights, animiertem Klick-Puls sowie Zoom und Pan.

Status: Prototyp. Getestet unter Windows 11 mit Node 26 gegen die mitgelieferte Demo-Seite und einen
Ablauf einer echten App.

```
/record bug Rabatt wird addiert statt abgezogen
/record E2E test für den Export
/record user testing: Bestellung suchen und exportieren
/record feature for rollout, highlight key aspects with panning and zooming
```

## Voraussetzungen

| Was | Wofür | Pflicht |
| --- | --- | --- |
| Node.js 20 oder neuer | führt die Scripts aus | ja |
| pnpm oder npm | installiert die Playwright CLI in den Skill-Ordner | ja |
| Playwright CLI (`@playwright/cli`) und Chromium | Aufnahme | ja, installiert das Setup-Script |
| ffmpeg | schneidet das eingefrorene Ende ab; Umwandlung nach MP4 oder GIF (`--mp4`, `--gif`) | nein, auf Wunsch per `--with-ffmpeg` |
| GitHub CLI 2.99 oder neuer | Video an einen Pull Request hängen (`--attach`) | nein |
| Cap CLI | Aufnahme und Teilen über Cap, siehe [references/cap.md](references/cap.md) | nein |

Aufnahme und Prüfung der Videos brauchen kein ffmpeg: Die Prüf-Frames zieht der Skill, indem er
das Video im Browser abspielt. Ohne ffmpeg bleibt am Ende jedes Videos etwa eine Sekunde Standbild
stehen, weil die Aufnahme kurz nachläuft; mit ffmpeg wird sie verlustfrei abgeschnitten.

## Einbau

1. Das Repository in den Skill-Ordner klonen. Der Zielordner muss `record` heißen:

   ```bash
   git clone https://github.com/jbirtel/record-skill.git ~/.claude/skills/record
   ```

   Für ein Team stattdessen ins Projekt nach `.claude/skills/record` klonen oder kopieren.
2. Voraussetzungen installieren:

   ```bash
   cd ~/.claude/skills/record
   node scripts/setup.mjs
   ```

   Das Script prüft Node, installiert die Playwright CLI in den Skill-Ordner (nicht ins Projekt),
   lädt Chromium einmal pro Benutzer herunter (rund 330 MB) und zeigt am Ende, was vorhanden ist.

   | Aufruf | Wirkung |
   | --- | --- |
   | `node scripts/setup.mjs` | installiert die Pflichtteile |
   | `node scripts/setup.mjs --with-ffmpeg` | installiert zusätzlich ffmpeg: per winget unter Windows, per Homebrew unter macOS. Unter Linux nennt es nur den Befehl, weil dort Root-Rechte nötig sind |
   | `node scripts/setup.mjs --check` | prüft nur und ändert nichts |

   Nach einer frischen ffmpeg-Installation ein neues Terminal öffnen, damit es im PATH liegt.
3. Funktionstest ohne eigene App:

   ```bash
   node scripts/record.mjs --demo --mode feature
   ```

   Danach liegt unter `recordings/` ein WebM samt Report und Frames.
4. Claude Code neu starten. `/record` steht dann zur Verfügung.

## Benutzung

In Claude genügt `/record <Modus> <was gezeigt werden soll>`. Claude klärt den Ablauf, schreibt
ein Szenario, nimmt auf, prüft die Frames und meldet, wo das Video liegt.

| Modus | Aussage des Videos | Aussehen |
| --- | --- | --- |
| `bug` | „Das ist kaputt, so reproduziert man es“ | nummerierte Schritte, rote Markierungen, Konsolenfehler am Ende |
| `e2e` | „Dieser Ablauf funktioniert“ | Kapitel, grüne oder rote Prüf-Badges, Ergebniskarte |
| `user-testing` | „So kommt ein Mensch durch die Aufgabe“ | langsam, nur Cursor und Klick-Puls, Aufgaben als Untertitel |
| `feature` | „Das ist neu und lohnt sich“ | 60 fps, Zoom und Pan auf die Kernpunkte |

Das Aufnahme-Script lässt sich auch direkt aufrufen:

```bash
node scripts/record.mjs --mode e2e --scenario recordings/scenarios/export.js --url http://localhost:5173 --out recordings/export.webm
```

Ein Szenario ist eine einzelne Funktion. Vorlagen für alle vier Modi liegen in
[assets/templates](assets/templates):

```js
export default async (page, kit) => {
  await kit.chapter('Export', 'CSV mit einem Klick');
  await page.getByRole('button', { name: 'Export' }).click();
  await kit.check('Erfolgsmeldung erscheint', () => page.getByRole('status').waitFor({ timeout: 3000 }));
  await kit.zoomTo(page.getByRole('status'));
  await kit.highlight(page.getByRole('status'), 'Fertig in unter einer Sekunde');
  await kit.zoomOut();
};
```

Ergebnis je Aufnahme:

| Datei | Inhalt |
| --- | --- |
| `<name>.webm` | das Video |
| `<name>.report.json` | Prüfungen, Konsolenfehler, Zeitmarken, Abbruchgrund |
| `<name>.frames/` | Standbilder an jedem Kapitel, jeder Prüfung und jeder Kamerafahrt |

Aufgenommen wird in 1920x1080 mit 60 Bildern pro Sekunde. Exit-Codes: 0 aufgenommen, 2 aufgenommen mit fehlgeschlagenen Prüfungen, 1 Abbruch oder
Werkzeugfehler. Alle Optionen zeigt `node scripts/record.mjs --help`.

## Aufbau

```
record/
├── SKILL.md               Anleitung für Claude
├── README.md              diese Datei
├── package.json           fixiert die Version der Playwright CLI
├── scripts/
│   ├── setup.mjs          installiert und prüft die Voraussetzungen
│   ├── record.mjs         nimmt ein Szenario auf
│   ├── kit.js             Kamera und Annotationen (zoomTo, highlight, check ...)
│   └── lib/               CLI-Aufruf, lokaler Server, Frame-Extraktion
├── assets/
│   ├── templates/         Szenario-Vorlagen je Modus
│   └── demo/              Demo-Seite für den Funktionstest
└── references/cap.md      Aufnahme über Cap (experimentell)
```

## Grenzen des Prototyps

- Nur Web-Apps in Chromium. Kein Ton.
- Zoom skaliert die Seite per CSS. Der animierte Cursor bleibt dabei an der Stelle des letzten
  Klicks stehen, und Elemente mit `position: fixed` wandern mit.
- Der Cap-Weg ist nur nach Cap-Dokumentation beschrieben und nicht durchgespielt.
- An einer echten App bisher mit einem Ablauf getestet (SvelteKit-App mit Login über `--state`, iframe und
  modalem Dialog). Strikte CSP ist ungetestet.
- Die Playwright CLI ist auf 0.1.25 fixiert und bringt eine Alpha-Version von Playwright mit.
  Bei einem Update zuerst den Funktionstest laufen lassen.
