import ts from "typescript";

export type ExpandedPropType =
  | {
      kind: "mapped-union";
      alias?: string;
      values?: string[];
      valueType: string;
      keys: string[];
      formatted: string;
    }
  | {
      kind: "alias" | "object" | "union" | "function";
      formatted: string;
    };

const STOP_TYPE_NAMES = new Set([
  "ReactNode",
  "ReactElement",
  "ReactPortal",
  "ReactFragment",
  "Element",
  "JSX.Element",
  "CSSProperties",
  "ElementType",
  "ComponentType",
  "ComponentProps",
  "ComponentPropsWithRef",
  "ComponentPropsWithoutRef",
  "Ref",
  "RefObject",
  "MutableRefObject",
  "ForwardedRef",
  "LegacyRef",
  "HTMLAttributes",
  "SVGAttributes",
  "DOMAttributes",
  "SyntheticEvent",
  "MouseEvent",
  "KeyboardEvent",
  "FocusEvent",
  "ChangeEvent",
  "PointerEvent",
  "TouchEvent",
  "UIEvent",
  "Event",
  "Date",
  "RegExp",
  "Promise",
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "URL",
  "File",
  "Blob",
  "FormData",
  "Error",
]);

const UTILITY_ALIAS_NAMES = new Set([
  "Partial",
  "Required",
  "Readonly",
  "Record",
  "Pick",
  "Omit",
  "NonNullable",
  "Exclude",
  "Extract",
]);

const VALID_IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const MAX_MAPPED_KEYS = 24;
const MAX_OBJECT_PROPS = 14;
const MAX_EXPAND_DEPTH = 2;

export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Splits a TypeScript type string on top-level `|` operators only,
 * preserving `|` inside `<...>`, `{...}`, `(...)`, `[...]`, and string literals.
 */
export function splitTopLevelUnion(str: string): string[] {
  if (!str.includes("|")) {
    return [str.trim()];
  }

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
      ch === "|" &&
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
  return parts.filter((part) => part.length > 0);
}

export function stripTopLevelUndefined(str: string): string {
  const parts = splitTopLevelUnion(str).filter((p) => p !== "undefined");
  return parts.join(" | ");
}

function sortUnionMembers(members: string[]): string[] {
  return [...members].sort((a, b) => {
    if (a === "undefined" && b !== "undefined") return 1;
    if (b === "undefined" && a !== "undefined") return -1;
    if (a === "null" && b !== "null") return 1;
    if (b === "null" && a !== "null") return -1;
    return compareStrings(a, b);
  });
}

function sortMappedKeys(keys: { name: string; optional: boolean }[]) {
  return [...keys].sort((a, b) => compareStrings(a.name, b.name));
}

function formatPropertyKey(name: string): string {
  return VALID_IDENTIFIER_RE.test(name) ? name : JSON.stringify(name);
}

function isDeclarationInExternalLibs(
  decl: ts.Declaration | undefined
): boolean {
  if (!decl) return false;
  const fileName = decl.getSourceFile().fileName.replace(/\\/g, "/");
  return (
    fileName.includes("/node_modules/@types/react/") ||
    fileName.includes("/node_modules/typescript/lib/lib.")
  );
}

function isPropertyInheritedFromExternalLibs(prop: ts.Symbol): boolean {
  const decls = prop.getDeclarations();
  if (!decls || decls.length === 0) return false;
  return decls.every((d) => isDeclarationInExternalLibs(d));
}

const DEFAULT_ELEMENT_TYPE_RE =
  /\b(?:React\.)?ElementType<any,\s*keyof\s+(?:JSX\.)?IntrinsicElements>/g;

export function normalizeDisplayType(str: string): string {
  return str.replace(DEFAULT_ELEMENT_TYPE_RE, "React.ElementType");
}

const PRIMITIVE_DISPLAY_NAMES = new Set([
  "string",
  "number",
  "boolean",
  "null",
  "undefined",
  "symbol",
  "bigint",
  "void",
  "never",
  "unknown",
  "any",
]);

function isStopTypeName(typeStr: string): boolean {
  const trimmed = typeStr.trim();
  if (!trimmed) return false;
  const genericIdx = trimmed.indexOf("<");
  const baseName = (
    genericIdx === -1 ? trimmed : trimmed.slice(0, genericIdx)
  ).trim();
  if (STOP_TYPE_NAMES.has(baseName)) {
    return true;
  }
  const dotIdx = baseName.lastIndexOf(".");
  if (dotIdx !== -1 && STOP_TYPE_NAMES.has(baseName.slice(dotIdx + 1))) {
    return true;
  }
  return false;
}

