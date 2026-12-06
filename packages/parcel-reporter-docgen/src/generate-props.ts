import fsSync from "fs";
import fs from "fs/promises";
import path from "path";
import {
  type ComponentDoc,
  type PropItem,
  withCompilerOptions,
} from "react-docgen-typescript";
import { glob } from "tinyglobby";
import ts from "typescript";
import { fileURLToPath } from "url";
import {
  compareStrings,
  expandPropType,
  normalizeDisplayType,
  resolveComponentPropTypes,
  splitTopLevelUnion,
  stripTopLevelUndefined,
  type ExpandedPropType,
} from "./type-expander.js";

export type { ExpandedPropType };

export interface DocgenPropType {
  name: string;
  raw?: string;
  value?: Array<{ value: string }>;
  expanded?: ExpandedPropType;
}

export interface DocgenProp {
  name: string;
  description?: string;
  required: boolean;
  type: DocgenPropType;
  defaultValue?: { value: string } | null;
  shortPropTypeName?: string | null;
}

export interface DocgenSubcomponent {
  name: string;
  description?: string;
  props?: Record<string, DocgenProp>;
}

export interface DocgenData {
  name: string;
  path?: string;
  fileName?: string;
  description?: string;
  props?: Record<string, DocgenProp>;
  subcomponents?: Record<string, DocgenSubcomponent>;
}

const DOCGEN_DTS_CONTENT = [
  'import type { DocgenData } from "@renr/parcel-reporter-docgen";',
  "declare const doc: DocgenData;",
  "export default doc;",
  "",
].join("\n");

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// cache for watch mode across buildStart events
const fileMtimeCache = new Map<string, number>();

function loadCompilerOptions(tsconfigPath: string): ts.CompilerOptions {
  const basePath = path.dirname(tsconfigPath);
  const { config, error } = ts.readConfigFile(tsconfigPath, (filename) =>
    fsSync.readFileSync(filename, "utf8")
  );
  if (error !== undefined) {
    throw new Error(
      `Cannot load custom tsconfig.json from provided path: ${tsconfigPath}, with error code: ${error.code}, message: ${ts.flattenDiagnosticMessageText(error.messageText, "\n")}`
    );
  }

  const parsed = ts.parseJsonConfigFileContent(
    config,
    ts.sys,
    basePath,
    {},
    tsconfigPath
  );
  if (parsed.errors && parsed.errors.length > 0) {
    const first = parsed.errors[0]!;
    throw new Error(
      `TS${first.code}: ${ts.flattenDiagnosticMessageText(first.messageText, "\n")}`
    );
  }
  return parsed.options;
}

async function getMaxExistingMtimeMs(paths: string[]): Promise<number> {
  let maxMtime = 0;
  for (const targetPath of paths) {
    try {
      const stat = await fs.stat(targetPath);
      if (stat.mtimeMs > maxMtime) {
        maxMtime = stat.mtimeMs;
      }
    } catch {
      // ignore missing paths
    }
  }
  return maxMtime;
}

