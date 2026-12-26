#!/bin/zsh
#
# Headless-Start fuer Yep Anywhere (ohne Browser, ohne Terminal-Fenster).
# Wird vom launchd-Agent com.joscha.yepanywhere beim Login aufgerufen.
# Spiegelt die Server-Konfiguration aus "Start Yep (mit Vorlesen).command",
# laesst aber den Browser-Open + die interaktiven Echos weg.
#
set -e
cd "$(dirname "$0")"

# Den Dienst aus dem festen Release-Ordner starten, den
# "AI Worker/scripts/yep_nachbau.py" baut und testet (29.09.2026): Mac und
# aihub fahren so denselben Stand, und Arbeit im Repo beruehrt den laufenden
# Dienst nicht. Ohne Release laeuft er wie frueher aus dem Repo.
RELEASE="$HOME/.local/share/yep-release/current"
if [ -f "$RELEASE/.yep-release" ] && [ "$(pwd -P)" != "$(cd "$RELEASE" && pwd -P)" ]; then
  exec /bin/zsh "$RELEASE/yep-server-headless.sh"
fi

PORT="${PORT:-3400}"
DATA_DIR="$HOME/.yep-anywhere"
JSON_QUELLE="/Users/joscha/Documents/Google Cloud API/Google Cloud JSON joschasgemini modular-glider-469107-a0-98936530d5fb.json"
TLS_CERT="$DATA_DIR/tls/cert.crt"
TLS_KEY="$DATA_DIR/tls/cert.key"

# launchd uebernimmt nicht den interaktiven Shell-PATH. Beide Orte enthalten
# auf diesem Mac global installierte CLIs (unter anderem Codex/codex-auth).
export PATH="/opt/homebrew/bin:$HOME/.npm-global/bin:$PATH"

# Node fuer den Server festlegen (aendert das normale Node nicht).
# YA verlangt seit upstream ^22.16 || ^23.11 || >=24.10; node@20 startet nicht
# mehr. node@24 ist die konservativste erlaubte Version auf diesem Mac.
for NODE_KELLER in /opt/homebrew/opt/node@24/bin /opt/homebrew/opt/node@26/bin; do
  if [ -x "$NODE_KELLER/node" ]; then
    export PATH="$NODE_KELLER:$PATH"
    break
  fi
done
NODE_BIN="$(command -v node)"

# Google-Stimmen-Datei sicherstellen (fuer Algenib-Vorlesen)
if [ ! -f "$DATA_DIR/tts-service-account.json" ] && [ -f "$JSON_QUELLE" ]; then
  mkdir -p "$DATA_DIR"
  cp "$JSON_QUELLE" "$DATA_DIR/tts-service-account.json"
  chmod 600 "$DATA_DIR/tts-service-account.json"
fi

# Falls noch nicht gebaut oder die Bibliotheken fehlen: installieren und bauen.
# Am 22.09.2026 fehlte node_modules bei vorhandenem dist, und der Server
# startete in Endlosschleife mit ERR_MODULE_NOT_FOUND. Die pnpm-Version folgt
# packageManager in package.json; pnpm 9 wirft die Overrides aus dem Lockfile.
if [ ! -f packages/server/dist/index.js ] || [ ! -d node_modules/.pnpm ]; then
  PNPM="$("$NODE_BIN" -p 'require("./package.json").packageManager.split("+")[0]')"
  npx --yes "$PNPM" install --frozen-lockfile
  npx --yes "$PNPM" build
fi

# Evtl. alte Instanz auf dem Port beenden (idempotent bei Re-Launch)
ALT_PIDS="$(lsof -ti tcp:$PORT 2>/dev/null || true)"
if [ -n "$ALT_PIDS" ]; then
  echo "$ALT_PIDS" | xargs kill 2>/dev/null || true
  sleep 2
fi

