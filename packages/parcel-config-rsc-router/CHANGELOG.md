# @renr/parcel-config-rsc-router

## 1.0.0-beta.6

### Patch Changes

- [#78](https://github.com/renrizzolo/parcel-rsc-react/pull/78) [`43d283d`](https://github.com/renrizzolo/parcel-rsc-react/commit/43d283d2f72def57a95152e19c6fd4090850bc93) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Follow-up fixes and docs for Parcel `3.0.0-alpha.6` support:

  - `@renr/parcel-plugin-rsc-router`: fix preset `configBindings` path resolution so `source` and `output` resolve relative to the consumer project root instead of `node_modules/@renr/parcel-config-rsc-router`, remove unreachable legacy fallback in `build_success`, and update README for Parcel 3 alpha 6.
  - `@renr/parcel-rsc-router`: re-export `clearFetchCache` from the package entrypoint.
  - `@renr/parcel-config-rsc-router`: update README to document `resolvers` and accurate Parcel 3 alpha 6 plugin hooks.

- Updated dependencies [[`43d283d`](https://github.com/renrizzolo/parcel-rsc-react/commit/43d283d2f72def57a95152e19c6fd4090850bc93)]:
  - @renr/parcel-plugin-rsc-router@1.0.0-beta.25

## 1.0.0-beta.5

### Minor Changes

- [#76](https://github.com/renrizzolo/parcel-rsc-react/pull/76) [`0c43c23`](https://github.com/renrizzolo/parcel-rsc-react/commit/0c43c23025dc90048017c2eacd6c463fbb00eb80) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Upgrade Parcel and `@parcel/rsc` support to `3.0.0-alpha.6`.

  - `@renr/parcel-config-rsc-router`: extend `@parcel/config-rsc` instead of `@parcel/config-default`, bind preset config via `configBindings`, and register `resolvers` for the virtual prerender module.
  - `@renr/parcel-plugin-rsc-router`: pin `parcel-plugin` to `v3.0.0-alpha.6`, handle runtime server environments (`Node`, `Bun`, `Deno`, `Workerd`) instead of deprecated `Environment::ReactServer`, move the prerender entry to a `Resolver::load` virtual module tagged with `Tag` (`BundleGraph::assets_tagged`), and keep `routes.ts` on disk as pure TypeScript.
  - `@renr/parcel-reporter-docgen`: pin `parcel-plugin` to `v3.0.0-alpha.6` and bump `engines.parcel`.
  - `@renr/parcel-rsc-router`: handle `parcelhmrreload` events by clearing the fetch cache and re-fetching the active RSC route in place.

### Patch Changes

- Updated dependencies [[`0c43c23`](https://github.com/renrizzolo/parcel-rsc-react/commit/0c43c23025dc90048017c2eacd6c463fbb00eb80)]:
  - @renr/parcel-plugin-rsc-router@1.0.0-beta.24

## 1.0.0-beta.4

### Patch Changes

- Updated dependencies []:
  - @renr/parcel-plugin-rsc-router@1.0.0-beta.23

## 1.0.0-beta.3

### Patch Changes

- Updated dependencies [[`13ecf94`](https://github.com/renrizzolo/parcel-rsc-react/commit/13ecf947377435520e3cd24c03ba852cd8d31743)]:
  - @renr/parcel-plugin-rsc-router@1.0.0-beta.22

## 1.0.0-beta.2

### Patch Changes

- Updated dependencies [[`5c87a3f`](https://github.com/renrizzolo/parcel-rsc-react/commit/5c87a3f7be73c8d0f68786abb67531d7d7ca109a)]:
  - @renr/parcel-plugin-rsc-router@1.0.0-beta.21

## 1.0.0-beta.1

### Minor Changes

- [#54](https://github.com/renrizzolo/parcel-rsc-react/pull/54) [`5097456`](https://github.com/renrizzolo/parcel-rsc-react/commit/5097456f51733cff8a6ffbb20993c17a1f731155) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Add shared Parcel v3 `.parcelrc` config wiring `@renr/parcel-plugin-rsc-router`.

### Patch Changes

- Updated dependencies [[`5097456`](https://github.com/renrizzolo/parcel-rsc-react/commit/5097456f51733cff8a6ffbb20993c17a1f731155)]:
  - @renr/parcel-plugin-rsc-router@1.0.0-beta.20
