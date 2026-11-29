# Plug-in management adds local plug-ins

## Summary

Plug-in management needs to be responsible for both "viewing existing plug-ins" and "adding trusted local capabilities". The new plug-ins in the first version are not a plug-in market.
Instead, an MCP connection explicitly configured by the user is wrapped into a managed plug-in. The plug-in is created at the same time as the MCP connection and is disabled by default.
The ability to run is only obtained if explicitly enabled by the user.

## Product Flow

- The main action `Add plug-in` (`添加插件`) is available at the top of the plug-in page.
- Click to open the right drawer without leaving the plug-in list.
- The user fills in the plug-in name, description and connection method:
  - `Local command` (`本地命令`): executable command and line-by-line parameters.
  - `HTTP address` (`HTTP 地址`): streamable HTTP MCP address.
- After successful creation, close the drawer and the new plug-in will immediately appear in the list
  with the status `Pending enablement` (`待启用`).
- Users can check the connection before enabling it explicitly.
- `View MCP connection` (`查看 MCP 连接`) in the plug-in details opens the corresponding MCP settings page.

## Table Contract

- The plug-in column displays the icon, name, and a short description in one line, instead of letting the name alone occupy the entire column.
- The status and action columns use fixed widths and are centered within their respective columns.
- The action column header shares the same horizontal center line as the button group.
- Line height allows description to exist but keeps it compact, target 58–64px.
- Only the current main operation displays text; check, deactivate, and details continue to use icon buttons with tooltips.

## Trust And Runtime Boundary

- The source of the new plug-in is fixed to `trusted-local-preset`.
- The creation request cannot carry a plaintext secret; when authentication is required, the secret ref must be configured in the MCP settings later.
- New plug-ins and associated MCPs are disabled by default.
- Enabling the plugin only enables the associated MCP and does not bypass MCP checks, tool synchronization, approval policies, or teammate bindings.
- Plugin checks must check for real MCP connections; they cannot just return "metadata available".

## API Contract

`POST /plugins?cwd=...`

The request contains:

- `displayName`
- `description`
- `transport`

The response returns the created `ManagedPluginView`. The daemon is responsible for generating plug-in ID and MCP server ID, persisting plug-in description,
Contribution relationship and disabled status.

## Non-goals

- No support for GitHub, npm, remote zip, or arbitrary script downloads.
- There is no public plug-in market, automatic updates, or third-party signing system.
- Do not configure secrets, tool approvals, or teammate bindings in the new drawer.
- Ordinary MCP services are not automatically disguised as plug-ins; plug-in associations are only established for connections created from the plug-in new process.

## Acceptance Criteria

- A description is visible below the name in the plugin list.
- The action column width is stable and the title is aligned with the button group.
- Users can create local commands or HTTP MCP plugins.
- Both the plug-in and the MCP remain disabled after creation, and can be checked, enabled and viewed from the plug-in page.
- Clicking submit repeatedly will not generate concurrent duplicate records.
- 1280, 1440, 1920 desktop width without horizontal overflow.
