---
"@renr/parcel-rsc-router": patch
---

Defer scroll restoration and history push until after RSC navigation commits so pages no longer scroll to the top before the new route finishes rendering.
