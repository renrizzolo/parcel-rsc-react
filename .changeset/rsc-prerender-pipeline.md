---
"@renr/parcel-plugin-rsc-router": patch
"@renr/parcel-rsc-router": patch
---

Parallelize dynamic page module imports with `Promise.all` in the generated server prerender footer, reuse discovered `fallbackBootstrap` without re-probing subsequent wrapped pages, pre-create output directories once, and prerender routes and HTML/RSC streams concurrently (with a configurable `concurrency` option defaulting to `6`).
