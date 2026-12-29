# Cockpit-Architektur

Stand: 25. September 2026

Ausgangsbasis der Cockpit-Serie:
`034026b9da89e60e09e2de2f034075b3e9f2eadc`

Basis dieses Umsetzungsschritts:
`413cde3ef397dc601891fae418643c0e50db3527`

## Ziel und Leitplanken

Dokumentlinks lassen den Chat offen und oeffnen eine separate Browseransicht.
Die klassische Oberflaeche bietet oben dauerhaft „Matrix“ als Rueckweg.
Vertrag: [Cockpit-Navigation](../../topics/cockpit-navigation.md).

Das Cockpit ist eine neue, ruhige Bedienoberflaeche fuer Joschas persoenlichen
Workflow. Es ersetzt nicht den Yep-Anywhere-Core und vorerst auch nicht die
bisherige Oberflaeche. Claude-/Codex-Integration, Sitzungslebenszyklus,
Streaming, Reconnect, Approvals, Queues und Provider-Kompatibilitaet bleiben
bei ihren heutigen Besitzern.

Die wichtigste Wartungsregel lautet:

> Das Cockpit darf neue Darstellung und neue Interaktion besitzen, aber keinen
> zweiten Session-, Transport- oder Provider-Core aufbauen.

Damit Upstream-Merges ueberschaubar bleiben, sollen fast alle Cockpit-Aenderungen
in neuen Dateien unter `packages/client/src/cockpit/` liegen. Beruehrungen des
bestehenden Clients bleiben auf wenige, benannte Integrationspunkte begrenzt.

## Bestehende Architektur

### Server

Der Server ist eine Hono-Anwendung. `packages/server/src/app.ts` montiert die
REST-, SSE- und WebSocket-Routen. `Supervisor` und ein `Process` pro Sitzung
besitzen Provider-Prozess, Queue, Approval-Fluss, Replay und Fan-out. Der
`EventBus` verteilt globale Aktivitaet wie Datei-, Prozess- und
Sitzungsaenderungen.

Fuer das Cockpit wichtige Folgerungen:

- Der Server ist die Autoritaet fuer Provider- und Sitzungszustand.
- Reconnect, Replay und Provider-Unterschiede duerfen nicht in der neuen UI
  nachgebaut werden.
- Neue Serverrouten sind nur zulaessig, wenn eine benoetigte, providerneutrale
  Operation ueber die vorhandenen Client-APIs wirklich nicht ausdrueckbar ist.
- Vorlesen ist bereits vorhanden: `TtsService`, `ttsChunking.ts` und
  `routes/tts.ts` stellen `/api/tts/status`, `/plan` und `/synthesize` bereit.
  Das Cockpit nutzt spaeter denselben Client-Controller in
  `packages/client/src/lib/readAloud.ts`.
- `/health/activity` (nur Zahlen, keine Sitzungsdaten) sagt den
  Ausroll-Waechtern (`yep_nachbau.py`) auf Mac und aihub, ob ein Neustart
  jetzt Arbeit abbrechen wuerde. `busy` zaehlt laufende Antworten, offene
  Fragen und Sitzungen, die nach aussen ruhen, aber noch Hintergrundarbeit
  besitzen (Hintergrund-Shells, Unteragenten, Sitzungs-Crons); `background`
  weist letztere einzeln aus. Grundlage ist dieselbe Pruefung, mit der der
  Server beim Beenden "is interrupting" meldet. Lange stumme, unbestaetigte
  Arbeit haelt einen Neustart nicht auf, sonst bliebe jedes Update haengen
  (05.12.2026: drei Ausrollvorgaenge am 03.12. hatten sechs Sitzungen
  mitten in Hintergrundarbeit abgebrochen).
- `GET /api/cockpit/runs` (`routes/cockpit-runs.ts`) liefert die
  Hintergrundlaeufe dieses Rechners fuer die Jetzt-Ansicht. Der Server
  startet und prueft nichts selbst: er liest nur die JSON-Datei aus
  `YEP_COCKPIT_RUNS_FILE`, die ein externer Schreiber (bei uns AI Worker,
  jede Minute) fuellt, und begrenzt sie auf 50 Eintraege. Ohne Variable
  antwortet die Route `configured: false` und der Block entfaellt; ein
  veralteter Stand (aelter als 5 Minuten) wird im Cockpit als solcher
  benannt. Das Cockpit holt fuer die wartenden und alle ungelesenen
  Sitzungen der letzten 24 Stunden den letzten Agententext ueber den
  vorhandenen Hover-Karten-Abruf (`refresh-preview`), weil die kompakte
  Sitzungsliste keinen Text traegt. Das geschieht auf Seitenebene, nicht nur
  in der Jetzt-Ansicht, nur bei stehender Verbindung und nach jeder neuen
  Runde erneut, auch wenn schon aelterer Text da ist (14.12.2026: eine
  Codex-Sitzung behielt sonst das "Next step" der Vorrunde und stand trotz
  "Nichts" auf "Braucht dich"; Claude verpasst seinen Live-Text bei einer
  Unterbrechung). Oeffnen einer Sitzung im Cockpit markiert sie sofort als
  gelesen (`useCockpitReadOnOpen`, haengt nur an der Route), wie eine Mail;
  eine spaetere Runde, waehrend sie offen bleibt, uebernimmt weiter die
  Engagement-Erkennung. Aus der Schlusszeile
  `Next step:` liest sie nur den festen Anfang (`core/outcome.ts`): "Nichts"
  heisst erledigt, "Abgebrochen" gescheitert, alles andere braucht den
  Nutzer; die beiden letzten ruecken ungelesen nach "Wartet auf dich". Ohne
  Zeile bleibt die Sitzung neutral. Eine Anbieter-Zusammenfassung (Recap)
  ersetzt den Text und damit auch die Einordnung. Die Kontingentzeile darunter nutzt den vorhandenen
  `useProviderSubscriptionUsage`-Abruf; Anbieter ohne Werte entfallen.
  "Frisch weitermachen" im Sitzungskopf ist die vorhandene Uebergabe als
  sichtbarer Knopf, nur nach einem Anbieterfehler, den ein neuer Versuch
  nicht behebt (Grund `unknown`, etwa zu langer Prompt; nicht bei Ratenlimit,
  Ueberlast, Netz- oder Serverfehler), oder ab 80 % Kontextnutzung, und nur,
  solange die Sitzung ruht. Die Kontingentzeile fragt ohne eigenen Timer neu,
  wenn die Ansicht nach zehn Minuten wieder sichtbar wird.
  "Wenn ruhig" in "Neue Sitzung" legt die Sitzung in die vorhandene Project
  Queue des Servers (`POST /api/projects/:id/queue`, Ziel `new-session`,
  gleiche Startwahl); sie startet, sobald im Projekt nichts mehr arbeitet.
  Dateien gehen nur mit einem Sofortstart. Die Jetzt-Ansicht zeigt die
  vorgemerkten Sitzungen ueber `useProjectQueues`, mit Entfernen (mit
  Rueckfrage), Wiederholen und Fortsetzen einer angehaltenen Warteschlange.

### Shared

`packages/shared` enthaelt providerneutrale Typen, Protokollwerte, Schemas und
reine Transformationslogik. Das Paket kennt weder React noch eine konkrete
Oberflaeche. Der experimentelle Simple-Client-Vertrag ist ein gutes Beispiel
fuer einen kleinen, explizit versionierten Vertrag, ist aber absichtlich
read-only und inhaltlich reduziert.

Fuer das Cockpit wichtige Folgerungen:

- Shared bleibt UI-frei.
- Ein neuer Shared-Typ ist nur dann sinnvoll, wenn Client und Server denselben
  neuen Drahtvertrag brauchen; reine View-Modelle bleiben im Cockpit.
- YA-Sitzungs-IDs bleiben die oeffentlichen IDs. Provider-native IDs werden
  nicht zu Navigations- oder Speicher-IDs des Cockpits.

### Client-Core

Der Client hat zwei Startpunkte: `main.tsx` fuer den lokalen Client und
`remote-main.tsx` fuer direkte beziehungsweise Relay-Verbindungen.
`App`/`RemoteApp` besitzen die querschnittlichen Provider fuer Authentifizierung,
Source Runtime, Summary Store, Inbox, Schema-Pruefung, Toasts und
Verbindungsstatus.

Die bisherige sichtbare App beginnt darunter in `NavigationLayout`. Dort
liegen Sidebar, Routenrahmen und die alten Seiten. Das ist die entscheidende
Naht: Eine neue Route kann dieselben Core-Provider benutzen, ohne das alte
Layout zu mounten.

Weitere tragende Grenzen:

- `SourceRuntimeContext` und die Source-Transport-Arbeit halten lokale,
  direkte und Relay-Verbindungen aus den Views heraus.
- Der `clientSummaryStore` besitzt source-gebundene Sitzungs- und
  Projektzusammenfassungen.
- Der Session-Detail-Store besitzt kanonischen, source-/project-/session-
  gebundenen Detailzustand. Token-schnelles Streaming und Scrollzustand bleiben
  aus Leistungsgruenden bei ihren spezialisierten Besitzern.
- `api/client.ts`, Session-Hooks und Aktionshelfer sind die heutigen Adapter zu
  REST, SSE und WebSocket. Das Cockpit soll sie hinter eigenen Ports aufrufen,
  statt ihre Implementierungsdetails ueber viele neue Komponenten zu verteilen.

### Bestehende Simple-Client-Vorschau

`/-/preview` ist bewusst eine kleine, unabhaengige, read-only Vorschau auf den
experimentellen Conversation-Vertrag. Sie beweist Multi-Source-Isolation und
eine reduzierte Darstellung, bildet aber Approvals, reichhaltige Tool Calls,
Dateien, Diffs, Queue/Steer und den vollen Composer nicht ab. Sie ist deshalb
kein ausreichendes Fundament fuer Joschas vollwertige Hauptoberflaeche.

## Entscheidung

Das Cockpit wird als **vertikale Feature-Insel im bestehenden
`@yep-anywhere/client`** gebaut:

```text
main.tsx / remote-main.tsx
  -> lazy CockpitPage                 einziger Routeneinstieg
     -> Cockpit-Kompositionswurzel    bindet vorhandenen Core an Cockpit-Ports
        -> Cockpit-Anwendungslogik    UI-unabhaengige View-Modelle/Aktionen
           -> Cockpit-Ports           kleine, stabile eigene Schnittstellen
        -> Cockpit-UI                 eigene Komponenten und CSS Modules

vorhandener Client-Core
  -> Transport, Auth, Stores, Session Detail, Aktionen, readAloud

Server / Shared
  -> unveraendert, solange vorhandene Vertraege ausreichen
```

Die opt-in Route ist `/cockpit`. Im Remote-Client existiert dieselbe Route
direkt und unter `/-/relay/:relayUsername/cockpit`. Sie laedt die
Cockpit-Seite ohne `NavigationLayout`; `App` beziehungsweise `RemoteApp`
stellen weiterhin Authentifizierung, Verbindung und die source-gebundenen
Core-Dienste bereit. Die bisherige Oberflaeche bleibt unter ihren bestehenden
Routen erreichbar und bleibt zunaechst der Standard.

### Erlaubte Abhaengigkeitsrichtung

- `cockpit/ui` darf React, Router, i18n, eigene Styles und Cockpit-View-Modelle
  verwenden.
- Die Cockpit-Kompositionswurzel darf gezielt vorhandene Hooks, Stores und
  Aktionshelfer importieren und in Cockpit-Ports uebersetzen.
- Bestehende Core-Module importieren keine Cockpit-UI. Ausnahmen sind nur die
  lazy Routenregistrierung und generische Routenklassifikation.
- Cockpit-Komponenten importieren keine Server- oder Provider-Klassen und
  lesen keine nativen Transcript-Dateien.
- Ein vorhandenes visuelles Bauteil wird nur wiederverwendet, wenn es bereits
  eine stabile, datenorientierte Komponentengrenze besitzt. Ganze alte Seiten
  oder das alte Layout werden nicht in das Cockpit eingebettet.

### Warum diese Trennung merge-freundlich ist

1. Der groesste Teil des Neubaus entsteht in einem neuen Verzeichnis. Upstream
   und Cockpit bearbeiten dadurch selten dieselben Zeilen.
2. Lokaler, direkter und Relay-Client behalten ihre erprobten Transport- und
   Authentifizierungswege. Es gibt keinen zweiten Reconnect-Stack, der mit
   Upstream auseinanderlaufen kann.
