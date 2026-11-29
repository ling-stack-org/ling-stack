# Cua Driver automatic detection and installation guidance

## Status

This article records the implemented external provider access and installation guidance. it continues to work on standalone
daemon, Web/CLI, source/dev Desktop and explicit `external_local` override.

The default targets for Packaged macOS and Windows Desktop have been
[Bundled Embedded Cua Driver](cua-driver-bundled-embedded.md) replaces it; see
[Bundled Embedded Cua Driver Detailed Design](cua-driver-bundled-embedded-detailed-design.md).
The current code does not yet implement the new goals, so this article describes both the existing behavior and the subsequent fallback behavior.

## Summary

Ling only displays one `Cua Driver` to the user. In external mode, it is on the user's computer
External local driver; Ling is responsible for detecting, configuring MCP, synchronization tools and display installation boot, but is not silent
Download or execute an external installation script. The bundled embedded mode of Packaged Desktop does not work
For this installation process, the provider is provided with Ling release.

Product rules:

- Do not show installation prompt when `cua-driver` is detected.
- When detected but not connected, Ling silently creates a disabled MCP configuration.
- The user must explicitly click enable before Ling can gain control of the computer.
- When macOS is not detected, the installation guide, official link, copy command, specified path and re-detection are displayed;
  Windows currently does not return unavailable Bash guides, which still retain the missing status and explicit absolute path connect
  ability.
- Accessibility functions and screen recording permissions are independent states after installation and are not disguised as "not installed".

## External Fallback User Flow

```text
Open Plugin Manager
  -> Detect local cua-driver
     -> Detected
        -> Connected: show connected or enabled
        -> Not connected: silently create a disabled MCP configuration and show pending enablement
     -> Not detected
        -> macOS shows installation guidance; Windows shows that no external provider was detected
        -> User installs from the platform's official channel, or supplies an absolute path through explicit configuration/API
        -> Detect again
        -> Automatically connect in the disabled state
     -> Platform unsupported
        -> Show unavailable and hide the installation button
```

## External Fallback Visible States

| State | User visible state | Main operation | Installation guide |
| --- | --- | --- | --- |
| `missing` | External Cua Driver not detected | macOS installation boot; Windows redetect/explicit path | only shown if platform guide exists |
| `detected` | Detected, accessing | None | Hide |
| `connected` | Detected, to be enabled | Enable | Hide |
| `ready` | Enabled | Disabled | Hidden |
| `unsupported` | Not supported by current platform | None | Hide |

## External Fallback Installation Guidance

- Official document: <https://cua.ai/docs/cua-driver>
- Official installation command:

  ```bash
  /bin/bash -c "$(curl -fsSL https://cua.ai/driver/install.sh)"
  ```
- This command is only returned as a macOS guide. Windows will not reuse Bash until it officially provides dedicated safe installation commands.
  Copywriting; Advanced users access via explicit absolute paths.

External mode only allows users to actively copy commands or open official documents. It does not automatically execute commands or request
`sudo` does not equate successful installation with authorized system permissions. Bundled embedded provider only in
It is obtained, verified and packaged in Ling's controlled build/release process and is not downloaded when the user runs.

## Single Entry Rule

- It can be seen that the canonical id is fixed to `trusted-local:cua-driver`.
- `bundled:cua-driver` is a historical plug-in shell that only retains direct API and is compatible with saved records and does not enter
  `/plugins` Default list.
- The existing `mcp_cua_driver` is directly reused without repeated creation.
- MCP services resulting from old bundled records can be identified and re-associated with canonical entries.

## Safety Boundaries

- Auto-attachment can only create or repair MCP configurations in a disabled state.
- Automatic detection and automatic access cannot enable plug-ins, call tools, or grant permissions.
- Failure to enable must roll back plugins, contributions, and MCP services to a disabled state.
- GUI input, screen capture, and app control continue to be subject to the existing approval policy.
- Do not log installation script content, screen data, or system privacy permission results to the normal product log.

## Non-goals

- Do not download providers at user runtime, execute public installers, or upgrade bundled providers independently.
- Do not expand the external installation guide to the default path of packaged Desktop.
- The packaged macOS/Windows provider is not implemented in this fallback document; it is still not supported on Linux.
- Does not create a plug-in market or any third-party installation capabilities.
- Does not change MCP tool approval semantics.
- No mobile adaptation.

## Acceptance Criteria

- Packaged macOS/Windows Desktop uses bundled embedded status and platform repair boot, and does not display the installation drawer.
- There is only one Cua Driver for plug-in management.
- When the driver exists, the installation text or install button does not appear.
- When the macOS driver is missing, the installation guide clearly indicates the external source and supports re-detection; Windows missing is not displayed.
  Bash commands not applicable.
- Automatic access remains disabled and tools are synchronized and exposed only when enabled by the user.
- Old interfaces and old records do not result in second visible entries or duplicate MCP services.
