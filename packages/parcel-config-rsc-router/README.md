# @renr/parcel-config-rsc-router

Shared Parcel v3 configuration preset that wires up [`@renr/parcel-plugin-rsc-router`](../parcel-plugin-rsc-router) across Parcel's `resolvers`, `transformers`, and `reporters` pipelines.

## Installation

```bash
pnpm add -D @renr/parcel-config-rsc-router
# or
npm install -D @renr/parcel-config-rsc-router
# or
yarn add -D @renr/parcel-config-rsc-router
```

## Usage

### 1. `.parcelrc`

```json
{
  "extends": "@renr/parcel-config-rsc-router"
}
```

### 2. `package.json`

Configure your generated `routes.ts` entrypoint and pages glob (no `"context": "react-server"` needed in Parcel 3 alpha 6 because `@renr/parcel-config-rsc-router` extends `@parcel/config-rsc`):

```json
{
  "source": "routes.ts",
  "@renr/parcel-plugin-rsc-router": {
    "source": "src/pages/**/*.{tsx,mdx}"
  },
  "targets": {
    "default": {
      "distDir": "dist"
    }
  }
}
```

Or pass options directly via Parcel 3 presets in `.parcelrc`:

```json
{
  "extends": {
    "preset": "@renr/parcel-config-rsc-router",
    "config": {
      "source": "src/pages/**/*.{tsx,mdx}"
    }
  }
}
```

### Custom Routes File Path

To write the generated routes file to a custom location (for example `src/routes.ts`, or a directory like `"src"` which appends `routes.ts`), set `"output"` and **update `package.json#source`** (along with any imports in your app) to match:

```json
{
  "source": "src/routes.ts",
  "@renr/parcel-plugin-rsc-router": {
    "source": "src/pages/**/*.{tsx,mdx}",
    "output": "src/routes.ts"
  },
  "targets": {
    "default": {
      "distDir": "dist"
    }
  }
}
```

The plugin uses Parcel 3 alpha 6's virtual module `Resolver.load` and `BundleGraph.assets_tagged` hooks, so `routes.ts` stays a pure TypeScript module on disk with no injected prerender footer.

If you rename the generated file to something other than `routes.ts` (for example `"output": "routes/index.ts"`), update `package.json#source` to `"routes/index.ts"` and add a `transformers` entry in `.parcelrc`:

```json
{
  "extends": "@renr/parcel-config-rsc-router",
  "transformers": {
    "routes/index.ts": ["@renr/parcel-plugin-rsc-router", "..."]
  }
}
```

## License

MIT
