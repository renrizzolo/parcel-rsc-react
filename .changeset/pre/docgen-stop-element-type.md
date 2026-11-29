---
"@renr/parcel-reporter-docgen": patch
---

Prevent optional flattened stop types like `React.ElementType | undefined` from expanding into the full `JSX.IntrinsicElements` union, and normalize `ElementType<any, keyof IntrinsicElements>` to `React.ElementType`.