function isStopDisplayType(displayBase: string): boolean {
  const parts = splitTopLevelUnion(displayBase).filter(
    (p) => p !== "undefined"
  );
  if (parts.length === 0) return false;
  let hasStopType = false;
  for (const part of parts) {
    if (isStopTypeName(part)) {
      hasStopType = true;
    } else if (!PRIMITIVE_DISPLAY_NAMES.has(part)) {
      return false;
    }
  }
  return hasStopType;
}

function getTypeDisplayName(type: ts.Type, checker: ts.TypeChecker): string {
  return normalizeDisplayType(
    checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation)
  );
}

function isStopType(type: ts.Type, checker?: ts.TypeChecker): boolean {
  if (
    checker &&
    (getArrayElementType(type, checker) || checker.isTupleType(type))
  ) {
    return false;
  }

  const aliasName = type.aliasSymbol?.getName();
  if (aliasName && STOP_TYPE_NAMES.has(aliasName)) {
    return true;
  }

  const symbol = type.getSymbol();
  if (symbol) {
    const name = symbol.getName();
    if (name === "Array" || name === "ReadonlyArray") {
      return false;
    }
    if (STOP_TYPE_NAMES.has(name)) {
      return true;
    }

    // Nominal DOM / built-in / React interfaces (e.g. HTMLElement, HTMLDivElement, SVGElement)
    const decl = symbol.valueDeclaration ?? symbol.declarations?.[0];
    if (
      decl &&
      isDeclarationInExternalLibs(decl) &&
      !(aliasName && UTILITY_ALIAS_NAMES.has(aliasName)) &&
      name !== "__type" &&
      name !== "__object"
    ) {
      return true;
    }
  }

  return false;
}

function isPrimitiveOrIntrinsic(type: ts.Type): boolean {
  return Boolean(
    type.flags &
    (ts.TypeFlags.String |
      ts.TypeFlags.Number |
      ts.TypeFlags.Boolean |
      ts.TypeFlags.BigInt |
      ts.TypeFlags.ESSymbol |
      ts.TypeFlags.UniqueESSymbol |
      ts.TypeFlags.Void |
      ts.TypeFlags.Undefined |
      ts.TypeFlags.Null |
      ts.TypeFlags.Never |
      ts.TypeFlags.Any |
      ts.TypeFlags.Unknown |
      ts.TypeFlags.NonPrimitive)
  );
}

function isLiteralType(type: ts.Type): boolean {
  return Boolean(
    type.flags &
    (ts.TypeFlags.StringLiteral |
      ts.TypeFlags.NumberLiteral |
      ts.TypeFlags.BigIntLiteral |
      ts.TypeFlags.EnumLiteral)
  );
}

function isPlainAnonymousObject(
  type: ts.Type,
  checker: ts.TypeChecker
): boolean {
  if (!(type.flags & ts.TypeFlags.Object)) return false;
  if (checker.isArrayType(type) || checker.isTupleType(type)) return false;
  if (type.getCallSignatures().length > 0) return false;
  if (type.getConstructSignatures().length > 0) return false;
  if (isStopType(type)) return false;
  return true;
}

function isReadonlyArrayType(type: ts.Type): boolean {
  const symbol = type.getSymbol();
  return symbol?.getName() === "ReadonlyArray";
}

function getArrayElementType(
  type: ts.Type,
  checker: ts.TypeChecker
): { elementType: ts.Type; readonly: boolean } | null {
  if (isReadonlyArrayType(type)) {
    const typeArgs = checker.getTypeArguments(type as ts.TypeReference);
    if (typeArgs[0]) {
      return { elementType: typeArgs[0], readonly: true };
    }
  }
  if (checker.isArrayType(type)) {
    const typeArgs = checker.getTypeArguments(type as ts.TypeReference);
    if (typeArgs[0]) {
      return { elementType: typeArgs[0], readonly: false };
    }
  }
  return null;
}

/**
 * Formats a list of union member types into canonical sorted strings,
 * collapsing `false` + `true` boolean literals back into `boolean`.
 */
