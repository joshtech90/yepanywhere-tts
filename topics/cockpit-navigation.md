# Cockpit document links and return navigation

The personal Cockpit transcript opens confirmed project-file and local-file links in a
separate browser tab, preserving the session, scroll position and draft.
The existing authenticated file viewer owns access checks and document
rendering, including Markdown and isolated HTML. Local-file links use the
same viewer with the exact absolute path and current project context; direct
and relay links retain their owning source base. This does not add a file
grant or execute document scripts on the application origin.

On macOS, document links and external HTTP(S) links open in Google Chrome;
if Chrome is absent, the default browser is used. Internal app pages such as
settings stay in the native WebView, preserving their app-local preferences.
Mailto links use the system handler. Other external schemes are not opened
by the native new-window delegate.

A macOS app can explicitly open a Cockpit HTTPS session link with Yep Cockpit.
Both a cold launch and an already running app select the configured computer
and bring the linked session to the front. Opening the same session again
preserves the loaded page. Other origins, queries, fragments and non-session
paths are ignored. The app does not register as a default browser.

If the external browser needs a fresh login, successful authentication returns
to the complete requested viewer URL, including its file query and fragment.
Authentication credentials, principals and server-side file grants are unchanged.

The classic navigation shell always displays a visible **Yep Cockpit** link
above the content, on desktop and phone, including standalone file pages.
It returns to the stored Cockpit destination for the same direct/relay base,
or to that base's Cockpit entry when no matching destination is stored.
Public shares do not acquire the authenticated navigation shell.

## Cockpit-Einstellungen

The gear at the foot of the sidebar and the phone drawer opens
`/cockpit?view=settings` within the current source, including relay sources.
The page offers System, Light and Dark, separate saved palettes for Light and
Dark, keyboard shortcuts, the hidden sessions list and the existing settings.
The existing settings open in a new tab on desktop. On phones they open in
the same window, and the Cockpit return link leads back to the Cockpit
settings page on the same source. The gear identifies the current page while
the settings page is open.

Standard remains the default design. Studio uses the same local appearance
profile, colours and routes. Its desktop toolbar sits beside the session list,
leaving the full sidebar height for sessions. On phones the drawer keeps
text labels. The home view puts waiting and active sessions side by side
when space permits. A wide New session view pairs the message with its
settings. With reduced motion enabled Studio skips its entrance and press
animations.

## Session info and sidebar search

The open session header shows context usage as a percentage on a button
at least 44 px high and wide. Standard uses plain text. Studio adds a ring
only for a known percentage and labels Next when space permits. When a reliable
percentage is unavailable, the button shows the compact token count if
known, or a dash. It opens Session info in a phone sheet or an anchored
desktop popover. The panel shows the session name, model, thinking, project
folder, source computer and context usage. The folder's full path remains
selectable and available in its tooltip. For the local source, a valid
`selfLabel` in `/cockpit-peer.json` names the computer, even without a switch
target. Other sources use the saved connection name or hostname when
available. Model and thinking are read-only here. New session and handoff
under More offer both choices. Follow-up turns keep the process's thinking
settings. Resuming a stopped session restores saved settings when available.
Browser-wide thinking preferences do not override these settings.

Editing the name in Session info uses the existing metadata action for the
current session ID. Enter or leaving the editor saves a nonempty changed
name once. Escape abandons the edit and leaves Session info open.

Search keeps the label “Search” (“Suchen” in German) in the desktop sidebar
and phone drawer. Its icon and text use the same size and alignment as the
session and project links. The Studio desktop toolbar exposes these labels
as accessible names and tooltips on its icons.

## Cockpit dictation

While recording, Escape discards from the microphone or the message field.
During input method composition it remains available to the input method.
A long press on the microphone also discards and leaves the next keyboard
activation available. The arrow stops the recording and submits the
transcript with the current draft. It can still request direct submission
after the automatic recording limit and before the browser delivers the stop
event. While transcribing, the arrow, queue button and Ctrl/Cmd+Enter cannot
submit. Typing remains available.

When the transcript for an existing session arrives after its composer has
unmounted, it is appended to that session's saved draft, including after a
direct-send request. Reopening the session shows the updated draft. The
transcription does not submit a message in that case. If the transcription
fails after the composer unmounts, its recording is unavailable for retry.
