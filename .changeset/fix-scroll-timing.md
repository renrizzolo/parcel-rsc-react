---
"@renr/parcel-rsc-router": patch
---

Defer scroll restoration and history push until after RSC navigation commits so pages no longer scroll before the new route finishes rendering, and preserve native browser scroll restoration on page refresh (deferring `scrollRestoration = "manual"` until `load` and restoring `"auto"` on `pagehide`).