function formatUnionMembersCanonical(
  types: readonly ts.Type[],
  checker: ts.TypeChecker,
  depth: number,
  seen: Set<ts.Type>
): { members: string[]; allLiterals: boolean } {
  let hasTrue = false;
  let hasFalse = false;
  const rest: ts.Type[] = [];

  for (const t of types) {
    if (t.flags & ts.TypeFlags.Undefined) continue;
    if (t.flags & ts.TypeFlags.BooleanLiteral) {
      const str = checker.typeToString(t);
      if (str === "true") hasTrue = true;
      else if (str === "false") hasFalse = true;
      else rest.push(t);
    } else {
      rest.push(t);
    }
  }

  const formatted: string[] = [];
  let allLiterals = true;

  if (hasTrue && hasFalse) {
    formatted.push("boolean");
    allLiterals = false;
  } else {
    if (hasFalse) formatted.push("false");
    if (hasTrue) formatted.push("true");
  }

  for (const t of rest) {
    if (!isLiteralType(t)) {
      allLiterals = false;
    }
    formatted.push(formatTypeNode(t, checker, depth, seen));
  }

  const unique = Array.from(new Set(formatted));
  return {
    members: sortUnionMembers(unique),
    allLiterals: allLiterals && unique.length > 0,
  };
}

function getPropType(
  prop: ts.Symbol,
  checker: ts.TypeChecker,
  fallbackNode?: ts.Node
): ts.Type {
  const decl = prop.valueDeclaration ?? prop.declarations?.[0] ?? fallbackNode;
  if (decl) {
    return checker.getTypeOfSymbolAtLocation(prop, decl);
  }
  return checker.getTypeOfSymbol(prop);
}

/**
 * Detects the structural `Value | { [K in Keys]?: Value }` pattern
 * (e.g. `ResponsiveValue<Value, BP>`), returning factored metadata without
 * repeating `Value` for every key.
 */
function detectMappedUnion(
  rawType: ts.Type,
  rawTypeName: string,
  checker: ts.TypeChecker,
  locationNode?: ts.Node
): Extract<ExpandedPropType, { kind: "mapped-union" }> | null {
  if (!rawType.isUnion()) return null;

  const nonUndefined = rawType.types.filter(
    (t) => !(t.flags & ts.TypeFlags.Undefined)
  );
  if (nonUndefined.length < 2) return null;

  const plainObjects: ts.Type[] = [];
  const scalars: ts.Type[] = [];

  for (const member of nonUndefined) {
    if (isPlainAnonymousObject(member, checker)) {
      plainObjects.push(member);
    } else {
      scalars.push(member);
    }
  }

  if (plainObjects.length !== 1 || scalars.length === 0) {
    return null;
  }

  const objType = plainObjects[0]!;
  const objProps = checker.getPropertiesOfType(objType);
  if (objProps.length === 0 || objProps.length > MAX_MAPPED_KEYS) {
    return null;
  }

  const { members: scalarMembers, allLiterals } = formatUnionMembersCanonical(
    scalars,
    checker,
    1,
    new Set([rawType, objType])
  );
  if (scalarMembers.length === 0) return null;

  const scalarKey = scalarMembers.join(" | ");
  const keyEntries: { name: string; optional: boolean }[] = [];

  for (const prop of objProps) {
    const propType = getPropType(prop, checker, locationNode);
    const propTypes = propType.isUnion() ? propType.types : [propType];
    const nonUndefPropTypes = propTypes.filter(
      (t) => !(t.flags & ts.TypeFlags.Undefined)
    );
    if (nonUndefPropTypes.length === 0) {
      return null;
    }

    const { members: propMembers } = formatUnionMembersCanonical(
      nonUndefPropTypes,
      checker,
      1,
      new Set([rawType, objType])
    );
    if (propMembers.join(" | ") !== scalarKey) {
      return null;
    }

    keyEntries.push({
      name: prop.getName(),
      optional: (prop.flags & ts.SymbolFlags.Optional) !== 0,
    });
  }

  const orderedKeys = sortMappedKeys(keyEntries);
  const valueType = scalarKey;

  const cleanRaw = stripTopLevelUndefined(rawTypeName);
  const aliasFromSymbol = rawType.aliasSymbol?.getName();
  const aliasMatch = /^([A-Za-z_$][A-Za-z0-9_$]*)<.+>$/.exec(cleanRaw);
  const alias = aliasFromSymbol ?? aliasMatch?.[1];

  const useFactor = scalarMembers.length > 1 || valueType.length > 16;
  const valueRef = useFactor ? "Value" : valueType;
  const objectLines = orderedKeys.map(
    ({ name, optional }) =>
      `  ${formatPropertyKey(name)}${optional ? "?" : ""}: ${valueRef};`
  );
  const objectBlock = `{\n${objectLines.join("\n")}\n}`;
  const formatted = useFactor
    ? `type Value = ${valueType};\n\nValue | ${objectBlock}`
    : `${valueType} | ${objectBlock}`;

  return {
    kind: "mapped-union",
    ...(alias ? { alias } : {}),
    ...(allLiterals ? { values: scalarMembers } : {}),
    valueType,
    keys: orderedKeys.map((k) => k.name),
    formatted,
  };
}

