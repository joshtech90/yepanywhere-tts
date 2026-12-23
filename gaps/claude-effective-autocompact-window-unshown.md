# Claude effective window is missing from model cards and subagent progress

Session context meters use Claude Code's effective window (see
[Claude 1M context](../topics/claude-1m-context.md)), but these surfaces still use
the model's full window, and so does one threshold:

- Model cards and the compact-early setting take `contextWindow` from the
  provider's model list, so the token hint beside the slider
  (`packages/client/src/pages/settings/compactSettingsControls.tsx`) shows a
  share of 1M where Claude applies the percentage to 400k.
- Live subagent progress in `packages/client/src/hooks/useStreamingContent.ts`
  divides by `getModelContextWindow(model)`.
- YA-orchestrated compaction prefers the launch-resolved
  `compactAtContextWindow` over the live window
  (`packages/server/src/supervisor/Supervisor.ts`). That window is looked up by
  alias (`opus`), which only the provider's model list fills, so an 80 % setting
  waits for 800k while Claude already compacts at about 367k.

The exact trigger (`autoCompactThreshold`, for example 367,000) is shown only in
the on-demand usage breakdown.

Not fixed in place: the reported defect was the session percentage. Direction:
let the model list prefer `ModelInfoService` observations, and pass the
session's own window to subagents on the same model.

Found 2026-12-07 while diagnosing early Claude auto-compactions on 1M models;
narrowed 2026-12-23 when the session meter was fixed.
