# Workspace Tools Embedded Reopening Plan

Status: pending; Settings entry remains hidden

## Goal

Let models, AI teammates, and councils reuse real business pages in Settings while maintaining Settings navigation, return, scrolling, and overlay
boundary. Old overviews, iframes, duplicate H1s, or second sets of realm states may not be restored.

## Required Work

- `SettingsWorkspaceToolSurface` only provides shell, label and scroll containment; the business status remains in each Feature.
- The editor/Dialog of Model, Teammate, and Council use global overlay root, and Esc is consistent with focus recovery.
- Settings internal switching tool does not lose Settings return target; explicitly "open conversation/channel" does not leave Settings.
- Pages, Settings content, and realm lists each have only one scroll owner; `1440/1280/980` width does not double scroll or crop.
- Remove old overview and selector without production owner, without copying domain CSS, colors or control visuals.

## Reopening Gate

- Recheck the user value and information level of the three entrances, and hide non-operational or purely technical pages.
- Run Settings, Model, Teammate, Council, AppShell and Dark focused/regression tests.
- Real browser validation across tool switches, Dialog, back, longlist, Light/Dark, console and overflow.
- Evidence enters CI/Release artifacts; the Settings visible entry is restored only after verification is completed.

## Hard Stops

Redesign when it is necessary to add new APIs, routes, ViewIds, permissions, domain status copies, or move the portal/copy the page.
