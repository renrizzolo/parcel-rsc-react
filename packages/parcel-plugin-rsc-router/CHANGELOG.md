# @renr/parcel-reporter-rsc-router

## 1.0.0-beta.25

### Patch Changes

- [#78](https://github.com/renrizzolo/parcel-rsc-react/pull/78) [`43d283d`](https://github.com/renrizzolo/parcel-rsc-react/commit/43d283d2f72def57a95152e19c6fd4090850bc93) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Follow-up fixes and docs for Parcel `3.0.0-alpha.6` support:

  - `@renr/parcel-plugin-rsc-router`: fix preset `configBindings` path resolution so `source` and `output` resolve relative to the consumer project root instead of `node_modules/@renr/parcel-config-rsc-router`, remove unreachable legacy fallback in `build_success`, and update README for Parcel 3 alpha 6.
  - `@renr/parcel-rsc-router`: re-export `clearFetchCache` from the package entrypoint.
  - `@renr/parcel-config-rsc-router`: update README to document `resolvers` and accurate Parcel 3 alpha 6 plugin hooks.

- Updated dependencies [[`43d283d`](https://github.com/renrizzolo/parcel-rsc-react/commit/43d283d2f72def57a95152e19c6fd4090850bc93)]:
  - @renr/parcel-rsc-router@1.0.0-beta.18

## 1.0.0-beta.24

### Minor Changes

- [#76](https://github.com/renrizzolo/parcel-rsc-react/pull/76) [`0c43c23`](https://github.com/renrizzolo/parcel-rsc-react/commit/0c43c23025dc90048017c2eacd6c463fbb00eb80) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Upgrade Parcel and `@parcel/rsc` support to `3.0.0-alpha.6`.

  - `@renr/parcel-config-rsc-router`: extend `@parcel/config-rsc` instead of `@parcel/config-default`, bind preset config via `configBindings`, and register `resolvers` for the virtual prerender module.
  - `@renr/parcel-plugin-rsc-router`: pin `parcel-plugin` to `v3.0.0-alpha.6`, handle runtime server environments (`Node`, `Bun`, `Deno`, `Workerd`) instead of deprecated `Environment::ReactServer`, move the prerender entry to a `Resolver::load` virtual module tagged with `Tag` (`BundleGraph::assets_tagged`), and keep `routes.ts` on disk as pure TypeScript.
  - `@renr/parcel-reporter-docgen`: pin `parcel-plugin` to `v3.0.0-alpha.6` and bump `engines.parcel`.
  - `@renr/parcel-rsc-router`: handle `parcelhmrreload` events by clearing the fetch cache and re-fetching the active RSC route in place.

### Patch Changes

- Updated dependencies [[`0c43c23`](https://github.com/renrizzolo/parcel-rsc-react/commit/0c43c23025dc90048017c2eacd6c463fbb00eb80)]:
  - @renr/parcel-rsc-router@1.0.0-beta.17

## 1.0.0-beta.23

### Patch Changes

- Updated dependencies [[`cc6c09c`](https://github.com/renrizzolo/parcel-rsc-react/commit/cc6c09c2dfd6db3eb03725d05082b1c91851c615)]:
  - @renr/parcel-rsc-router@1.0.0-beta.16

## 1.0.0-beta.22

### Patch Changes

- [#70](https://github.com/renrizzolo/parcel-rsc-react/pull/70) [`13ecf94`](https://github.com/renrizzolo/parcel-rsc-react/commit/13ecf947377435520e3cd24c03ba852cd8d31743) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Speed up development prerendering with a persistent Node worker and incremental route rendering:

  - **`@renr/parcel-rsc-router`**: add `onlyRoutes` option (and `PARCEL_RSC_ONLY_ROUTES` env var fallback) to `prerenderStaticSite()` so single-page edits only re-render affected routes while keeping full `pageProps.pages` metadata.
  - **`@renr/parcel-plugin-rsc-router`**: register `__parcelRscPrerender()` on `globalThis` from the generated server footer, keep a persistent dev prerender worker warm across rebuilds via `module.registerHooks` (with automatic recycling and one-shot fallback), pass `--stack-trace-limit=1` in dev mode, detect single-page incremental rebuilds from changed server bundles, and log prerender scope and duration in `build_success`.

- Updated dependencies [[`13ecf94`](https://github.com/renrizzolo/parcel-rsc-react/commit/13ecf947377435520e3cd24c03ba852cd8d31743)]:
  - @renr/parcel-rsc-router@1.0.0-beta.15

## 1.0.0-beta.21

### Patch Changes

- [#66](https://github.com/renrizzolo/parcel-rsc-react/pull/66) [`5c87a3f`](https://github.com/renrizzolo/parcel-rsc-react/commit/5c87a3f7be73c8d0f68786abb67531d7d7ca109a) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Parallelize dynamic page module imports with `Promise.all` in the generated server prerender footer, pre-create output directories once, and prerender routes and HTML/RSC streams concurrently (with a configurable `concurrency` option defaulting to `6` and early worker abort on error).
- Updated dependencies [[`5c87a3f`](https://github.com/renrizzolo/parcel-rsc-react/commit/5c87a3f7be73c8d0f68786abb67531d7d7ca109a)]:
  - @renr/parcel-rsc-router@1.0.0-beta.14

## 1.0.0-beta.20

### Major Changes

- [#54](https://github.com/renrizzolo/parcel-rsc-react/pull/54) [`5097456`](https://github.com/renrizzolo/parcel-rsc-react/commit/5097456f51733cff8a6ffbb20993c17a1f731155) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Introduce native Rust Parcel v3 transformer and reporter plugin (replacing `@renr/parcel-reporter-rsc-router`) that generates typed filesystem routes, injects the server-side prerender footer (using JS-compatible `Reflect.get`/`Reflect.set`), tracks page path changes without redundant mtime-driven rewrites, and hashes built bundles to skip unchanged prerenders.

### Patch Changes

- Updated dependencies [[`5097456`](https://github.com/renrizzolo/parcel-rsc-react/commit/5097456f51733cff8a6ffbb20993c17a1f731155)]:
  - @renr/parcel-rsc-router@1.0.0-beta.13

## 1.0.0-beta.20

### Patch Changes

- Updated dependencies [[`2b717ba`](https://github.com/renrizzolo/parcel-rsc-react/commit/2b717ba3b3bf9d1ebc059c777d18f45f5ef54ec9)]:
  - @renr/parcel-rsc-router@1.0.0-beta.12

## 1.0.0-beta.19

### Minor Changes

- [#47](https://github.com/renrizzolo/parcel-rsc-react/pull/47) [`40bddbe`](https://github.com/renrizzolo/parcel-rsc-react/commit/40bddbe4fa71e8d0ed19c8e7ff9ddd0e637fd96b) Thanks [@renrizzolo](https://github.com/renrizzolo)! - - Switch code formatting to oxfmt
  - Add watch-mode file mtime caching in `generateRoutes`
  - Only log route summary with page count when routes are written
  - Avoid running code formatting unconditionally
  - Check `process.cwd()` package.json first for `react-static` target before falling back to `options.projectRoot`

## 1.0.0-beta.18

### Patch Changes

- Updated dependencies [[`818e6cd`](https://github.com/renrizzolo/parcel-rsc-react/commit/818e6cdf1ae13fed81597a62395c5a9004a850fe)]:
  - @renr/parcel-rsc-router@1.0.0-beta.11

## 1.0.0-beta.17

### Minor Changes

- [#39](https://github.com/renrizzolo/parcel-rsc-react/pull/39) [`a54a268`](https://github.com/renrizzolo/parcel-rsc-react/commit/a54a2681a4004672ec46092bf88636133f9c2572) Thanks [@renrizzolo](https://github.com/renrizzolo)! - - Add link prefetch
  - Add prettier config resolution

### Patch Changes

- Updated dependencies [[`a54a268`](https://github.com/renrizzolo/parcel-rsc-react/commit/a54a2681a4004672ec46092bf88636133f9c2572)]:
  - @renr/parcel-rsc-router@1.0.0-beta.10

## 1.0.0-alpha.16

### Patch Changes

- [#37](https://github.com/renrizzolo/parcel-rsc-react/pull/37) [`b6e27a0`](https://github.com/renrizzolo/parcel-rsc-react/commit/b6e27a053a5325af7b3136629a8e162606e302a9) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Update packages

- Updated dependencies [[`b6e27a0`](https://github.com/renrizzolo/parcel-rsc-react/commit/b6e27a053a5325af7b3136629a8e162606e302a9)]:
  - @renr/parcel-rsc-router@1.0.0-alpha.9

## 1.0.0-alpha.15

### Minor Changes

- [#35](https://github.com/renrizzolo/parcel-rsc-react/pull/35) [`c8c5a7a`](https://github.com/renrizzolo/parcel-rsc-react/commit/c8c5a7aa791f379b0b950a103923afa71113bf4d) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Add a PageProps export with typed currentPage.url

### Patch Changes

- Updated dependencies [[`c8c5a7a`](https://github.com/renrizzolo/parcel-rsc-react/commit/c8c5a7aa791f379b0b950a103923afa71113bf4d)]:
  - @renr/parcel-rsc-router@1.0.0-alpha.8

## 1.0.0-alpha.14

### Patch Changes

- [#33](https://github.com/renrizzolo/parcel-rsc-react/pull/33) [`8051a0a`](https://github.com/renrizzolo/parcel-rsc-react/commit/8051a0abd5dfae56136cffa4f2e4a74480c87001) Thanks [@renrizzolo](https://github.com/renrizzolo)! - fix: prevent formatting routes file

## 1.0.0-alpha.13

### Patch Changes

- [#31](https://github.com/renrizzolo/parcel-rsc-react/pull/31) [`b1597f2`](https://github.com/renrizzolo/parcel-rsc-react/commit/b1597f245bd2134604fbc580d74b598d9f0ee88c) Thanks [@renrizzolo](https://github.com/renrizzolo)! - add @renr/parcel-reporter-rsc-router output package.json config

## 1.0.0-alpha.12

### Patch Changes

- Updated dependencies [894c514]
  - @renr/parcel-rsc-router@1.0.0-alpha.7

## 1.0.0-alpha.11

### Patch Changes

- 3be6fdc: Fix workspace protocol dependency formatting so Changesets can resolve internal package versions consistently during release automation.

## 1.0.0-alpha.10

### Patch Changes

- 16aa443: update dependencies
- Updated dependencies [16aa443]
  - @renr/parcel-rsc-router@1.0.0-alpha.6

## 1.0.0-alpha.9

### Patch Changes

- Updated dependencies [cd26ccf]
  - @renr/parcel-rsc-router@1.0.0-alpha.4

## 1.0.0-alpha.8

### Minor Changes

- f46ad17: Fix the build output

## 1.0.0-alpha.7

### Patch Changes

- 778f237: update package.json

## 1.0.0-alpha.6

### Patch Changes

- Updated dependencies [ab80545]
  - @renr/parcel-rsc-router@1.0.0-alpha.3

## 1.0.0-alpha.5

### Patch Changes

- Updated dependencies [db9a40c]
  - @renr/parcel-rsc-router@1.0.0-alpha.2

## 1.0.0-alpha.4

### Patch Changes

- baabc13: bump deps

## 1.0.0-alpha.3

### Patch Changes

- 743dc4c: Remove cjs output

## 1.0.0-alpha.2

### Patch Changes

- Updated dependencies [ea01503]
  - @renr/parcel-rsc-router@0.1.0-alpha.1

## 1.0.0-alpha.1

### Patch Changes

- 4b5db80: Bump @renr/parcel-rsc-router peer dep

## 1.0.0-alpha.0

### Patch Changes

- Updated dependencies
  - @renr/parcel-rsc-router@0.1.0-alpha.0
