# @renr/parcel-rsc-router

## 1.0.0-beta.18

### Patch Changes

- [#78](https://github.com/renrizzolo/parcel-rsc-react/pull/78) [`43d283d`](https://github.com/renrizzolo/parcel-rsc-react/commit/43d283d2f72def57a95152e19c6fd4090850bc93) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Follow-up fixes and docs for Parcel `3.0.0-alpha.6` support:

  - `@renr/parcel-plugin-rsc-router`: fix preset `configBindings` path resolution so `source` and `output` resolve relative to the consumer project root instead of `node_modules/@renr/parcel-config-rsc-router`, remove unreachable legacy fallback in `build_success`, and update README for Parcel 3 alpha 6.
  - `@renr/parcel-rsc-router`: re-export `clearFetchCache` from the package entrypoint.
  - `@renr/parcel-config-rsc-router`: update README to document `resolvers` and accurate Parcel 3 alpha 6 plugin hooks.

## 1.0.0-beta.17

### Minor Changes

- [#76](https://github.com/renrizzolo/parcel-rsc-react/pull/76) [`0c43c23`](https://github.com/renrizzolo/parcel-rsc-react/commit/0c43c23025dc90048017c2eacd6c463fbb00eb80) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Upgrade Parcel and `@parcel/rsc` support to `3.0.0-alpha.6`.

  - `@renr/parcel-config-rsc-router`: extend `@parcel/config-rsc` instead of `@parcel/config-default`, bind preset config via `configBindings`, and register `resolvers` for the virtual prerender module.
  - `@renr/parcel-plugin-rsc-router`: pin `parcel-plugin` to `v3.0.0-alpha.6`, handle runtime server environments (`Node`, `Bun`, `Deno`, `Workerd`) instead of deprecated `Environment::ReactServer`, move the prerender entry to a `Resolver::load` virtual module tagged with `Tag` (`BundleGraph::assets_tagged`), and keep `routes.ts` on disk as pure TypeScript.
  - `@renr/parcel-reporter-docgen`: pin `parcel-plugin` to `v3.0.0-alpha.6` and bump `engines.parcel`.
  - `@renr/parcel-rsc-router`: handle `parcelhmrreload` events by clearing the fetch cache and re-fetching the active RSC route in place.

## 1.0.0-beta.16

### Patch Changes

- [#74](https://github.com/renrizzolo/parcel-rsc-react/pull/74) [`cc6c09c`](https://github.com/renrizzolo/parcel-rsc-react/commit/cc6c09c2dfd6db3eb03725d05082b1c91851c615) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Defer scroll restoration and history push until after RSC navigation commits so pages no longer scroll before the new route finishes rendering, and preserve native browser scroll restoration on page refresh (deferring `scrollRestoration = "manual"` until `load` and restoring `"auto"` on `pagehide`).

## 1.0.0-beta.15

### Patch Changes

- [#70](https://github.com/renrizzolo/parcel-rsc-react/pull/70) [`13ecf94`](https://github.com/renrizzolo/parcel-rsc-react/commit/13ecf947377435520e3cd24c03ba852cd8d31743) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Speed up development prerendering with a persistent Node worker and incremental route rendering:

  - **`@renr/parcel-rsc-router`**: add `onlyRoutes` option (and `PARCEL_RSC_ONLY_ROUTES` env var fallback) to `prerenderStaticSite()` so single-page edits only re-render affected routes while keeping full `pageProps.pages` metadata.
  - **`@renr/parcel-plugin-rsc-router`**: register `__parcelRscPrerender()` on `globalThis` from the generated server footer, keep a persistent dev prerender worker warm across rebuilds via `module.registerHooks` (with automatic recycling and one-shot fallback), pass `--stack-trace-limit=1` in dev mode, detect single-page incremental rebuilds from changed server bundles, and log prerender scope and duration in `build_success`.

## 1.0.0-beta.14

### Patch Changes

- [#66](https://github.com/renrizzolo/parcel-rsc-react/pull/66) [`5c87a3f`](https://github.com/renrizzolo/parcel-rsc-react/commit/5c87a3f7be73c8d0f68786abb67531d7d7ca109a) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Parallelize dynamic page module imports with `Promise.all` in the generated server prerender footer, pre-create output directories once, and prerender routes and HTML/RSC streams concurrently (with a configurable `concurrency` option defaulting to `6` and early worker abort on error).

## 1.0.0-beta.13

### Minor Changes

- [#54](https://github.com/renrizzolo/parcel-rsc-react/pull/54) [`5097456`](https://github.com/renrizzolo/parcel-rsc-react/commit/5097456f51733cff8a6ffbb20993c17a1f731155) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Add `@renr/parcel-rsc-router/prerender` (`prerenderStaticSite`) for Parcel v3 static HTML/RSC generation, resolve and cache `bootstrapScript` from wrapped layout components (e.g. compiled MDX pages) without invoking async pages outside React, and update `@parcel/rsc` peer dependency to `^3.0.0-alpha.3`.

## 1.0.0-beta.12

### Patch Changes

- [#49](https://github.com/renrizzolo/parcel-rsc-react/pull/49) [`2b717ba`](https://github.com/renrizzolo/parcel-rsc-react/commit/2b717ba3b3bf9d1ebc059c777d18f45f5ef54ec9) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Fix scroll restoration: push history state before rendering new root, set manual scrollRestoration, and track URL/state changes reliably.

## 1.0.0-beta.11

### Minor Changes

- [#45](https://github.com/renrizzolo/parcel-rsc-react/pull/45) [`818e6cd`](https://github.com/renrizzolo/parcel-rsc-react/commit/818e6cdf1ae13fed81597a62395c5a9004a850fe) Thanks [@renrizzolo](https://github.com/renrizzolo)! - increase prefetch cache size, add prefetch delay

## 1.0.0-beta.10

### Minor Changes

- [#39](https://github.com/renrizzolo/parcel-rsc-react/pull/39) [`a54a268`](https://github.com/renrizzolo/parcel-rsc-react/commit/a54a2681a4004672ec46092bf88636133f9c2572) Thanks [@renrizzolo](https://github.com/renrizzolo)! - - Add link prefetch
  - Add prettier config resolution

## 1.0.0-alpha.9

### Patch Changes

- [#37](https://github.com/renrizzolo/parcel-rsc-react/pull/37) [`b6e27a0`](https://github.com/renrizzolo/parcel-rsc-react/commit/b6e27a053a5325af7b3136629a8e162606e302a9) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Update packages

## 1.0.0-alpha.8

### Minor Changes

- [#35](https://github.com/renrizzolo/parcel-rsc-react/pull/35) [`c8c5a7a`](https://github.com/renrizzolo/parcel-rsc-react/commit/c8c5a7aa791f379b0b950a103923afa71113bf4d) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Add a PageProps export with typed currentPage.url

## 1.0.0-alpha.7

### Patch Changes

- 894c514: bump version to fix package.json

## 1.0.0-alpha.6

### Patch Changes

- 16aa443: update dependencies

## 1.0.0-alpha.5

### Patch Changes

- 9a42e35: update React dependencies

## 1.0.0-alpha.4

### Minor Changes

- cd26ccf: update rsc dependencies

## 1.0.0-alpha.3

### Patch Changes

- ab80545: Update readme

## 1.0.0-alpha.2

### Major Changes

- db9a40c: Add router context / client side routing implementation.

  Breaking Changes:

  - The router context is now required to use `<Link/>`. Make sure to wrap your application with the `RouterProvider` and provide your routes to it.

## 0.1.0-alpha.1

### Minor Changes

- ea01503: Add Link component, RSC client navigation

## 0.1.0-alpha.0

### Minor Changes

- Init route types
