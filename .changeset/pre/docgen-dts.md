---
"@renr/parcel-reporter-docgen": patch
---

Export `DocgenData`, `DocgenSubcomponent`, `DocgenProp`, and `DocgenPropType` types and emit sibling `.d.json.ts` declaration files alongside generated component `.json` files so TypeScript preserves strict literal types when importing docgen JSON.
