# Scheduled Source Refresh Verification

The project-level scheduled source refresh remains enabled with a 30-minute cadence and targets `POST /api/scheduled/source-refresh`.

## Observed production behavior

On 19 August 2026, the scheduled task history recorded two failed executions with `http_status: 0` and an `ExecuteCallback` start-to-close timeout. Production service logs from the same investigation showed `"[Auth] Missing session cookie"` when the callback was attempted. This establishes that the deployed application is reachable, but the scheduler is not supplying the authenticated session cookie required for cron identity validation.

The callback is mounted before the static fallback and now emits structured diagnostics for receipt, authentication acceptance, successful completion, and failures. The automated test suite passed after this instrumentation was added.

## Required platform action

The scheduler must attach a valid `app_session_id` session cookie (or the platform must provide an equivalent authenticated cron identity) when invoking the configured callback. Once that platform-side behavior is corrected, run the scheduled task again and confirm that the diagnostics report cron authentication acceptance and a successful collection result.

## Current status

The scheduled source-refresh task is configured and enabled. Its production verification remains blocked solely by the missing scheduler authentication credential; no application-side bypass has been introduced because it would expose a privileged source-collection endpoint.
