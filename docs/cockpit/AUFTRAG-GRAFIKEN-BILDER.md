# Auftrag: Grafiken von selbst und Bilder im Antworttext (03.12.2026)

Joscha hat entschieden: Grafiken einschalten, Bilder im Antworttext des
Cockpits anzeigen. Vorschaubilder fuer eigene Anhaenge sind ausdruecklich
nicht gewuenscht. Grundsatz: immer die einfachste Loesung, kein
Overengineering.

## Ergebnis (03.12.2026)

Umgesetzt wie beschlossen: neuer Hinweistext mit Bild-Satz und
Supersession-Satz, Cockpit-Bilder ueber `useLocalMediaInlinePreviews`
(`imagesExpanded`) und `useLocalResourceClick`. Sol-Review: haengende
Vorschau nach Loader-Neustart behoben (Test), Codex-Opt-out-Test geschaerft;
doppelter Abruf beim Tippen (wie klassische Ansicht) und Audio/Video im
selben Modal bewusst belassen.

## Stand vor dem Umbau

- Inline-Grafiken (`yep-visualize`-Links, Commit `8aefaeb80`) funktionieren im
  PocketClot-Cockpit (Browser-Check 03.12.2026). Sie haengen an der
  Servereinstellung `agentContextHints.cockpitVisualizations`, die auf Mac und
  aihub derzeit aus ist (`null`).
- Der Hinweis an die Agenten ist `COCKPIT_VISUALIZATION_HINT` in
  `packages/shared/src/agent-context.ts`. Er sagt heute: nur wenn der Nutzer
  ausdruecklich nach einer Grafik fragt.
- Code-Boxen im Cockpit nutzen seit `3651aa1f6` `useCodeFenceRenderers`
  (Kopierknopf, Mermaid). `CockpitMarkdown.tsx` hat dafuer eine stabile
  Wurzel, an die weitere DOM-Hooks passen.
- Bilder: Der Server rendert lokale Bildpfade in Antworten schon als
  `local-media`-Link mit „+“ und leerem `.local-media-inline-preview`
  (`packages/server/src/augments/safe-markdown.ts`, `renderLocalMediaLink`).
  Die klassische Ansicht fuellt das ueber `useLocalMediaInlinePreviews` und
  die Klicks ueber `useLocalResourceClick` (`components/LocalMediaModal.tsx`,
  verwendet in `components/blocks/TextBlock.tsx`). Das Cockpit nutzt beides
  nicht; dort bleibt nur ein Link, das „+“ tut nichts.

## Beschluss (Claude, 03.12.2026)

1. **Kein eigenes Werkzeug.** Ein echtes Tool (MCP-Server oder
   Provider-Tool fuer Claude und Codex) waere Overengineering: Die Agenten
   koennen schon Dateien schreiben, und der Marker-Weg funktioniert. Es
   reicht, den vorhandenen Hinweistext umzuformulieren: Der Agent soll von
   sich aus eine kleine Grafik bauen, wenn Zahlen sich ueber Zeit entwickeln
   oder Werte verglichen werden und ein Bild es klar verstaendlicher macht
   (Beispiel: „Wie entwickelt sich mein Vermoegen in 20 Jahren mit 7 %
   Rendite?“). Bei einfachen Fragen keine Grafik. Die Kernaussage steht
   trotzdem als kurzer Text in der Antwort. Die Datei bleibt klein und
   selbsttragend.
2. **Bilder im selben Hinweis.** Ein Satz ergaenzt: Will der Agent ein Bild
   oder einen Screenshot zeigen, setzt er es als Markdown-Bild mit absolutem
   Pfad in die Antwort. Keine neue Einstellung; der Bild-Satz haengt an
   derselben Grafik-Einstellung.
3. **Bilder im Cockpit anzeigen** durch Wiederverwendung der vorhandenen
   Bausteine in `CockpitMarkdown` (wie beim Kopierknopf), kein neuer Loader.
   Bilder erscheinen sofort aufgeklappt, auf Chatbreite verkleinert; Tippen
   zeigt sie gross (vorhandenes Modal). Optik passend zum Cockpit.
4. **Einstellung einschalten** auf Mac und aihub ueber den vorgesehenen Weg
   (Einstellungen bzw. authentifizierte Settings-API), nicht durch Bearbeiten
   von `server-settings.json` bei laufendem Server.

Nicht im Umfang: Vorschaubilder fuer eigene Anhaenge, Bilder aus
Werkzeugschritten (Browser-Screenshots in Tool-Ergebnissen).

## Hinweise zum Umbau

- `splitCockpitVisualizationHint` und die Supersession beim Ausschalten
  erkennen den Hinweis im Verlauf. Beim Umformulieren pruefen, dass alte und
  neue Fassung weiterhin erkannt bzw. ersetzt werden (Claude und Codex,
  Kaltstart und Fortsetzen).
- Vertraege nachziehen: `topics/agent-context-injection.md` (Cockpit
  visualization hint), `topics/rich-text-rendering.md`,
  `docs/cockpit/ARCHITEKTUR.md`.
- Laufende Sitzungen bekommen den neuen Hinweis erst beim naechsten Start
  oder Fortsetzen.

## Browser-Pruefung (Erfahrungen vom 03.12.2026)

- Testdaten: `.artifacts/ui-testing/2026-11-30-inline-visualizations/`
  (Projekt mit HTML-Grafiken, Claude-Fixture-Sitzung). Fuer neue Inhalte eine
  Kopie mit **neuer Sitzungs-ID** anlegen; der Server liefert sonst eine
  gespeicherte Momentaufnahme der alten Sitzung.
- Den Dev-Server ohne `TLS_CERT_PATH`, `TLS_KEY_PATH` und `HTTPS_SELF_SIGNED`
  starten (`env -u ...`), sonst laeuft er per HTTPS mit dem globalen
  Zertifikat. Eigenes `YEP_DATA_DIR` (Kopie von `prod-server` dort,
  `discovery.sqlite` behalten), `CLAUDE_CONFIG_DIR`,
  `YEP_PROVIDER_HOST_RUNTIME_DIR`.
- `pnpm -s artifact:capture` mit `--interact`; fuer Grafik-Rahmen
  `NODE_OPTIONS=--require <cjs>` mit `serviceWorkers: "allow"` (Playwright
  wirft sonst in undurchsichtigen Rahmen).

## Ablauf

Umsetzen mit fokussierten Tests, Workspace-Checks nach `DEVELOPMENT.md`,
Browser-Pruefung Desktop und Handy. Danach unabhaengiger Co-Review durch Sol
(`regeln/orchestrierung.md`, Abschnitt Schlussreview), Findings beheben. Dann
committen, pushen, mit `yep_nachbau.py` ausrollen, Einstellung auf beiden
Rechnern einschalten, Telegram-Meldung nach `CLAUDE.local.md`, Memory
`project_yep_cockpit_ein_stand` nachziehen.
