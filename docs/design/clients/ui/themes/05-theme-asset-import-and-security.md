# Official Theme Resources and Security

## Goal

It is guaranteed that Ling themes are only data and in-app resources that have been verified by product curation and engineering, and cannot be turned into CSS/JavaScript injection, path traversal, remote tracking, third-party IP or brand replacement portals.

## Current Product Boundary

Ling does not provide theme package import capabilities. `.ling-theme` Archives, third-party theme packages, remote theme resources, Theme Studio generated packages, and in-package runtime artwork are not current product capabilities.

Historical local-import / local-generated data can be retained in local storage for compatibility diagnostics, but cannot continue to be displayed as available themes in the theme list, nor can it be restored to production capability through repair, re-import, or generated portals.

## Official Theme Resources

Official themes only allow the following content:

| Resource | Current Status | Description |
|---|---|---|
| semantic tokens | allowed | Complete token set compiled into `@ling-stack/ui-react` |
| Desktop tokens | allowed | Controlled material and window surface parameters |
| scene metadata | allowed | Contains only registered scene IDs, characters, and corner switches |
| SceneArtwork implementation | allowed | Scene resources owned by the application code and not part of the theme package input |
| Ling Core IP | allowed | Official design assets; silhouette, face, and material rules are fixed by IP contract |
| preview thumbnail | derived | Generated from the same SceneArtwork or swatch, does not accept external files separately |

## Prohibited Theme Content

- `.css`, `.js`, `.mjs`, `.html`, `.wasm`, fonts, executables and scripts.
- Remote URL, data URL, Iconfont, external SVG, iframe and network load declarations.
- Any selector, class name, DOM path, React component, or Feature ID.
- Presentation Profile definition, slot coordinates, opacity/blur original values, or Profile ID not registered.
- Logo, favicon, LingStackLogo replacement or brand approximation assets.
- workspace file, user secret, token, API Key or daemon address.
- Backgrounds, heroes, corner decorations or videos from third-party theme packs.

## Scene Safety

- The Scene ID must come from the application registry.
- The scene does not contain readable text, third-party IP, pseudo-controls, watermarks or logo replacement.
- `mascot` and `corners` can only open/close existing elements of the application and cannot promote business layout.
- When the contrast check fails, raise the mask or fall back to the token-only surface without any CSS remediation.
- UI screenshots, text renderings and window mockups cannot be used as official scenes.

## User Background Safety

User-defined backgrounds are not a Theme Pack resource. It runs independent preference, validation and managed repositories:

- Static images: PNG, JPEG, static WebP, up to 16 MiB, 8192 per side, 16 million pixels.
- Live Wallpapers: MP4, WebM, max 64 MiB, 4096 per side, 120 seconds.
- Reject GIF, APNG, animated WebP, SVG, remote URLs, multiple files, and unknown formats.
- Web is saved to IndexedDB independent stores; Desktop is saved to the managed `backgrounds/` directory under app data.
- The renderer cannot select arbitrary file system paths; Desktop main revalidates size, signature, digest, path, and revision.
- Background resources cannot read network, workspace, daemon, secret, or shell.

## Persistence And Recovery

- User context preferences are submitted using revision, requestId and payload digest.
- Replacement failure retains the old committed; clear is an explicit operation, and a restart or code rollback may not restore cleared references.
- When a resource is found to be damaged during runtime, it returns to the default screen of the current theme, retaining the diagnosis and repair entrance.
- Rolling back only modifies the appearance state and does not refresh the current task, close the Dialog, or clear the input.

## Security Acceptance

- Non-built-in scenes, unknown schemas, illegal tokens, remote URLs, and executable content are all rejected.
- The theme cannot change the logo, main navigation, hide dangerous operations or override the `.ling-ui-*` selector.
- Background file size, signature, dimensions, duration, digest, and managed paths are verified by the corresponding repository.
- Failures of imports, switches, deletes, and rollbacks do not leave half-complete registries.
