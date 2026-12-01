---
"@renr/parcel-plugin-rsc-router": patch
"@renr/parcel-rsc-router": patch
---

Speed up development prerendering with a persistent Node worker and incremental route rendering:

- **`@renr/parcel-rsc-router`**: add `onlyRoutes` option (and `PARCEL_RSC_ONLY_ROUTES` env var fallback) to `prerenderStaticSite()` so single-page edits only re-render affected routes while keeping full `pageProps.pages` metadata.
- **`@renr/parcel-plugin-rsc-router`**: register `__parcelRscPrerender()` on `globalThis` from the generated server footer, keep a persistent dev prerender worker warm across rebuilds via `module.registerHooks` (with automatic recycling and one-shot fallback), pass `--stack-trace-limit=1` in dev mode, detect single-page incremental rebuilds from changed server bundles, and log prerender scope and duration in `build_success`.
