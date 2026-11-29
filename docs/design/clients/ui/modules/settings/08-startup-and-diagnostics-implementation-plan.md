# Startup and Diagnostics Reopening Plan

Status: pending; Settings navigation remains hidden

## Product Goal

Confirm user tasks before reopening: The default layer answers "whether Ling can work normally, what needs to be processed, and how to enter full operational diagnosis."
Preserved code and historical tests are not proof of current release.

## Surface

- Startup only displays a main status, update time and real problem by default; ready does not display the green health card or the "no diagnosis" empty state.
- Refresh is a lightweight IconButton; if it fails, the old snapshot will be retained and marked as stale.
- The blocker displays a user-understandable representation of the issue and existing fix paths; raw phase, code, path, and payload collapse.
- Settings diagnostics only show recent Run, main status, recent activities and "Open full diagnostics", and do not copy retry/cancel/intervention.
- initial, unavailable, starting, degraded, failed, stale and partial must be projected from the real API state.

## Implementation Boundary

- Reuse `GET /startup/status`, `POST /startup/refresh` and existing Runs domain; no new repair API, route or state machine is added.
- Startup and Runs use separate view models/controllers; AppShell only provides thin navigation and data adapters.
- Old requests cannot be written to the new Run; failure to detail will not clear the list, and failure to refresh will not be disguised as a startup failure.
- focused CSS only manages layout, reusing shared state, list, inspector and feedback components.

## Reopening Gate

- Review Chinese/English product copy and default information levels.
- Run Startup/Runtime/Settings focused and regression tests.
- Real browser coverage `1440x960` Light, `1280x800` Dark, long question, internal scrolling, keyboard, console.
- The evidence enters CI/Release artifacts; the Settings navigation entry is restored only after passing it.

## Hard Stops

Redesign when you need to fake fixes, swallow Runs errors, delete audit records, or change Startup/Runs APIs, permissions, and state machines.
