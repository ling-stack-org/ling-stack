# Simplified session authorization entry

## product contract

The input areas for ordinary conversations, channels, and teammate private chats only provide one approval entrance, with options to request approval, help me approve, or full access; no independent "workspace write" button or permission preset menu is displayed. Selecting full access must be confirmed by the current session, canceling does not change the authorization; leaving full access restores the previously restricted access range. Access control is locked during runtime.

The advanced sandbox configuration in settings is responsible for file access boundaries, and approval entries do not change the scope of the restricted sandbox. The settings can be selected as read-only or full access, and can be reset to the default restricted sandbox; the description of the default sandbox must make it clear that modifications can be made in the project directory, and commands still need to be approved. Full access must not bypass system permissions, host deny rules, or independent approvals. Restricted writing within the current project directory is an enforcement policy and not a standalone default option. Saved data does not require migration compatibility, but must still maintain current security boundaries and explicit full access confirmation at runtime.

## Implementation and acceptance

1. Unify the authorization entrances for the three input areas, and remove redundant default menus and related invalid callbacks.
2. Review settings, permission summaries, accessibility names, and prompts to ensure the Workspace Write option is not presented to users; advanced settings continue to provide necessary file access control.
3. Covers the number of entrances, approval switching, cancellation and confirmation of full access, permission scope and request content after exiting full access for three types of sessions; check settings and permission summary.
4. Test common conversations and settings in the built-in browser to verify there are no redundant entries and check the console; perform web typing, lint, and targeted regressions.
