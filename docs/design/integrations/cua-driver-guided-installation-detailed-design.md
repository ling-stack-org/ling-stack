# Cua Driver automatic detection and installation guide detailed design

## Status And Scope

This article is the detailed design of the implemented external provider fallback, which is suitable for standalone daemon,
Web/CLI, source/dev Desktop, and explicit `external_local` override.

Packaged macOS and Windows Desktop default provider, process/session chain of responsibility, bridge lease, platform readiness, version lock and
The upgrade strategy consists of
[Bundled Embedded Cua Driver Detailed Design](cua-driver-bundled-embedded-detailed-design.md)
definition. `local_binary`, PATH detection and installation drawer in this article must not override bundled embedded
state.

## Canonical Model

`trusted-local:cua-driver` is the only product entry. daemon continues reading while building catalog
History bundled descriptor and persistent records, but filtered from default list
`bundled:cua-driver`. Request details, verification, installation and uninstallation by old id remain compatible.

canonical entries identify existing access via a fixed MCP id `mcp_cua_driver` and do not rely on old records
plugin id. Canonical contributions are rewritten when connecting, old bundled records remain disabled and
Invisible, no database migration is performed.

## External Setup Projection

`ManagedPluginView.setup`:

```ts
type ManagedPluginSetupState =
  | "detected"
  | "missing"
  | "unsupported"
  | "connected"
  | "ready";

interface ManagedPluginSetupView {
  kind: "local_binary";
  state: ManagedPluginSetupState;
  checkedAt: string;
  detectedCommand?: string;
  guide?: {
    documentationUrl: string;
    installCommand: string;
    supportsCustomCommand: boolean;
  };
}
```

rule:

- Non-macOS/Windows: `unsupported`.
- Executable file not found: `missing`. Currently only macOS returns the official shell guide; Windows
  The connect API can still be called with an explicit absolute path without returning an unavailable Bash installation command.
- File found but no MCP, or the old MCP has not yet established canonical association: `detected`.
- MCP exists but plugin/MCP is not enabled: `connected`.
- Plugins, contributions and MCP are all enabled: `ready`.
- `guide` is only returned on macOS `missing`; Windows does not forge without a dedicated official installation command
  guide.

`GET /plugins` Each request uses `resolveCuaDriverCommand()` for read-only detection and does not write health,
event or database. Priority is explicit path, `PATH`, `~/.local/bin`, Homebrew, and
`/usr/local/bin`, system `/Applications/CuaDriver.app`, and user `~/Applications`
App Bundle executable file. Windows checks after the explicit path and `PATH`
`%LOCALAPPDATA%\Programs\Cua\cua-driver\bin\cua-driver.exe`,
`%USERPROFILE%\.cua-driver\packages\current\cua-driver.exe` and
`%USERPROFILE%\.local\bin\cua-driver.exe`.

## External Connect API

```text
POST /plugins/trusted-local:cua-driver/connect?cwd=...
Content-Type: application/json

{ "command": "/optional/absolute/path" }
```

Joining is an idempotent operation:

1. Verify platform and executable files.
2. Reuse or create `mcp_cua_driver`.
3. The transport is fixed to `stdio`, and the parameter is fixed to `mcp`.
4. When new connections are made or old associations are repaired, MCP, plugin record and contribution are all written as disabled;
   Idempotent duplicate requests that are already fully in `ready` will not actively downgrade the user's enabled connection.
5. Save the parsed absolute command.
6. Write `connected` audit event, but do not start MCP and do not list tools.

Stability error:

- `plugin_binary_not_found`
- `plugin_command_not_executable`
- `plugin_platform_blocked`
- `plugin_connect_failed`

The old `apply-preset` continues to be compatible. Connect is executed internally and then explicitly enabled and tool synchronized.

## External Automatic Web Reconciliation

After the Web list is refreshed, only perform automatic access to the canonical Cua Driver once:

```text
setup.state === detected
and no connect request in flight
and current refresh generation has not attempted connect
  -> POST connect
  -> replace plugin row from response
```

Failure does not loop and retries. A partial error is displayed when the driver disappears or the connection fails; the user clicks to recheck before starting.
Try it next time. Component unloading, refreshing, or status updates cannot cause repeated connect requests.

## Enable Transaction

After the user clicks enable:

1. Enable MCP services and contributions.
2. Start/check MCP.
3. List tools and apply Cua Driver default approval overrides.
4. After success, enable plugin record and save health and tools.
5. When any step fails, the plugin, contribution and MCP are rolled back to disabled, and the health fails to be saved.
   Return `plugin_enable_failed`.

Read-only tools such as `check_permissions`, `list_windows` are allowed by default; click, input, record, etc. external
Side Effect Tools Keep Asking.

## External Web Presentation

- Cua Driver line does not show `Bundled`/`Trusted local` double entry.
- macOS `missing`: Displays "Cua Driver has not been installed" and the main button "Install Boot".
- Windows `missing`: Displays that no external provider is detected; Bash installation commands are not currently displayed.
  Advanced users provide absolute paths via configuration or the connect API.
- The guide uses a lightweight right drawer instead of full-screen pop-ups.
- The drawer contains official sources, copy commands, open documents, absolute path input and redetection.
- `detected`: Displays lightweight "Detected, Connecting", no installation button.
- `connected`: Display "Detected, to be enabled" and enable button.
- `ready`: Shows enabled, no installation instructions appear.
- Use short-lived feedback on successful replication; detection or connection errors persist until redetection is successful.

## Module Boundaries

- contracts only define setup/connect wire types.
- daemon `presets.ts` is responsible for detecting and official boot metadata.
- `cua-driver.ts` is responsible for detection, connection and rollback, `cua-driver-activation.ts` is responsible for explicit enabling,
  MCP checks and tools synchronize transactions to avoid further expansion of routes.
- Web domain is responsible for automatically accessing deduplication and mutation states.
- The new Cua Driver installation guide component is responsible for the drawer, and the Plugin Manager page is only displayed in combination.