export async function generateProps(
  pagesPattern: string,
  rootDir: string,
  outputPath: string = "docgen",
  log: (...args: unknown[]) => void = console.log,
  customTsconfigPath?: string,
  force: boolean = false
) {
  const files = (
    await glob(pagesPattern, {
      cwd: rootDir,
    })
  ).sort(compareStrings);

  if (files.length === 0) {
    log(`No files found for pattern: ${pagesPattern}`);
    return;
  }

  const resolvedOutputPath = path.resolve(rootDir, outputPath);
  await fs.mkdir(resolvedOutputPath, { recursive: true });

  const resolvedTsconfigPath = customTsconfigPath
    ? path.resolve(rootDir, customTsconfigPath)
    : path.resolve(rootDir, "./tsconfig.json");

  const ext = path.extname(__filename);
  const dependencyMtimeMs = force
    ? 0
    : await getMaxExistingMtimeMs([
        resolvedTsconfigPath,
        __filename,
        path.join(__dirname, `type-expander${ext}`),
      ]);

  const filesToProcess: {
    relFile: string;
    absPath: string;
    componentName: string;
  }[] = [];

  for (const file of files) {
    const filePath = path.resolve(rootDir, file);
    const componentName = path.basename(file, path.extname(file));
    const outputFilePath = path.join(
      resolvedOutputPath,
      `${componentName}.json`
    );
    const dtsOutputPath = path.join(
      resolvedOutputPath,
      `${componentName}.d.json.ts`
    );

    try {
      const sourceStat = await fs.stat(filePath);
      const requiredMtimeMs = Math.max(sourceStat.mtimeMs, dependencyMtimeMs);
      const cacheKey = `${filePath}\0${outputFilePath}`;
      const cachedMtime = fileMtimeCache.get(cacheKey);

      let isUpToDate = false;
      if (!force) {
        try {
          const [outStat, dtsStat] = await Promise.all([
            fs.stat(outputFilePath),
            fs.stat(dtsOutputPath),
          ]);
          const minOutMtimeMs = Math.min(outStat.mtimeMs, dtsStat.mtimeMs);
          if (
            (cachedMtime !== undefined && cachedMtime === requiredMtimeMs) ||
            minOutMtimeMs >= requiredMtimeMs
          ) {
            isUpToDate = true;
            fileMtimeCache.set(cacheKey, requiredMtimeMs);
          }
        } catch {
          // output file does not exist
        }
      }

      if (isUpToDate) {
        continue;
      }

      filesToProcess.push({
        relFile: file,
        absPath: filePath,
        componentName,
      });
      fileMtimeCache.set(cacheKey, requiredMtimeMs);
    } catch {
      // source file not accessible
    }
  }

  if (filesToProcess.length === 0) {
    return;
  }

  log(
    `Found ${filesToProcess.length} changed file(s) for pattern: ${pagesPattern}`
  );

  const compilerOptions = loadCompilerOptions(resolvedTsconfigPath);
  const docgenParser = withCompilerOptions(compilerOptions, {
    shouldExtractLiteralValuesFromEnum: true,
    shouldSortUnions: true,
    savePropValueAsString: true,
    shouldIncludeExpression: true,
    propFilter: (prop) => {
      if (Array.isArray(prop.declarations) && prop.declarations[0]) {
        const declaration = prop.declarations[0];

        if (declaration.fileName.includes("node_modules/@types/react")) {
          if (prop.name !== "ref" && prop.name !== "className") {
            return false;
          }
        }
      }
      return true;
    },
  });

  try {
    const absPaths = filesToProcess.map((f) => f.absPath);
    const program = ts.createProgram(absPaths, compilerOptions);
    const checker = program.getTypeChecker();
    const allDocs = docgenParser.parseWithProgramProvider(
      absPaths,
      () => program
    );

    const propTypesByDoc = new WeakMap<
      ComponentDoc,
      Map<string, { type: ts.Type; locationNode?: ts.Node }>
    >();
    const getPropTypesForDoc = (doc: ComponentDoc | undefined) => {
      if (!doc) return undefined;
      let cached = propTypesByDoc.get(doc);
      if (!cached) {
        cached = resolveComponentPropTypes(
          doc.expression ?? doc.rootExpression,
          checker
        );
        propTypesByDoc.set(doc, cached);
      }
      return cached;
    };

    const docsByFilePath = new Map<string, typeof allDocs>();
    for (const doc of allDocs) {
      if (doc.filePath) {
        const key = path.resolve(doc.filePath);
        const list = docsByFilePath.get(key) || [];
        list.push(doc);
        docsByFilePath.set(key, list);
      }
    }

    await Promise.all(
      filesToProcess.map(async ({ relFile, absPath, componentName }) => {
        log(`parsing file: : ${relFile}`);

        const fileDocs = docsByFilePath.get(path.resolve(absPath)) || [];

        // Check if the component was composed using Object.assign or exports compound parts
        const sourceText = await fs.readFile(absPath, "utf-8");
        const assignedInfo = getAssignedInfo(sourceText, componentName);

        const usedDocs = new Set<(typeof fileDocs)[number]>();

        // 1. Identify explicit primary component doc matching componentName or assigned base
        let primaryDoc =
          fileDocs.find((d) => d.displayName === componentName) ||
          (assignedInfo.baseIdentifier
            ? fileDocs.find(
                (d) => d.displayName === assignedInfo.baseIdentifier
              )
            : undefined);

        if (primaryDoc) {
          usedDocs.add(primaryDoc);
        }

        // If primaryDoc was created by Object.assign and lost props, recover from base
        let primaryProps = primaryDoc ? primaryDoc.props : {};
        let primaryPropsDoc: ComponentDoc | undefined = primaryDoc;
        if (assignedInfo.baseIdentifier) {
          const baseDoc = fileDocs.find(
            (d) => d.displayName === assignedInfo.baseIdentifier
          );
          if (baseDoc) {
            if (
              assignedInfo.baseIdentifier !==
              assignedInfo.subcomponentsMap.get("Root")
            ) {
              usedDocs.add(baseDoc);
            }
            if (
              primaryDoc &&
              Object.keys(baseDoc.props).length >
                Object.keys(primaryProps).length
            ) {
              primaryProps = baseDoc.props;
              primaryPropsDoc = baseDoc;
            }
          }
        }

        // 2. Identify subcomponents (including Root if present)
        const subcomponents: Record<
          string,
          {
            name: string;
            description?: string;
            props: ReturnType<typeof formatProps>;
          }
        > = {};

        // a) Handle subcomponents explicitly assigned or exported
        for (const [subName, targetName] of assignedInfo.subcomponentsMap) {
          if (subName === componentName) continue;
          const subDoc = fileDocs.find(
            (d) =>
              d.displayName === targetName ||
              d.displayName === `${componentName}.${subName}` ||
              d.displayName === `${componentName}${subName}` ||
              d.displayName === subName
          );
          if (subDoc) {
            usedDocs.add(subDoc);
            subcomponents[subName] = {
              name: `${componentName}.${subName}`,
              description: subDoc.description || undefined,
              props: formatProps(
                subDoc.props,
                getPropTypesForDoc(subDoc),
                checker
              ),
            };
          }
        }

        const hasRoot =
          Boolean(subcomponents.Root) ||
          fileDocs.some(
            (d) =>
              d.displayName === "Root" ||
              d.displayName === `${componentName}Root` ||
              d.displayName === `${componentName}.Root`
          );

        // b) Handle subcomponents matching standard React dot notation or component prefix
        for (const doc of fileDocs) {
          if (usedDocs.has(doc)) continue;

          let subName: string | undefined;
          if (doc.displayName.startsWith(`${componentName}.`)) {
            subName = doc.displayName.slice(componentName.length + 1);
          } else if (
            doc.displayName.startsWith(componentName) &&
            doc.displayName.length > componentName.length
          ) {
            subName = doc.displayName.slice(componentName.length);
          } else if (hasRoot) {
            subName = doc.displayName;
          }

          if (subName && subName !== componentName && /^[A-Z]/.test(subName)) {
            const existing = subcomponents[subName];
            if (
              existing &&
              Object.keys(existing.props).length >=
                Object.keys(doc.props).length
            ) {
              continue;
            }

            usedDocs.add(doc);
            subcomponents[subName] = {
              name: `${componentName}.${subName}`,
              description: doc.description || undefined,
              props: formatProps(doc.props, getPropTypesForDoc(doc), checker),
            };
          }
        }

        const hasDistinctPrimary =
          Boolean(primaryDoc) &&
          Object.keys(primaryProps).length > 0 &&
          primaryDoc?.displayName !== "Root" &&
          primaryDoc?.displayName !== `${componentName}Root` &&
          primaryDoc?.displayName !== `${componentName}.Root` &&
          assignedInfo.baseIdentifier !==
            assignedInfo.subcomponentsMap.get("Root");

        // Promote Root subcomponent to primary component only when no distinct primary component exists
        const promotedRoot =
          !hasDistinctPrimary && subcomponents.Root
            ? subcomponents.Root
            : undefined;
        if (promotedRoot) {
          delete subcomponents.Root;
        } else if (!primaryDoc) {
          primaryDoc =
            fileDocs.find((d) => Object.keys(d.props).length > 0) ||
            fileDocs[0];
          primaryProps = primaryDoc ? primaryDoc.props : {};
          primaryPropsDoc = primaryDoc;
        }

        const formattedPrimaryProps = promotedRoot
          ? promotedRoot.props
          : formatProps(
              primaryProps,
              getPropTypesForDoc(primaryPropsDoc),
              checker
            );

        const componentJSON = JSON.stringify(
          {
            name: promotedRoot ? promotedRoot.name : componentName,
            description:
              (promotedRoot
                ? promotedRoot.description
                : primaryDoc?.description) || undefined,
            path: relFile.replace(/\\/g, "/"),
            fileName: path.basename(relFile),
            props: formattedPrimaryProps,
            subcomponents:
              Object.keys(subcomponents).length > 0 ? subcomponents : undefined,
          },
          null,
          2
        );

        const outputFilePath = path.join(
          resolvedOutputPath,
          `${componentName}.json`
        );
        const dtsOutputPath = path.join(
          resolvedOutputPath,
          `${componentName}.d.json.ts`
        );
        await Promise.all([
          fs.writeFile(outputFilePath, componentJSON + "\n", "utf-8"),
          fs.writeFile(dtsOutputPath, DOCGEN_DTS_CONTENT, "utf-8"),
        ]);

        log(`Generated props for ${componentName}`);
      })
    );
  } catch (err) {
    log(`Error generating props: ${(err as Error).message}`);
  }
}

