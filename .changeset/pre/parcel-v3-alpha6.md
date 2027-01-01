---
"@renr/parcel-config-rsc-router": minor
"@renr/parcel-plugin-rsc-router": minor
"@renr/parcel-reporter-docgen": patch
"@renr/parcel-rsc-router": minor
---

Upgrade Parcel and `@parcel/rsc` support to `3.0.0-alpha.6`.

- `@renr/parcel-config-rsc-router`: extend `@parcel/config-rsc` instead of `@parcel/config-default`, bind preset config via `configBindings`, and register `resolvers` for the virtual prerender module.
- `@renr/parcel-plugin-rsc-router`: pin `parcel-plugin` to `v3.0.0-alpha.6`, handle runtime server environments (`Node`, `Bun`, `Deno`, `Workerd`) instead of deprecated `Environment::ReactServer`, move the prerender entry to a `Resolver::load` virtual module tagged with `Tag` (`BundleGraph::assets_tagged`), and keep `routes.ts` on disk as pure TypeScript.
- `@renr/parcel-reporter-docgen`: pin `parcel-plugin` to `v3.0.0-alpha.6` and bump `engines.parcel`.
- `@renr/parcel-rsc-router`: handle `parcelhmrreload` events by clearing the fetch cache and re-fetching the active RSC route in place.
