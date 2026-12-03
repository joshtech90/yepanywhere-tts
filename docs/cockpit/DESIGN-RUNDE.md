# Cockpit-Design-Runde (ab 01.12.2026)

Projektblatt fuer die Ueberarbeitung des Cockpit-Designs. Vertraege fuer
umgesetztes Verhalten stehen in [ARCHITEKTUR.md](ARCHITEKTUR.md), Abschnitt
„Design-Runde“; dieses Blatt haelt Stand, Leitlinien und offene Pakete.

## Auftrag (Joscha 01.12.2026)

Das Cockpit wirkt „sloppy“: harmonisieren, ausgeglichener, ruhiger, schoener.
Beispiele: „Zum Neuesten springen“ klebte im Text, das Menue in der Sitzung
war am Handy unsichtbar, in „Neue Sitzung“ liess sich bei offener Tastatur
nicht senden, Kaesten mal eckig, mal rund. Nachtrag: viel zu viel
Erklaertext. Was jeder aus Chat-Apps kennt, wird nicht erklaert; schicke
Symbole statt Text.

## Leitlinien

- Symbole statt Erklaertext; der Text bleibt Name und Tooltip.
- Jede Funktion an genau einer Stelle je Layout.
- Eine Rundungs-, Abstands- und Schriftskala fuer alle Cockpit-Teile.
- Geteilte Bedienelemente (`components/ui/Button` usw.) nicht per
  Aufrufer-Klasse umfaerben oder umbemassen (`pnpm controls:check`); Varianten
  und Props nutzen, Positionierung ueber Wrapper.
- Jede Aenderung am echten Handy pruefen (Oppo per ADB) und am Desktop
  aufnehmen; Tipptest ohne verlorene Zeichen.

## Stand

**Paket A, erledigt (Commit 09aff0227):** Springen-Knopf, Menue-Symbol,
Tastaturerkennung, Werkzeugzeile in Neue Sitzung, Composer nur Symbole,
Navigationsbeschriftungen. Drei Review-Runden mit Sol, Befunde behoben oder
begruendet entschieden (Drehung startet als „geschlossen“).

**Paket B, erledigt:** Bestandsaufnahme aller Bildschirme. Befunde:

- Rundungen: Cockpit-Karten 12/18/24 px (`--radius-lg` mal 1,5/2,25/3),
  geteilte Felder, Umschalter und Knoepfe 4 bis 6 px. Das ist das
  „eckig und rund“ (besonders Neue Sitzung).
- Fuenf verschiedene grosse Ueberschriften (`--font-size-2xl` mal 1,15 bis
  1,75) und mehrere em-Groessen.
- „Neue Sitzung“ dreimal am Desktop, zweimal am Handy.
- Handy-Sitzungsliste einzeilig: Titel, Uhrzeit und Projekt abgeschnitten,
  sogar die Uhrzeit („10:3…“).
- Unnoetige Texte: Eyebrow „SITZUNG STARTEN“, Favoriten-Hinweis,
  Beschreibung unter dem Berechtigungsmodus, „Verbunden“-Pille.
- Fehler: Projekt ohne Namen in der Projektliste; Modell-Knopf
  „Claude claude-opus-5-5 high“, am Handy „opus-…“.
- Sitzungskopfzeile am Desktop kuerzt den Titel zu frueh („CES Na…“).

**Paket C, entschieden (Joscha 02.12.2026, alle Empfehlungen ohne
Kommentar):** Rundung „ruhig“ (Karten 14 px, Felder, Knoepfe und Chips
10 px); Handy-Sitzungsliste zweizeilig (Titel oben, „Zeit · Projekt“
darunter); Neue Sitzung mit der Nachricht zuerst und den Einstellungen
kompakt darunter, ohne Banner und Erklaertexte; jede Funktion nur einmal
(„Neue Sitzung“ am Desktop nur oben in der Seitenleiste, am Handy nur unten
in der Leiste, „Verbunden“ nur als Punkt, Handy-Listenkopf nur Rechnerwechsel
und Darstellung); Modellanzeige „Opus 5.5 · hoch“; Umsetzung in Durchgaengen
mit Handy-Pruefung, danach ausrollen.

Bogen (Historie):
`00 HTML/2026-12-01_2315_cockpit-design-runde.html` (Rundungsskala,
Handy-Liste, Aufbau Neue Sitzung, doppelte Knoepfe, Modell-Anzeige,
Vorgehen). Empfehlungen: Rundung „ruhig“ (Karten 14, Felder/Knoepfe 10),
zweizeilige Handy-Liste, Nachricht zuerst in Neue Sitzung, alles nur einmal,
„Opus 5.5 · hoch“, Umsetzung in Durchgaengen.

## Offene Pakete nach der Entscheidung