# Server im Vordergrund dieses Prozesses starten (launchd haelt ihn am Leben).
# CodexLB verteilt neue Codex-Aufrufe automatisch auf alle vier Konten.
# Sessions, Config und Skills bleiben ueber die gemeinsamen Symlinks unter
# ~/.codex erhalten. YA nutzt ohne CODEX_SESSIONS_DIR-Override automatisch
# CODEX_HOME/sessions.
export CODEX_HOME="$HOME/.codex-profiles/loadbalanced"
# Claude-Sitzungen mit dem normal aktualisierten Claude Code starten, nicht mit
# der im Agent-SDK mitgelieferten Kopie. Die hinkte am 22.09.2026 hinterher
# (2.1.273), und neue Modelle lehnten sie mit "version ... required" ab.
if [ -x "$HOME/.npm-global/bin/claude" ]; then
  export CLAUDE_CODE_EXECUTABLE="$HOME/.npm-global/bin/claude"
fi
# Vorlesen wie in PocketClaude mit Grok (Stimme Leo), Ersatz ist der
# Gemini-Web-Vorlesedienst. Beide laufen auf dem Dienste-Rechner (aihub),
# Token aus ~/.config/grok-tts/token bzw. ~/.config/gemini-tts/token. Die
# Adressen liefert der Rollen-Befehl aus AI Worker/hosts, damit ein Umzug hier
# nichts aendert. Fallen beide aus, liest der Server ueber Google Cloud
# (Algenib) vor.
if [ -x "$HOME/.local/bin/rolle" ]; then
  TTS_GROK_URL="$("$HOME/.local/bin/rolle" url vorlesen-grok 2>/dev/null || true)"
  [ -n "$TTS_GROK_URL" ] && export TTS_GROK_URL
  TTS_GEMINI_URL="$("$HOME/.local/bin/rolle" url vorlesen 2>/dev/null || true)"
  [ -n "$TTS_GEMINI_URL" ] && export TTS_GEMINI_URL
fi

# Diktieren im Cockpit ueber Groq Whisper (30.10.2026): der Server liest den
# gemeinsamen Groq-Schluesselpool aus Smartzone OS (wie tools/common/sprache.py)
# und wechselt bei Ratenlimit zum naechsten Schluessel. Nur die Pfade stehen
# hier, die Schluessel bleiben in den Dateien. Fehlende Dateien uebergeht er.
export YEP_STT_GROQ_API_KEY_FILES="$HOME/Projects/Smartzone OS/credentials/groq_api_key.txt:$HOME/Projects/Smartzone OS/credentials/groq_api_keys.txt"
export YEP_STT_GROQ_LANGUAGE="${YEP_STT_GROQ_LANGUAGE:-de}"
# Hintergrundlaeufe fuer die Jetzt-Ansicht (06.12.2026): AI Worker schreibt
# die Datei jede Minute (scripts/cockpit_laeufe.py, LaunchAgent).
export YEP_COCKPIT_RUNS_FILE="$HOME/.local/state/ai-worker/cockpit-laeufe.json"
# Nur Warnungen ins launchd-Protokoll: mit INFO wuchs es auf ueber 200 MB.
# Beim Start wird ein zu grosses Protokoll geleert (launchd rotiert nicht).
export LOG_LEVEL="${LOG_LEVEL:-warn}"
for LOGDATEI in "$HOME/Projects/yepanywhere/.memory/yep-launchd.out.log" "$HOME/Projects/yepanywhere/.memory/yep-launchd.err.log"; do
  if [ -f "$LOGDATEI" ] && [ "$(wc -c < "$LOGDATEI")" -gt 52428800 ]; then
    : > "$LOGDATEI"
  fi
done

exec env ENABLED_PROVIDERS="${ENABLED_PROVIDERS-claude,codex,antigravity,codex-oss}" PORT="$PORT" NODE_ENV=production HOST=0.0.0.0 \
  CLI_HOST_OVERRIDE=true \
  TLS_CERT_PATH="$TLS_CERT" TLS_KEY_PATH="$TLS_KEY" \
  "$NODE_BIN" packages/server/dist/index.js
