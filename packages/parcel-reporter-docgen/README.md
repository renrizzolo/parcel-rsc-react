# @renr/parcel-reporter-docgen

A Parcel reporter plugin that extracts UI component documentation and prop types as JSON using `react-docgen-typescript`.

## Features

- **Automated Prop Extraction**: Parses component props, types, descriptions, default values, and required status.
- **Structured Expanded Types**: Emits `type.expanded` metadata for generic mapped unions (e.g. `ResponsiveValue<...>`), type aliases, utility objects (`Partial<Record<...>>`, `Omit<...>`), unions, and function signatures while keeping React/DOM stop types (`ReactNode`, `ElementType`, `Ref`, etc.) compact.
- **Compound Component Support**: Handles dot-notation subcomponents (`Dialog.Title`) and `Object.assign` assignment patterns (`Object.assign(Base, { Sub })`).
- **Incremental Caching**: Tracks modification times (`mtime`) across component sources, `tsconfig.json`, and the reporter itself to only reparse changed components (with a `--force` escape hatch).
- **Configurable TSConfig**: Supports custom `tsconfig.json` paths for complex workspaces.

## Installation

```bash
pnpm add -D @renr/parcel-reporter-docgen
# or
npm install -D @renr/parcel-reporter-docgen
# or
yarn add -D @renr/parcel-reporter-docgen
```

## Setup

### 1. Add to `.parcelrc`

Add `@renr/parcel-reporter-docgen` to your `.parcelrc` reporters:

```json
{
  "extends": "@parcel/config-default",
  "reporters": ["...", "@renr/parcel-reporter-docgen"]
}
```

### 2. Configure in `package.json`

Add the `@renr/parcel-reporter-docgen` configuration object to your `package.json`:

```json
{
  "@renr/parcel-reporter-docgen": {
    "source": "src/components/**/*.{ts,tsx}",
    "output": "docs/components",
    "tsconfig": "./tsconfig.json"
  }
}
```

### Options

| Option     | Type     | Required | Default             | Description                                                           |
| ---------- | -------- | -------- | ------------------- | --------------------------------------------------------------------- |
| `source`   | `string` | **Yes**  | -                   | Glob pattern for component source files                               |
| `output`   | `string` | No       | `"docgen"`          | Directory where JSON documentation files will be saved                |
| `tsconfig` | `string` | No       | `"./tsconfig.json"` | Relative path to the TypeScript config file to use for docgen parsing |

## CLI

You can also invoke the generator directly via `parcel-docgen` (reads defaults from `.parcelrc` or `package.json`):

```bash
pnpm parcel-docgen --force
```

| Flag                | Short | Description                                                         |
| ------------------- | ----- | ------------------------------------------------------------------- |
| `--source <glob>`   | `-s`  | Glob pattern for component source files                             |
| `--output <dir>`    | `-o`  | Output directory for generated JSON files                           |
| `--tsconfig <path>` | `-t`  | Path to `tsconfig.json`                                             |
| `--root <dir>`      | `-r`  | Project root directory (defaults to current working directory)      |
| `--force`           | `-f`  | Regenerate all matching files, ignoring incremental `mtime` caching |

## Output Format

For each component, a JSON file `<ComponentName>.json` is generated:

```json
{
  "name": "Counter",
  "description": "A counter client component with custom starting value.",
  "path": "src/components/Counter.tsx",
  "fileName": "Counter.tsx",
  "props": {
    "initialCount": {
      "name": "initialCount",
      "required": false,
      "type": { "name": "number | undefined" },
      "defaultValue": { "value": "0" },
      "description": "Initial number to start counting from.",
      "shortPropTypeName": "number"
    },
    "direction": {
      "name": "direction",
      "required": false,
      "type": {
        "name": "ResponsiveValue<\"column\" | \"row\", DefaultBreakpointKey> | undefined",
        "expanded": {
          "kind": "mapped-union",
          "alias": "ResponsiveValue",
          "values": ["\"column\"", "\"row\""],
          "valueType": "\"column\" | \"row\"",
          "keys": ["initial", "sm", "md", "lg", "xl", "2xl"],
          "formatted": "{\n  initial?: \"column\" | \"row\";\n  sm?: \"column\" | \"row\";\n  md?: \"column\" | \"row\";\n  lg?: \"column\" | \"row\";\n  xl?: \"column\" | \"row\";\n  \"2xl\"?: \"column\" | \"row\";\n}"
        }
      },
      "defaultValue": { "value": "column" },
      "description": "Flex direction.",
      "shortPropTypeName": "ResponsiveValue"
    }
  },
  "subcomponents": {
    "Button": {
      "name": "Counter.Button",
      "props": { ... }
    }
  }
}
```

### Expanded Type Metadata (`type.expanded`)

When TypeScript resolution adds clarity beyond the raw type name, `type.expanded` is emitted with one of the following shapes:

- **`mapped-union`**: Matches `Value | { [K in Keys]?: Value }` patterns (such as `ResponsiveValue<Value, BP>`). Includes `alias` (if named), `valueType`, `values` (when all scalar members are literals), `keys` in declaration order, and `formatted` as the resolved object shape.
- **`alias` | `object` | `union` | `function`**: Includes `formatted` with the resolved TypeScript type string.

Built-in and React stop types (such as `ReactNode`, `ElementType`, `Ref`, `CSSProperties`, and DOM elements) are kept unexpanded.

## License

MIT