1. ~~Skala~~ **erledigt 02.12.2026:** Rundung 14/10/6 als Cockpit-Token
   (auch fuer geteilte Controls und Menues), Ueberschriften auf zwei Stufen
   (Vertrag in ARCHITEKTUR.md). Aufnahmen Desktop und Handy-Ansicht hell/dunkel
   unter `.artifacts/ui-testing/2026-12-02-design-d1/`.
2. ~~Liste und Seitenleiste~~ **erledigt 02.12.2026:** Handy zweizeilig,
   Uhrzeit nie abgeschnitten, Wurzelordner heisst „/“. Aufnahmen unter
   `.artifacts/ui-testing/2026-12-02-design-d2/`. Der Testserver zeigt echte
   Listen, seit `~/.yep-anywhere-designcheck/install.json`
   `catalogFamilies: ["claude", "codex"]` traegt.
3. ~~Neue Sitzung~~ **erledigt 02.12.2026:** Nachricht zuerst, Einstellungen
   als Auswahlknoepfe mit Menue darunter, Banner, Feldtitel und Hinweise weg.
   Tipptest (Playwright, Zeichen fuer Zeichen): alle Zeichen, Median 3 bis
   5 ms. Aufnahmen unter `.artifacts/ui-testing/2026-12-02-design-d3/`.
4. ~~Sitzungsansicht und Doppeltes~~ **erledigt 02.12.2026:** Neue Sitzung
   je Layout einmal, Verbunden als Punkt, Handy-Listenkopf nur Wechsel und
   Darstellung, „Opus 5.5 · hoch“, Titel am Desktop zweizeilig. Aufnahmen
   unter `.artifacts/ui-testing/2026-12-02-design-d4/`.
5. Menues, Dialoge, Einstellungen. Offen: Menues und Dialoge erscheinen
   ausserhalb der Cockpit-Wurzel noch in den Farben der klassischen
   Oberflaeche (dunkel grau statt Cockpit-Blau), siehe Aufnahme
   `2026-12-02-design-d3/newmode-desktop-dark.png`.

**Review Durchgaenge 1 bis 4 (02.12.2026):** Sol (high, nur lesend) fand vier
mittlere Befunde (Anbieter erneut waehlen setzte Vorgaben zurueck, Fokus-
Umriss verschwand per `.phoneOnly`, Taste N aus offenem Menue, fokussiertes
Menue-Element ausserhalb des Sichtbereichs) und kleinere zu Modellnamen und
`aria-current`; alle behoben, eine gezielte Nachpruefung fand vier weitere
Randfaelle (N bei Fokus auf dem Menueknopf, Untermenue, Handy-Blatt,
`claude-opus-4.8`), ebenfalls behoben. Client-Testsuite komplett gruen
(761 Dateien), Lint und Typpruefung gruen. Bewusst so gelassen: die
Rundungsskala gilt dokumentweit, solange das Cockpit angezeigt wird.

**Handy-Pruefung (Oppo, 02.12.2026 08:08):** Startseite, Alle Sitzungen,
Neue Sitzung und Sitzung hell und dunkel aufgenommen. Tipptest mit echtem
Fingertipp und Android-Eingabe: alle Zeichen, Fokus bleibt im Feld, untere
Leiste weg, Start-Pfeil ueber der Tastatur sichtbar. Projektmenue oeffnet als
Blatt von unten und schliesst mit Escape. Aufnahmen unter
`.artifacts/ui-testing/2026-12-02-design-oppo/`. Nichts gesendet.

## Testaufbau

- Testserver ohne Login neben dem echten Cockpit:
  `AUTH_DISABLED=true pnpm ya:instance start --profile designcheck --port 4400`
  plus Vite: `cd packages/client && VITE_PORT=4402 PORT=4400 pnpm dev`.
  Er liest die echten Transkripte; die Seitenleiste bleibt dort leer
  (Katalog), Sitzungen oeffnen per Adresse
  `/cockpit/projects/<projectId>/sessions/<sessionId>`. Nie dort senden.
- Handy: `adb reverse tcp:4400 tcp:4400`, Chrome auf
  `https://localhost:4400/cockpit` (Zertifikatswarnung bestaetigen),
  Steuerung ueber `adb forward tcp:9333 localabstract:chrome_devtools_remote`
  und Playwright `connectOverCDP`.
- Listen mit echten Daten: Playwright mit dem Login-Cookie der Mac-App
  (`~/Library/HTTPStorages/de.smartzone.yep-cockpit.binarycookies`, Wert nie
  ausgeben) gegen das echte Cockpit, nur Listen und Formulare, keine
  Sitzungen oeffnen (sonst gelten sie als gelesen).

## Runde 2: PocketClot-Optik (Auftrag Joscha 02.12.2026, nach dem Ausrollen)

