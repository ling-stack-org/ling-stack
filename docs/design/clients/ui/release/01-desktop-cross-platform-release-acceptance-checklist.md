# Desktop cross-platform publishing acceptance checklist

## Purpose

This manifest takes over the packaged Desktop platform access for UI 2.0. It is release ready and does not block P9-EF or Web UI 2.0 mainline
closeout, and Web/Playwright results may not be used as a substitute for real installation packages and actual platform evidence.

## Release Gates

| Gate | Platform | Required evidence | Status |
|---|---|---|---|
| DESKTOP-RELEASE-MAC-ARM64 | Apple Silicon macOS | packaged launch/restart, Light/Dark, Input/Motion, window restore, main-window Home + collapsed Sidebar drag/no-drag coordinate smoke, 0 runtime error | partial; main-window drag contract implemented, see [Desktop Client Shell](../modules/18-Desktop-Client-Shell.md) |
| DESKTOP-RELEASE-MAC-X64 | Intel macOS x64 | clean install, first launch, restart, window chrome, font/control geometry, theme startup, CUA/PiP | pending |
| DESKTOP-RELEASE-WIN-X64 | Windows 11 x64 | installer, first launch, restart, DPI 100/125/150%, window chrome, font/control geometry, theme startup, CUA/PiP | pending |
| DESKTOP-RELEASE-AT-MAC | macOS | VoiceOver keyboard path, focus order, Dialog/Drawer/Menu announcements | pending |
| DESKTOP-RELEASE-AT-WIN | Windows | Narrator or NVDA, High Contrast, keyboard path, focus order | pending |
| DESKTOP-RELEASE-RESTART | macOS + Windows | first-frame theme, no black flash, persisted window/layout/theme, daemon recovery | pending |

## Evidence Contract

- Record commit, package version, OS build, CPU architecture, display scale, locale and theme per platform.
- Screenshots must be from a real packaged app, not Vite, Playwright Web or Electron dev renderer.
- Each gate retains launch/restart logs, runtime errors, full-size screenshots, and SHA-256 metadata.
- Platform differences can only go into Desktop surface tokens, window chrome or native bridge, not duplicate web components.
- macOS main-window drag evidence must record window bounds, safe target, no-drag control, reset results, before and after drag,
  `app.asar` and packaged Web resource tree hash; Windows continues to use native title bar and does not perform renderer drag smoke.
- The logo continues to be a protected asset and cannot be replaced, redrawn, changed in color or proportion.

## Release Decision

After P9-EF is completed, the Web UI 2.0 mainline can be declared complete, but Desktop release-ready cannot be declared based on this. Only this list corresponds to the target platform
Only after all are passed, the platform installation package is allowed to be released. A single platform pass does not automatically extrapolate to another platform or CPU architecture.
