---
"@renr/parcel-config-rsc-router": patch
"@renr/parcel-plugin-rsc-router": patch
"@renr/parcel-rsc-router": patch
---

Follow-up fixes and docs for Parcel `3.0.0-alpha.6` support:

- `@renr/parcel-plugin-rsc-router`: fix preset `configBindings` path resolution so `source` and `output` resolve relative to the consumer project root instead of `node_modules/@renr/parcel-config-rsc-router`, remove unreachable legacy fallback in `build_success`, and update README for Parcel 3 alpha 6.
- `@renr/parcel-rsc-router`: re-export `clearFetchCache` from the package entrypoint.
- `@renr/parcel-config-rsc-router`: update README to document `resolvers` and accurate Parcel 3 alpha 6 plugin hooks.
