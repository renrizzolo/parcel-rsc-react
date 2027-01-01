# @renr/parcel-reporter-docgen

## 0.1.0-beta.17

### Patch Changes

- [#76](https://github.com/renrizzolo/parcel-rsc-react/pull/76) [`0c43c23`](https://github.com/renrizzolo/parcel-rsc-react/commit/0c43c23025dc90048017c2eacd6c463fbb00eb80) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Upgrade Parcel and `@parcel/rsc` support to `3.0.0-alpha.6`.

  - `@renr/parcel-config-rsc-router`: extend `@parcel/config-rsc` instead of `@parcel/config-default`, bind preset config via `configBindings`, and register `resolvers` for the virtual prerender module.
  - `@renr/parcel-plugin-rsc-router`: pin `parcel-plugin` to `v3.0.0-alpha.6`, handle runtime server environments (`Node`, `Bun`, `Deno`, `Workerd`) instead of deprecated `Environment::ReactServer`, move the prerender entry to a `Resolver::load` virtual module tagged with `Tag` (`BundleGraph::assets_tagged`), and keep `routes.ts` on disk as pure TypeScript.
  - `@renr/parcel-reporter-docgen`: pin `parcel-plugin` to `v3.0.0-alpha.6` and bump `engines.parcel`.
  - `@renr/parcel-rsc-router`: handle `parcelhmrreload` events by clearing the fetch cache and re-fetching the active RSC route in place.

## 0.1.0-beta.16

### Patch Changes

- [#72](https://github.com/renrizzolo/parcel-rsc-react/pull/72) [`7b86872`](https://github.com/renrizzolo/parcel-rsc-react/commit/7b8687255f4f565751444cfa6e655afc035bd0b7) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Export `DocgenData`, `DocgenSubcomponent`, `DocgenProp`, and `DocgenPropType` types and emit sibling `.d.json.ts` declaration files alongside generated component `.json` files so TypeScript preserves strict literal types when importing docgen JSON.

## 0.1.0-beta.15

### Patch Changes

- [#66](https://github.com/renrizzolo/parcel-rsc-react/pull/66) [`471ff95`](https://github.com/renrizzolo/parcel-rsc-react/commit/471ff950b16c26de791b16fb63bcd2c2d5dd24ad) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Short-circuit `build_start` with a native Rust glob and `mtime` freshness check so the reporter skips spawning Node.js and loading TypeScript when all generated docgen JSON outputs are already up-to-date.

## 0.1.0-beta.14

### Patch Changes

- [#64](https://github.com/renrizzolo/parcel-rsc-react/pull/64) [`a8c306e`](https://github.com/renrizzolo/parcel-rsc-react/commit/a8c306ebb735d803e0d55d819eea27703bd7007e) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Ignore lowercase non-component exports (utility functions, hooks, recipes) when collecting compound component subcomponents.

## 0.1.0-beta.13

### Patch Changes

- [#61](https://github.com/renrizzolo/parcel-rsc-react/pull/61) [`c7084cd`](https://github.com/renrizzolo/parcel-rsc-react/commit/c7084cd1341d8f0f6475d63f29acb12fbaa09d6e) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Prevent optional flattened stop types like `React.ElementType | undefined` from expanding into the full `JSX.IntrinsicElements` union, and normalize `ElementType<any, keyof IntrinsicElements>` to `React.ElementType`.

- [#60](https://github.com/renrizzolo/parcel-rsc-react/pull/60) [`6f898d4`](https://github.com/renrizzolo/parcel-rsc-react/commit/6f898d4613e3d3c02e20ecb80118b4f7268b7f6d) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Preserve mapped-union key declaration order and format the object shape directly without inventing a synthetic `type Value` alias, prevent optional stop-type union aliases (`ElementType`, `Ref`, etc.) from expanding, invalidate mtime cache when the reporter or `tsconfig.json` changes, and add a `--force` CLI flag.

## 0.1.0-beta.12

### Minor Changes

- [#58](https://github.com/renrizzolo/parcel-rsc-react/pull/58) [`c34cb59`](https://github.com/renrizzolo/parcel-rsc-react/commit/c34cb59cac1fe6d38f5f51928913f7ba014dfba7) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Add structured `type.expanded` metadata for generic mapped-union, alias, utility object, array, union, and callback prop types, and fix top-level union splitting so unions nested inside generic type arguments are not mangled.

## 0.1.0-beta.11

### Minor Changes

- [#54](https://github.com/renrizzolo/parcel-rsc-react/pull/54) [`5097456`](https://github.com/renrizzolo/parcel-rsc-react/commit/5097456f51733cff8a6ffbb20993c17a1f731155) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Migrate to a native Rust Parcel v3 reporter backed by the Node docgen CLI.

## 0.1.0-beta.10

### Patch Changes

- [#51](https://github.com/renrizzolo/parcel-rsc-react/pull/51) [`f7587d9`](https://github.com/renrizzolo/parcel-rsc-react/commit/f7587d9c8a5b383ba19f5e66919da4a7987f05e7) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Make component prop keys and union/enum type values deterministic to prevent unnecessary diffs across builds.

## 0.1.0-beta.9

### Minor Changes

- [#47](https://github.com/renrizzolo/parcel-rsc-react/pull/47) [`40bddbe`](https://github.com/renrizzolo/parcel-rsc-react/commit/40bddbe4fa71e8d0ed19c8e7ff9ddd0e637fd96b) Thanks [@renrizzolo](https://github.com/renrizzolo)! - - Switch code formatting to oxfmt
  - Add watch-mode file mtime caching in `generateRoutes`
  - Only log route summary with page count when routes are written
  - Avoid running code formatting unconditionally
  - Check `process.cwd()` package.json first for `react-static` target before falling back to `options.projectRoot`

## 0.1.0-beta.8

### Minor Changes

- [#43](https://github.com/renrizzolo/parcel-rsc-react/pull/43) [`9d93b2a`](https://github.com/renrizzolo/parcel-rsc-react/commit/9d93b2a41db08aa8510503fb8f537b99f315bd31) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Fix redundant sub components, promote \*.Root to primary if no primary component is found

## 0.1.0-beta.7

### Minor Changes

- [#41](https://github.com/renrizzolo/parcel-rsc-react/pull/41) [`ca02d57`](https://github.com/renrizzolo/parcel-rsc-react/commit/ca02d578a34966bb21a8d8f87ed3534da0e1f82d) Thanks [@renrizzolo](https://github.com/renrizzolo)! - - Document compound components with .Root as Component.Root instead of Component

## 0.1.0-beta.6

### Minor Changes

- [#39](https://github.com/renrizzolo/parcel-rsc-react/pull/39) [`a54a268`](https://github.com/renrizzolo/parcel-rsc-react/commit/a54a2681a4004672ec46092bf88636133f9c2572) Thanks [@renrizzolo](https://github.com/renrizzolo)! - - Add link prefetch
  - Add prettier config resolution

## 0.1.0-alpha.5

### Minor Changes

- [#37](https://github.com/renrizzolo/parcel-rsc-react/pull/37) [`69128b4`](https://github.com/renrizzolo/parcel-rsc-react/commit/69128b48dabc61ee6375e06093f7122d1da80bdf) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Add subcomponents to docgen output

### Patch Changes

- [#37](https://github.com/renrizzolo/parcel-rsc-react/pull/37) [`b6e27a0`](https://github.com/renrizzolo/parcel-rsc-react/commit/b6e27a053a5325af7b3136629a8e162606e302a9) Thanks [@renrizzolo](https://github.com/renrizzolo)! - Update packages

## 0.0.1-alpha.4

### Patch Changes

- [#29](https://github.com/renrizzolo/parcel-rsc-react/pull/29) [`e0fb338`](https://github.com/renrizzolo/parcel-rsc-react/commit/e0fb338558c8f294ff17804b20c9d573a3b15c1e) Thanks [@renrizzolo](https://github.com/renrizzolo)! - perf improvements

## 0.0.1-alpha.3

### Patch Changes

- 16aa443: update dependencies

## 0.0.1-alpha.2

### Patch Changes

- cd6e917: add docgen package
