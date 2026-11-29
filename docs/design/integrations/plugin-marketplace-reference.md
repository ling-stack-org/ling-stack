# Ling plug-in store design draft: reference and conclusion

## Reference observation

- **DSh**: The plug-in is the first-level entrance on the left, and the installed plug-ins are listed directly below; the entrance and list are the main structure, and the user does not need to fill in the plug-in source address first.
- **Codex**: Plug-in installation adopts store/list information level, which can distinguish local plug-ins, remote host plug-ins, cloud plug-ins and marketplace; the list also gives the name, source, description, status and installation action, and clearly states the loading, error retry and empty list status.

## The direction of convergence of this manuscript

- The page only retains the two tabs of "Installed/Not Installed", and no longer displays the source sidebar, local plug-in entrance or management form.
- The main area uses a single-column layout with limited width, and the Tab and search box are located on the same toolbar; the window title and official source description are not repeated.
- Use the enable/disable switch for each plug-in for which Tab is installed; use the Install button for each plug-in for which Tab is not installed.
- The official catalog is paginated according to the cursor, and 50 items are requested for the first time. When the scroll is close to the bottom, the next page will be requested and appended to avoid rendering the entire catalog at once.
- When passive, fake plug-ins are not rendered, only the reason and "reload" are displayed; already installed plug-ins can continue to be used.
- Install, enable, and deactivate actions stay within the corresponding row, and only the current row is locked during the operation.

## Prototype entrance

[Open the standalone HTML prototype](../prototypes/plugin-marketplace.html)