function indentBlock(str: string, spaces: number): string {
  const pad = " ".repeat(spaces);
  return str
    .split("\n")
    .map((line, i) => (i === 0 ? line : `${pad}${line}`))
    .join("\n");
}

function formatTypeNode(
  type: ts.Type,
  checker: ts.TypeChecker,
  depth: number,
  seen: Set<ts.Type>,
  locationNode?: ts.Node
): string {
  if (type.isStringLiteral()) {
    return JSON.stringify(type.value);
  }
  if (type.isNumberLiteral()) {
    return String(type.value);
  }
  if (type.flags & ts.TypeFlags.BigIntLiteral) {
    return getTypeDisplayName(type, checker);
  }
  if (type.flags & ts.TypeFlags.BooleanLiteral) {
    return checker.typeToString(type);
  }
  if (isPrimitiveOrIntrinsic(type)) {
    return getTypeDisplayName(type, checker);
  }

  if (depth > MAX_EXPAND_DEPTH || seen.has(type)) {
    return getTypeDisplayName(type, checker);
  }

  const nextSeen = new Set(seen);
  nextSeen.add(type);

  // Array / ReadonlyArray (must run before isStopType since Array/ReadonlyArray live in lib.es5.d.ts)
  const arrayInfo = getArrayElementType(type, checker);
  if (arrayInfo) {
    const inner = formatTypeNode(
      arrayInfo.elementType,
      checker,
      depth,
      nextSeen,
      locationNode
    );
    const needsParens =
      splitTopLevelUnion(inner).length > 1 ||
      inner.includes("=>") ||
      inner.includes(" & ");
    const wrapped = needsParens ? `(${inner})` : inner;
    return arrayInfo.readonly ? `readonly ${wrapped}[]` : `${wrapped}[]`;
  }

  // Tuple
  if (checker.isTupleType(type)) {
    const args = checker.getTypeArguments(type as ts.TypeReference);
    const formattedArgs = args.map((arg) =>
      formatTypeNode(arg, checker, depth + 1, nextSeen, locationNode)
    );
    return `[${formattedArgs.join(", ")}]`;
  }

  const displayName = getTypeDisplayName(type, checker);
  if (isStopType(type, checker) || isStopDisplayType(displayName)) {
    return displayName;
  }

  // Intersection
  if (type.isIntersection()) {
    const str = getTypeDisplayName(type, checker);
    return depth > 0 && str.includes(" & ") && !str.startsWith("(")
      ? `(${str})`
      : str;
  }

  // Union
  if (type.isUnion()) {
    if (depth > 0) {
      const nestedMapped = detectMappedUnion(
        type,
        getTypeDisplayName(type, checker),
        checker,
        locationNode
      );
      if (nestedMapped) {
        return nestedMapped.alias
          ? `${nestedMapped.alias}<${nestedMapped.valueType}>`
          : `${nestedMapped.valueType} | { ${nestedMapped.keys.map((k) => `${formatPropertyKey(k)}?`).join(", ")} }`;
      }
    }

    const { members } = formatUnionMembersCanonical(
      type.types,
      checker,
      depth + 1,
      nextSeen
    );
    const hasUndefined = type.types.some(
      (t) => (t.flags & ts.TypeFlags.Undefined) !== 0
    );
    if (hasUndefined && depth > 0) {
      members.push("undefined");
    }
    const inline = members.join(" | ");
    if (depth === 0 && (members.length > 4 || inline.length > 60)) {
      return members.map((m) => `| ${m}`).join("\n");
    }
    return inline;
  }

  // Function type (callable without non-method properties)
  const callSigs = type.getCallSignatures();
  if (callSigs.length > 0 && checker.getPropertiesOfType(type).length === 0) {
    const sig = callSigs[0]!;
    const params = sig.getParameters().map((param) => {
      const pType = getPropType(param, checker, locationNode);
      const isOptional = (param.flags & ts.SymbolFlags.Optional) !== 0;
      const effectivePType =
        isOptional && !isStopType(pType)
          ? stripUndefinedFromTsType(pType, checker)
          : pType;
      const pTypeStr = formatTypeNode(
        effectivePType,
        checker,
        depth + 1,
        nextSeen,
        locationNode
      );
      return `${param.getName()}${isOptional ? "?" : ""}: ${pTypeStr}`;
    });
    const retStr = formatTypeNode(
      sig.getReturnType(),
      checker,
      depth + 1,
      nextSeen,
      locationNode
    );
    return `(${params.join(", ")}) => ${retStr}`;
  }

  // Plain / mapped / utility object type
  if (isPlainAnonymousObject(type, checker)) {
    const allProps = checker.getPropertiesOfType(type);
    if (allProps.length === 0) {
      return getTypeDisplayName(type, checker);
    }

    const ownProps = allProps.filter(
      (p) => !isPropertyInheritedFromExternalLibs(p)
    );
    const inheritedCount = allProps.length - ownProps.length;

    // If an object consists purely of external DOM/React props, don't expand it.
    if (ownProps.length === 0) {
      return getTypeDisplayName(type, checker);
    }

    const sortedProps = [...ownProps].sort((a, b) =>
      compareStrings(a.getName(), b.getName())
    );
    const visibleProps = sortedProps.slice(0, MAX_OBJECT_PROPS);
    const hiddenOwnCount = sortedProps.length - visibleProps.length;

    const lines = visibleProps.map((prop) => {
      const isOptional = (prop.flags & ts.SymbolFlags.Optional) !== 0;
      const rawPType = getPropType(prop, checker, locationNode);
      const effectivePType =
        isOptional && rawPType.isUnion() && !isStopType(rawPType)
          ? stripUndefinedFromTsType(rawPType, checker)
          : rawPType;
      const formattedPropType = formatTypeNode(
        effectivePType,
        checker,
        depth + 1,
        nextSeen,
        locationNode
      );
      const indentedType = indentBlock(formattedPropType, 2);
      return `  ${formatPropertyKey(prop.getName())}${isOptional ? "?" : ""}: ${indentedType};`;
    });

    if (hiddenOwnCount > 0) {
      lines.push(`  // ...${hiddenOwnCount} more properties`);
    }
    if (inheritedCount > 0) {
      lines.push(`  // ...HTML attributes`);
    }

    return `{\n${lines.join("\n")}\n}`;
  }

  return getTypeDisplayName(type, checker);
}