3. Die alte UI bleibt funktionsfaehig. Einzelne Cockpit-Pakete koennen landen,
   ohne einen Big-Bang-Umschaltpunkt zu erzwingen.
4. Wenn Upstream einen Hook oder Store umbaut, muss normalerweise nur der
   Cockpit-Adapter angepasst werden, nicht jede Cockpit-Komponente.

### Darstellungsgrenze aus Paket 2

Das Cockpit besitzt Light/Dark und seine Akzentfarben vollstaendig unter der
lokalen CSS-Module-Wurzel. Die semantischen Cockpit-Tokens veraendern weder die
globalen Bestands-Themes noch deren eingefrorene Stylesheets. `Auto` wird im
Cockpit gegen die Systempraeferenz zu Light oder Dark aufgeloest; die konkrete
Darstellung steht als `data-theme` und `data-accent` nur an der Cockpit-Wurzel.

Theme und Akzent liegen zusammen in einem versionierten browserlokalen Record
`yep-anywhere-cockpit-appearance`. Unbekannte Versionen oder Werte fallen auf
`Auto` und Blau zurueck. Nicht verfuegbarer oder voller Browser-Speicher darf
die Seite nicht verhindern; die Wahl gilt dann fuer den laufenden Tab.

Die Shell liest ihren Zustand direkt aus dem vorhandenen
`SourceTransportStatusSnapshot`:

- `ready` zeigt den Projekt- und Sitzungskatalog aus Paket 3;
- `connecting` und `reconnecting` zeigen Laden bei stabiler Geometrie;
- `disconnected` zeigt Offline;
- ein von einem Transportkanal gemeldeter Fehler zeigt den Fehlerzustand.

Damit entstehen keine zweite Verbindungslogik und kein zweiter Store. Desktop
verwendet eine feste Seitenleiste. Bis 700 Pixel fuehrt der Menuekreis in der
Kopfzeile zur Navigation im modalen Seitenmenue. Dessen sichtbare Hoehe folgt
der Bildschirmtastatur.

`SourceTransportStatusSnapshot` ist als Ganzes kein gueltiger React-Snapshot:
`getSnapshot()` darf bei jedem Aufruf ein neues Objekt liefern. Cockpit-Hooks
mit `useSyncExternalStore` abonnieren deshalb nur abgeleitete primitive Werte
oder eine anderweitig referenzstabile Projektion. Ein Regressionstest deckt den
Fall ab, dass jeder Snapshot-Aufruf ein frisches Objekt zurueckgibt.

### Kataloggrenze aus Paket 3

`useCockpitCatalog` ist die Kompositionsgrenze zwischen bestehendem Client-Core
und Cockpit-Katalog. Die vorhandenen Hooks `useProjects` und
`useGlobalSessionsFeed` laden kompakte Projekt- und Sitzungssummen in den
source-gebundenen Summary Store. Der reine Adapter unter `cockpit/core` formt
daraus Projektgruppen und Cockpit-Status; er besitzt weder Transport- noch
Transcript-Logik und speichert keine zweite Kopie der Daten.

Source-Identitaet ist Bestandteil jedes Projekt- und Sitzungsschluessels des
View-Modells. Gleiche Projekt- oder Sitzungs-IDs zweier Hosts kollidieren daher
nicht. Eine Sitzung verlinkt bis Paket 5 weiterhin auf ihre vorhandene
Bestandsroute, waehrend die neue read-only Detailansicht noch fehlt.

Innerhalb einer Projektgruppe stehen Favoriten zuerst. Danach uebernimmt das
Cockpit die vorhandene Reihenfolge aus `useSidebarSessionOrder`, statt eine
zweite Chronologie fuer dieselben Summary-Daten zu erfinden. Der Status ist
eine separate Projektion mit der Prioritaet Offline, Fehler, Freigabe/Frage,
aktiv und fertig.

Die Seitenleiste zeigt die geladenen Summary-Daten. Wenn der bestehende
Feed weitere Seiten kennt, nennt die UI diese Teilabdeckung und bietet
explizites Nachladen an. Die Suche fuehrt in die gemeinsame Titelsuche
und begrenzte Inhaltssuche aus Paket 4. In „Alle Sitzungen“ und „Projekte“
bleiben die Listenfilter fuer Projektnamen, Pfade, Anbieter und Modelle
erreichbar, soweit die jeweilige Liste sie enthaelt.

### Suchgrenze aus Paket 4

Die Cockpit-Suche aktiviert die vorhandene All-Sessions-Akquisition bei
geoeffneter Suchansicht oder bei einem Suchbegriff im Handy-Seitenmenue.
`useGlobalSessionsFeed` und der
source-gebundene Summary Store liefern den Katalog; `useContentSearch`,
`titleMatches` und die bestehenden Provider-/Server-Capabilities bleiben die
einzigen Besitzer von Titel- und begrenzter Inhaltssuche. Das Cockpit baut
weder einen Transcript-Cache noch einen Datei- oder Transcript-Scanner auf.

Der Eingabe-Draft gehoert unmittelbar der Suchansicht. Die weitergereichte
Suchprojektion laeuft als nicht dringende React-Aktualisierung, sodass Katalog-
und Treffer-Updates den sichtbaren Text nicht ersetzen. Ein source- und
needle-gebundener Entdeckungsrang haelt bestehende Sitzungsgruppen stabil;
spaetere Katalogseiten und Live-Treffer werden angehaengt. Eine ausgewaehlte
Gruppe bleibt ausgewaehlt, solange sie noch passt.

Die Tastaturauswahl folgt derselben stabilen Ergebnisreihenfolge. Pfeil runter
bewegt den Fokus aus dem Suchfeld auf die ausgewaehlte Gruppe, Pfeil hoch und
runter wechseln zwischen benachbarten Gruppen, und Pfeil hoch auf der ersten
Gruppe kehrt zum Suchfeld zurueck. Im Suchfeld selbst bleibt Pfeil hoch nativ.
Enter bleibt die native Link-Aktion; die Suche baut dafuer keine zweite
Navigationslogik.

Abdeckung ist Teil des View-Modells: laufende Katalogseiten, noch unbekannte
oder fehlende Server-Capability, title-only Provider, begrenzte/fehlerhafte
Transcript-Abdeckung und Katalogfehler bleiben sichtbar. Titel-only Suche
startet keine Inhaltsanfrage. Das bestehende offene Index-Gap und die
CI-Nachgeschichte werden dadurch nicht umgangen oder als geloest bezeichnet.

### Session-Detail-Grenze aus Paket 5

Cockpit-Sitzungen liegen unter
`/cockpit/projects/:projectId/sessions/:sessionId` und bleiben damit in der
Cockpit-Shell; ein eigener Link oeffnet weiterhin die unveraenderte
Bestandsansicht. Direkter und Relay-Client registrieren dieselbe lazy geladene
Route ohne `NavigationLayout`.

`useCockpitSessionDetail` ruft den vorhandenen `useSession`-Hook auf. Damit
bleiben Retain/Release des kanonischen Session-Detail-Stores, warmer
Ruecksprung, Pagination, Catch-up, Live-Stream und Reconnect bei ihren heutigen
Besitzern. Das Cockpit legt weder Transcript-Kopie noch eigenen
Reconnect-Zustand an. Der bestehende semantische
`buildSessionDetailRenderItems`-Adapter liefert stabile User-, Assistant-,
Thinking- und Statusobjekte; die Cockpit-Projektion filtert daraus nur die in
Paket 5 sichtbaren, read-only Zeilen. Tool Calls, Shell, Dateien und Diffs
bleiben im selben geladenen kanonischen Zustand und erhalten erst in Paket 6
ihre Cockpit-Darstellung.

Abgeschlossene Markdown-Antworten verwenden das bereits vom Server gelieferte
HTML-Augment. Waehrend eines Streams bleibt der Text eine guenstige lokale
Textdarstellung; kein Token wird in einen neuen breit abonnierten Cockpit-State
verschoben. Das Transcript folgt neuen Zeilen nur, solange der Leser am Ende
steht. Beim expliziten Nachladen aelterer Seiten bleibt die sichtbare Position
durch einen Hoehenausgleich erhalten; Reconnect zeigt den Status, behaelt aber
bereits geladene Zeilen sichtbar.

Abgeschlossene Durchgänge zeigt das Cockpit als Gespräch mit Prompt,
Faltzeile und fertiger Antwort ohne Thinking. Die Faltzeile zählt Schritte und
Zwischennachrichten. Ein Klick zeigt alle Einträge an ihrer ursprünglichen
Stelle und pausiert das Folgen, damit der Leser seine Position behält. Bei
einem Abbruch oder Ende ohne fertige Antwort trägt die Faltzeile eine Warnung.
Der letzte Schritt und die letzte Textnachricht bleiben in Originalreihenfolge
sichtbar. Schreibt der Nutzer während der Arbeit erneut, faltet das Cockpit den
vorherigen Abschnitt vollständig und zählt fehlgeschlagene, gestoppte und
unvollständige Schritte in der Faltzeile mit.

Bei laufender Arbeit steht unter dem Prompt ein kompakter Block. Er zeigt
Zustand, Schrittzahl, Dauer in Minuten und bis zu drei einzeilige
Werkzeugvorschauen mit Status. Die neueste Textnachricht, der noch ein Werkzeug
folgte, erscheint im Block auf höchstens zwei Zeilen. Der danach geschriebene
Antworttext erscheint als normale Nachricht. Thinking und der vollständige
Arbeitsweg erscheinen beim Aufklappen. Endet die Arbeit beim Hochscrollen,
bleibt der Block samt seinem Aufklappzustand erhalten, bis der Leser wieder ans
Ende springt oder scrollt. Beim Folgen übernimmt die normale Faltzeile.

