# Web and Desktop Surface Specifications

## Shared Contract

Web and Electron Desktop share component structure, state semantics, typography, dimensions, and interactions. Desktop does not copy
feature page, without bypassing daemon permissions and state machines through native menus.

Web and Desktop use the same Theme Pack manifest, semantic tokens, and ThemeRegistry.
Light/Dark are two independent themes `ling-light` / `ling-dark` and are not redefined at the Desktop layer.
Presentation Profile and Theme Compiler must also be shared, and the platform cannot create private Profile forks.

## Web Surface

- Optical white, crisp borders, low shadows.
- Prioritize content density and browser compatibility.
- Do not use large areas of blur or transparent backgrounds.

## Desktop Surface

- Use `[data-client="desktop"]` to override window, sidebar and overlay surface tokens.
- Allows limited blur, window rounded corners, and native chrome, but body text, tables, and Inspector remain clear.
- Overlay and window materials cannot reduce text contrast.
- System notifications, tray, keychain, and window lifecycle belong to the Desktop shell and do not enter shared components.
- Theme Pack's optional Desktop tokens express material intent only, macOS/Windows adapter
  Determines whether blur, Mica or opaque fallback can be used.
- Profile's `frosted` can be mapped to different native materials on macOS/Windows, but is unsupported/reduced
  transparency must fall back to the same verified solid surface.
- Desktop does not use platform-specific selectors to replicate Button, Dialog, Menu, Toast, and Composer styles.

Desktop contains three types of surfaces that cannot be treated with an undifferentiated set of window CSS:

| Surface | UI owner | Visual rule |
|---|---|---|
| Main BrowserWindow | shared Web AppShell | Share feature UI with Web, only add window chrome, drag region and client surface token |
| Utility BrowserWindow | `@ling-stack/ui-react` compact primitives | Small size, stable geometry, clear state, 32px actions, no copying AppShell |
| Native OS Dialog | Electron main process | Only used for startup, permissions and recovery paths that cannot enter the renderer. The text and actions are from typed catalog |

Computer Use PiP belongs to utility BrowserWindow. The theme only affects the window chrome, status layer and controls, not the captured
Video pixels have filter, blend mode, opacity, or color correction applied. PiP in `320x200`, `420x263`
Keep the same information priority as `480x300`, and the only recovery action cannot be hidden because the window becomes smaller.

The current-session capability control in the main window must be the same in the channel, normal conversation and AI teammate private chat.
Shared components. Use anchor feedback when the command fails and do not increase the Header height; the semantics of Show, Hide, Close and Stop must not be used
Merged due to different platforms or surfaces.

## Theme Bootstrap

The first frame must read the final valid ThemeSelection and Theme Pack to avoid black flash, white flash or default theme flash.

- Desktop defaults to System selection, system light parsing `ling-light`, dark parsing `ling-dark`.
- Manually select a specific Theme Pack and enter fixed mode, which will not change with the appearance of the OS.
- Desktop preload injects the verified selection and bootstrap snapshot before the first frame of the renderer.
- Shared UI responses `data-ui-theme`, `data-color-scheme` and semantic variables, do not have persistence.
- The shared presentation layer responds with `data-ui-presentation`; the Feature page cannot read this attribute.
- The main window and each utility renderer use the same theme snapshot with revision; old revisions must be ignored.
- Theme or language changes cannot rebuild the BrowserWindow, React root, MediaStream, or current task state.
- When PiP lacks a topic snapshot, it can only fall back to the built-in security token corresponding to the color scheme and does not read it.
  `prefers-color-scheme` Establishes a second set of topic ownership.

## Cross-Platform Geometry

- macOS and Windows use the same control height, hit area, font level and content min/max. The system chrome difference is determined by
  Desktop adapter absorbed.
- Acceptance covers macOS arm64/x64, Windows x64, and 100%, 125%, 150%, and 200% display scale.
- Window dragging, resize, snap, display change and obstacle avoidance by Desktop window adapter
  Handling, component CSS does not infer screen coordinates.
- shared main-window CSS only defines renderer hit zone: macOS Header/confirmed-empty region declares drag,
  Interactive descendants declare no-drag; the actual window coordinates, display, and movement results are still the responsibility of the Electron/native adapter.
- Windows high contrast, macOS reduced transparency and reduced motion are all required without losing motion.
  fallback; does not allow screenshots to be taken correctly only on macOS.

## Acceptance

The same Function ID should have the same name, status, action and danger level in Web/Desktop. Allow surface materials
Different, different business semantics and component behaviors are not allowed.

The same Theme Pack must maintain consistent semantic color, contrast, component geometry, and state across Web/macOS/Windows.
Use an opaque fallback when the platform cannot implement a certain material, instead of using another set of Feature CSS.

The same generated Theme Pack must also maintain Profile ID, artwork slots, safe area and Compiler output
Consistent; platforms only allow differences in window material, system chrome, and managed file paths.

Desktop completion also requires that the main window, native recovery and utility windows all have evidence of real clients. Web
Playwright adoption is not a substitute for the Electron renderer, window behavior, DPI, or assistive technology acceptance.
