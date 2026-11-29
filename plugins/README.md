# Ling Official Plugin Catalog

The three platform plugins maintain their source, builds, and release documentation in their respective repositories. The main repository maintains the plugin interfaces, runtime integration, and catalog signing.

| Plugin | Standalone repository |
| --- | --- |
| PDF Documents (`official:pdf-documents`) | Development candidate archives in this repository; formal releases enter the official catalog |
| Office Processing (`official:office-processing`) | Development candidate archives in this repository; formal releases enter the official catalog |
| Office Documents (`official:office-documents`) native Excel helper | [ling-plugin-office-documents](https://github.com/ling-stack-org/ling-plugin-office-documents) |
| Ling for Chrome extension and Native Host | [ling-plugin-chrome-browser](https://github.com/ling-plugin-chrome-browser) |
| Cua Driver provider | [ling-plugin-cua-driver](https://github.com/ling-plugin-cua-driver) |

The Official plugin catalog workflow verifies the pinned Release, source commit, and SHA-256 of each platform package across the three repositories, then generates `catalog.json` and `catalog.sig`. When a formal release is selected, the snapshot is written to the `official-plugin-catalog` branch. The client uses the embedded public key to verify the catalog, downloaded packages, and runtime file manifest. At present PDF and Office Processing are available only as local development candidates and are not in the formal catalog.

Generate a local development catalog with the following commands.

```sh
node scripts/plugins/package-plugin.mjs --platform darwin --arch arm64 --channel dev
node scripts/plugins/generate-catalog.mjs
```

After setting `LING_PLUGIN_CATALOG_FILE`, the daemon reads the `local-dev` package from `dist/` beside the catalog file. The native runtime in the formal Desktop build must verify it with the release public key.

[Packaging, runtime, and switching acceptance](../docs/design/integrations/plugin-independent-packaging.md)
