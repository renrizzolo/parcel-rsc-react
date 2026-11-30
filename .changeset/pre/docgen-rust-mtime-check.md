---
"@renr/parcel-reporter-docgen": patch
---

Short-circuit `build_start` with a native Rust glob and `mtime` freshness check so the reporter skips spawning Node.js and loading TypeScript when all generated docgen JSON outputs are already up-to-date.
