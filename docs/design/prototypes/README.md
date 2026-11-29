# Design prototype

## plugin store

This is an independent prototype used to confirm the information structure of the plug-in page. It does not connect to the production API and does not modify the production page.

```bash
python3 -m http.server 4173 --directory docs/design/prototypes
```

Open <http://127.0.0.1:4173/plugin-marketplace.html>, and the "active/loading/passive" status can be switched in the lower right corner. You can also use `?state=empty` or `?state=loading` directly.

## Settings page concept map

[The [worktree, device storage, and browser settings](settings-storage-browser/README.md) are three static layout studies.
The directory, capacity, website and work tree entries are sample data and are not evidence of product operation.