Joscha ist mit Runde 1 grundsaetzlich zufrieden, mit vier Ausnahmen:

- **Neue Sitzung:** Die Auswahlknoepfe (`CockpitChoiceChip`) sind zu kompakt
  und schlechter bedienbar. Die alte Optik (klare Felder: Ordnerauswahl,
  Anbieter- und Denkstufen-Umschalter, Modellauswahl) war klarer. Gewuenscht:
  alte Bedienelemente zurueck, aber in der neuen Anordnung (Nachricht oben,
  Einstellungen darunter).
- **Zum-Neuesten-Pfeil:** zu aufdringlich; der Pfeil in PocketClot ist schoener.
- **Mobil schwebende Elemente** wie in PocketClot.
- **Keine vorausgefuellten Platzhaltertexte** wie „Sende eine Nachricht zum
  Fortsetzen…“; hoechstens „…“.
- **Kopfzeile der Sitzung:** Blitz-Menue so einordnen wie das Drei-Punkte-Menue
  rechts in PocketClot, dazu oben ein Symbol fuer einen neuen Chat.
- Grundsatz: Die Designsprache von PocketClot nahezu komplett ins Cockpit
  uebertragen („einfach viel besser“), stilvoll umgesetzt.

Vorgehen: neue Sitzung, PocketClot auf Joschas vivo ansehen (Quelle
`~/Projects/PocketClaude`), dann zuerst eine Einschaetzung des Auftrags an
Joscha, gebaut wird erst nach seinem OK. Joscha erlaubt, aus dem
PocketClot-Repo alles zu uebernehmen (Code, Symbole, Werte).

**Einschaetzung (02.12.2026 10:42):** PocketClot auf dem vivo angesehen
(Chat, Drei-Punkte-Menue, Modellblatt, Seitenmenue). Vorlagen: Handy aus der
Android-App (`app/.../ui/chat/ChatHeader.kt`, `ChatComposer.kt`,
`ChatScreen.kt` Pfeil, `ui/theme/` Rundung 8/12/16/24/32 dp, Symbole
Material Symbols Rounded in `PocketIcons.kt`), Desktop aus der Web-Oberflaeche
(`server/pocket_claude/webui/style.css`: Seitenleiste 272 px, Textspalte
768 px, Kopfzeile 52 px, Eingabe 28 px Rundung, Pfeil 36 px rund mittig ueber
der Eingabe, `palettes.css`). Vorgeschlagene Durchgaenge: D1 Neue Sitzung
(alte Felder, kein Platzhalter), D2 Sitzung am Handy, D3 Desktop, D4 Menues,
Blaetter, Listen. Offene Entscheidungen (Farben, Nachrichtenoptik,
Handy-Navigation, Modell und Kontext in der Kopfzeile, Eingabeknoepfe,
Desktop) im Bogen `00 HTML/2026-12-02_1042_cockpit-pocketclot-optik.html`.

**Entscheidung (Joscha 02.12.2026 ~10:45, Bogen damit erledigt):** „Übernimm
einfach alles so von diesem PocketClot-Design, damit die zwei sich möglichst
synchron verhalten“; Abweichungen nur als Usability-Anpassung fuer
Cockpit-eigene Funktionen. Beide Apps sollen kuenftig gemeinsam weiter-
entwickelt werden. Daraus folgt: PocketClot-Farbschemata (statt
Cockpit-Akzentfarben), PocketClot-Formen, Symbole, Nachrichtenoptik,
Kopfzeile, Eingabe, Pfeil, Menues und Navigation; Desktop nach der
PocketClot-Weboberflaeche. Gebaut wird mit Sol (Joscha: kein Hydrogen, keine
Worker fuer diese Aufgabe), Review durch Opus.

Pakete:

- **P1 Grundlage und Neue Sitzung:** PocketClot-Paletten, Tokens und Symbole
  generiert unter `packages/client/src/cockpit/pocketclot/`, Abgleich per
  `pnpm design:pocketclot` (Pruefung `:check`), Cockpit-Farben und Rundungen
  darauf abgebildet, Farbschema-Wahl wie PocketClot; Neue Sitzung mit den
  alten klaren Feldern unter der Nachricht; Platzhalter nur „…“.
- **P2 Sitzung:** Kopfzeile (Handy schwebend: Menue-Kreis, Titel, Pille mit
  Modell, Neue Sitzung, Drei-Punkte-Menue aus dem Blitz-Menue; Desktop wie
  PocketClot-Web: Modellknopf links, Titel mittig, Drei-Punkte rechts),
  Eingabe-Pille, runder Nach-unten-Pfeil, Antworten ohne Karte, eigene
  Nachricht als Blase.