function stripUndefinedFromTsType(
  type: ts.Type,
  checker: ts.TypeChecker
): ts.Type {
  if (!type.isUnion()) return type;
  const nonUndef = type.types.filter(
    (t) => !(t.flags & ts.TypeFlags.Undefined)
  );
  if (nonUndef.length === 1) return nonUndef[0]!;
  return checker.getNonNullableType(type);
}

function normalizeForComparison(str: string): string {
  return str
    .replace(/^\|\s*/gm, "")
    .replace(/\s*\n\s*/g, " | ")
    .replace(/\s+/g, " ")
    .replace(/^\((.+)\)$/, "$1")
    .trim();
}

/**
 * Inspects a prop's resolved TypeScript type and returns structured expanded
 * type metadata when expansion adds meaningful clarity beyond the display name.
 */
export function expandPropType(
  rawPropType: ts.Type,
  displayedTypeName: string,
  isEnum: boolean,
  checker: ts.TypeChecker,
  locationNode?: ts.Node
): ExpandedPropType | undefined {
  // Flat literal enums already carry all their values in `type.value`.
  if (isEnum) return undefined;

  const propType = rawPropType.getConstraint() ?? rawPropType;

  // 1. Structural `Value | { [K in Keys]?: Value }` (e.g. ResponsiveValue<V, BP>)
  const mappedUnion = detectMappedUnion(
    propType,
    displayedTypeName,
    checker,
    locationNode
  );
  if (mappedUnion) {
    return mappedUnion;
  }

  // 2. Unwrap optional `| undefined` for general expansion
  const nonUndefMembers = propType.isUnion()
    ? propType.types.filter((t) => !(t.flags & ts.TypeFlags.Undefined))
    : [propType];

  if (nonUndefMembers.length === 0) return undefined;

  const coreType =
    nonUndefMembers.length === 1 ? nonUndefMembers[0]! : propType;

  const displayBase = stripTopLevelUndefined(
    normalizeDisplayType(displayedTypeName)
  );

  if (
    isPrimitiveOrIntrinsic(coreType) ||
    isStopType(coreType, checker) ||
    isStopDisplayType(displayBase)
  ) {
    return undefined;
  }

  // Format the resolved type
  let formatted: string;
  let kind: "alias" | "object" | "union" | "function";

  if (nonUndefMembers.length > 1) {
    const { members } = formatUnionMembersCanonical(
      nonUndefMembers,
      checker,
      1,
      new Set([propType])
    );
    const inline = members.join(" | ");
    formatted =
      members.length > 4 || inline.length > 60
        ? members.map((m) => `| ${m}`).join("\n")
        : inline;
    kind = "union";
  } else {
    formatted = formatTypeNode(coreType, checker, 0, new Set(), locationNode);
    if (
      coreType.getCallSignatures().length > 0 &&
      checker.getPropertiesOfType(coreType).length === 0
    ) {
      kind = "function";
    } else if (isPlainAnonymousObject(coreType, checker)) {
      kind = "object";
    } else {
      kind = "alias";
    }
  }

  // Only emit `expanded` if it genuinely adds information over `displayBase`
  if (
    normalizeForComparison(formatted) === normalizeForComparison(displayBase)
  ) {
    return undefined;
  }

  // Don't emit noisy expansion if formatting failed to resolve beyond `{ ...; }`
  if (formatted.includes("{ ...; }")) {
    return undefined;
  }

  return { kind, formatted };
}

