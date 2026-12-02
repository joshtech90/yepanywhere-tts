---
name: server-tests-umgebungsfehler-mac
description: "Zwei yep-Server-Tests scheitern am Mac dauerhaft, auch auf reinem upstream/main; blockieren das Gate des automatischen Upstream-Merges"
metadata:
  node_type: memory
  type: project
  originSessionId: 862f3e0d-ec8d-4fe0-9d77-8686bf4c1858
  modified: 2026-11-23T08:52:36.496Z
---

Stand 23.11.2026: Auf Joschas Mac scheitern zwei Server-Tests in jedem Lauf, auch
auf dem Fork-Stand c9b0775e8 und auf reinem upstream/main (gegengeprueft in
getrennten Worktrees):

- `test/network/connection-safe-settings.test.ts` > "applies concurrent changes one after another" (fetch ECONNRESET)
- `test/scripts/provider-host-system.test.mjs` > "retains the original callback, provider and worker…" (project-queue `paused` statt `running`)

**Why:** Der automatische Merge-Auftrag committet nur bei gruenen Server-Tests. Deshalb
wurde der Merge vom 23.11. trotz sauberer Aufloesung zurueckgerollt.

**How to apply:** Vor dem naechsten Merge-Versuch klaeren, ob Joscha diese beiden Tests
als bekannte Ausnahme freigibt oder die Ursache behoben wird. Aufloesung vom 23.11.:
antigravity.ts/.test von upstream (upstream kann jetzt selbst mit Antworten umgehen, die
zwischen den Zuegen eintreffen), gemini-acp.ts plus Fork-Tests gemini-abort/gemini-gateway geloescht
(upstream hat das Gemini-CLI eingestellt), codex-discovery beide Seiten, Supervisor HEAD
(resolvePermissionMode), Lockfile mit TTS plus genai 2.32.0. Siehe [[auftrag-upstream-merge-2026-09-30]].