- **P3 Menues, Blaetter, Navigation:** Menues einzeilig mit Symbol,
  Modellwahl als Blatt (Handy) bzw. Popover (Desktop), Handy-Navigation ueber
  das Seitenmenue mit schwebendem „Neue Sitzung“ wie PocketClot.

**Stand 02.12.2026 ~13:00:** P1 bis P3 gebaut (Sol), von Opus gelesen und
nachgebessert, eingespielt und gepusht. Nachbesserungen: `data-theme` am
Cockpit wiederhergestellt (sonst folgten Code-, Diff- und Anbieterfarben der
klassischen Ansicht), Fokus nach „Frühere Eingaben“ ins Textfeld, deutsche
Texte der neuen Navigation, Sitzungszeilen ueberall zweizeilig (die schmale
Desktop-Seitenleiste kuerzte Titel auf ein Wort), generierte PocketClot-CSS
aus der Biome-Formatierung genommen. Client-Cockpit-Tests (440), Typecheck,
Lint, Format, controls, i18n, css und `design:pocketclot:check` gruen.
Tipptest (Playwright, Zeichen fuer Zeichen, Desktop und Handy-Ansicht,
Sitzung und Neue Sitzung): alle Zeichen, Fokus bleibt, Median 7 bis 14 ms,
Ausreisser bis ~110 ms im Vite-Entwicklungsserver. Aufnahmen unter
`.artifacts/ui-testing/2026-12-02-pc-p1|p2|p3/`. Handy-Pruefung (vivo, 02.12.2026 ~13:05, Chrome gegen den Testserver):
Liste mit schwebender Kopfzeile, Seitenmenue mit schwebendem „Neue Sitzung“,
Neue Sitzung mit Tipptest (Fingertipp und Android-Eingabe, alle Zeichen,
Start-Pfeil ueber der Tastatur), Sitzung mit Drei-Punkte-Menue, Modellblatt
von unten und rundem Pfeil nach unten. Gefunden und behoben: „Opus 5.5“
doppelt und rohe Namen „default“/„best“ im Modellblatt (Alias mit Haken,
„Automatisch“), langer Platzhalter im Suchfeld (jetzt „Suchen“). Die
Nachpruefung lief in der Handy-Emulation, weil das vivo abgesteckt wurde
und auf dem Oppo jemand anderes Instagram bediente (sofort abgebrochen).
Ausrollen laeuft automatisch, sobald keine Sitzung arbeitet.

**Ausgerollt:** Mac und aihub laufen seit 02.12.2026 nachmittags mit
`e5e24d2fd`; Meldung #18 in der Telegram-Gruppe (als erster Entwurf).

## Runde 3: Beta-Maengel (Joscha 02.12.2026 14:41)

Joscha: „fuer einen ersten Entwurf sieht das gut aus, aber das Design ist noch
beta“. Umsetzung durch eine sichtbare Codex-Sitzung (Sol) ohne Gemini- oder
Hydrogen-Worker, Co-Review durch Claude (Opus). Bildschirmfoto:
`.artifacts/ui-testing/2026-12-02-runde3-joscha-arbeitsanzeige.png`
(Desktop hell, Sitzung arbeitet).

1. **Schrift:** Schriftgroessen und ggf. Schriftarten sind uneinheitlich.
   Eine Schriftfamilie und eine kleine Groessenskala fuer alle Cockpit-Teile
   (Kopfzeile, Liste, Verlauf, Werkzeugzeilen, Menues, Formulare), abgeleitet
   aus den PocketClot-Tokens (`--pc-fs-*`).
2. **Kontext in Prozent fehlt:** Die Anzeige, wie voll der Kontext des Modells
   ist, soll wieder dauerhaft sichtbar sein (nicht erst ab 70 % und nicht nur
   im Drei-Punkte-Menue), passend zur Modellanzeige.
3. **Arbeitsanzeige kaum nachvollziehbar:** „••• Arbeitet …“ ist klein, blass
   und steht verloren im Verlauf; man sieht kaum, ob etwas arbeitet. Klar
   erkennbar machen, dass und woran die Sitzung arbeitet.
4. **Gruener Punkt im hellen Modus kaum sichtbar:** Der Punkt fuer eine
   arbeitende Sitzung soll staerker gruen leuchten (Joscha ausdruecklich,
   geht der frueheren Regel „keine leuchtenden Symbole“ vor; trotzdem ohne
   Glanz/3D).
5. **Darstellungs-Menue unten unbrauchbar:** Das Popover „Weitere Optionen“
   mit Farbschemata ist verstopft. Stattdessen ein Zahnrad-Symbol, das eine
   eigene Einstellungsseite im Cockpit oeffnet (Darstellung, Farbschema hell
   und dunkel, Tasten, Ausgeblendet, Weg zu den bisherigen Einstellungen).