/**
 * Resolves a map of `propName -> { type, locationNode }` for a parsed component
 * expression symbol using the shared TypeScript `TypeChecker`.
 */
export function resolveComponentPropTypes(
  expression: ts.Symbol | undefined,
  checker: ts.TypeChecker
): Map<string, { type: ts.Type; locationNode?: ts.Node }> {
  const result = new Map<string, { type: ts.Type; locationNode?: ts.Node }>();
  if (!expression) return result;

  let target = expression;
  if (target.flags & ts.SymbolFlags.Alias) {
    target = checker.getAliasedSymbol(target);
  }

  const decl = target.valueDeclaration ?? target.declarations?.[0];
  if (!decl) return result;

  const compType = checker.getTypeOfSymbolAtLocation(target, decl);

  // Stateless function component: first parameter of call signature
  let propsSymbol: ts.Symbol | undefined;
  for (const sig of compType.getCallSignatures()) {
    const params = sig.getParameters();
    if (params.length === 0) continue;
    const first = params[0]!;
    if (first.name === "props" || params.length === 1) {
      propsSymbol = first;
      break;
    }
  }

  // Stateful class component: `props` property on constructed instance
  if (!propsSymbol) {
    for (const sig of compType.getConstructSignatures()) {
      const prop = sig.getReturnType().getProperty("props");
      if (prop) {
        propsSymbol = prop;
        break;
      }
    }
  }

  if (!propsSymbol) return result;

  const propsDecl =
    propsSymbol.valueDeclaration ?? propsSymbol.declarations?.[0] ?? decl;
  const propsType = checker.getTypeOfSymbolAtLocation(propsSymbol, propsDecl);

  const propSymbols: ts.Symbol[] = [...propsType.getApparentProperties()];
  if (propsType.isUnionOrIntersection()) {
    for (const memberType of propsType.types) {
      propSymbols.push(...memberType.getApparentProperties());
    }
  }

  for (const prop of propSymbols) {
    const name = prop.getName();
    if (result.has(name)) continue;
    const propType = checker.getTypeOfSymbolAtLocation(prop, propsDecl);
    result.set(name, { type: propType, locationNode: propsDecl });
  }

  return result;
}