Statusgrenzen, Kompaktierungsgrenzen, `AskUserQuestion`, `ExitPlanMode` und auf
Eingabe wartende Schritte bleiben sichtbar. Freigaben und Rückfragen sind
weiter im Eingabebereich bedienbar, auch wenn der Prozess als ruhend gemeldet
wird. Direkt zugestellte Zwischenfragen mit Antwortmöglichkeiten und wichtige
Hinweise bleiben auch bei weiteren Schritten und nach Abschluss im Gespräch
sichtbar. Für diese Nachrichten gilt der
[Vertrag zur asynchronen Zustellung](../../topics/provider-output-contract.md#asynchronous-codex-questions).
Eine `task_notification` einer Hintergrundaufgabe beginnt einen eigenen
Durchgang, wenn davor bereits eine fertige Antwort stand. Das gilt auch für
Text, den der Provider in der Nutzerrolle einschiebt (`isMeta`, etwa die
Anleitung eines geladenen Skills). Solcher Text erscheint nicht als Prompt.
Statusgrenzen und Kompaktierungsgrenzen zählen für diese Abgrenzung nicht.
Die Providergrenzen markieren benachbarte Einträge (`turnStart`,
`turnAborted`).

Faltung ist eine reine Projektion (`core/turnFold.ts`) über die kanonischen
Einträge. Vorlesen, Kurzbefehle und Suche sehen alle Einträge. Der
Aufklappzustand gilt nur für die geöffnete Sitzung und bleibt beim Nachladen
einer älteren Seite erhalten. Eine abgeschlossene Faltzeile verwendet bei einer
Antwort die ID ihres letzten Textsegments. Beim Nachladen ist der erste
sichtbare kanonische Eintrag der Anker. Besteht die sichtbare Arbeit nur aus dem
Live-Block, steht dessen ursprünglicher Eintrag für ihn. Eine ältere Seite gilt
als angekommen, sobald vor dem Anker mehr kanonische Einträge stehen als beim
Start der Anfrage.

Vorlesen ruft direkt den bestehenden appweiten Controller in `readAloud.ts`
auf. Dessen Token stellt weiterhin genau eine Wiedergabe fuer alte und neue UI
sicher; Start, Chunk-Prefetch und Stop verwenden unveraendert `/api/tts/plan`
und `/api/tts/synthesize`. Stop loest nun auch die interne Warteoperation der
abgebrochenen Audiowiedergabe auf, damit kein offenes Wiedergabe-Promise
zurueckbleibt. Ein fehlgeschlagener Plan-, Synthese- oder Wiedergabeschritt
bleibt am Token des ausloesenden Cockpit-Knopfs sichtbar und kann dort erneut
gestartet werden; Stop oder der naechste Start loescht diesen Fehlerzustand.
Die klassische Ansicht hat keinen Vorleseknopf mehr (26.12.2026).

Der Cockpit-Vorleseknopf einer Antwort wechselt wie in PocketClaude: Waehrend
der Vorbereitung bricht er ab, waehrend der Wiedergabe pausiert er, eine
pausierte Wiedergabe setzt er an derselben Stelle fort. Eine Pause waehrend
ein Chunk noch laedt, haelt diesen Chunk an; Fortsetzen zwischen zwei Chunks
spielt den beendeten Chunk nicht erneut. Das automatische Vorlesen spielt unter
dem Schluessel der Antwortzeile, damit deren Knopf auch diese Wiedergabe
anzeigt und pausieren kann.

Automatisches Vorlesen ist ein Schalter pro Sitzung im Drei-Punkte-Menue
der Sitzungskopfzeile, wie der Pro-Chat-Schalter in PocketClot.
Er ist standardmaessig aus, wird pro Geraet und Sitzung im `localStorage`
gemerkt (hoechstens 200 Sitzungen) und folgt einer neuen Sitzung von ihrer
vorlaeufigen auf die echte Sitzungs-ID. Solange er an ist, traegt der Menueknopf
einen Punkt. Er wirkt nur, waehrend die Sitzung im Cockpit geoeffnet ist:
Endet dort ein Durchgang, also wechselt die Sitzung von arbeitend (hier, in
einem anderen Programm oder auf Eingabe wartend) zu ruhend, liest der
gemeinsame Controller die letzte Provider-Nachricht der dann letzten
Transcript-Zeile vor, sofern diese eine fertige, nicht abgebrochene Antwort
mit Text ist und nicht schon vor Beginn des Durchgangs dastand. Fruehere
Nachrichten, die das Cockpit in dieselbe Antwortzeile gruppiert, bleiben
ungelesen. Weil Ruhezustand und Transcript getrennt eintreffen, muss die
Antwort 1,5 Sekunden unveraendert bleiben, bei Arbeit in einem anderen
Programm 8 Sekunden, denn dessen Durchgang wirkt schon zwischen einem
fertigen Zwischentext und dem naechsten Werkzeugaufruf ruhend. Kommt die
Antwort spaeter als 15 Sekunden nach dem Ruhezustand, wird sie nicht mehr
vorgelesen. Zwischentexte, ein Ende auf einem Werkzeugaufruf, gestoppte oder
per `turn_aborted` abgebrochene Durchgaenge, ein Durchgang nach dem
Stop-Knopf des Cockpits und beim Oeffnen bereits vorhandene Antworten werden
nie automatisch vorgelesen; ein Durchgang, dessen Beginn vor dem ersten Laden
des Transcripts lag, ebenfalls nicht. Ausschalten stoppt eine laufende
Wiedergabe. Verweigert der Browser die Wiedergabe ohne vorherige Bedienung
der Seite, zeigt der Vorleseknopf der Antwort den Fehlerzustand und kann dort
erneut gestartet werden.

Abgeschlossene Assistant-Antworten bieten daneben eine Cockpit-eigene
Kopieraktion fuer den bereits projizierten, unveraenderten Antworttext. Sie
verwendet die vorhandene Clipboard-Hilfe, besitzt nur lokalen Rueckmeldestatus
und fuehrt weder eine zweite Markdown-Projektion noch Transcript-Zustand ein.
User-Prompts verwenden dieselbe lokale Aktion und kopieren den bereits
projizierten Prompttext, ohne eine Prompt-History zu fuehren oder den
Composer-Draft zu veraendern.

Bilder im Antworttext (03.12.2026): Lokale Bildlinks einer Antwort, etwa
`![Login](</absoluter/pfad/login.png>)`, erscheinen im Cockpit sofort
aufgeklappt auf Chatbreite; Tippen oeffnet das vorhandene Bild-Modal.
`CockpitMarkdown` nutzt dafuer `useLocalMediaInlinePreviews` mit
`imagesExpanded` und fuer Klicks auf Bild und Bildlink `useLocalResourceClick`
der klassischen Ansicht, ohne eigenen Loader. Andere Links behalten ihr
Cockpit-Verhalten. Eigene Anhaenge bekommen bewusst keine Vorschau. Den
Agenten sagt das derselbe Hinweis wie fuer Grafiken
(`cockpitVisualizations`), der sie auch von sich aus kleine Grafiken bauen
laesst ([Agent-Kontext](../../topics/agent-context-injection.md#cockpit-visualization-hint)).

### Werkzeugdarstellungs-Grenze aus Paket 6

Tool Calls bleiben Teil derselben kanonischen `RenderItem`-Folge wie Text und
Thinking. Eine reine Cockpit-Projektion formt jeweils nur einen Tool Call in
kompakte Shell-, Datei- oder generische Darstellungsdaten um; sie scannt weder
die Sitzung noch fuehrt sie Providerlogik aus. Die bekannte Alias-Normalisierung
fuer Bash, Edit und weitere Werkzeuge wird wiederverwendet.

Shell-Karten zeigen im geschlossenen Normalzustand nur Werkzeug, Kurzfassung und
serverbeobachteten Status. Befehl, Ausgabe, Fehlerausgabe und Exit-Code liegen
im explizit geoeffneten Detail. Edit/Write-Karten lesen vorhandene strukturierte
Hunks, Multi-Datei-Angaben und Raw-Patches in eine begrenzte Cockpit-Diff-
Projektion; die Dateiauswahl ist lokaler Ansichtsstatus und keine zweite
Datei- oder Git-Quelle. Unbekannte Provider-Tools werden nicht erraten: Name,
Input und Ergebnis bleiben als laengenbegrenzter, von React escaped dargestellter
Text sichtbar. Server, Shared-Vertrag und Bestandsrenderer bleiben unveraendert.
Wenn dieselbe Dateiaenderung strukturiert und als Raw-Patch vorliegt, hat die
strukturierte Darstellung Vorrang; Zeilen und Statistik werden nicht doppelt
gezaehlt. Alle Cockpit-eigenen Werkzeugtexte besitzen deutsche und englische
Katalogwerte.
Shell-Befehl, Standard- und Fehlerausgabe sowie die begrenzten Textdaten
unbekannter Werkzeuge erhalten lokale Kopieraktionen. Sie kopieren genau die
bereits projizierte Anzeige, besitzen nur voruebergehenden Rueckmeldestatus und
veraendern weder Tool-Daten noch Transcript-Zustand.
Die Datei-Diff-Ansicht bietet dieselbe lokale Aktion fuer die ausgewaehlte
Datei. Sie serialisiert ausschliesslich die bereits begrenzt projizierten
Hunk-, Kontext-, Plus- und Minuszeilen samt Markern; ein Dateiwechsler erzeugt
eine neue lokale Rueckmeldungsinstanz und kann keinen Erfolg der vorigen Datei
anzeigen.
Auf Mobilbreite trennt der Dateikopf den umbrechenden vollstaendigen Pfad von
Statistik und Kopieraktion. Dadurch bleibt die Datei identifizierbar und das
Kopierziel ohne Praezisionstap erreichbar; die Desktop-Anordnung bleibt eine
kompakte Zeile.

### Diktieren im Composer

Das Mikrofon am Eingabefeld nimmt per `MediaRecorder` auf und schickt
die fertige Aufnahme ueber den bestehenden `/api/speech/transcribe` an das
Server-Backend `ya-groq` (Groq Whisper, Schluesselpool aus
`YEP_STT_GROQ_API_KEY_FILES`). Der Knopf erscheint nur, wenn der Server
`ya-groq` in `voiceBackends` meldet; ohne Schluessel gibt es keine tote
Bedienung. Das gilt fuer die offene und fuer die neue Sitzung. Waehrend
der Aufnahme zeigt das Mikrofon einen gruenen Kern mit zwei pulsierenden
Ringen. Ein Tipp beendet die Aufnahme und setzt das Transkript an der zuletzt
bekannten Cursorposition ein, sonst ans Ende. Langes Druecken auf das
Mikrofon (500 ms per Touch oder Stift, 750 ms per Maus) oder Escape
am fokussierten Mikrofon oder Eingabefeld verwirft die Aufnahme ohne
Transkription. Am Handy bleibt der Fokus nach dem Einsetzen erhalten.

Der primaere Pfeil beendet die laufende Aufnahme und haengt den gesprochenen
Text an die aktuelle Eingabe an. Er uebergibt beides mit den Anhaengen direkt
an die normale Aktion (Senden, Lenken, gegebenenfalls Einreihen oder in der
neuen Sitzung Starten). Solange ein Anhang der offenen Sitzung noch auf den
Upload wartet, ist der Pfeil gesperrt. Dateien fuer die erste Nachricht werden
vor der Sitzungserstellung hochgeladen. Waehrend der Transkription sind
der primaere Pfeil und das Einreihen per Uhr oder Strg/Befehl+Enter gesperrt.
Tippen bleibt jederzeit moeglich. Kommt das Transkript nach einem Wechsel
der geoeffneten Sitzung an, wird es an deren gespeicherten Entwurf
angehaengt. Das gilt auch, wenn der Pfeil die Aufnahme beendet hat.

Scheitert die Transkription, erscheint ein Fehler mit Wiederholungsaktion.
Die Wiederholung setzt das Transkript zur Kontrolle ins Feld. Nach einem
Sendefehler steht das Transkript im Entwurf. Bei einer leeren Aufnahme oder
einem leeren Transkript zeigt der direkte Pfeil einen Hinweis und behaelt
den Entwurf. Mac- und Android-App geben das
Mikrofon nur der eigenen HTTPS-Herkunft frei. Code: `useCockpitDictation.ts`.

### Composer-Grenze aus Paket 7

Der Cockpit-Composer bleibt ein Blatt unter derselben
`useCockpitSessionDetail`-Kompositionswurzel. Der Hook `useSession` wird daher
nur einmal pro geoeffneter Cockpit-Sitzung aufgerufen; sein kanonischer
Session-Zustand liefert Ownership, Prozesszustand, Pending-Echos und die
serverautoritative Deferred Queue. Das Cockpit besitzt nur den unmittelbar zu
bestaetigenden Texteingabe-Draft, Upload-Fortschritt und lokale Karten-Zustaende.

Direktes Senden, Steer und Queue verwenden die vorhandenen `resumeSession`-
beziehungsweise `queueMessage`-Aktionen und deren `deliveryIntent`. Wenn ein
Provider keine aktuelle Runde lenken kann, behauptet die UI das nicht, sondern
bietet Queue als Primaeraktion an. Attachments laufen durch denselben
source-gebundenen Transport und denselben Bild-Resize-/Upload-Helfer wie die
bisherige Oberflaeche; Fehler, Abbruch und Wiederholung bleiben pro Datei lokal
sichtbar, bis der Server einen Upload bestaetigt hat.

Der Draft ist source- und session-gebunden browserlokal gespeichert. Diese
kleine versionierte Grenze kann Paket 9 spaeter um Prompt-History erweitern,
ohne die Sendelogik oder den kanonischen Session-Store zu veraendern.
Modell und Denkstufe lassen sich bei „Neue Sitzung“ und im Uebergabedialog
unter „Mehr“ waehlen. In der offenen Sitzung zeigt die Sitzungsinfo beide
Werte an. Folge-Nachrichten verwenden die Denkstufe des Prozesses. Beim
Fortsetzen stellt der Server die gespeicherte Denkstufe und ihre
Anzeigeoption wieder her.

Source, Projekt und Sitzung bilden zugleich die React-Identitaet des Composers.
Ein Kontextwechsel demontiert deshalb seinen lokalen Draft-, Fehler- und
Attachment-Zustand, bricht laufende Uploads ab und laedt erst danach den Draft
des neuen Kontexts. Spaete Upload-Ergebnisse duerfen nicht in eine andere
Sitzung uebernommen werden.

Die Enter-Taste folgt derselben Eingabegrenze wie der bestehende Composer: Nur
ein unveraendertes, einmaliges Enter auf einem Desktop-Eingabegeraet sendet;
`Strg/Befehl+Eingabe` reiht den Draft ausschliesslich dann ein, wenn Queue
verfuegbar ist. IME-Komposition, gehaltenes Enter, andere Zusatztasten und
primaere Touch-Eingabe bleiben Texteingabe und koennen keinen Draft
versehentlich abschicken.

Datei-Paste und Drag-and-drop enden an derselben Attachment-Grenze wie der
Dateiauswahldialog. Der Cockpit-Composer nimmt dabei nur echte Dateiobjekte aus
Zwischenablage oder Drop an; normaler Text-Paste bleibt native Texteingabe und
beliebiges Clipboard-HTML wird nicht als Anhang interpretiert. Upload,
Bildverkleinerung, Fortschritt, Abbruch und Wiederholung bleiben Besitzer der
vorhandenen Composer-Pipeline.

Das Formular „Neue Sitzung“ nimmt Dateien fuer die erste Nachricht ueber
Bueroklammer, Drag-and-drop auf das ganze Formular und Datei-Paste an
(Joscha 21.10.2026). Bis zum Start bleiben sie nur im Browser, weil Uploads den
Ordner der Sitzung brauchen. Mit Dateien startet das Formular wie die klassische
Oberflaeche zweistufig: Sitzung ohne Nachricht anlegen, Dateien ueber denselben
Upload-Helfer samt Bildverkleinerung hochladen, dann die erste Nachricht mit den
Anhaengen senden. Alle drei Schritte laufen ueber den Rechner, der beim Start
aktiv war, auch wenn die Ansicht inzwischen den Rechner wechselt. Ein Upload,
der 30 Sekunden keine Bytes bewegt, gilt wie im Sitzungs-Composer als
gescheitert. Schlaegt ein Upload fehl, bleibt das Formular mit Text und Dateien
stehen und zeigt den Fehler; die angelegte, leere Sitzung wird nicht
wiederverwendet. Reiht ein ausgelasteter Rechner das Anlegen nur ein, zieht das
Formular die Anfrage zurueck und meldet „Server beschaeftigt“, statt ohne
Sitzung hochzuladen. Ohne Dateien bleibt es beim einstufigen Start.

Abgeschickte Nachrichten, die der Provider noch nicht uebernommen hat, bleiben
am Ende des Verlaufs sichtbar (Joscha 02.10.2026): Pending-Echos als
„Wird gesendet …“, Eintraege der Deferred Queue als „In der Warteschlange“ mit
ihrer Position in der eigenen Spur, geduldige Eintraege als „Wartet auf eine
ruhige Pause“ mit eigener Zaehlung, YA-Befehle ohne Position als „Laeuft nach
der aktuellen Runde“ (`/clearloop` mit Fortschritt) und nach einem Neustart
pausierte Eintraege als angehalten. Nur gezaehlte Anhaenge erscheinen als
Anzahl. Die Eintraege stehen blass und gestrichelt unter der Arbeitszeile, in
Reihenfolge und Spurregeln der bisherigen Ansicht
(`buildComposerTailDisplayRows`). Sobald der Server die
Nachricht zustellt, verschwindet der blasse Eintrag mit dem Queue-Abgleich von
`useSession`, und das Echo erscheint als normale Nutzernachricht. Das Cockpit
haelt dafuer keine eigene Queue-Kopie; Abbrechen, Bearbeiten und Steer
einzelner Queue-Eintraege bleiben vorerst in der bisherigen Ansicht.

### Aufmerksamkeits-Grenze aus Paket 8

`useSession` bleibt Eigentuemer der jeweils aktuellen `pendingInputRequest`.
Das Cockpit projiziert genau diese Anfrage in eine Approval- oder Fragekarte;
strukturierte Claude-, Codex- und providerneutrale Fragen werden dabei nur in
ein lokales View-Modell mit stabilen Frage-IDs, Optionen und Mehrfachauswahl
uebersetzt. Unbekannte Anfragearten bleiben als Approval mit escaped
Eingabedetails sichtbar, ohne Anbieterbedeutung zu erraten.

Accept, Reject und Antworten rufen unveraendert `respondToInput` auf. Ein
Doppelklick startet nie eine zweite Anfrage. Erfolg wird erst nach
Serverbestaetigung angezeigt; HTTP 400 gilt als veraltete Anfrage und loest
eine begrenzte Aktualisierung der aktuellen Serveranfrage aus. Andere Fehler
bleiben an der Karte sichtbar und lassen die Eingabe fuer einen erneuten
Versuch bestehen. Freitextantworten, insbesondere als geheim markierte, leben
nur im lokalen Komponentenzustand und werden nicht browserlokal gespeichert.

Dieser lokale Karten- und Stop-Zustand ist an Source, Projekt und Sitzung
gebunden. Ein Kontextwechsel demontiert ihn auch dann, wenn zwei Hosts dieselbe
Anfrage- oder Prozess-ID verwenden; Auswahl, Freitext und Rueckmeldungen duerfen
nicht in den naechsten Kontext uebernommen werden.

Transcript-Projektion ist auch im Cockpit nicht-dringende React-Arbeit. Live-
Anhaenge und Tail-Aktualisierungen duerfen deshalb ueber einen verzoegerten
Snapshot laufen, waehrend Status, Freigaben, Composer und Stop auf dem aktuellen
Session-Zustand bleiben. Praefixwechsel werden davon ausgenommen: Nachladen
aelterer Seiten, Trimming und ein ersetzter Sitzungskontext muessen gemeinsam
mit ihrer Scrollanker- beziehungsweise Identitaetskorrektur synchron sichtbar
werden.

Innerhalb eines spaeter dargestellten Tail-Snapshots werden die stabilisierten
RenderItems zugleich auf unveraenderte Cockpit-Zeilenidentitaeten abgebildet.
React kann dadurch alte User-, Assistant-, Werkzeug- und Grenzzeilen auslassen,
statt deren DOM bei jedem Live-Anhang erneut zu versoehnen; geaenderte
RenderItems erzeugen weiterhin neue Zeilenobjekte.

Ab zweihundert semantischen Cockpit-Zeilen begrenzt zusaetzlich die vorhandene
gemessene Transcript-Fensterung die wirklich gemountete Menge. Das Cockpit
uebergibt ihr nur stabile Zeilenschluessel und bleibt ansonsten Besitzer seiner
Darstellung; kanonische Eintraege werden weder abgeschnitten noch in einen
zweiten Store kopiert. Gemessene Platzhalter erhalten die Scrollgeometrie, und
ein Pagination-Anker wird bis zur Lesepositionskorrektur explizit im Fenster
gehalten. Diese Grenze umfasst nur das Transcript: Sitzungskopf, Freigaben,
Composer und Stop bleiben dauerhaft gemountet und direkt bedienbar.
Eine Zeile mit mehreren Thinking- oder Werkzeug-Aufklappern bleibt dabei so
lange als sparse Insel gemountet, wie mindestens einer dieser Aufklapper offen
ist. Das Schliessen eines Geschwister-Aufklappers darf einen noch offenen
Detailbereich weder demontieren noch seinen lokalen Offen-Zustand verlieren.

Interrupt/Stop steht waehrend eines stoppbaren Durchgangs rechts in der
Arbeitsanzeige oberhalb des Composers. Die Schaltflaeche verwendet
zuerst den vorhandenen sanften Interrupt und faellt bei fehlender Unterstuetzung
oder Fehler auf den vorhandenen verifizierten Prozessabbruch zurueck. Nur ein
bestaetigter Abbruch setzt lokalen Besitz und Prozesszustand zurueck; bei einem
angenommenen sanften Interrupt bleibt das naechste Serverereignis die
Zustandsautoritaet. Der Knopf liegt ausserhalb der nicht dringenden
Transcript-Projektion, damit eine schnelle Nachrichtenfolge ihn nicht
verdraengt.

Reconnect ist nur ein erklaerter Kartenzustand und baut keine zweite Queue.
Lokal behandelte Tastenereignisse werden vom globalen Cockpit-Dispatcher
respektiert, sodass Escape in einer Frage oder Freigabe nicht zugleich Stop
ausloest. Der Dispatcher findet die Stop-Aktion ausschliesslich ueber ihren
semantischen `aria-keyshortcuts`- beziehungsweise Cockpit-Datenvertrag und
fuehrt selbst weder Interrupt noch Rueckfalllogik aus.

### Organisationsgrenze aus Paket 9

Favoriten bleiben vorhandene serverseitige Session-Metadaten. Das Cockpit
schreibt `starred` ueber den source-gebundenen Transport auf die bestehende
Metadatenroute und meldet den bestaetigten Wert danach an denselben Summary-
Store, aus dem Katalog und Suche lesen. Bis zur Serverbestaetigung bleibt die
sichtbare Markierung unveraendert. Lehnt ein aelterer Server die Operation ab,
zeigt das Cockpit einen Rueckfallhinweis und behauptet keinen Erfolg.

Gespeicherte Cockpit-Ansichten sind ein versionierter browserlokaler Record.
Jede Source besitzt eine eigene Liste aus Suchtext und Favoritenfilter; gleiche
Session-IDs verschiedener Hosts teilen dadurch weder Auswahl noch lokale
Organisation. Beim Entfernen eines gespeicherten Hosts werden dessen Ansichten
und Prompt-Verlauf mit entfernt, waehrend andere Sources erhalten bleiben.

Der bereits in Paket 7 angelegte Prompt-Verlauf ist nun Version 2. Alte
Version-1-Eintraege werden beim Lesen mit einem Nutzungszaehler migriert;
unbekannte Versionen fallen leer und ohne Auswirkung auf den Composer zurueck.
Erfolgreich gesendete Prompts werden source-gebunden, dedupliziert und begrenzt
gespeichert. Die UI kann letzte und haeufige Prompts nur in den Draft
uebernehmen; sie sendet nie durch Auswahl eines Verlaufswerts.

Der Prompt-Verlauf ist eine lokale, nicht-modale Dialoggrenze ueber dem
Composer. Escape wird dort abgefangen, schliesst nur den Verlauf und stellt den
Fokus am Ausloeser wieder her. Solange der nicht-modale Dialog offen ist, gilt
diese Escape-Grenze dokumentweit auch nach einem Fokuswechsel aus dem Panel;
die Taste darf in diesem Zustand nicht den globalen Stop-Shortcut erreichen.
Ein Pointer-Klick ausserhalb schliesst den Verlauf, laesst den Fokus aber beim
bewusst angeklickten Ziel.

Die Verlaufssuche ist reiner lokaler Ansichtsstatus. Sie filtert die bereits
geladenen, source-gebundenen Eintraege unmittelbar und startet weder Storage-
noch Netzarbeit pro Tastenanschlag. Beim Oeffnen erhaelt das Suchfeld den Fokus;
Pfeil runter wechselt zum ersten sichtbaren Verlaufseintrag. Innerhalb der
gefilterten Liste bewegen Pfeil hoch und runter den Fokus zeilenweise; Pfeil
hoch auf dem ersten Eintrag kehrt zum Filter zurueck. Auswahl, Entfernung und
Escape behalten die bestehenden Dialoggrenzen.

### Shortcut- und Mobilgrenze aus Paket 10

Die Cockpit-Shell besitzt genau einen dokumentierten Keyboard-Dispatcher. Er
verwendet nur browserneutrale Einzeltasten ausserhalb editierbarer Felder:
`/` oeffnet die globale Suche, `N` die neue Sitzung, `R` fokussiert den
Composer, `G S` und `G P` navigieren zu Sitzungen beziehungsweise Projekten,
und `?` oeffnet die sichtbare Uebersicht. Browserbefehle mit Strg, Befehl oder
Alt bleiben unangetastet. Im Composer ist nur die ausdrueckliche
`Strg/Befehl+Eingabe`-Aktion fuer Queue zusaetzlich aktiv; normale Eingabe und
IME-Komposition bleiben lokale Editorereignisse.

Die sichtbare Uebersicht ist eine modale Fokusgrenze: Sie nimmt den Fokus beim
Oeffnen, haelt Tab-Navigation im Dialog und gibt den Fokus nach Escape,
Schliessen oder Hintergrundklick an ihren Ausloeser zurueck. Bei einem
Tastaturaufruf ist das konkret das zuvor fokussierte Cockpit-Element; wurde es
inzwischen entfernt, dient der sichtbare Navigationsknopf als Rueckfall. Die
globale Suche verwendet dieselbe Regel. Die verdeckte Cockpit-Oberflaeche
bleibt dadurch nicht versehentlich per Tastatur bedienbar. Navigation und
Arbeitsbereich tragen waehrenddessen die native `inert`-Grenze; sie sind damit
auch fuer assistive Technik und programmatischen Fokus nicht erreichbar. Die
Grenze wird vor der Fokus-Rueckgabe entfernt.

Eine bewusste Navigation aus der globalen Suche beendet diese Rueckgabe. Die
Navigationsziele schliessen die Suche, verwerfen den gespeicherten
Fokusursprung und lassen den Fokus auf dem aktivierten Ziel, solange es beim
Routenwechsel erhalten bleibt.

`Escape` adressiert den serverautoritativen Stop-Knopf aus Paket 8 ueber dessen
semantischen `aria-keyshortcuts`- beziehungsweise Cockpit-Datenvertrag. Die
Shortcut-Schicht fuehrt selbst keinen Interrupt aus und baut daher weder
Pending-/Fehlerzustand noch Provider-Fallback ein zweites Mal nach. Ohne eine
aktive, bedienbare Stop-Aktion wird `Escape` nicht konsumiert.

Auf schmalen Viewports besitzt die Cockpit-Wurzel die sichtbare
`VisualViewport`-Geometrie. Resize- und Pan-Aenderungen durch Browserleiste oder
Bildschirmtastatur aktualisieren nur Hoehe und oberen Versatz der Shell.
Composer und Seitenmenue bleiben innerhalb der sichtbaren Hoehe. Transcript,
Katalog und Suche behalten ihre jeweils eigenen Scrollbereiche. Mobile Cockpit-Overlays werden ebenfalls innerhalb dieser gemessenen
Wurzel positioniert: Die Shortcut-Hilfe deckt nur den sichtbaren Ausschnitt ab,
und der Prompt-Verlauf oeffnet sich vom Composer aus nach oben, statt sich am
durch die Bildschirmtastatur verdeckten Layout-Viewport auszurichten. Fehlt die
API, bleibt `100dvh` der reine CSS-Fallback. Safe-Area-Insets werden weiterhin
genau an Navigation und Composer angewendet.

Die erste `VisualViewport`-Messung ist dabei nur die Ausgangslage und noch kein
Tastatursignal. Manche mobile Browser und Capture-Umgebungen melden beim Laden
eine deutlich kleinere sichtbare Hoehe als `window.innerHeight`, obwohl keine
Bildschirmtastatur offen ist. Die Shell fuellt in diesem Zustand den
Layout-Viewport; erst eine spaetere Verkleinerung gegen die gemerkte sichtbare
Ausgangshoehe schaltet auf die Tastaturgeometrie um. Damit bleibt die untere
Navigation am tatsaechlichen Bildschirmrand, ohne den Composer bei einer echten
Tastatur zu verdecken.

Das Dokument selbst scrollt nie, auch nicht seitwaerts (19.10.2026):

- Mit Maus oder Trackpad (`hover: hover` und `pointer: fine`) haben `html` und
  `body` unter dem Cockpit `overscroll-behavior: none`. Ohne das liess WebKit
  in der Mac-App (WKWebView) die ganze Seite beim Ueberscrollen ausserhalb
  eines Scrollbereichs federn, und sie blieb um bis zu ~160 px nach unten
  verschoben haengen, bis die App neu startete. Touchgeraete behalten
  Pull-to-Refresh.
- Antworttext im Transcript (Markdown und Klartext) bricht lange Links und
  Pfade mit `overflow-wrap: anywhere` um. Ein einziger langer Link machte den
  Transcript am Handy breiter als den Bildschirm, sodass sich der ganze Verlauf
  seitwaerts schieben liess. Tabellen beruecksichtigen bei der Spaltenbreite
  ganze Woerter und richten Zellen oben aus. Sehr lange Links und Pfade in
  Zellen koennen weiterhin umbrechen. Breite Tabellen und Codebloecke lassen
  sich innerhalb der Antwort seitwaerts scrollen.

### Globale Codex-Update-Anzeige auf Cockpit-Routen

Der bestehende appweite `CodexUpdatePrompt` bleibt fuer alle bisherigen Routen
unveraendert modal. `App` klassifiziert lediglich direkte und Relay-Cockpit-
Pfade und unterdrueckt den Dialog dort. Im Cockpit liest eine kleine lokale
Anzeige denselben `useServerSettings`-/`useCodexUpdateStatus`-Vertrag und den
gemeinsamen browserlokalen Gesehen-Tag. Sie installiert selbst nichts: „Update
ansehen“ fuehrt in die bisherige Einstellungsroute, wo der unveraenderte Dialog
die vorhandene Update-Aktion anbietet; „Spaeter“ markiert genau diese Version
wie bisher als gesehen.

Der dafuer ausserhalb von `packages/client/src/cockpit/` benoetigte
Erweiterungspunkt bleibt auf die reine Pfadklassifikation in
`cockpit/core/navigation.ts`, die optionale Unterdrueckung am bestehenden
Dialog und die gemeinsam genutzte Local-Storage-Hilfe begrenzt. Server,
Shared-Protokoll, Update-Installation und alte Oberflaeche werden nicht
veraendert.

### Runde 2: Aktivitaet, Seitenleiste und Listenansichten (25.09.2026)

**Fremde Aktivitaet.** Eine Sitzung, die ein anderes Programm betreibt (ein
Claude-Code-Terminal oder ein zweiter YA-Server), sieht YA nur ueber die
Transcript-Datei: `owner: "external"` gilt etwa 30 Sekunden nach dem letzten
Schreiben (`topics/session-ownership.md`). Das Cockpit zeigt diesen Zustand
jetzt als eigenen Status „Arbeitet in anderem Programm“ in Liste und Kopf und
mit einer ruhigen Arbeitszeile am Ende des Verlaufs. Waehrend eines langen
Befehls schreibt das andere Programm nichts, die Eigentuemerschaft faellt auf
`none` zurueck. `core/activity.ts` ueberbrueckt diese Stille nur fuer die
geoeffnete Sitzung: ein unbeantworteter Werkzeugaufruf der letzten, nicht
abgeschlossenen Runde, der juenger als 30 Minuten ist, gilt weiter als Arbeit.
Fuer die Liste (ohne Verlauf) fragt der Server seit 01.10.2026 beim Ablauf der
30 Sekunden Claudes Prozess-Statusdateien
(`<CLAUDE_CONFIG_DIR>/sessions/<pid>.json`, `status: "busy"`) ab
(`server/src/supervisor/claudePeerStatus.ts`). Meldet ein lebender Prozess mit
passender Startzeit „busy“, bleibt die Sitzung extern und traegt
`ownership.working: true`; `core/catalog.ts` zeigt sie dann unabhaengig von der
Zwei-Minuten-Frische gruen. Codex-Laeufe anderer Programme haben keine solche
Datei und zeigen in der Stille weiter „Nichts laeuft“.

Der Server markiert beim Lesen jeden Werkzeugaufruf ohne Ergebnis als
verwaist, auch den gerade laufenden. Das Cockpit projiziert die aktuelle Runde
deshalb mit `activeToolApproval: true` und entscheidet in der Werkzeugzeile
anhand des Sitzungszustands zwischen „Laeuft“ und „Kein Ergebnis“. Server,
Shared-Projektion und alte Oberflaeche bleiben unveraendert.

**Statusfarben.** `core/statusLed.ts` bildet Listenstatus und Sitzungszustand
auf eine Farbsprache ab: grau ruht, gruen arbeitet (auch extern), gelb wartet
auf den Nutzer (Freigabe oder Frage), rot Fehler, grauer Ring keine Sicht
(offline oder Neuverbindung). Die Bedeutung traegt der zugaengliche Name.
Eine Codex-Rueckfrage (`asyncQuestions`) zaehlt nur als wartend, solange nach
ihr keine Nutzernachricht kam (`age === 0`); die Zusammenfassung fuehrt
beantwortete Fragen sonst bis zu 32 Runden weiter, und die Sitzung blieb gelb
(29.10.2026). Arbeitet die Sitzung (auch extern), bleibt der Punkt gruen, selbst
mit offener Codex-Zwischenfrage: Codex stellt solche Fragen, waehrend die Runde
weiterlaeuft, und Gelb bedeutete dann faelschlich Stillstand.

**Anbieter-Logo (Joscha 29.10.2026, Variante A).** Der Punkt zeigt nur den
Status; wem die Sitzung gehoert, zeigt ein Original-Logo in Textgroesse
(`CockpitProviderLogo`), beide einfarbig in der gedaempften Textfarbe, weil
farbige Logos die Liste zu unruhig machten. Es steht vor dem Projektordner, in Listen ohne
Projektspalte vor der Uhrzeit. Sitzungen ohne Anbieterangabe gelten als Claude;
andere Anbieter haben kein Logo, stehen aber im zugaenglichen Namen.

**Mehr.** „Im Terminal oeffnen" setzt die Sitzung mit
`claude --resume` bzw. `codex resume` im Projektordner fort. In der Mac-App
(`packages/mac-cockpit`) schickt die Seite nur Anbieter, Projektpfad und
Sitzungs-ID an den Handler `yepTerminal`; die App baut den Befehl selbst aus
geprueften Teilen und oeffnet Terminal, fuer den aihub-Reiter per
`ssh -t dienste` mit interaktiver Bash (wegen `CODEX_HOME`). Ohne Mac-App oder
wenn sie ablehnt, wird der Befehl wie bisher kopiert. „Sitzungs-ID kopieren"
kopiert die YA-Sitzungs-ID, um in anderen Chats auf die Sitzung zu verweisen.

**Seitenleiste.** Favoriten fuehren als flache Liste, darunter stehen
die uebrigen Sitzungen nach Aktivitaet (`core/catalogSections.ts`). Rechtsklick,
Kontextmenue-Taste und langes Druecken oeffnen dasselbe Menue mit Favorit,
Umbenennen und Archivieren. Umbenennen und Archivieren schreiben ueber die
vorhandene Metadatenroute (`title`, `archived`) und melden den bestaetigten Wert
an den Summary Store. YA kann Transcripts nicht loeschen; Archivieren blendet
aus und stoppt einen eigenen laufenden Prozess, die Datei bleibt. Die Breite
ist ein versionierter browserlokaler Wert (`core/sidebarWidth.ts`), per Ziehen,
Pfeiltasten, Pos1/Ende und Doppelklick bedienbar, auf dem Handy aus.

**Listenansichten.** `?view=projects` und `?view=sessions[&project=]` sind
Cockpit-Seiten. Die Sitzungsliste montiert den vorhandenen
`useGlobalSessionsFeed` nur solange sie offen ist, wie die Suche. Einstellungen
bleiben die bisherige Seite. Am Desktop oeffnen sie in einem neuen Tab. Auf dem
Handy (installierte App, keine Tabs) oeffnen sie im selben Fenster; das Cockpit
merkt sich Pfad und History-Index in `sessionStorage` (`core/navigation.ts`),
und die schmale Einstellungsliste zeigt dann einen Zurueck-Knopf. Das ist der
einzige Eingriff in `SettingsLayout.tsx`.

**Handy.** Die Listen nutzen die volle Breite. In der schwebenden Kopfzeile
oeffnet der Menuekreis das modale Seitenmenue (`CockpitMobileDrawer`).
Sitzungswechsel und Navigation schliessen es. Senden, Lenken und Einreihen
sind Symbole mit ihrem Text als zugaenglichem Namen und Tooltip. Das
Eingabefeld waechst mit dem Text. Der leere Desktop-Inhalt zeigt ein
wechselndes Zitat aus der deutschen Literatur (`core/quotes.ts`, nur
wortgetreue gemeinfreie Stellen).

### Rechnerwechsel (30.09.2026)

Der Rechnerwechsel steht neben dem Cockpit-Namen im Kopf der Desktop-Seitenleiste
und des Handy-Seitenmenues. Er erscheint, wenn die Installation einen zweiten
Rechner nennt.

Das Gegenueber beschreibt `cockpit-peer.json` neben dem gebauten Client
(`{"label", "url", "icon", "selfLabel"}`), die `core/peer.ts` prueft.
`selfLabel` benennt den eigenen Rechner fuer die Sitzungsinfo der lokalen
Quelle, auch wenn keine Gegenstelle eingetragen ist. Fehlt die Datei oder
ist sie ungueltig (auch die HTML-Rueckfallseite des Servers), gibt es keinen
Knopf; eine normale Installation sieht also aus wie bisher. `url` muss eine
absolute http(s)-Adresse auf einem anderen Ursprung sein, `icon` ein Pfad auf
dem eigenen Server, weil die Content-Security-Policy nur eigene Bilder laedt;
ohne Symbol zeichnet der Knopf Wechselpfeile. Der Wechsel oeffnet das andere
Cockpit im selben Fenster. Joschas Release-Skript
(`AI Worker/scripts/yep_nachbau.py`, `gegenstelle_setzen`) schreibt Datei
und Symbol je Rechner aus `hosts/rollen.json`.

**Rechner aus (11.12.2026).** Ist der eigene Rechner weg, laedt der Service
Worker die gecachte Seite oder seine 503-Seite „Connection timed out / Retry“;
die Fehlerseite der Android-App greift dann nie. Damit man trotzdem
weiterkommt, merkt sich das Cockpit die letzte gueltige Gegenstelle auf dem
Geraet (`localStorage` `yep-cockpit-peer`) und nutzt sie, wenn
`cockpit-peer.json` nicht erreichbar ist. Die 503-Seite liest sie per
Inline-Skript und bietet „Zu <Rechner> wechseln“ (nur http(s)-Adressen), und
der Offline- bzw. Fehlerzustand der Startseite zeigt den Wechselknopf.

### Offene Sitzung, Handy-Liste und Neue Sitzung (30.09.2026)

**Offene Sitzung markiert.** In der Seitenleiste und in der Handy-Seitenleiste
traegt die Zeile der geoeffneten Sitzung `aria-current="page"` und dieselbe
graue Flaeche wie beim Ueberfahren mit der Maus. Die Markierung folgt allein
der Sitzungs-ID der Route; es gibt keinen zweiten Auswahlzustand.

**Favoriten in „Alle Sitzungen“.** Die Listenseite `?view=sessions` (am Handy
der Weg ueber „Sitzungen“) zeigt wie die Seitenleiste zuerst die Favoriten
unter einem Stern, danach die uebrigen Sitzungen nach Zeit. Mit
Projektfilter gilt dasselbe innerhalb des Projekts. Grundlage bleibt der
geladene Feed; aeltere Favoriten jenseits der geladenen Seiten erscheinen erst
nach „Mehr laden“.

**Projekt-Favoriten.** Auf „Neue Sitzung“ stehen unter der Ordnerauswahl
die Projekt-Favoriten als kleine Knoepfe hinter einem Stern, mit Joschas
eigenen Kurznamen (etwa „SZ OS“). Ein Klick waehlt den Ordner: ein bekanntes
Projekt, sonst „Anderer Ordner“ mit eingetragenem Pfad, der beim Start wie
bisher ueber `POST /api/projects` angelegt wird. Der Knopf des aktuellen Ordners
ist gedrueckt dargestellt. Im Menue des Projektknopfs merkt „Ordner als
Favorit speichern“ den aktuellen Ordner (Name zunaechst der Projektname) oder
entfernt ihn. Rechtsklick, Kontextmenue-Taste und langes Druecken oeffnen am
Favoriten dasselbe Menue wie an Sitzungen, hier mit „Nach vorne“, „Nach
hinten“, „Umbenennen“ und „Aus Favoriten entfernen“. „Nach vorne“ und „Nach
hinten“ tauschen den Favoriten mit seinem Nachbarn und sind am Anfang bzw.
Ende der Reihe gesperrt. Mit Maus oder Trackpad laesst sich ein Favorit
zusaetzlich auf den Platz eines anderen ziehen (Joscha 03.12.2026); auf
Touchgeraeten bleibt langes Druecken beim Menue. Ohne Favoriten entfaellt
die Zeile ganz (Design-Runde 02.12.2026: kein Hinweistext).

Die Favoriten sind die Servereinstellung `cockpitProjectFavorites`
(`[{ path, label }]`, hoechstens 24, Namen hoechstens 40 Zeichen, ein Pfad
nur einmal; `packages/shared/src/cockpit-project-favorites.ts`). Damit sehen
Mac und Handy desselben Hosts dieselbe Liste; jeder Rechner hat seine eigene.
Jede Aenderung (hinzufuegen, umbenennen, verschieben, entfernen) wird auf die frisch vom
Server gelesene Liste angewendet, damit eine inzwischen auf dem anderen Geraet
gemachte Aenderung erhalten bleibt. Bevor die Einstellungen geladen sind, ist
der Stern gesperrt, damit eine noch unbekannte Liste nie als leer
ueberschrieben wird. Gespeichert wird erst nach Serverbestaetigung; lehnt der
Server ab, bleibt die Liste unveraendert und ein Hinweis erscheint. Limited
Users lesen die Einstellung nicht.

**Ordnerwahl.** Das Ordnersymbol neben der Auswahl oeffnet einen modalen
Ordnerdialog. Er zeigt Ordner des Server-Rechners, nicht des Geraets: Ein
Finder- oder Browser-Dateidialog kann keinen Serverpfad liefern und zeigte am
Handy die Dateien des Handys. Grundlage ist die neue, providerneutrale Route
`GET /api/directories?path=<pfad>[&hidden=1]` (`routes/directory-browse.ts`):
Sie erweitert `~`, verlangt einen absoluten Pfad und liefert
`{ path, parent, home, entries: [{ name, path }], truncated }` mit hoechstens
500 nach Namen (numerisch) sortierten Unterordnern. Pro Ordner liest sie
hoechstens 5000 Eintraege und prueft hoechstens 200 Symlinks; alles darueber
meldet `truncated`, und der Dialog sagt dann, dass Filter nur den gezeigten
Teil durchsucht und ein fehlender Ordner unter „Anderer Ordner“ einzutippen
ist; Punktordner nur mit
`hidden=1`, Symlinks nur wenn sie auf einen Ordner zeigen. Fehlende Ordner
geben 404, Dateien 400, fehlende Rechte 403. Die Route schreibt nichts. Limited
Users erreichen sie nicht, weil deren Routenpolitik standardmaessig ablehnt.
Der Dialog startet im aktuell gewaehlten Ordner, faellt bei einem nicht mehr
vorhandenen Ordner auf den Benutzerordner zurueck, bietet Hoch, Benutzerordner
und einen lokalen Filter, der beim Wechsel des Ordners geleert wird, aber
waehrend des Ladens getippte Buchstaben behaelt, und uebernimmt mit „Diesen Ordner nehmen“ den
angezeigten Ordner. Ein aelterer Server ohne Route zeigt im Dialog eine
Fehlermeldung; die Ordnerauswahl und das Eintippen bleiben unveraendert
nutzbar. Menue und Dialog liegen neben dem Formular, damit Enter dort nie die
Sitzung startet.

### Design-Runde: Symbole statt Erklaertext, Tastatur am Handy (01.12.2026)

Leitlinie (Joscha 01.12.2026): Was jeder aus anderen Chat-Apps kennt, wird
nicht erklaert. Bedienelemente sind Symbole; ihr Text bleibt als
zugaenglicher Name und Tooltip erhalten.

- **Composer.** Eine schwebende Karte in der 768-px-Spalte mit den
  PocketClot-Tokens fuer Rundung, Flaeche und Schatten. Das Plus-Menue bietet
  „Datei anhaengen“ und „Fruehere Eingaben“. Neben dem Eingabefeld stehen
  Mikrofon und runder Sendeknopf. Nach einem Umbruch wandern die Knoepfe
  unter das Feld. Der Sendepfeil bleibt an derselben Stelle und lenkt bei
  unterstuetzenden Anbietern den laufenden Durchgang. Dort ist Einreihen
  zusaetzlich ueber das Uhrsymbol erreichbar. Bei Anbietern ohne Lenkung
  reiht der Sendepfeil die Nachricht waehrend eines Durchgangs ein. Die
  Tastenkuerzel, der Draft und die Upload-Pipeline nutzen ihre bisherigen
  Besitzer.
- **Zum Neuesten.** Der runde Flaechenknopf mit PocketClot-Menueschatten
  sitzt am Desktop mittig, am Handy rechts ueber der Eingabe. Sein Abstand
  folgt der Unterkante des Transcript-Bereichs, damit er mit der Eingabe und
  einer offenen Rueckfrage mitwandert.
- **Nachrichten.** Antworten stehen mit 16 px und Zeilenhoehe 1.65 auf dem
  Hintergrund. Die erste sichtbare Textantwort eines Durchgangs traegt das
  Anbieterlogo und den Modellnamen. Der Verlauf nutzt das Modell der
  Antwort, sofern es vorliegt, sonst das Modell der Sitzung. Prompts stehen
  als rechtsbuendige Blasen mit hoechstens 85 Prozent Breite. Kopieren und
  Vorlesen sitzen unter dem Text. Die Cockpit-Zeilen fuer Werkzeugschritte,
  ausstehende Nachrichten, Fragen, Freigaben und Fehler behalten ihre
  bisherige Funktion und verwenden dezente PocketClot-Flaechen.
- **Tastatur am Handy.** Die Tastatur gilt nur als offen, solange ein
  Textfeld den Fokus hat und die sichtbare Hoehe mehr als 120 px unter der
  tastaturfreien Hoehe bei derselben Bildschirmbreite liegt. Mit
  `interactive-widget=resizes-content` schrumpft beim Einblenden auch der
  Layout-Viewport; der frueher an `innerHeight` gekoppelte Ausgangswert
  wanderte mit und erkannte die Tastatur nie. Ohne Fokus wird die aktuelle
  Hoehe zum Ausgangswert (Fensteraenderungen, Browserleiste). Wandert der
  Fokus zwischen zwei Feldern, bleibt der Ausgangswert erhalten. Zoom aendert
  den Ausgangswert nicht. Nach einer Drehung beginnt die Erkennung als
  „geschlossen“. Composer und Seitenmenue bleiben mit eingeblendeter
  Tastatur in der sichtbaren Hoehe.
- **Zum Neuesten bei wenig Platz.** Ist der Transcript-Bereich niedriger als
  5,5rem (langer Entwurf und offene Tastatur), tritt der Knopf zur Seite.
- **Neue Sitzung.** Unter dem Nachrichtenfeld steht eine einzige Werkzeugzeile:
  Anhaengen links, Diktieren direkt neben dem runden Start-Pfeil rechts, wie
  im Eingabefeld der Sitzung (Joscha 03.12.2026); am Desktop steht davor
  zusaetzlich „Abbrechen“. Am Handy fuehren der Menuekreis und die
  Zurueck-Geste aus dem Formular. Beim Fokus des Nachrichtenfelds und bei jeder Groessenaenderung
  des sichtbaren Bereichs danach (die Tastatur faehrt ein) kommt diese Zeile
  mit etwas Abstand ins Bild. Startfehler stehen direkt darunter, vor den
  Anhaengen.
- **Designwahl in Matrix (29.12.2026).** In den Cockpit-Einstellungen
  wechselt „Design“ sofort zwischen Standard und Studio. Standard bleibt
  die Vorgabe, auch fuer bestehende Profile. Die Wahl liegt als `design`
  im vorhandenen lokalen Darstellungsprofil (Version 2) je Browser und
  Serveradresse. Sie gilt auch fuer weitere Tabs derselben Adresse.
  Beide Designs teilen Modus und Paletten. Studio verwendet eigene
  Regeln unter `data-cockpit-design="studio"` in den Cockpit-Modulen.
  Die Symbolleiste neben der Sitzungsliste und die Spalten fuer
  Startseite und neue Sitzung verwenden dieselben Ziele und Eingaben
  wie Standard. Die Spalten richten sich nach dem verfuegbaren Platz
  neben der verstellbaren Seitenleiste. Das Kontextsymbol liest denselben
  Prozentwert wie die Sitzungsinfo.
  Beim Verlassen des Cockpits wird das Attribut entfernt. Die folgenden
  Vorgaben zu Formen, Schrift und Abstaenden beschreiben Standard.
- **PocketClot-Design als Quelle (02.12.2026).** Designaenderungen entstehen
  in PocketClot. `pnpm design:pocketclot` uebernimmt die Paletten aus
  `palettes.css`, die Groessen, Formen und Schatten aus `style.css` sowie
  die Material Symbols Rounded aus `index.html`. Die erzeugten Dateien
  liegen im Cockpit unter `pocketclot/` und werden gemeinsam aktualisiert.
  `SOURCE.json` haelt den Quellcommit und die SHA-256-Pruefsummen fest.
  `POCKETCLOT_DIR` kann die Standardquelle `~/Projects/PocketClaude`
  ersetzen. `pnpm design:pocketclot:check` meldet Abweichungen zur lokalen
  Quelle und ueberspringt die Pruefung, wenn der Quellordner fehlt.
  Eigenstaendige Gestaltungsentscheidungen im Cockpit gelten fuer
  Cockpit-Funktionen.
- **Darstellung.** Hell und Dunkel haben jeweils eine gespeicherte Palette.
  Die Vorgaben sind Nordic Blue fuer Hell und Midnight Atelier fuer Dunkel.
  Alte Akzentfarben entfallen, der eingestellte Hell/Dunkel-Modus bleibt
  erhalten. Das Cockpit setzt Modus und Palette beim Anzeigen auf `html`,
  damit auch Menues und Dialoge dieselben Farben erhalten. Beim Verlassen
  entfernt es beide Attribute.
- **Rundungen und Chattext.** Karten verwenden 16 px, Felder und Knoepfe
  12 px, kleine Elemente darin 8 px. Die geteilten Tokens folgen derselben
  Skala. Fuer die Eingabeform und Pillen stehen Tokens mit 28 px und 999 px
  bereit. Der Chattext verwendet 16 px und Zeilenhoehe 1.65. Farben und
  Schatten stammen aus den jeweiligen PocketClot-Tokens, der Hintergrund
  ist einfarbig.
- **Schrift.** Die Oberflaeche verwendet die gemeinsame UI-Schrift und
  PocketClot-Groessen. Bedienelemente und Kopfzeilentitel verwenden 14 px,
  Chattext 16 px, Abschnittstitel 18 px, Seitentitel 28 px am Desktop
  und 20 px am Handy. Feldnamen und Abschnitte in Formularen und
  Einstellungen stehen einheitlich mit 13 px halbfett in gedaempfter Farbe,
  kleine Kennzeichnungen (Modellname, Codeabschnitte) mit 12 px; keine
  Grossbuchstaben-Zeilen. Cockpit-Stile verwenden nur die
  `--font-size-cockpit-*`-Stufen, nicht die klassischen Namen.
  Echte Code- und Terminalausgaben behalten ihre Schrift mit fester Breite.
- **Sitzungszeilen.** Am Desktop und am Handy steht der Titel oben und
  „Zeit · Projekt“ (mit Anbieter-Logo) darunter. Titel und Zusatzinfos
  verwenden am Desktop 13 und 12 px, am Handy 14 und 12 px, gleich gross
  wie die Eintraege des Seitenmenues (Joscha 03.12.2026: kleiner). Die
  Uhrzeit wird nie abgeschnitten. Projektzeilen haben dieselben Groessen und
  zeigen „Zeit · Anzahl“.
- **Neue Sitzung: Nachricht zuerst (02.12.2026).** Unter dem Titel steht
  das Nachrichtenfeld ohne Platzhalter mit der Werkzeugzeile fuer Anhaengen,
  Diktieren und Start-Pfeil. Die Werkzeugzeile bleibt bei offener
  Handy-Tastatur erreichbar. Danach folgen Ordnerauswahl mit Ordnerdialog,
  Freitext-Pfad unter „Anderer Ordner“, Stern und Projekt-Favoriten,
  Anbieter-Umschalter (bei mehreren Anbietern), Modellauswahl mit lesbaren
  Namen, Denkstufe und Berechtigungsmodus. Die Denkstufe und der
  Berechtigungsmodus werden bei Unterstuetzung durch den Anbieter angezeigt.
  Kurze Feldnamen stehen an den Bedienelementen. In der Kopfzeile steht der
  Seitentitel, am Handy mit Menuekreis. Erneutes Waehlen desselben Anbieters behaelt die
  aktuellen Einstellungen bei. Globale Buchstabenkuerzel greifen weder
  in Feldern noch in offenen Menues. Die Eingabeflaeche der offenen Sitzung
  bleibt ebenfalls ohne Platzhalter. Antippen der freien Flaeche fokussiert
  das Textfeld. Favoriten, Stern, Anbieter und Denkstufe verwenden die
  PocketClot-Auswahltokens aus der Navigation. Segmentgruppen halten auch
  beim Umbruch Abstand zu ihrem Rahmen.
- **Navigation (02.12.2026).** Der Desktop-Kopf ist 52 px hoch. Er zeigt
  Cockpit-Zeichen, Name, Suche und den optionalen Rechnerwechsel. Suchsymbol
  und Zeile „Suchen“ sind gemeinsam ein Tastaturziel mit dem Kuerzel /; die
  Zeile steht buendig mit den uebrigen Eintraegen. Die
  Seitenleiste startet bei 272 px und behaelt die gespeicherte Breite. Ihre
  36-px-Zeilen bieten in jeder Ansicht den allgemeinen Einstieg „Neue
  Sitzung“ sowie „Alle Sitzungen“ und „Projekte“. Favoriten und die
  uebrige Liste scrollen darunter.
  Am Handy oeffnet der Menuekreis das Seitenmenue mit „Suchen“, denselben
  Listen und zwei schwebenden Fussaktionen. Der Listen- und Startseitenkopf
  bietet „Neue Sitzung“ in einer Pille, das geoeffnete Seitenmenue bietet
  den Einstieg unten links. Lupe und Suchtext stehen buendig mit den Symbolen
  und Texten der Navigation. Der abgedeckte Arbeitsbereich ist dabei inaktiv.
  Die Sitzungskopfzeile und die Projekte behalten ihren projektspezifischen
  Einstieg. N folgt in der offenen Sitzung demselben Projekt.
- **Cockpit-Einstellungen.** Das Zahnrad am Fuss der Desktop-Seitenleiste
  und des Handy-Menues oeffnet die Cockpit-Einstellungsseite. Dort liegen
  System/Hell/Dunkel, die getrennten Farbschemata, Tasten, Ausgeblendet und
  der Einstieg zu den bisherigen Einstellungen. Der
  [Navigationsvertrag](../../topics/cockpit-navigation.md#cockpit-einstellungen)
  beschreibt den Rueckweg. Aktionsmenues zeigen eine Zeile je Aktion mit
  Symbol. Ausfuehrlichere Hinweise stehen im Tooltip, gefaehrliche Aktionen
  sind rot.
- **Verbindung als Punkt.** Verbunden ist ein kleiner gruener Punkt ohne Text
  (Name als Tooltip und fuer Screenreader). Erst „Verbinde…“, „Offline“ oder
  ein Fehler zeigen den Text als Pille; am Handy erscheint sie nur bei
  „Offline“ und Fehler.
- **Sitzungskopf.** Am Handy schweben der 44-px-Menuekreis und eine Pille
  fuer Sitzungsinfo, Neue Sitzung und Mehr ueber dem Verlauf. Der Titel bleibt
  einzeilig und 16 px gross, mit dem Zustandspunkt davor. Am Desktop steht
  die Kontextzahl links in der 52-px-Zeile, Neue Sitzung und Mehr rechts.
  Die Trennlinie erscheint beim Scrollen. Der Projektname steht am Desktop
  ueber dem Sitzungstitel. Automatisch erzeugte Titel beginnen mit dem eigenen
  Nachrichtentext und lassen den Anhangsblock aus. Eigene Titel bleiben
  erhalten. Das Drei-Punkte-Menue oeffnet rechtsbuendig unter dem
  Ausloeser. Die Eintraege richten Symbole und 14-px-Text buendig aus,
  sind mindestens 44 px hoch und zeigen den Vorlesen-Haken am rechten
  Rand. Die bisherige Ansicht ist dort erreichbar.
- **Sitzungsinfo und Kontext.** Die Kontextzahl (z. B. „16%“) steht als
  Textknopf mit mindestens 44 px Trefferflaeche im Kopf. Bei unbekanntem
  Prozentsatz zeigt er die verfuegbare Tokenzahl oder einen Strich. Er
  oeffnet am Handy ein Blatt von unten und am Desktop ein Popover. Oben
  steht der Sitzungsname, umbenennbar per Enter oder Fokusverlust, mit Esc
  zum Verwerfen. Darunter stehen Modell, Denkstufe, Projektordner, Rechner
  und Kontext. Der Ordnerpfad bleibt vollstaendig kopierbar. Der Rechner
  kommt aus der aktiven Verbindung. `cockpitModelName` formatiert
  Claude- und GPT-Kennungen auch in „Neue Sitzung“. Unbekannte Kennungen
  bleiben erhalten.
- **Arbeitsanzeige.** Aktive Sitzungen zeigen ueber dem Eingabefeld einen
  Zustand mit gruener Anzeige und dem erkennbaren Schritt des aktuellen
  Turns. Bei laufendem Werkzeug steht dessen Kurzinfo, bei Live-Text
  „Schreibt die Antwort“, bei laufendem Denken „Denkt nach“, sonst
  „Bereitet die Antwort vor“. Externe Aktivitaet wird gekennzeichnet.
  Der Zustand ist auch beim Scrollen im Verlauf sichtbar. Der helle Modus
  macht arbeitende Sitzungen in der Liste durch einen kraeftigen, flachen
  gruenen Punkt mit Halo erkennbar.
- **Projektname.** Ein Projekt ohne Namen (der Server benennt nach dem
  Ordner, der Wurzelordner „/“ hat keinen) zeigt seinen Pfad
  (`cockpitProjectName` in `core/catalog.ts`), in Listen, Seitenleiste,
  Sitzungskopf und Ordnerauswahl.

### Nur eigenes Modell (06.12.2026)

Ein Schalter im Drei-Punkte-Menue jeder Sitzung laesst das Hauptmodell alles
selbst machen, wie eine frisch installierte CLI ohne Delegations-Setup:
Unteragenten nur mit dem eigenen Modell, keine Weitergabe an andere Modelle
oder Worker-CLIs, keine Orchestrierungszeile; neue Sitzungen starten bleibt
erlaubt. Gespeichert wird er als `ownModelOnly` in den Sitzungsmetadaten
(`PUT /api/sessions/:id/metadata`). Solange er an ist, haengt
`Process.prepareProviderMessage` an jede an den Provider gehende Nachricht die
einzeilige Notiz aus `shared/src/own-model-only.ts` (Kennzeichen
`[own-model-only]`). So gilt er fuer Claude, Codex und Antigravity gleich,
wirkt ab der naechsten Nachricht ohne Neustart und uebersteht Kompaktierung.
Slash-Befehle bleiben unveraendert. Der Client blendet die Notiz wie die
Zeitmarken aus (`stripQueuedTurnMarkers`). Ein Personensymbol vor dem
Sitzungstitel zeigt, dass der Schalter an ist.

### Codex-Konto beim Start (12.12.2026)

Joscha will groessere Codex-Sitzungen gezielt auf einem bestimmten Konto
(Joti) starten, ohne das direkt angemeldete Codex zu nutzen: direkte
Anmeldungen erneuern den Refresh-Token und werfen dasselbe Konto aus dem
CodexLB-Pool. Jedes Konto ist deshalb ein eigener
`[model_providers.<id>]`-Eintrag in Codex' `config.toml` (Joti: CodexLB mit
dem nur an Joti gebundenen Schluessel `codex_joti`), und das Cockpit waehlt nur
den Eintrag.

- `GET /api/providers` liefert fuer Codex `launchAccounts` (id, `name` als
  Beschriftung, Standard zuerst), sobald `config.toml` mindestens zwei
  Eintraege enthaelt und der oberste `model_provider` einer davon ist; sonst
  fehlt das Feld und das Formular sieht aus wie bisher.
- Neue Sitzung zeigt dann bei Codex die Zeile „Konto“. Bei „Zuletzt verwendet“
  merkt sich das Cockpit nach erfolgreichem Start oder Einreihen das Konto
  je Server. Der Standard loescht die gespeicherte Wahl. Bei festen Vorgaben
  oder weggefallenem Konto gilt der Standard. Nur ein anderes Konto geht
  als `modelProvider` an `session-creations` bzw. an das
  Projekt-Warteschlangenziel („wenn ruhig“) und von dort als `thread/start`
  `modelProvider` an Codex.
- Codex speichert das Konto im Thread. Fortsetzen und Neustart bleiben ohne
  weiteres Zutun darauf; einen Wechsel beim Fortsetzen lehnt Codex ab.
  Abzweigen (`thread/fork`) startete Codex auf dem Standard, daher uebernimmt
  YA beim Abzweigen das Konto der Quelle aus deren Rollout-Kopf, solange es
  noch als `[model_providers.<id>]` konfiguriert ist (nicht in
  Sandbox-Sitzungen). Der Uebergabe-Neustart der alten Oberflaeche startet
  eine neue Sitzung und nimmt den Standard; das Cockpit bietet ihn nicht an.
- Die Sitzungsinfo fragt beim Oeffnen die Sitzungsmetadaten ab und zeigt
  „Konto“ mit der Beschriftung, wenn das Rollout ein Konto der Auswahl nennt
  (`codexAccount`). Ohne Auswahl liest der Server das Rollout dafuer nicht.
- Eingeschraenkte Nutzer sehen keine `launchAccounts` und koennen kein Konto
  waehlen (403 wie bei Router-Auswahl).

### Android-App „Matrix“ (22.10.2026)

`packages/android-cockpit` ist wie die Mac-App eine schlanke native Huelle:
je Rechner (Mac, aihub) eine WebView auf `/cockpit`, Adressen beim Bauen aus
`AI Worker/hosts/rollen.json`, nur ueber das Tailnet. Die Upstream-App
`packages/android` passt nicht: sie zeigt die normale Oberflaeche statt des
Cockpits und pusht nur ueber den oeffentlichen Upstream-Broker.

**Rechner.** Der Rechnerwechsel-Knopf des Cockpits schaltet auf die Ansicht des
anderen Rechners, statt dessen Cockpit in der aktuellen zu laden. Ein Streifen
in der Kachelfarbe des Rechners liegt hinter der Statusleiste. Fremde Adressen
oeffnen nie in einer Ansicht mit Cockpit-Anmeldung: Webadressen oeffnen im externen
Standardbrowser, nicht als Custom Tab ueber der App (Joscha 07.12.2026). Der
Browser startet als eigene Aufgabe (`FLAG_ACTIVITY_NEW_TASK`); ohne sie schloss
sich Chrome auf Joschas vivo (Android 16, Chrome 155) nach dem Kaltstart sofort
wieder (24.10.2026). Hat eine App die Adresse fest uebernommen (App Link),
oeffnet diese; Mail- und Telefonlinks gehen an ihre App, andere Schemata
nirgendwohin.
Mikrofon (Diktierknopf) gibt die App nur den eigenen Rechnern frei.

**Antwort fertig.** Endet ein Durchgang der offenen Sitzung mit einer fertigen
Antwort (dieselbe Erkennung wie das Auto-Vorlesen, unabhaengig von dessen
Schalter), schickt die Seite `"haptik"` an den Kanal `YepApp`. Die App tippt
dann einmal leicht an (`HapticFeedbackConstants.CONFIRM`), aber nur, wenn sie
vorne ist und die Nachricht vom gerade sichtbaren Rechner kommt (Joscha
11.12.2026, wie die ChatGPT-App).

**Push.** Die App ist fuer jeden Yep-Server ein gewoehnliches Web-Push-Abo
(`POST /api/push/subscribe`, `browserProfileId` `android-app-<installation>`).
Ihr Endpunkt ist die Web-Push-Bruecke des Smartzone-Push-Dienstes auf aihub
(`/api/push/webpush/yep/<tid>/<rechner>`); die Bruecke reicht den
verschluesselten Inhalt unveraendert per FCM an genau dieses Geraet. Den
privaten Schluessel hat nur die App (Android Keystore), Bruecke und Google
sehen nur den Zeitpunkt. Beim ersten Abo je Rechner schaltet die App die
Servereinstellung `sessionHalted` („Fertig“-Meldungen) einmal ein; spaeteres
Abschalten in den Einstellungen bleibt bestehen. Je Sitzung gibt es eine
Meldung: „Wartet auf dich“ wird von „Fertig“ ersetzt, ein `dismiss` raeumt nur
eine offene Frage weg. Zeigt die App die Sitzung gerade im Vordergrund, kommt
keine Meldung; oeffnet Joscha eine Sitzung, verschwindet ihre Meldung.
Tippen oeffnet genau diese Sitzung im richtigen Rechner. FCM haelt keine
Reihenfolge ein: je Rechner und Sitzung gilt nur das Ereignis mit dem
neuesten `timestamp`, aeltere (auch ein verspaetetes `dismiss`) verwirft die
App. Ein neues FCM-Token meldet alle Abos neu an, schaltet aber die
„Fertig“-Meldungen nicht erneut ein.

**Antworten aus der Meldung.** „Fertig“ hat einen Antworten-Knopf. Der Text
geht wie im Composer an `POST /api/sessions/:id/messages`; ohne laufenden
Prozess (404) setzt `POST .../resume` die Sitzung ohne Modusangabe fort, der
Server stellt deren eigenen Modus wieder her. Ergebnis ersetzt die Meldung
(„Gesendet“ oder „Nicht gesendet, tippen zum Öffnen“).

**Teilen an Yep.** Text, Links und Dateien aus anderen Apps landen nach der
Rechnerwahl in „Neue Sitzung“. Die App kopiert Dateien in ihren privaten
Speicher und beantwortet selbst die Adresse
`/__yep_app/teilen/<id>/<n>` des gewaehlten Rechners; sie haengt
`{ text, files: [{ url, name, type }] }` an `window.__yepAppShare` und
sendet das Ereignis `yep-app-share`. `useCockpitAppShare` in „Neue Sitzung“
leert die Warteschlange beim Einhaengen und bei jedem Ereignis, haengt Text an
die Nachricht an und laedt nur Dateien unter `/__yep_app/` als Anhaenge.
Dateien, die die App nicht kopieren konnte (unlesbar, mehr als 20 oder
zusammen ueber 200 MB, Feld `missing`), fremde Adressen und gescheiterte
Abrufe meldet „Neue Sitzung“ als Fehler mit ihrer Zahl, damit ein Text nie
still ohne seine Anhaenge ankommt.
Hochgeladen wird wie bisher erst beim Start der Sitzung. Im Browser bleibt die
Warteschlange leer.

**Downloads.** Die App laedt nur ueber die Seite selbst (`fetch` mit
`credentials: same-origin`, Blobs aus einem nur auf den eigenen Rechnern
eingespielten Merker, weil die CSP `fetch` auf `blob:` verbietet) und speichert
in „Downloads“ unter dem Namen aus dem `download`-Attribut. Ueber 50 MB
verweist sie auf den Browser. Fremde Adressen oeffnen im Browser.

**Schnellstart.** Langes Druecken auf das App-Symbol bietet „Neu · Mac“ und
„Neu · aihub“. Von aussen (Meldung, Verknuepfung, Teilen) oeffnet die App nur
Sitzungen mit gepruefter Kennung oder „Neue Sitzung“, nie freie Pfade.
„Antwort-Ton“ daneben oeffnet die Android-Einstellungen des Kanals „Fertig“
(Ton, Vibration). „Fertig“ kommt fuer jede Sitzung ausser der gerade
sichtbaren, also auch bei offener App in einer anderen Sitzung (Joscha
12.12.2026); die sichtbare tippt nur leicht an.

## Verworfene Alternativen

### Bestehende UI direkt umgestalten

Das waere anfangs schnell, aber fast jede Aenderung traefe stark bewegte
Upstream-Dateien wie `NavigationLayout`, `Sidebar`, `SessionPage`,
`MessageList` und die grossen Bestandsstyles. Merges wuerden dauerhaft
konfliktreich, und ein Rueckweg zur alten UI waere unklar. Daher verworfen.

### Eigenes Workspace-Paket `packages/cockpit`

Die Dateitrennung waere maximal, aber das Paket braeuchte kurzfristig einen
zweiten Vite-/Build-/Deployment-Einstieg und muesste Auth, Source Runtime,
Router-Basename, Service Worker und Remote-Kompatibilitaet erneut verdrahten.
Das verschiebt die Kopplung nur an eine schwerere Paketgrenze. Diese Option wird
erst neu bewertet, wenn das Cockpit wirklich unabhaengig ausgeliefert oder
versioniert werden muss.

### Fork des gesamten Clients

Ein kompletter Client-Fork reduziert Zeilenkonflikte im ersten Zug, dupliziert
aber die gesamte Sicherheits-, Transport-, Reconnect- und Kompatibilitaetslogik.
Jedes Upstream-Feature muesste danach bewusst in zwei Apps portiert werden.
Das widerspricht dem Ziel, den Yep-Anywhere-Core weiter zu uebernehmen.

### Ausbau von `/-/preview` zur Hauptoberflaeche

Die Vorschau besitzt absichtlich einen reduzierten, experimentellen
Serververtrag. Fuer Joschas Ziel muessten fast alle reichen Interaktionen neu in
Server und Shared eingefuehrt werden, obwohl sie im vollen Client bereits
existieren. Das erzeugte einen zweiten Anwendungs-Core. Die Vorschau bleibt ein
separates Experiment und kann spaeter Ideen oder kleine reine Komponenten
liefern.

### Micro-Frontends oder iframe

Getrennte Laufzeiten, Kommunikation und Fokus-/Keyboard-Grenzen loesen hier
kein vorhandenes Problem, erhoehen aber Bundle-, Test- und Debug-Aufwand.
Verworfen.

## Erweiterungspunkte

Die Cockpit-Ports werden nach Bedarf und paketweise eingefuehrt. Geplante
Grenzen sind:

- **Navigation und Katalog:** Projekte, Sitzungszusammenfassungen, Pins,
  source-gebundene Suche und Status.
- **Session Detail:** kanonischer Session-Detail-Store, Pagination, Live- und
  Reconnect-Zustand; kein zweiter Transcript-Cache.
- **Composer:** Prompt, Attachments, Queue, Steer und Interrupt als explizite
  Aktionen. Lokale Texteingabe bestaetigt jeden Tastenanschlag unabhaengig von
  Suche, Navigation und Streaming innerhalb von 100 ms.
- **Approvals und Fragen:** bestehende serverautoritative Requests, im Cockpit
  nur als neues View-Modell praesentiert.
- **Werkzeuge, Dateien und Diffs:** bestehende Renderer oder reine
  Datenadapter; Cockpit-eigene Chrome und Aufklappzustand.
- **Vorlesen:** `readAloud.ts` und die vorhandenen `/api/tts`-Routen; keine
  zweite Audio- oder TTS-Implementierung.
- **Darstellung:** Cockpit-eigene semantische Tokens unter einer lokalen
  Root-Klasse, Light/Dark und Akzentwahl. Neue Styles sind CSS Modules; die
  eingefrorenen globalen Styles wachsen nicht.

Ein neuer Server-/Shared-Erweiterungspunkt braucht jeweils:

1. einen providerneutralen Anwendungsfall, den vorhandene Vertraege nicht
   abdecken,
2. Capability- und Fallback-Verhalten fuer aeltere Server,
3. Tests fuer direkten und Relay-Transport und
4. einen Eintrag hier sowie im betroffenen Arbeitspaket.

## Invarianten fuer alle Pakete

- Die bisherige UI bleibt erreichbar, bis Joscha ihre Entfernung ausdruecklich
  beauftragt.
- Kein Cockpit-Code greift direkt auf Provider-Prozesse oder Provider-native
  IDs zu.
- Source-Identitaet bleibt an jeder zustandsbehafteten Grenze explizit.
- Session-Detail-Daten werden nicht in einem zweiten Cockpit-Store gespiegelt.
- Streaming-Token werden nicht in breit abonnierte React-Zustaende verschoben.
- Queue, Steer, Interrupt und Approvals bestaetigt der Server; optimistische UI
  darf die Autoritaet nicht vortaeuschen.
- Neue sichtbare Texte laufen ueber das vorhandene i18n-System. Cockpit-Texte
  werden fuer Joschas deutsche Oberflaeche im selben Paket in `en.json` und
  `de.json` gepflegt; andere sparse Locales fallen bis zu ihrem normalen
  Uebersetzungslauf auf Englisch zurueck.
- Desktop und 375-Pixel-Mobilbreite sind pro sichtbarem Paket zu pruefen.
- Die Schranke und CSS-/i18n-/Console-Pruefungen werden nicht abgeschwaecht.

## Wann die Paketgrenze neu bewertet wird

Ein eigenes `packages/cockpit` wird erst dann sinnvoll, wenn mindestens einer
dieser Ausloeser eintritt:

- Cockpit und Bestandsclient brauchen getrennte Release-Zyklen oder Bundles.
- Mehrere Clients sollen dieselbe Cockpit-Anwendungslogik ohne React teilen.
- Die Adaptergrenze kann ohne Rueckimporte als kleine oeffentliche Bibliothek
  beschrieben werden.
- Messungen zeigen, dass Route-Level-Code-Splitting den alten Client nicht
  ausreichend vom Cockpit-Bundle trennt.

Bis dahin ist das Feature-Verzeichnis die kleinere und merge-freundlichere
Grenze.