6. **Sitzungsnamen in der Seitenleiste:** kleiner und harmonischer mit den
   Anzeigeelementen (Punkt, Uhrzeit, Projekt).
7. **Sitzungsmenü mobil (Joscha 02.12.2026 12:45, nachgetragen aus der
   Optimierungs-Sitzung):** Das rechts ausgeklappte Sitzungsmenü sieht auf dem
   Handy „extrem sloppy“ aus. Ausrichtung, Abstände und Größen dort sauber an
   die Schriftskala aus Punkt 1 angleichen; vorher/nachher als Handy-Screenshot.

Zusaetzlich im Bildschirmfoto: Der Projektname in der Desktop-Kopfzeile ist
auf „L…“ gekuerzt, und der Sitzungstitel enthaelt Anhangstext („User uploaded
files: - [+4960…“).

**Umgesetzt am 02.12.2026 auf `work/cockpit-runde3`.** Das Zahnrad am
Fuss der Seitenleiste und des Handy-Menues oeffnet eine eigene
Einstellungsseite. Die Schrift folgt der PocketClot-Skala, die Titel in
der Seitenleiste nutzen 13 px. In der Desktop-Kopfzeile steht der
Projektname ueber dem Titel. Automatische Titel aus alten und neuen
Sitzungen lassen den Anhangsblock aus. Der Modellknopf zeigt den
Kontextwert auch unter 70 Prozent und am Handy. Die Arbeitsanzeige bleibt
ueber der Eingabe sichtbar und nennt den aktuellen erkennbaren Schritt.
Der Arbeitspunkt leuchtet im hellen Modus staerker gruen.

- Commits `d25e75954` (Einstellungen) und `8e105d596` (Sitzungsansicht).
- Die Arbeitskopie liegt unter `~/.local/share/yep-arbeit/cockpit-runde3`.
  Der Testserver mit Profil `runde3` auf Port 4410 und Vite auf Port 4412
  nutzte 201 synthetische Sitzungen, davon eine mit 120 Nachrichtenpaaren
  und laufenden Werkzeugen. Es wurde keine Nachricht gesendet.
- Geprueft: Desktop (1000 × 600), Handy-Ansicht (375 × 812) und Oppo
  (411 × 758), jeweils hell und dunkel. Aufnahmen und Messwerte liegen
  unter `.artifacts/ui-testing/2026-12-02-runde3/`. Die Aufnahmen zeigen
  Sitzung und Einstellungen, am Handy auch die geoeffnete Seitenleiste.
- Browser-Tipptest in Sitzung und „Neue Sitzung“ bei beiden Breiten und
  in beiden Farbschemata. Alle 304 einzeln getippten Zeichen und der
  Eingabefokus blieben erhalten, auch waehrend Verlaufsupdates. Der
  geringer ausgelastete aihub-Browser mass maximal 51 ms bis zum
  zweiten Bildaufbau nach dem Tastendruck (`aihublauf/tipptest.json`).
  Auf dem Mac unter Last gab es Ausreisser oberhalb von 100 ms, auch im
  Kontrollfeld ohne Cockpit (`tipptest.json` und
  `.artifacts/runde3-fixture/typing-control.json`).
- Auf dem Oppo mit echter Tastatur blieb die Arbeitszeile sichtbar.
  Der Tipptest hielt Fokus, Eingabefeld und jedes Zeichen, auch bei einer
  Aktualisierung des Verlaufs. Die 76 Tastenanschlaege in Sitzung und
  „Neue Sitzung“ lagen unter 40 ms (`oppo/tipptest.json`).
- Cockpit-Vitest (446 Tests), komplette Client-Suite (7.953 Tests),
  Typecheck, Lint, Format, Controls, i18n, CSS und PocketClot-Designabgleich
  gruen. Im zusaetzlichen Workspace-Gesamtlauf scheiterten fuenf Server-Tests. Vier waren in der
  Einzelwiederholung gruen. Der Test `single-flights concurrent
  first-subscriber activation` meldete weiterhin doppelte Aufrufe im
  unveraenderten Glossar-Code. Verwandter Befund im selben Testmodul:
  [Glossar-Subscription](../../gaps/glossary-subscription-join-poll-count.md).

**Co-Review 1 (Claude/Opus):** fuenf Befunde (Punkt 7 fehlte, Seitenleiste
wechselte „Neue Sitzung“ je Ansicht, Handy-Titel zu klein, Platzhalter „—“
in der Kontextmarke, feste Farbwerte am gruenen Punkt), siehe unten.

### Nachbesserung nach dem Co-Review

`origin/feat/tts-vorlesen` mit dem nachgetragenen Punkt 7
(`9f3282145`) wurde in den Arbeitszweig uebernommen. Die Korrekturen
stehen in `594b30aeb`.

- Das Drei-Punkte-Menue sitzt rechtsbuendig unter dem Ausloeser. Seine
  Symbole und 14-px-Texte stehen auf einer Linie, die Zeilen sind
  mindestens 44 px hoch. Der Haken fuer automatisches Vorlesen sitzt
  rechts. Die Menueflaeche folgt dem Cockpit-Farbschema.
- „Neue Sitzung“ steht in jeder Desktop-Ansicht an derselben Stelle der
  Seitenleiste. Das Symbol in der Sitzungskopfzeile startet im aktuellen
  Projekt. Handy-Titel haben 16 px, Uhrzeit und Projekt 13 px. Am Desktop
  verwenden die Sitzungszeilen 13 und 12 px.
- Die Kontextmarke erscheint bei bekanntem Prozentsatz. Andernfalls steht
  die Tokenzahl, falls vorhanden, oder ein Hinweis im Tooltip. Der
  gruene Punkt und sein Halo im hellen Modus verwenden Cockpit-Farbtokens.
- Vorher und nachher in Handybreite (375 × 812), nachher am Desktop
  (1000 × 600) und auf dem Oppo (411 × 758), jeweils hell und dunkel.
  Die Aufnahmen liegen unter
  `.artifacts/ui-testing/2026-12-02-runde3/co-review-2/` in `vorher/`,
  `nachher/` und `oppo/`. Auf dem Oppo sind auch Seitenmenue und
  Sitzungsliste aufgenommen.
- Im Tipptest blieb jedes Zeichen samt Fokus und Eingabefeld erhalten,
  auch bei laufenden Verlaufsupdates. Auf aihub waren es 304 Zeichen in
  beiden Breiten und Farbschemata, maximal 43,5 ms. Auf dem Oppo waren
  es 76 Zeichen, maximal 27,7 ms. Messwerte in den Unterordnern
  `aihublauf/tipptest.json` und `oppo/tipptest.json`. Getestet wurde
  mit Test-Sitzungen im isolierten Profil `runde3`.
- 459 Cockpit- und Menue-Tests sowie die komplette Client-Suite mit
  7.954 Tests gruen. Typecheck, Lint, Format, Controls, i18n, CSS und
  PocketClot-Designabgleich gruen. Console-Scan im Budget.

**Freigabe (Claude/Opus, 02.12.2026):** Nachbesserung gelesen, alle fuenf
Befunde erledigt. Eigene Nachpruefung in der Arbeitskopie: 571 Cockpit- und
UI-Baustein-Tests, Typecheck, Lint, Format, i18n und Design-Abgleich gruen.
`work/cockpit-runde3` (`271462a39`) per Fast-Forward nach `feat/tts-vorlesen`
uebernommen und gepusht; das Ausrollen folgt automatisch.

## Runde 4: Feinschliff Schrift und Bedienung (Joscha 03.12.2026)

Auftrag: die PocketClot-Schriftrunde vom 02.12. abends nochmal ansehen
und die letzten kleinen Uneinheitlichkeiten beseitigen. Dazu drei konkrete
Wuensche:

1. **Neue Sitzung:** Das Mikrofon gehoert neben den Senden-Knopf.
2. **Handy-Seitenleiste:** Schriftgroessen uneinheitlich, Sitzungsnamen
   nur am Handy kleiner (Desktop-Groesse und -Form passen).
3. **Projekt-Favoriten** verschieben bzw. neu anordnen koennen.

Umgesetzt (Arbeitszweig `work/cockpit-runde4`):

- Neue Sitzung: Anhaengen links (Symbol ohne Rahmen wie im Sitzungs-
  Eingabefeld), rechts „Abbrechen“ (nur Desktop), Mikrofon und runder
  Start-Pfeil wie in der Sitzung.
- Sitzungs- und Projektzeilen am Handy 14/12 px statt 16/13 px, gleich
  gross wie die Eintraege des Seitenmenues; Projektzeilen auch am Desktop
  wie Sitzungszeilen (13/12 px statt 16/14 px). Seitenmenue-Titel fett
  wie die Seitentitel.
- Favoriten: im Menue (langes Druecken/Rechtsklick) „Nach vorne“ und
  „Nach hinten“, am Desktop zusaetzlich Ziehen auf den Platz eines anderen
  Favoriten. Aenderungen gelten fuer die frisch vom Server gelesene Liste.
- Schrift: alle Cockpit-Stile nur noch mit den `--font-size-cockpit-*`-
  Stufen (die klassischen Namen bedeuteten im Cockpit andere Groessen,
  etwa „lg“ = 14 px); Gewichte nur ueber die Cockpit-Tokens; keine
  Grossbuchstaben-Zeilen mehr (Modellname im Verlauf, Codeabschnitte,
  Hinweiskarten, Suche, Fruehere Eingaben). Feldnamen der Einstellungen
  wie die von „Neue Sitzung“ (13 px halbfett, gedaempft). Die drei Knoepfe
  unten in den Einstellungen haben dieselbe Form. Die Desktop-Zeile
  „Suche“ steht buendig mit den uebrigen Eintraegen.
- Review-Befunde behoben: Favoriten-Aenderungen eines Geraets laufen
  nacheinander (auch ueber ein neu geoeffnetes Formular), „Nach vorne“
  und „Nach hinten“ bestimmen den Nachbarn erst in der Serverliste,
  Ziehen startet nie per Touch, die Ablage-Markierung verschwindet beim
  Verlassen. Start-Pfeil 40 px am Desktop, 44 px am Handy wie in der
  Sitzung.
- Geprueft: Cockpit-Tests (452), komplette Client-Suite (7.956),
  Typecheck, Lint, Format, CSS- und Knopfregeln; gemessene Schriftgroessen
  vorher/nachher im Browser; Tipptest in „Neue Sitzung“ und Sitzung,
  Desktop und Handy, hell und dunkel: alle Zeichen, Fokus bleibt, maximal
  24 ms. Verschieben per Menue und per Ziehen im Browser bestaetigt.

## Runde 5 (Joscha 03.12.2026)

- In der Kopfzeile steht die Kontextfuellung als Textknopf mit 44 px
  Mindesttrefferflaeche. Er oeffnet „Sitzung“ am Handy als Blatt von unten und
  am Desktop als Popover. Der Name ist direkt bearbeitbar. Modell und
  Denkstufe werden angezeigt, dazu Projektordner, Rechner und Kontext.
  Die Umbenennung nutzt denselben Metadatenweg wie das Menue der Sitzungszeile.
- „Suchen“ bleibt. Am Handy beginnen Lupe und Schrift in denselben Spalten
  wie die Symbole und Texte von „Alle Sitzungen“ und „Projekte“. Am Desktop
  verwenden Suche und Navigation dieselbe Zeilenschrift.
- „Neue Sitzung“ und die offene Sitzung haben leere Nachrichtenfelder mit
  einem zugaenglichen Namen. Auch die freie Flaeche des Sitzungs-Composers ist
  ein Fokusziel fuer das Textfeld.
- Favoriten, Stern, Anbieter und Denkstufe verwenden `--pc-selected-bg` und
  `--pc-selected-fg`. Dieselbe Flaeche und Schrift kennzeichnen aktive
  Navigationseintraege. In der dunklen und hellen Palette ist die Auswahl
  auch ohne vollen Akzent erkennbar. Innenpolster und Abstand bleiben beim
  Umbruch der Segmente erhalten.
- Diktieren folgt PocketClaude mit gruenem Mikrofon und zwei Pulsringen.
  Tippen beendet und setzt Text ein. Langes Druecken verwirft. Der Pfeil
  beendet und sendet oder startet mit dem aktuellen Entwurf und dem
  Transkript. Beim Transkribieren ist der Pfeil gesperrt. Der separate
  Warteschlangenknopf verarbeitet den geschriebenen Entwurf wie bisher.
  Der Test nimmt auch den Entwurf bei nebenlaeufiger Eingabe mit in den Blick
  ([bekannter Lastbefund im klassischen Composer](../../gaps/browser-disposal-and-dictated-send-under-load.md)).

Die Browserbilder liegen unter `.artifacts/ui-testing/2026-12-03-runde5/`
in `vorher/` und `nachher/`. Verglichen wurden Handy hell und dunkel
(375 × 812) sowie Desktop hell (1000 × 600) mit dem synthetischen
Cockpit-Katalog. Sie zeigen Kopfzeile, Sitzungsinfo, Seitenleiste,
„Neue Sitzung“ und beide Composer bei Aufnahme. Die Lupe und der Suchtext
beginnen bei identischen x-Positionen wie Symbol und Text der Navigation.

Die 458 Cockpit-Tests decken das Sitzungsblatt, Enter, Fokusverlust und Escape
beim Umbenennen sowie Diktat, Verwerfen, direktes Lenken und direktes Starten
ab. Der Browser hat das Speichern und Verwerfen am echten Metadaten-Endpunkt
des isolierten Servers bestaetigt. Mit simuliertem Mikrofon und
Transkriptionsantwort wurden Verwerfen, der gesperrte Pfeil und die
direkte Uebergabe des kombinierten Texts am Browser geprueft.

Beim Browser-Tipptest lagen 200 synthetische Sitzungen im Katalog. Je 57
Zeichen in beiden Eingabefeldern und allen drei Ansichten blieben samt Fokus
und DOM-Eingabefeld erhalten. Sitzungsupdates liefen gleichzeitig ueber den
Testserver. Das Input-Ereignis folgte binnen 2,3 ms. Der zweite Browser-Frame
verfehlte die 100-ms-Vorgabe in beiden Staenden (maximal 295 ms auf
`c25ee8b98`, maximal 277 ms nachher). Die Einzeldaten stehen in
`tipptest-vorher.json` und `tipptest-nachher.json`. Die Handyansichten
wurden in Chromium emuliert.

Der unabhaengige Lesereview hat Browserkompatibilitaet, Stille beim direkten
Diktieren sowie Speichern und Fehleranzeige beim Umbenennen nachgeprueft.
Das Panel nutzt die kanonische Sitzungs-ID und zeigt den bestaetigten Namen
sofort an. Workspace-Tests, Lint, Typpruefung, Build, Format, i18n und
die UI-Regelchecks waren gruen.

### Nachbesserung nach dem Opus-Review

- Cockpit-Nachrichten und Fortsetzen uebergeben keine globale Denk- oder
  Anzeigeeinstellung. Die Nachrichtenroute belaesst die Prozesswerte,
  beim Fortsetzen stellt der Server die gespeicherten Werte wieder her.
  Die Sitzungsinfo liest bei einem laufenden Prozess dessen zuletzt
  angewendete Start-Einstellungen ueber den Metadaten-Endpunkt derselben
  Quelle nach. Der Routentest startet mit „Maximal“, beendet den Prozess,
  setzt fort und prueft Folge-Nachricht und Sitzungsmetadaten.
- Umbenennen verwendet die kanonische Sitzungs-ID. Tests loesen nach Escape
  und nach Enter noch das Fokusverlust-Ereignis aus. Escape verwirft,
  Enter speichert genau einmal.
- Langes Halten am Mikrofon unterbindet Textauswahl und das
  Touch-Kontextmenue. Der naechste Tastendruck zur Aktivierung funktioniert
  auch nach einem Halten ohne Klick. Escape verwirft die Aufnahme auch im
  Textfeld, waehrend der Zeichenauswahl einer Eingabemethode behaelt es
  deren Funktion. Die Uhr und Strg/Befehl+Enter warten ebenso wie der Pfeil
  auf die Transkription.
- Ein Transkript, das nach einem Sitzungswechsel ankommt, wird an den
  gespeicherten Entwurf der urspruenglichen Sitzung angehaengt. Das gilt auch beim
  direkten Sendewunsch, und beim sofortigen Wiederaufruf erscheint es im
  Eingabefeld. Vor dem Browser-Stopp-Ereignis nimmt der Pfeil auch nach
  Ablauf des 10-Minuten-Limits den Sendewunsch an. „Neue Sitzung“ liest
  den aktuellen Text und nimmt frisch geteilten Text beim direkten
  Start mit.
- Die lokale Sitzungsinfo liest den Rechnernamen aus `selfLabel` in
  `cockpit-peer.json`. Der Name funktioniert auch ohne Gegenstelle.
  Am Handy heisst der Suchbereich fuer Screenreader „Suchen“.
  Favorit, Stern, Anbieter und Denkstufe verwenden denselben Auswahlstil
  mit Schriftgewicht 600. Die Modell- und Denkstufenwahl im
  Uebergabedialog unter „Mehr“ ist dokumentiert.

Der abschliessende Lauf hatte 469 Cockpit-Tests und 17 Tests der
Start-/Fortsetzen-Routen. Die Workspace-Suite, Lint, Typpruefung, Build,
Format, i18n und UI-Regelchecks liefen durch. Der unabhaengige Lesereview
pruefte die Nachbesserung und die Aenderungen danach erneut.

Die aktualisierten Bilder fuer Sitzungsinfo und Neue Sitzung liegen unter
`.artifacts/ui-testing/2026-12-03-runde5/nachher/`. Die Liste in
`nachbesserung/links.md` verzeichnet alle sieben Aufnahmen fuer Handy hell
und dunkel (375 × 812) sowie Desktop hell (1000 × 600). Chromium bestaetigte
in den drei Ansichten auch das Verwerfen per Maus oder Touch, die naechste
Aktivierung per Tastatur, Escape im Textfeld und das direkte Senden mit
simulierter Transkriptionsantwort.

Der erneute Tipptest im synthetischen Katalog mit 200 Sitzungen und 64
Metadaten-Updates erhielt alle 342 Tastendruecke samt Fokus und
Eingabeelement. Maximale Dauer bis zum Input-Ereignis 3,0 ms, bis zum
ersten Browser-Frame 83,4 ms und bis zum zweiten 165,3 ms. Der zweite Frame
lag bei 105 Eingaben ueber 100 ms. Die Messdaten liegen in
`tipptest-nachbesserung.json`. Die Handyansichten wurden in Chromium
emuliert. iPhone und Android-App bleiben als Geraetepruefung offen.
