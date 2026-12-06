import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateProps } from "./generate-props.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe("generateProps", () => {
  const exampleDir = path.resolve(__dirname, "../example");
  const rootDir = exampleDir;
  const outputPath = path.join(exampleDir, "dist");

  beforeAll(async () => {
    // Clean up previous runs
    await fs.rm(outputPath, { recursive: true, force: true });
  });

  afterAll(async () => {
    await fs.rm(outputPath, { recursive: true, force: true });
  });

  it("should generate props for components matching the glob pattern", async () => {
    await generateProps("src/**/*.tsx", rootDir, outputPath);

    // Check if JSON file for SimpleComponent was created
    const simpleComponentJsonPath = path.join(
      outputPath,
      "SimpleComponent.json"
    );

    const stats1 = await fs.stat(simpleComponentJsonPath);
    expect(stats1.isFile()).toBe(true);

    const simpleComponentDtsPath = path.join(
      outputPath,
      "SimpleComponent.d.json.ts"
    );
    const simpleComponentDts = await fs.readFile(
      simpleComponentDtsPath,
      "utf-8"
    );
    expect(simpleComponentDts).toContain(
      'import type { DocgenData } from "@renr/parcel-reporter-docgen";'
    );
    expect(simpleComponentDts).toContain("declare const doc: DocgenData;");
    expect(simpleComponentDts).toContain("export default doc;");

    const simpleComponentJson = JSON.parse(
      await fs.readFile(simpleComponentJsonPath, "utf-8")
    );
    const simpleComponentJsonProps = simpleComponentJson.props;

    expect(simpleComponentJson.name).toBe("SimpleComponent");
    expect(simpleComponentJson.subcomponents).toBeUndefined();
    expect(Object.keys(simpleComponentJsonProps)).toEqual([
      "age",
      "name",
      "variant",
    ]);
    expect(simpleComponentJsonProps).toHaveProperty("name");
    expect(simpleComponentJsonProps.name.description).toBe(
      "A description for the name prop."
    );
    expect(simpleComponentJsonProps.name.type.name).toBe("string");
    expect(simpleComponentJsonProps.variant.type.raw).toBe(
      '"alpha" | "beta" | "zeta" | undefined'
    );
    expect(simpleComponentJsonProps.variant.type.value).toEqual([
      { value: '"alpha"' },
      { value: '"beta"' },
      { value: '"zeta"' },
      { value: "undefined" },
    ]);

    // Check if JSON file for AnotherComponent was created
    const anotherComponentJsonPath = path.join(
      outputPath,
      "AnotherComponent.json"
    );

    const stats2 = await fs.stat(anotherComponentJsonPath);
    expect(stats2.isFile()).toBe(true);

    const anotherComponentJson = JSON.parse(
      await fs.readFile(anotherComponentJsonPath, "utf-8")
    );
    const anotherComponentJsonProps = anotherComponentJson.props;

    expect(anotherComponentJson.name).toBe("AnotherComponent");
    expect(anotherComponentJson.subcomponents).toBeUndefined();
    expect(Object.keys(anotherComponentJsonProps)).toEqual([
      "className",
      "enabled",
      "ref",
      "variant",
    ]);
    expect(anotherComponentJsonProps).toHaveProperty("enabled");
    expect(anotherComponentJsonProps.enabled.description).toBe(
      "If the component is enabled."
    );
    expect(anotherComponentJsonProps.enabled.type.name).toBe("boolean");

    // Check CompoundComponent with static property assignment
    const compoundJsonPath = path.join(outputPath, "CompoundComponent.json");
    const compoundJson = JSON.parse(
      await fs.readFile(compoundJsonPath, "utf-8")
    );
    expect(compoundJson.name).toBe("CompoundComponent");
    expect(compoundJson.props).toHaveProperty("label");
    expect(compoundJson.subcomponents).toBeDefined();
    expect(Object.keys(compoundJson.subcomponents)).toEqual(["Sub"]);
    expect(compoundJson.subcomponents.Sub.name).toBe("CompoundComponent.Sub");
    expect(compoundJson.subcomponents.Sub.props).toHaveProperty("subProp");
    expect(compoundJson.subcomponents.Sub.props.subProp.type.name).toBe(
      "number"
    );
    // Check AssignedCompound with Object.assign pattern
    const assignedJsonPath = path.join(outputPath, "AssignedCompound.json");
    const assignedJson = JSON.parse(
      await fs.readFile(assignedJsonPath, "utf-8")
    );
    expect(assignedJson.name).toBe("AssignedCompound");
    expect(assignedJson.props).toHaveProperty("height");
    expect(assignedJson.subcomponents).toBeDefined();
    expect(Object.keys(assignedJson.subcomponents)).toEqual(["Main"]);
    expect(assignedJson.subcomponents.Main.name).toBe("AssignedCompound.Main");
    expect(assignedJson.subcomponents.Main.props).toHaveProperty("as");
    expect(assignedJson.subcomponents.Main.props.as.type.name).toBe(
      "string | undefined"
    );
    expect(assignedJson.fileName).toBe("AssignedCompound.tsx");
    expect(assignedJson.path).toBe("src/AssignedCompound.tsx");

    // Check ExportedCompound with named export pattern (Dialog-style)
    const exportedJsonPath = path.join(outputPath, "ExportedCompound.json");
    const exportedJson = JSON.parse(
      await fs.readFile(exportedJsonPath, "utf-8")
    );
    expect(exportedJson.name).toBe("ExportedCompound.Root");
    expect(exportedJson.props).toHaveProperty("open");
    expect(exportedJson.subcomponents).toBeDefined();
    expect(Object.keys(exportedJson.subcomponents)).toEqual(["Trigger"]);
    expect(exportedJson.subcomponents.Trigger.name).toBe(
      "ExportedCompound.Trigger"
    );
    expect(exportedJson.subcomponents.Trigger.props).toHaveProperty("onClick");

    // Check that it didn't create a json for the tsconfig
    const tsconfigJsonPath = path.join(outputPath, "tsconfig.json");
    await expect(fs.stat(tsconfigJsonPath)).rejects.toThrow();
  });

  it("should support a custom tsconfig path and produce identical deterministic output on single-file runs", async () => {
    const customOutputPath = path.join(exampleDir, "dist-custom");
    await fs.mkdir(customOutputPath, { recursive: true });

    try {
      await generateProps(
        "src/SimpleComponent.tsx",
        rootDir,
        customOutputPath,
        () => {},
        "./tsconfig.json"
      );

      const simpleComponentJsonPath = path.join(
        customOutputPath,
        "SimpleComponent.json"
      );
      const stat = await fs.stat(simpleComponentJsonPath);
      expect(stat.isFile()).toBe(true);

      const singleFileOutput = await fs.readFile(
        simpleComponentJsonPath,
        "utf-8"
      );
      const batchOutput = await fs.readFile(
        path.join(outputPath, "SimpleComponent.json"),
        "utf-8"
      );
      expect(singleFileOutput).toBe(batchOutput);
    } finally {
      await fs.rm(customOutputPath, { recursive: true, force: true });
    }
  });

  it("should expand generic mapped-union, alias, and utility types without splitting nested unions", async () => {
    const tmpDir = path.join(exampleDir, ".tmp-complex-types");
    const srcDir = path.join(tmpDir, "src");
    const outDir = path.join(tmpDir, "dist");
    await fs.rm(tmpDir, { recursive: true, force: true });
    await fs.mkdir(srcDir, { recursive: true });

    try {
      await fs.writeFile(
        path.join(tmpDir, "tsconfig.json"),
        JSON.stringify(
          {
            compilerOptions: {
              jsx: "react-jsx",
              strict: true,
              esModuleInterop: true,
            },
          },
          null,
          2
        ),
        "utf-8"
      );

      await fs.writeFile(
        path.join(srcDir, "ComplexComponent.tsx"),
        `import React from "react";

export type SlotKey = "alpha" | "beta" | "gamma";
export type MappedValue<Value, K extends string = SlotKey> =
  | Value
  | { [P in "base" | K]?: Value };

export type Edge = "top" | "right" | "bottom" | "left";
export type EdgeOption = boolean | Edge | "all" | Edge[];
export type Mode = "auto" | "light" | "dark";

export interface ComplexComponentProps {
  /** Aligns items with scalar or per-slot overrides. */
  align?: MappedValue<"stretch" | "center" | "start" | "end" | "baseline">;
  /** Subset of keys for mapped value. */
  compact?: MappedValue<number, "alpha" | "beta">;
  /** Union alias with array branch. */
  edge?: EdgeOption;
  /** Readonly array of alias. */
  modes?: readonly Mode[];
  /** Partial record preserving ReactNode stop-type. */
  labels?: Partial<Record<Mode, React.ReactNode>>;
  /** Callback prop. */
  onSelect?: (mode: Mode) => void;
  /** Optional React.ElementType should remain a stop-type and not expand all intrinsic tags. */
  as?: React.ElementType;
  /** Optional React.Ref should remain a stop-type and not expand ref callbacks. */
  ref?: React.Ref<HTMLDivElement>;
}

export function ComplexComponent(_props: ComplexComponentProps) {
  return <div />;
}
`,
        "utf-8"
      );

      await generateProps("src/**/*.tsx", tmpDir, outDir, () => {});

      const jsonPath = path.join(outDir, "ComplexComponent.json");
      const doc = JSON.parse(await fs.readFile(jsonPath, "utf-8"));
      const props = doc.props;

      // 1. Mapped-union literal values: declaration-ordered keys and direct object formatting (no synthetic `type Value`)
      expect(props.align.type.name).toBe(
        'MappedValue<"baseline" | "center" | "end" | "start" | "stretch", SlotKey> | undefined'
      );
      expect(props.align.shortPropTypeName).toBe("MappedValue");
      expect(props.align.type.expanded).toEqual({
        kind: "mapped-union",
        alias: "MappedValue",
        values: ['"baseline"', '"center"', '"end"', '"start"', '"stretch"'],
        valueType: '"baseline" | "center" | "end" | "start" | "stretch"',
        keys: ["base", "alpha", "beta", "gamma"],
        formatted: [
          "{",
          '  base?: "baseline" | "center" | "end" | "start" | "stretch";',
          '  alpha?: "baseline" | "center" | "end" | "start" | "stretch";',
          '  beta?: "baseline" | "center" | "end" | "start" | "stretch";',
          '  gamma?: "baseline" | "center" | "end" | "start" | "stretch";',
          "}",
        ].join("\n"),
      });

      // 2. Mapped-union with primitive scalar & key subset (preserves key order, no values array)
      expect(props.compact.type.expanded).toEqual({
        kind: "mapped-union",
        alias: "MappedValue",
        valueType: "number",
        keys: ["base", "alpha", "beta"],
        formatted: [
          "{",
          "  base?: number;",
          "  alpha?: number;",
          "  beta?: number;",
          "}",
        ].join("\n"),
      });

      // 3. Union alias with array branch
      expect(props.edge.type.name).toBe("EdgeOption | undefined");
      expect(props.edge.type.expanded).toEqual({
        kind: "union",
        formatted: [
          '| "all"',
          '| "bottom"',
          '| "left"',
          '| "right"',
          '| "top"',
          '| ("bottom" | "left" | "right" | "top")[]',
          "| boolean",
        ].join("\n"),
      });

      // 4. Readonly array of alias preserves `readonly`
      expect(props.modes.type.name).toBe("readonly Mode[] | undefined");
      expect(props.modes.shortPropTypeName).toBeNull();
      expect(props.modes.type.expanded).toEqual({
        kind: "alias",
        formatted: 'readonly ("auto" | "dark" | "light")[]',
      });

      // 5. Partial<Record<Mode, ReactNode>> expands keys while preserving ReactNode
      expect(props.labels.type.name).toBe(
        "Partial<Record<Mode, ReactNode>> | undefined"
      );
      expect(props.labels.shortPropTypeName).toBeNull();
      expect(props.labels.type.expanded).toEqual({
        kind: "object",
        formatted: [
          "{",
          "  auto?: ReactNode;",
          "  dark?: ReactNode;",
          "  light?: ReactNode;",
          "}",
        ].join("\n"),
      });

      // 6. Callback prop expands parameter alias when helpful
      expect(props.onSelect.shortPropTypeName).toBe("function");
      expect(props.onSelect.type.expanded).toEqual({
        kind: "function",
        formatted: '(mode: "auto" | "dark" | "light") => void',
      });

      // 7. Optional stop-type union aliases (ElementType, Ref) are not expanded
      expect(props.as.type.expanded).toBeUndefined();
      expect(props.ref.type.expanded).toBeUndefined();

      // 8. `force: true` regenerates even when output mtime is newer than source
      await fs.writeFile(jsonPath, '{"stale":true}\n', "utf-8");
      await generateProps(
        "src/**/*.tsx",
        tmpDir,
        outDir,
        () => {},
        undefined,
        false
      );
      expect(JSON.parse(await fs.readFile(jsonPath, "utf-8"))).toEqual({
        stale: true,
      });

      await generateProps(
        "src/**/*.tsx",
        tmpDir,
        outDir,
        () => {},
        undefined,
        true
      );
      const regenerated = JSON.parse(await fs.readFile(jsonPath, "utf-8"));
      expect(regenerated.name).toBe("ComplexComponent");
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("should not expand React.ElementType into IntrinsicElements and should normalize its display name", async () => {
    const tmpDir = path.join(exampleDir, ".tmp-element-type");
    const srcDir = path.join(tmpDir, "src");
    const outDir = path.join(tmpDir, "dist");
    await fs.rm(tmpDir, { recursive: true, force: true });
    await fs.mkdir(srcDir, { recursive: true });

    try {
      await fs.writeFile(
        path.join(tmpDir, "tsconfig.json"),
        JSON.stringify(
          {
            compilerOptions: {
              jsx: "react-jsx",
              strict: true,
              esModuleInterop: true,
            },
          },
          null,
          2
        ),
        "utf-8"
      );

      await fs.writeFile(
        path.join(srcDir, "PolymorphicComponent.tsx"),
        `import React from "react";

export interface PolymorphicProps {
  /** Direct optional React.ElementType prop. */
  as?: React.ElementType;
  /** Nested object containing a React.ElementType property. */
  slotProps?: {
    as?: React.ElementType;
    size?: "sm" | "md";
  };
}

export function PolymorphicComponent(_props: PolymorphicProps) {
  return <div />;
}
`,
        "utf-8"
      );

      await fs.writeFile(
        path.join(srcDir, "GenericLink.tsx"),
        `import React from "react";

export interface GenericLinkProps<E extends React.ElementType = "a"> {
  /** Generic constrained React.ElementType prop. */
  as?: E;
  href?: string;
}

export function GenericLink<E extends React.ElementType = "a">(
  _props: GenericLinkProps<E>
) {
  return <a />;
}
`,
        "utf-8"
      );

      await generateProps("src/**/*.tsx", tmpDir, outDir, () => {});

      const polyDoc = JSON.parse(
        await fs.readFile(
          path.join(outDir, "PolymorphicComponent.json"),
          "utf-8"
        )
      );
      expect(polyDoc.props.as.type.name).toBe("React.ElementType | undefined");
      expect(polyDoc.props.as.type.expanded).toBeUndefined();
      expect(polyDoc.props.as.shortPropTypeName).toBeNull();

      expect(polyDoc.props.slotProps.type.expanded).toEqual({
        kind: "object",
        formatted: [
          "{",
          "  as?: React.ElementType;",
          '  size?: "md" | "sm";',
          "}",
        ].join("\n"),
      });

      const linkDoc = JSON.parse(
        await fs.readFile(path.join(outDir, "GenericLink.json"), "utf-8")
      );
      expect(linkDoc.props.as.type.name).toBe("React.ElementType | undefined");
      expect(linkDoc.props.as.type.expanded).toBeUndefined();
      expect(linkDoc.props.as.shortPropTypeName).toBeNull();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("should exclude lowercase helper functions, hooks, and recipes from compound subcomponents", async () => {
    const tmpDir = path.join(exampleDir, ".tmp-non-components");
    const srcDir = path.join(tmpDir, "src");
    const outDir = path.join(tmpDir, "dist");
    await fs.rm(tmpDir, { recursive: true, force: true });
    await fs.mkdir(srcDir, { recursive: true });

    try {
      await fs.writeFile(
        path.join(tmpDir, "tsconfig.json"),
        JSON.stringify(
          {
            compilerOptions: {
              jsx: "react-jsx",
              strict: true,
              esModuleInterop: true,
            },
          },
          null,
          2
        ),
        "utf-8"
      );

      await fs.writeFile(
        path.join(srcDir, "Widget.tsx"),
        `import React from "react";

export function getInitials(name?: string): string {
  return name ? name.slice(0, 2).toUpperCase() : "";
}

export function useWidget(): { open: boolean } {
  return { open: false };
}

export const widgetRecipe = (_opts?: { size?: "sm" | "md" }) => "widget";

export interface WidgetRootProps {
  label?: string;
}

export function Root({ label }: WidgetRootProps) {
  return <div>{label}</div>;
}

export interface WidgetItemProps {
  active?: boolean;
}

export function Item({ active }: WidgetItemProps) {
  return <span data-active={active} />;
}
`,
        "utf-8"
      );

      await fs.writeFile(
        path.join(srcDir, "AssignedWidget.tsx"),
        `import React from "react";

export function formatLabel(value?: string): string {
  return value ?? "";
}

export function AssignedWidgetBase({ label }: { label?: string }) {
  return <div>{label}</div>;
}

export function AssignedWidgetPart({ active }: { active?: boolean }) {
  return <span data-active={active} />;
}

export const AssignedWidget = Object.assign(AssignedWidgetBase, {
  Part: AssignedWidgetPart,
  formatLabel,
});
`,
        "utf-8"
      );

      await generateProps("src/**/*.tsx", tmpDir, outDir, () => {});

      const widgetDoc = JSON.parse(
        await fs.readFile(path.join(outDir, "Widget.json"), "utf-8")
      );
      expect(widgetDoc.props.label).toBeDefined();
      expect(Object.keys(widgetDoc.subcomponents)).toEqual(["Item"]);

      const assignedDoc = JSON.parse(
        await fs.readFile(path.join(outDir, "AssignedWidget.json"), "utf-8")
      );
      expect(Object.keys(assignedDoc.subcomponents)).toEqual(["Part"]);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