// based on https://github.com/mui/base-ui/blob/master/docs/src/components/ReferenceTable/PropsReferenceAccordion.tsx
function getShortPropType(
  name: string,
  type: string,
  expanded?: ExpandedPropType
) {
  if (/^(on|get)[A-Z].*/.test(name)) {
    return { type: "function", detailedType: true };
  }

  if (type === undefined || type === null) {
    return { type: String(type), detailedType: false };
  }

  if (name === "className") {
    return { type: "string | function", detailedType: true };
  }

  if (name === "render") {
    return { type: "ReactElement | function", detailedType: true };
  }

  if (expanded?.kind === "mapped-union") {
    return {
      type: expanded.alias ?? "Union",
      detailedType: true,
    };
  }

  const cleanType = stripTopLevelUndefined(type);
  const topLevelParts = splitTopLevelUnion(cleanType);

  if (
    name.endsWith("Ref") ||
    name === "children" ||
    cleanType === "boolean" ||
    cleanType === "string" ||
    cleanType === "number" ||
    topLevelParts.length <= 1 ||
    (topLevelParts.length < 3 && cleanType.length < 30)
  ) {
    return { type, detailedType: false };
  }

  return { type: "Union", detailedType: true };
}

function splitTopLevelCommas(str: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depthParen = 0;
  let depthAngle = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let inQuote: string | null = null;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i]!;
    if (inQuote) {
      current += ch;
      if (ch === inQuote && str[i - 1] !== "\\") {
        inQuote = null;
      }
      continue;
    }

    if (ch === '"' || ch === "'" || ch === "`") {
      inQuote = ch;
      current += ch;
      continue;
    }

    if (ch === "(") depthParen++;
    else if (ch === ")") depthParen = Math.max(0, depthParen - 1);
    else if (ch === "<") depthAngle++;
    else if (ch === ">" && str[i - 1] !== "=")
      depthAngle = Math.max(0, depthAngle - 1);
    else if (ch === "{") depthBrace++;
    else if (ch === "}") depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === "[") depthBracket++;
    else if (ch === "]") depthBracket = Math.max(0, depthBracket - 1);

    if (
      ch === "," &&
      depthParen === 0 &&
      depthAngle === 0 &&
      depthBrace === 0 &&
      depthBracket === 0
    ) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }

  parts.push(current.trim());
  return parts;
}

