---
"@renr/parcel-reporter-docgen": patch
---

Preserve mapped-union key declaration order and format the object shape directly without inventing a synthetic `type Value` alias, prevent optional stop-type union aliases (`ElementType`, `Ref`, etc.) from expanding, invalidate mtime cache when the reporter or `tsconfig.json` changes, and add a `--force` CLI flag.
