# Desktop Compact Window and Capability Control

Status: active UI2 Desktop component contract
Owner: `@ling-stack/ui-react` Desktop components and Desktop renderers
Last verified: 2026-08-03
Code anchors: `packages/ui-react/src/desktop/`, `apps/desktop/renderer/`
Test anchors: `apps/desktop/tests/computer-use-preview-renderer.spec.ts`, `apps/desktop/tests/computer-use-page-deck-view-model.test.mjs`

This contract covers the shared window skeleton of compact Desktop renderers such as PiP and Computer Use preview. It does not own Electron,
IPC, CUA state machine or media life cycle.

- The header provides a draggable area, and all interactive controls are marked no-drag; window control follows the macOS/Windows platform convention.
- The minimum window still retains the current object, main state and unique recovery action, and auxiliary information can be collapsed but cannot cause no way out.
- The current conversation ability control uses the same components and authorization semantics in channels, normal conversations, and teammate private messages.
- IconButton, Menu, Tooltip, StatusIndicator and feedback reuse shared components, and the click area is not smaller than `32x32px`.
- The status overlay does not block key content; retry/close is provided for errors, stop is provided during operation, and permanent labels are not created in normal status.
- Theme, locale, and capabilities are injected by the Desktop main's typed snapshot; the renderer does not have direct access to local settings or files.
- Reduced motion, reduced transparency, forced colors, and high DPI maintain readable, operable, and stable geometry.