function sortGenericTypeArgs(str: string): string {
  const openIdx = str.indexOf("<");
  if (openIdx === -1 || !str.endsWith(">")) {
    return str;
  }

  const prefix = str.slice(0, openIdx);
  if (!/^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(prefix)) {
    return str;
  }

  const inner = str.slice(openIdx + 1, -1);
  const args = splitTopLevelCommas(inner).map((arg) => sortUnionString(arg));
  return `${prefix}<${args.join(", ")}>`;
}

function sortUnionString(str: string): string {
  if (!str.includes("|")) {
    return str;
  }

  const parts = splitTopLevelUnion(str).map((part) =>
    sortGenericTypeArgs(part)
  );

  if (parts.length <= 1) {
    return parts[0] ?? str;
  }

  parts.sort((a, b) => {
    if (a === "undefined" && b !== "undefined") return 1;
    if (b === "undefined" && a !== "undefined") return -1;
    return compareStrings(a, b);
  });

  return parts.join(" | ");
}

type FormattedPropItem = PropItem & {
  type: PropItem["type"] & {
    expanded?: ExpandedPropType;
  };
  shortPropTypeName: string | null;
};

function formatProps(
  rawProps: Record<string, PropItem>,
  propTypes?: Map<string, { type: ts.Type; locationNode?: ts.Node }>,
  checker?: ts.TypeChecker
) {
  const props: Record<string, FormattedPropItem> = {};

  const sortedPropNames = Object.keys(rawProps).sort(compareStrings);

  for (const propName of sortedPropNames) {
    const rawProp = rawProps[propName];
    if (!rawProp) {
      continue;
    }

    const prop: FormattedPropItem = {
      ...rawProp,
      type: { ...rawProp.type },
      shortPropTypeName: null,
    };

    if (prop.type && prop.type.name) {
      if (typeof prop.type.raw === "string") {
        prop.type.raw = sortUnionString(normalizeDisplayType(prop.type.raw));
      }

      const sortedTypeName = sortUnionString(
        normalizeDisplayType(prop.type.name)
      );

      const resolved = propTypes?.get(propName);
      const expanded =
        resolved && checker
          ? expandPropType(
              resolved.type,
              prop.type.raw ?? sortedTypeName,
              prop.type.name === "enum",
              checker,
              resolved.locationNode
            )
          : undefined;

      if (expanded) {
        prop.type.expanded = expanded;
      }

      const { type: shortPropTypeName, detailedType } = getShortPropType(
        propName,
        sortedTypeName,
        expanded
      );

      const hasExpandedType = Boolean(detailedType);
      const topLevelParts = splitTopLevelUnion(sortedTypeName);
      const nonUndefTopLevelCount = topLevelParts.filter(
        (part) => part !== "undefined"
      ).length;

      prop.type.name =
        hasExpandedType && nonUndefTopLevelCount > 3
          ? topLevelParts.map((line) => `| ${line}\n`).join("")
          : sortedTypeName;

      prop.shortPropTypeName = hasExpandedType ? shortPropTypeName : null;
    }

    props[propName] = prop;
  }

  return props;
}

function getAssignedInfo(sourceText: string, compName: string) {
  const sourceFile = ts.createSourceFile(
    "temp.tsx",
    sourceText,
    ts.ScriptTarget.Latest,
    true
  );
  let baseIdentifier: string | null = null;
  const subcomponentsMap = new Map<string, string>();

  ts.forEachChild(sourceFile, (node) => {
    // 1. export { Local as Exported, ... }
    if (ts.isExportDeclaration(node)) {
      if (
        !node.isTypeOnly &&
        node.exportClause &&
        ts.isNamedExports(node.exportClause)
      ) {
        for (const element of node.exportClause.elements) {
          if (!element.isTypeOnly && element.propertyName) {
            const exportName = element.name.getText(sourceFile);
            const localName = element.propertyName.getText(sourceFile);
            if (exportName === compName) {
              baseIdentifier = localName;
            } else if (/^[A-Z]/.test(exportName)) {
              subcomponentsMap.set(exportName, localName);
            }
          }
        }
      }
    }

    // 2. export const Comp = Object.assign(Base, { SubName: Target, ... })
    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) {
        if (
          decl.name.getText(sourceFile) === compName &&
          decl.initializer &&
          ts.isCallExpression(decl.initializer)
        ) {
          const call = decl.initializer;
          const exprText = call.expression.getText(sourceFile);
          if (
            (exprText === "Object.assign" || exprText.endsWith(".assign")) &&
            call.arguments.length > 0
          ) {
            const firstArg = call.arguments[0];
            if (firstArg) {
              baseIdentifier = firstArg.getText(sourceFile);
            }
            if (
              call.arguments.length > 1 &&
              ts.isObjectLiteralExpression(call.arguments[1]!)
            ) {
              for (const prop of call.arguments[1]!.properties) {
                if (ts.isPropertyAssignment(prop)) {
                  const propName = prop.name.getText(sourceFile);
                  if (/^[A-Z]/.test(propName)) {
                    const initName = prop.initializer.getText(sourceFile);
                    subcomponentsMap.set(propName, initName);
                  }
                } else if (ts.isShorthandPropertyAssignment(prop)) {
                  const propName = prop.name.getText(sourceFile);
                  if (/^[A-Z]/.test(propName)) {
                    subcomponentsMap.set(propName, propName);
                  }
                }
              }
            }
          }
        }
      }
    }

    // 3. Comp.Sub = Target
    if (
      ts.isExpressionStatement(node) &&
      ts.isBinaryExpression(node.expression)
    ) {
      const bin = node.expression;
      if (
        bin.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(bin.left)
      ) {
        const objText = bin.left.expression.getText(sourceFile);
        const propText = bin.left.name.getText(sourceFile);
        if (objText === compName && /^[A-Z]/.test(propText)) {
          const targetName = bin.right.getText(sourceFile);
          subcomponentsMap.set(propText, targetName);
        }
      }
    }
  });

  return { baseIdentifier, subcomponentsMap };
}
