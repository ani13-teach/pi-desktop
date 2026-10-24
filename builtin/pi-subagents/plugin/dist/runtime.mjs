// Generated: import this URL once; call the factory once per activation.
import { createRequire as __piCreateRequire } from "node:module";
const __piSubagentModuleUrl = import.meta.url;
const __piNodeRequire = __piCreateRequire(import.meta.url);
export function createSubagentModule(sdkNamespaces) {
if (!sdkNamespaces?.["@earendil-works/pi-ai"]) throw new Error("Missing Pi SDK namespace: @earendil-works/pi-ai");
if (!sdkNamespaces?.["@earendil-works/pi-coding-agent"]) throw new Error("Missing Pi SDK namespace: @earendil-works/pi-coding-agent");
if (!sdkNamespaces?.["@earendil-works/pi-tui"]) throw new Error("Missing Pi SDK namespace: @earendil-works/pi-tui");
if (!sdkNamespaces?.["typebox/value"]) throw new Error("Missing Pi SDK namespace: typebox/value");
const module = { exports: {} };
const exports = module.exports;
const require = (name) => {
switch (name) {
case "@earendil-works/pi-ai": return sdkNamespaces["@earendil-works/pi-ai"];
case "@earendil-works/pi-coding-agent": return sdkNamespaces["@earendil-works/pi-coding-agent"];
case "@earendil-works/pi-tui": return sdkNamespaces["@earendil-works/pi-tui"];
case "typebox/value": return sdkNamespaces["typebox/value"];
default: return __piNodeRequire(name);
}
};
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// ../../../node_modules/@sinclair/typebox/build/esm/type/guard/value.mjs
var value_exports = {};
__export(value_exports, {
  HasPropertyKey: () => HasPropertyKey,
  IsArray: () => IsArray,
  IsAsyncIterator: () => IsAsyncIterator,
  IsBigInt: () => IsBigInt,
  IsBoolean: () => IsBoolean,
  IsDate: () => IsDate,
  IsFunction: () => IsFunction,
  IsIterator: () => IsIterator,
  IsNull: () => IsNull,
  IsNumber: () => IsNumber,
  IsObject: () => IsObject,
  IsRegExp: () => IsRegExp,
  IsString: () => IsString,
  IsSymbol: () => IsSymbol,
  IsUint8Array: () => IsUint8Array,
  IsUndefined: () => IsUndefined
});
function HasPropertyKey(value, key) {
  return key in value;
}
function IsAsyncIterator(value) {
  return IsObject(value) && !IsArray(value) && !IsUint8Array(value) && Symbol.asyncIterator in value;
}
function IsArray(value) {
  return Array.isArray(value);
}
function IsBigInt(value) {
  return typeof value === "bigint";
}
function IsBoolean(value) {
  return typeof value === "boolean";
}
function IsDate(value) {
  return value instanceof globalThis.Date;
}
function IsFunction(value) {
  return typeof value === "function";
}
function IsIterator(value) {
  return IsObject(value) && !IsArray(value) && !IsUint8Array(value) && Symbol.iterator in value;
}
function IsNull(value) {
  return value === null;
}
function IsNumber(value) {
  return typeof value === "number";
}
function IsObject(value) {
  return typeof value === "object" && value !== null;
}
function IsRegExp(value) {
  return value instanceof globalThis.RegExp;
}
function IsString(value) {
  return typeof value === "string";
}
function IsSymbol(value) {
  return typeof value === "symbol";
}
function IsUint8Array(value) {
  return value instanceof globalThis.Uint8Array;
}
function IsUndefined(value) {
  return value === void 0;
}
var init_value = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/guard/value.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/clone/value.mjs
function ArrayType(value) {
  return value.map((value2) => Visit(value2));
}
function DateType(value) {
  return new Date(value.getTime());
}
function Uint8ArrayType(value) {
  return new Uint8Array(value);
}
function RegExpType(value) {
  return new RegExp(value.source, value.flags);
}
function ObjectType(value) {
  const result = {};
  for (const key of Object.getOwnPropertyNames(value)) {
    result[key] = Visit(value[key]);
  }
  for (const key of Object.getOwnPropertySymbols(value)) {
    result[key] = Visit(value[key]);
  }
  return result;
}
function Visit(value) {
  return IsArray(value) ? ArrayType(value) : IsDate(value) ? DateType(value) : IsUint8Array(value) ? Uint8ArrayType(value) : IsRegExp(value) ? RegExpType(value) : IsObject(value) ? ObjectType(value) : value;
}
function Clone(value) {
  return Visit(value);
}
var init_value2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/clone/value.mjs"() {
    init_value();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/clone/type.mjs
function CloneType(schema, options) {
  return options === void 0 ? Clone(schema) : Clone({ ...options, ...schema });
}
var init_type = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/clone/type.mjs"() {
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/clone/index.mjs
var init_clone = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/clone/index.mjs"() {
    init_type();
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/value/guard/guard.mjs
function IsObject2(value) {
  return value !== null && typeof value === "object";
}
function IsArray2(value) {
  return globalThis.Array.isArray(value) && !globalThis.ArrayBuffer.isView(value);
}
function IsUndefined2(value) {
  return value === void 0;
}
function IsNumber2(value) {
  return typeof value === "number";
}
var init_guard = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/value/guard/guard.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/value/guard/index.mjs
var init_guard2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/value/guard/index.mjs"() {
    init_guard();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/system/policy.mjs
var TypeSystemPolicy;
var init_policy = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/system/policy.mjs"() {
    init_guard2();
    (function(TypeSystemPolicy2) {
      TypeSystemPolicy2.InstanceMode = "default";
      TypeSystemPolicy2.ExactOptionalPropertyTypes = false;
      TypeSystemPolicy2.AllowArrayObject = false;
      TypeSystemPolicy2.AllowNaN = false;
      TypeSystemPolicy2.AllowNullVoid = false;
      function IsExactOptionalProperty(value, key) {
        return TypeSystemPolicy2.ExactOptionalPropertyTypes ? key in value : value[key] !== void 0;
      }
      TypeSystemPolicy2.IsExactOptionalProperty = IsExactOptionalProperty;
      function IsObjectLike(value) {
        const isObject = IsObject2(value);
        return TypeSystemPolicy2.AllowArrayObject ? isObject : isObject && !IsArray2(value);
      }
      TypeSystemPolicy2.IsObjectLike = IsObjectLike;
      function IsRecordLike(value) {
        return IsObjectLike(value) && !(value instanceof Date) && !(value instanceof Uint8Array);
      }
      TypeSystemPolicy2.IsRecordLike = IsRecordLike;
      function IsNumberLike(value) {
        return TypeSystemPolicy2.AllowNaN ? IsNumber2(value) : Number.isFinite(value);
      }
      TypeSystemPolicy2.IsNumberLike = IsNumberLike;
      function IsVoidLike(value) {
        const isUndefined = IsUndefined2(value);
        return TypeSystemPolicy2.AllowNullVoid ? isUndefined || value === null : isUndefined;
      }
      TypeSystemPolicy2.IsVoidLike = IsVoidLike;
    })(TypeSystemPolicy || (TypeSystemPolicy = {}));
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/create/immutable.mjs
function ImmutableArray(value) {
  return globalThis.Object.freeze(value).map((value2) => Immutable(value2));
}
function ImmutableDate(value) {
  return value;
}
function ImmutableUint8Array(value) {
  return value;
}
function ImmutableRegExp(value) {
  return value;
}
function ImmutableObject(value) {
  const result = {};
  for (const key of Object.getOwnPropertyNames(value)) {
    result[key] = Immutable(value[key]);
  }
  for (const key of Object.getOwnPropertySymbols(value)) {
    result[key] = Immutable(value[key]);
  }
  return globalThis.Object.freeze(result);
}
function Immutable(value) {
  return IsArray(value) ? ImmutableArray(value) : IsDate(value) ? ImmutableDate(value) : IsUint8Array(value) ? ImmutableUint8Array(value) : IsRegExp(value) ? ImmutableRegExp(value) : IsObject(value) ? ImmutableObject(value) : value;
}
var init_immutable = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/create/immutable.mjs"() {
    init_value();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/create/type.mjs
function CreateType(schema, options) {
  const result = options !== void 0 ? { ...options, ...schema } : schema;
  switch (TypeSystemPolicy.InstanceMode) {
    case "freeze":
      return Immutable(result);
    case "clone":
      return Clone(result);
    default:
      return result;
  }
}
var init_type2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/create/type.mjs"() {
    init_policy();
    init_immutable();
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/create/index.mjs
var init_create = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/create/index.mjs"() {
    init_type2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/error/error.mjs
var TypeBoxError;
var init_error = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/error/error.mjs"() {
    TypeBoxError = class extends Error {
      constructor(message) {
        super(message);
      }
    };
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/error/index.mjs
var init_error2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/error/index.mjs"() {
    init_error();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/symbols/symbols.mjs
var TransformKind, ReadonlyKind, OptionalKind, Hint, Kind;
var init_symbols = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/symbols/symbols.mjs"() {
    TransformKind = /* @__PURE__ */ Symbol.for("TypeBox.Transform");
    ReadonlyKind = /* @__PURE__ */ Symbol.for("TypeBox.Readonly");
    OptionalKind = /* @__PURE__ */ Symbol.for("TypeBox.Optional");
    Hint = /* @__PURE__ */ Symbol.for("TypeBox.Hint");
    Kind = /* @__PURE__ */ Symbol.for("TypeBox.Kind");
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/symbols/index.mjs
var init_symbols2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/symbols/index.mjs"() {
    init_symbols();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/guard/kind.mjs
function IsReadonly(value) {
  return IsObject(value) && value[ReadonlyKind] === "Readonly";
}
function IsOptional(value) {
  return IsObject(value) && value[OptionalKind] === "Optional";
}
function IsAny(value) {
  return IsKindOf(value, "Any");
}
function IsArgument(value) {
  return IsKindOf(value, "Argument");
}
function IsArray3(value) {
  return IsKindOf(value, "Array");
}
function IsAsyncIterator2(value) {
  return IsKindOf(value, "AsyncIterator");
}
function IsBigInt2(value) {
  return IsKindOf(value, "BigInt");
}
function IsBoolean2(value) {
  return IsKindOf(value, "Boolean");
}
function IsComputed(value) {
  return IsKindOf(value, "Computed");
}
function IsConstructor(value) {
  return IsKindOf(value, "Constructor");
}
function IsDate2(value) {
  return IsKindOf(value, "Date");
}
function IsFunction2(value) {
  return IsKindOf(value, "Function");
}
function IsInteger(value) {
  return IsKindOf(value, "Integer");
}
function IsIntersect(value) {
  return IsKindOf(value, "Intersect");
}
function IsIterator2(value) {
  return IsKindOf(value, "Iterator");
}
function IsKindOf(value, kind) {
  return IsObject(value) && Kind in value && value[Kind] === kind;
}
function IsLiteralValue(value) {
  return IsBoolean(value) || IsNumber(value) || IsString(value);
}
function IsLiteral(value) {
  return IsKindOf(value, "Literal");
}
function IsMappedKey(value) {
  return IsKindOf(value, "MappedKey");
}
function IsMappedResult(value) {
  return IsKindOf(value, "MappedResult");
}
function IsNever(value) {
  return IsKindOf(value, "Never");
}
function IsNot(value) {
  return IsKindOf(value, "Not");
}
function IsNull2(value) {
  return IsKindOf(value, "Null");
}
function IsNumber3(value) {
  return IsKindOf(value, "Number");
}
function IsObject3(value) {
  return IsKindOf(value, "Object");
}
function IsPromise(value) {
  return IsKindOf(value, "Promise");
}
function IsRecord(value) {
  return IsKindOf(value, "Record");
}
function IsRef(value) {
  return IsKindOf(value, "Ref");
}
function IsRegExp2(value) {
  return IsKindOf(value, "RegExp");
}
function IsString2(value) {
  return IsKindOf(value, "String");
}
function IsSymbol2(value) {
  return IsKindOf(value, "Symbol");
}
function IsTemplateLiteral(value) {
  return IsKindOf(value, "TemplateLiteral");
}
function IsThis(value) {
  return IsKindOf(value, "This");
}
function IsTransform(value) {
  return IsObject(value) && TransformKind in value;
}
function IsTuple(value) {
  return IsKindOf(value, "Tuple");
}
function IsUndefined3(value) {
  return IsKindOf(value, "Undefined");
}
function IsUnion(value) {
  return IsKindOf(value, "Union");
}
function IsUint8Array2(value) {
  return IsKindOf(value, "Uint8Array");
}
function IsUnknown(value) {
  return IsKindOf(value, "Unknown");
}
function IsUnsafe(value) {
  return IsKindOf(value, "Unsafe");
}
function IsVoid(value) {
  return IsKindOf(value, "Void");
}
function IsKind(value) {
  return IsObject(value) && Kind in value && IsString(value[Kind]);
}
function IsSchema(value) {
  return IsAny(value) || IsArgument(value) || IsArray3(value) || IsBoolean2(value) || IsBigInt2(value) || IsAsyncIterator2(value) || IsComputed(value) || IsConstructor(value) || IsDate2(value) || IsFunction2(value) || IsInteger(value) || IsIntersect(value) || IsIterator2(value) || IsLiteral(value) || IsMappedKey(value) || IsMappedResult(value) || IsNever(value) || IsNot(value) || IsNull2(value) || IsNumber3(value) || IsObject3(value) || IsPromise(value) || IsRecord(value) || IsRef(value) || IsRegExp2(value) || IsString2(value) || IsSymbol2(value) || IsTemplateLiteral(value) || IsThis(value) || IsTuple(value) || IsUndefined3(value) || IsUnion(value) || IsUint8Array2(value) || IsUnknown(value) || IsUnsafe(value) || IsVoid(value) || IsKind(value);
}
var init_kind = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/guard/kind.mjs"() {
    init_value();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/guard/type.mjs
var type_exports = {};
__export(type_exports, {
  IsAny: () => IsAny2,
  IsArgument: () => IsArgument2,
  IsArray: () => IsArray4,
  IsAsyncIterator: () => IsAsyncIterator3,
  IsBigInt: () => IsBigInt3,
  IsBoolean: () => IsBoolean3,
  IsComputed: () => IsComputed2,
  IsConstructor: () => IsConstructor2,
  IsDate: () => IsDate3,
  IsFunction: () => IsFunction3,
  IsImport: () => IsImport,
  IsInteger: () => IsInteger2,
  IsIntersect: () => IsIntersect2,
  IsIterator: () => IsIterator3,
  IsKind: () => IsKind2,
  IsKindOf: () => IsKindOf2,
  IsLiteral: () => IsLiteral2,
  IsLiteralBoolean: () => IsLiteralBoolean,
  IsLiteralNumber: () => IsLiteralNumber,
  IsLiteralString: () => IsLiteralString,
  IsLiteralValue: () => IsLiteralValue2,
  IsMappedKey: () => IsMappedKey2,
  IsMappedResult: () => IsMappedResult2,
  IsNever: () => IsNever2,
  IsNot: () => IsNot2,
  IsNull: () => IsNull3,
  IsNumber: () => IsNumber4,
  IsObject: () => IsObject4,
  IsOptional: () => IsOptional2,
  IsPromise: () => IsPromise2,
  IsProperties: () => IsProperties,
  IsReadonly: () => IsReadonly2,
  IsRecord: () => IsRecord2,
  IsRecursive: () => IsRecursive,
  IsRef: () => IsRef2,
  IsRegExp: () => IsRegExp3,
  IsSchema: () => IsSchema2,
  IsString: () => IsString3,
  IsSymbol: () => IsSymbol3,
  IsTemplateLiteral: () => IsTemplateLiteral2,
  IsThis: () => IsThis2,
  IsTransform: () => IsTransform2,
  IsTuple: () => IsTuple2,
  IsUint8Array: () => IsUint8Array3,
  IsUndefined: () => IsUndefined4,
  IsUnion: () => IsUnion2,
  IsUnionLiteral: () => IsUnionLiteral,
  IsUnknown: () => IsUnknown2,
  IsUnsafe: () => IsUnsafe2,
  IsVoid: () => IsVoid2,
  TypeGuardUnknownTypeError: () => TypeGuardUnknownTypeError
});
function IsPattern(value) {
  try {
    new RegExp(value);
    return true;
  } catch {
    return false;
  }
}
function IsControlCharacterFree(value) {
  if (!IsString(value))
    return false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 7 && code <= 13 || code === 27 || code === 127) {
      return false;
    }
  }
  return true;
}
function IsAdditionalProperties(value) {
  return IsOptionalBoolean(value) || IsSchema2(value);
}
function IsOptionalBigInt(value) {
  return IsUndefined(value) || IsBigInt(value);
}
function IsOptionalNumber(value) {
  return IsUndefined(value) || IsNumber(value);
}
function IsOptionalBoolean(value) {
  return IsUndefined(value) || IsBoolean(value);
}
function IsOptionalString(value) {
  return IsUndefined(value) || IsString(value);
}
function IsOptionalPattern(value) {
  return IsUndefined(value) || IsString(value) && IsControlCharacterFree(value) && IsPattern(value);
}
function IsOptionalFormat(value) {
  return IsUndefined(value) || IsString(value) && IsControlCharacterFree(value);
}
function IsOptionalSchema(value) {
  return IsUndefined(value) || IsSchema2(value);
}
function IsReadonly2(value) {
  return IsObject(value) && value[ReadonlyKind] === "Readonly";
}
function IsOptional2(value) {
  return IsObject(value) && value[OptionalKind] === "Optional";
}
function IsAny2(value) {
  return IsKindOf2(value, "Any") && IsOptionalString(value.$id);
}
function IsArgument2(value) {
  return IsKindOf2(value, "Argument") && IsNumber(value.index);
}
function IsArray4(value) {
  return IsKindOf2(value, "Array") && value.type === "array" && IsOptionalString(value.$id) && IsSchema2(value.items) && IsOptionalNumber(value.minItems) && IsOptionalNumber(value.maxItems) && IsOptionalBoolean(value.uniqueItems) && IsOptionalSchema(value.contains) && IsOptionalNumber(value.minContains) && IsOptionalNumber(value.maxContains);
}
function IsAsyncIterator3(value) {
  return IsKindOf2(value, "AsyncIterator") && value.type === "AsyncIterator" && IsOptionalString(value.$id) && IsSchema2(value.items);
}
function IsBigInt3(value) {
  return IsKindOf2(value, "BigInt") && value.type === "bigint" && IsOptionalString(value.$id) && IsOptionalBigInt(value.exclusiveMaximum) && IsOptionalBigInt(value.exclusiveMinimum) && IsOptionalBigInt(value.maximum) && IsOptionalBigInt(value.minimum) && IsOptionalBigInt(value.multipleOf);
}
function IsBoolean3(value) {
  return IsKindOf2(value, "Boolean") && value.type === "boolean" && IsOptionalString(value.$id);
}
function IsComputed2(value) {
  return IsKindOf2(value, "Computed") && IsString(value.target) && IsArray(value.parameters) && value.parameters.every((schema) => IsSchema2(schema));
}
function IsConstructor2(value) {
  return IsKindOf2(value, "Constructor") && value.type === "Constructor" && IsOptionalString(value.$id) && IsArray(value.parameters) && value.parameters.every((schema) => IsSchema2(schema)) && IsSchema2(value.returns);
}
function IsDate3(value) {
  return IsKindOf2(value, "Date") && value.type === "Date" && IsOptionalString(value.$id) && IsOptionalNumber(value.exclusiveMaximumTimestamp) && IsOptionalNumber(value.exclusiveMinimumTimestamp) && IsOptionalNumber(value.maximumTimestamp) && IsOptionalNumber(value.minimumTimestamp) && IsOptionalNumber(value.multipleOfTimestamp);
}
function IsFunction3(value) {
  return IsKindOf2(value, "Function") && value.type === "Function" && IsOptionalString(value.$id) && IsArray(value.parameters) && value.parameters.every((schema) => IsSchema2(schema)) && IsSchema2(value.returns);
}
function IsImport(value) {
  return IsKindOf2(value, "Import") && HasPropertyKey(value, "$defs") && IsObject(value.$defs) && IsProperties(value.$defs) && HasPropertyKey(value, "$ref") && IsString(value.$ref) && value.$ref in value.$defs;
}
function IsInteger2(value) {
  return IsKindOf2(value, "Integer") && value.type === "integer" && IsOptionalString(value.$id) && IsOptionalNumber(value.exclusiveMaximum) && IsOptionalNumber(value.exclusiveMinimum) && IsOptionalNumber(value.maximum) && IsOptionalNumber(value.minimum) && IsOptionalNumber(value.multipleOf);
}
function IsProperties(value) {
  return IsObject(value) && Object.entries(value).every(([key, schema]) => IsControlCharacterFree(key) && IsSchema2(schema));
}
function IsIntersect2(value) {
  return IsKindOf2(value, "Intersect") && (IsString(value.type) && value.type !== "object" ? false : true) && IsArray(value.allOf) && value.allOf.every((schema) => IsSchema2(schema) && !IsTransform2(schema)) && IsOptionalString(value.type) && (IsOptionalBoolean(value.unevaluatedProperties) || IsOptionalSchema(value.unevaluatedProperties)) && IsOptionalString(value.$id);
}
function IsIterator3(value) {
  return IsKindOf2(value, "Iterator") && value.type === "Iterator" && IsOptionalString(value.$id) && IsSchema2(value.items);
}
function IsKindOf2(value, kind) {
  return IsObject(value) && Kind in value && value[Kind] === kind;
}
function IsLiteralString(value) {
  return IsLiteral2(value) && IsString(value.const);
}
function IsLiteralNumber(value) {
  return IsLiteral2(value) && IsNumber(value.const);
}
function IsLiteralBoolean(value) {
  return IsLiteral2(value) && IsBoolean(value.const);
}
function IsLiteral2(value) {
  return IsKindOf2(value, "Literal") && IsOptionalString(value.$id) && IsLiteralValue2(value.const);
}
function IsLiteralValue2(value) {
  return IsBoolean(value) || IsNumber(value) || IsString(value);
}
function IsMappedKey2(value) {
  return IsKindOf2(value, "MappedKey") && IsArray(value.keys) && value.keys.every((key) => IsNumber(key) || IsString(key));
}
function IsMappedResult2(value) {
  return IsKindOf2(value, "MappedResult") && IsProperties(value.properties);
}
function IsNever2(value) {
  return IsKindOf2(value, "Never") && IsObject(value.not) && Object.getOwnPropertyNames(value.not).length === 0;
}
function IsNot2(value) {
  return IsKindOf2(value, "Not") && IsSchema2(value.not);
}
function IsNull3(value) {
  return IsKindOf2(value, "Null") && value.type === "null" && IsOptionalString(value.$id);
}
function IsNumber4(value) {
  return IsKindOf2(value, "Number") && value.type === "number" && IsOptionalString(value.$id) && IsOptionalNumber(value.exclusiveMaximum) && IsOptionalNumber(value.exclusiveMinimum) && IsOptionalNumber(value.maximum) && IsOptionalNumber(value.minimum) && IsOptionalNumber(value.multipleOf);
}
function IsObject4(value) {
  return IsKindOf2(value, "Object") && value.type === "object" && IsOptionalString(value.$id) && IsProperties(value.properties) && IsAdditionalProperties(value.additionalProperties) && IsOptionalNumber(value.minProperties) && IsOptionalNumber(value.maxProperties);
}
function IsPromise2(value) {
  return IsKindOf2(value, "Promise") && value.type === "Promise" && IsOptionalString(value.$id) && IsSchema2(value.item);
}
function IsRecord2(value) {
  return IsKindOf2(value, "Record") && value.type === "object" && IsOptionalString(value.$id) && IsAdditionalProperties(value.additionalProperties) && IsObject(value.patternProperties) && ((schema) => {
    const keys = Object.getOwnPropertyNames(schema.patternProperties);
    return keys.length === 1 && IsPattern(keys[0]) && IsObject(schema.patternProperties) && IsSchema2(schema.patternProperties[keys[0]]);
  })(value);
}
function IsRecursive(value) {
  return IsObject(value) && Hint in value && value[Hint] === "Recursive";
}
function IsRef2(value) {
  return IsKindOf2(value, "Ref") && IsOptionalString(value.$id) && IsString(value.$ref);
}
function IsRegExp3(value) {
  return IsKindOf2(value, "RegExp") && IsOptionalString(value.$id) && IsString(value.source) && IsString(value.flags) && IsOptionalNumber(value.maxLength) && IsOptionalNumber(value.minLength);
}
function IsString3(value) {
  return IsKindOf2(value, "String") && value.type === "string" && IsOptionalString(value.$id) && IsOptionalNumber(value.minLength) && IsOptionalNumber(value.maxLength) && IsOptionalPattern(value.pattern) && IsOptionalFormat(value.format);
}
function IsSymbol3(value) {
  return IsKindOf2(value, "Symbol") && value.type === "symbol" && IsOptionalString(value.$id);
}
function IsTemplateLiteral2(value) {
  return IsKindOf2(value, "TemplateLiteral") && value.type === "string" && IsString(value.pattern) && value.pattern[0] === "^" && value.pattern[value.pattern.length - 1] === "$";
}
function IsThis2(value) {
  return IsKindOf2(value, "This") && IsOptionalString(value.$id) && IsString(value.$ref);
}
function IsTransform2(value) {
  return IsObject(value) && TransformKind in value;
}
function IsTuple2(value) {
  return IsKindOf2(value, "Tuple") && value.type === "array" && IsOptionalString(value.$id) && IsNumber(value.minItems) && IsNumber(value.maxItems) && value.minItems === value.maxItems && // empty
  (IsUndefined(value.items) && IsUndefined(value.additionalItems) && value.minItems === 0 || IsArray(value.items) && value.items.every((schema) => IsSchema2(schema)));
}
function IsUndefined4(value) {
  return IsKindOf2(value, "Undefined") && value.type === "undefined" && IsOptionalString(value.$id);
}
function IsUnionLiteral(value) {
  return IsUnion2(value) && value.anyOf.every((schema) => IsLiteralString(schema) || IsLiteralNumber(schema));
}
function IsUnion2(value) {
  return IsKindOf2(value, "Union") && IsOptionalString(value.$id) && IsObject(value) && IsArray(value.anyOf) && value.anyOf.every((schema) => IsSchema2(schema));
}
function IsUint8Array3(value) {
  return IsKindOf2(value, "Uint8Array") && value.type === "Uint8Array" && IsOptionalString(value.$id) && IsOptionalNumber(value.minByteLength) && IsOptionalNumber(value.maxByteLength);
}
function IsUnknown2(value) {
  return IsKindOf2(value, "Unknown") && IsOptionalString(value.$id);
}
function IsUnsafe2(value) {
  return IsKindOf2(value, "Unsafe");
}
function IsVoid2(value) {
  return IsKindOf2(value, "Void") && value.type === "void" && IsOptionalString(value.$id);
}
function IsKind2(value) {
  return IsObject(value) && Kind in value && IsString(value[Kind]) && !KnownTypes.includes(value[Kind]);
}
function IsSchema2(value) {
  return IsObject(value) && (IsAny2(value) || IsArgument2(value) || IsArray4(value) || IsBoolean3(value) || IsBigInt3(value) || IsAsyncIterator3(value) || IsComputed2(value) || IsConstructor2(value) || IsDate3(value) || IsFunction3(value) || IsInteger2(value) || IsIntersect2(value) || IsIterator3(value) || IsLiteral2(value) || IsMappedKey2(value) || IsMappedResult2(value) || IsNever2(value) || IsNot2(value) || IsNull3(value) || IsNumber4(value) || IsObject4(value) || IsPromise2(value) || IsRecord2(value) || IsRef2(value) || IsRegExp3(value) || IsString3(value) || IsSymbol3(value) || IsTemplateLiteral2(value) || IsThis2(value) || IsTuple2(value) || IsUndefined4(value) || IsUnion2(value) || IsUint8Array3(value) || IsUnknown2(value) || IsUnsafe2(value) || IsVoid2(value) || IsKind2(value));
}
var TypeGuardUnknownTypeError, KnownTypes;
var init_type3 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/guard/type.mjs"() {
    init_value();
    init_symbols2();
    init_error2();
    TypeGuardUnknownTypeError = class extends TypeBoxError {
    };
    KnownTypes = [
      "Argument",
      "Any",
      "Array",
      "AsyncIterator",
      "BigInt",
      "Boolean",
      "Computed",
      "Constructor",
      "Date",
      "Enum",
      "Function",
      "Integer",
      "Intersect",
      "Iterator",
      "Literal",
      "MappedKey",
      "MappedResult",
      "Not",
      "Null",
      "Number",
      "Object",
      "Promise",
      "Record",
      "Ref",
      "RegExp",
      "String",
      "Symbol",
      "TemplateLiteral",
      "This",
      "Tuple",
      "Undefined",
      "Union",
      "Uint8Array",
      "Unknown",
      "Void"
    ];
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/guard/index.mjs
var init_guard3 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/guard/index.mjs"() {
    init_kind();
    init_type3();
    init_value();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/helpers/helpers.mjs
var init_helpers = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/helpers/helpers.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/helpers/index.mjs
var init_helpers2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/helpers/index.mjs"() {
    init_helpers();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/patterns/patterns.mjs
var PatternBoolean, PatternNumber, PatternString, PatternNever, PatternBooleanExact, PatternNumberExact, PatternStringExact, PatternNeverExact;
var init_patterns = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/patterns/patterns.mjs"() {
    PatternBoolean = "(true|false)";
    PatternNumber = "(0|[1-9][0-9]*)";
    PatternString = "(.*)";
    PatternNever = "(?!.*)";
    PatternBooleanExact = `^${PatternBoolean}$`;
    PatternNumberExact = `^${PatternNumber}$`;
    PatternStringExact = `^${PatternString}$`;
    PatternNeverExact = `^${PatternNever}$`;
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/patterns/index.mjs
var init_patterns2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/patterns/index.mjs"() {
    init_patterns();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/registry/format.mjs
var init_format = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/registry/format.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/registry/type.mjs
var init_type4 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/registry/type.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/registry/index.mjs
var init_registry = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/registry/index.mjs"() {
    init_format();
    init_type4();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/sets/set.mjs
function SetIncludes(T2, S) {
  return T2.includes(S);
}
function SetDistinct(T2) {
  return [...new Set(T2)];
}
function SetIntersect(T2, S) {
  return T2.filter((L) => S.includes(L));
}
function SetIntersectManyResolve(T2, Init) {
  return T2.reduce((Acc, L) => {
    return SetIntersect(Acc, L);
  }, Init);
}
function SetIntersectMany(T2) {
  return T2.length === 1 ? T2[0] : T2.length > 1 ? SetIntersectManyResolve(T2.slice(1), T2[0]) : [];
}
function SetUnionMany(T2) {
  const Acc = [];
  for (const L of T2)
    Acc.push(...L);
  return Acc;
}
var init_set = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/sets/set.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/sets/index.mjs
var init_sets = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/sets/index.mjs"() {
    init_set();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/any/any.mjs
function Any(options) {
  return CreateType({ [Kind]: "Any" }, options);
}
var init_any = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/any/any.mjs"() {
    init_create();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/any/index.mjs
var init_any2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/any/index.mjs"() {
    init_any();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/array/array.mjs
function Array2(items, options) {
  return CreateType({ [Kind]: "Array", type: "array", items }, options);
}
var init_array = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/array/array.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/array/index.mjs
var init_array2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/array/index.mjs"() {
    init_array();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/argument/argument.mjs
function Argument(index) {
  return CreateType({ [Kind]: "Argument", index });
}
var init_argument = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/argument/argument.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/argument/index.mjs
var init_argument2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/argument/index.mjs"() {
    init_argument();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/async-iterator/async-iterator.mjs
function AsyncIterator(items, options) {
  return CreateType({ [Kind]: "AsyncIterator", type: "AsyncIterator", items }, options);
}
var init_async_iterator = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/async-iterator/async-iterator.mjs"() {
    init_symbols2();
    init_type2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/async-iterator/index.mjs
var init_async_iterator2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/async-iterator/index.mjs"() {
    init_async_iterator();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/computed/computed.mjs
function Computed(target, parameters, options) {
  return CreateType({ [Kind]: "Computed", target, parameters }, options);
}
var init_computed = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/computed/computed.mjs"() {
    init_create();
    init_symbols();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/computed/index.mjs
var init_computed2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/computed/index.mjs"() {
    init_computed();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/discard/discard.mjs
function DiscardKey(value, key) {
  const { [key]: _2, ...rest } = value;
  return rest;
}
function Discard(value, keys) {
  return keys.reduce((acc, key) => DiscardKey(acc, key), value);
}
var init_discard = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/discard/discard.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/discard/index.mjs
var init_discard2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/discard/index.mjs"() {
    init_discard();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/never/never.mjs
function Never(options) {
  return CreateType({ [Kind]: "Never", not: {} }, options);
}
var init_never = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/never/never.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/never/index.mjs
var init_never2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/never/index.mjs"() {
    init_never();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/mapped/mapped-key.mjs
var init_mapped_key = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/mapped/mapped-key.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/mapped/mapped-result.mjs
function MappedResult(properties) {
  return CreateType({
    [Kind]: "MappedResult",
    properties
  });
}
var init_mapped_result = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/mapped/mapped-result.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/constructor/constructor.mjs
function Constructor(parameters, returns, options) {
  return CreateType({ [Kind]: "Constructor", type: "Constructor", parameters, returns }, options);
}
var init_constructor = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/constructor/constructor.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/constructor/index.mjs
var init_constructor2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/constructor/index.mjs"() {
    init_constructor();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/function/function.mjs
function Function2(parameters, returns, options) {
  return CreateType({ [Kind]: "Function", type: "Function", parameters, returns }, options);
}
var init_function = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/function/function.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/function/index.mjs
var init_function2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/function/index.mjs"() {
    init_function();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/union/union-create.mjs
function UnionCreate(T2, options) {
  return CreateType({ [Kind]: "Union", anyOf: T2 }, options);
}
var init_union_create = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/union/union-create.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/union/union-evaluated.mjs
function IsUnionOptional(types) {
  return types.some((type) => IsOptional(type));
}
function RemoveOptionalFromRest(types) {
  return types.map((left) => IsOptional(left) ? RemoveOptionalFromType(left) : left);
}
function RemoveOptionalFromType(T2) {
  return Discard(T2, [OptionalKind]);
}
function ResolveUnion(types, options) {
  const isOptional = IsUnionOptional(types);
  return isOptional ? Optional(UnionCreate(RemoveOptionalFromRest(types), options)) : UnionCreate(RemoveOptionalFromRest(types), options);
}
function UnionEvaluated(T2, options) {
  return T2.length === 1 ? CreateType(T2[0], options) : T2.length === 0 ? Never(options) : ResolveUnion(T2, options);
}
var init_union_evaluated = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/union/union-evaluated.mjs"() {
    init_type2();
    init_symbols2();
    init_discard2();
    init_never2();
    init_optional2();
    init_union_create();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/union/union-type.mjs
var init_union_type = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/union/union-type.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/union/union.mjs
function Union(types, options) {
  return types.length === 0 ? Never(options) : types.length === 1 ? CreateType(types[0], options) : UnionCreate(types, options);
}
var init_union = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/union/union.mjs"() {
    init_never2();
    init_type2();
    init_union_create();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/union/index.mjs
var init_union2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/union/index.mjs"() {
    init_union_evaluated();
    init_union_type();
    init_union();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/parse.mjs
function Unescape(pattern) {
  return pattern.replace(/\\\$/g, "$").replace(/\\\*/g, "*").replace(/\\\^/g, "^").replace(/\\\|/g, "|").replace(/\\\(/g, "(").replace(/\\\)/g, ")");
}
function IsNonEscaped(pattern, index, char) {
  return pattern[index] === char && pattern.charCodeAt(index - 1) !== 92;
}
function IsOpenParen(pattern, index) {
  return IsNonEscaped(pattern, index, "(");
}
function IsCloseParen(pattern, index) {
  return IsNonEscaped(pattern, index, ")");
}
function IsSeparator(pattern, index) {
  return IsNonEscaped(pattern, index, "|");
}
function IsGroup(pattern) {
  if (!(IsOpenParen(pattern, 0) && IsCloseParen(pattern, pattern.length - 1)))
    return false;
  let count = 0;
  for (let index = 0; index < pattern.length; index++) {
    if (IsOpenParen(pattern, index))
      count += 1;
    if (IsCloseParen(pattern, index))
      count -= 1;
    if (count === 0 && index !== pattern.length - 1)
      return false;
  }
  return true;
}
function InGroup(pattern) {
  return pattern.slice(1, pattern.length - 1);
}
function IsPrecedenceOr(pattern) {
  let count = 0;
  for (let index = 0; index < pattern.length; index++) {
    if (IsOpenParen(pattern, index))
      count += 1;
    if (IsCloseParen(pattern, index))
      count -= 1;
    if (IsSeparator(pattern, index) && count === 0)
      return true;
  }
  return false;
}
function IsPrecedenceAnd(pattern) {
  for (let index = 0; index < pattern.length; index++) {
    if (IsOpenParen(pattern, index))
      return true;
  }
  return false;
}
function Or(pattern) {
  let [count, start] = [0, 0];
  const expressions = [];
  for (let index = 0; index < pattern.length; index++) {
    if (IsOpenParen(pattern, index))
      count += 1;
    if (IsCloseParen(pattern, index))
      count -= 1;
    if (IsSeparator(pattern, index) && count === 0) {
      const range2 = pattern.slice(start, index);
      if (range2.length > 0)
        expressions.push(TemplateLiteralParse(range2));
      start = index + 1;
    }
  }
  const range = pattern.slice(start);
  if (range.length > 0)
    expressions.push(TemplateLiteralParse(range));
  if (expressions.length === 0)
    return { type: "const", const: "" };
  if (expressions.length === 1)
    return expressions[0];
  return { type: "or", expr: expressions };
}
function And(pattern) {
  function Group(value, index) {
    if (!IsOpenParen(value, index))
      throw new TemplateLiteralParserError(`TemplateLiteralParser: Index must point to open parens`);
    let count = 0;
    for (let scan = index; scan < value.length; scan++) {
      if (IsOpenParen(value, scan))
        count += 1;
      if (IsCloseParen(value, scan))
        count -= 1;
      if (count === 0)
        return [index, scan];
    }
    throw new TemplateLiteralParserError(`TemplateLiteralParser: Unclosed group parens in expression`);
  }
  function Range(pattern2, index) {
    for (let scan = index; scan < pattern2.length; scan++) {
      if (IsOpenParen(pattern2, scan))
        return [index, scan];
    }
    return [index, pattern2.length];
  }
  const expressions = [];
  for (let index = 0; index < pattern.length; index++) {
    if (IsOpenParen(pattern, index)) {
      const [start, end] = Group(pattern, index);
      const range = pattern.slice(start, end + 1);
      expressions.push(TemplateLiteralParse(range));
      index = end;
    } else {
      const [start, end] = Range(pattern, index);
      const range = pattern.slice(start, end);
      if (range.length > 0)
        expressions.push(TemplateLiteralParse(range));
      index = end - 1;
    }
  }
  return expressions.length === 0 ? { type: "const", const: "" } : expressions.length === 1 ? expressions[0] : { type: "and", expr: expressions };
}
function TemplateLiteralParse(pattern) {
  return IsGroup(pattern) ? TemplateLiteralParse(InGroup(pattern)) : IsPrecedenceOr(pattern) ? Or(pattern) : IsPrecedenceAnd(pattern) ? And(pattern) : { type: "const", const: Unescape(pattern) };
}
function TemplateLiteralParseExact(pattern) {
  return TemplateLiteralParse(pattern.slice(1, pattern.length - 1));
}
var TemplateLiteralParserError;
var init_parse = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/parse.mjs"() {
    init_error2();
    TemplateLiteralParserError = class extends TypeBoxError {
    };
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/finite.mjs
function IsNumberExpression(expression) {
  return expression.type === "or" && expression.expr.length === 2 && expression.expr[0].type === "const" && expression.expr[0].const === "0" && expression.expr[1].type === "const" && expression.expr[1].const === "[1-9][0-9]*";
}
function IsBooleanExpression(expression) {
  return expression.type === "or" && expression.expr.length === 2 && expression.expr[0].type === "const" && expression.expr[0].const === "true" && expression.expr[1].type === "const" && expression.expr[1].const === "false";
}
function IsStringExpression(expression) {
  return expression.type === "const" && expression.const === ".*";
}
function IsTemplateLiteralExpressionFinite(expression) {
  return IsNumberExpression(expression) || IsStringExpression(expression) ? false : IsBooleanExpression(expression) ? true : expression.type === "and" ? expression.expr.every((expr) => IsTemplateLiteralExpressionFinite(expr)) : expression.type === "or" ? expression.expr.every((expr) => IsTemplateLiteralExpressionFinite(expr)) : expression.type === "const" ? true : (() => {
    throw new TemplateLiteralFiniteError(`Unknown expression type`);
  })();
}
function IsTemplateLiteralFinite(schema) {
  const expression = TemplateLiteralParseExact(schema.pattern);
  return IsTemplateLiteralExpressionFinite(expression);
}
var TemplateLiteralFiniteError;
var init_finite = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/finite.mjs"() {
    init_parse();
    init_error2();
    TemplateLiteralFiniteError = class extends TypeBoxError {
    };
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/generate.mjs
function* GenerateReduce(buffer) {
  if (buffer.length === 1)
    return yield* buffer[0];
  for (const left of buffer[0]) {
    for (const right of GenerateReduce(buffer.slice(1))) {
      yield `${left}${right}`;
    }
  }
}
function* GenerateAnd(expression) {
  return yield* GenerateReduce(expression.expr.map((expr) => [...TemplateLiteralExpressionGenerate(expr)]));
}
function* GenerateOr(expression) {
  for (const expr of expression.expr)
    yield* TemplateLiteralExpressionGenerate(expr);
}
function* GenerateConst(expression) {
  return yield expression.const;
}
function* TemplateLiteralExpressionGenerate(expression) {
  return expression.type === "and" ? yield* GenerateAnd(expression) : expression.type === "or" ? yield* GenerateOr(expression) : expression.type === "const" ? yield* GenerateConst(expression) : (() => {
    throw new TemplateLiteralGenerateError("Unknown expression");
  })();
}
function TemplateLiteralGenerate(schema) {
  const expression = TemplateLiteralParseExact(schema.pattern);
  return IsTemplateLiteralExpressionFinite(expression) ? [...TemplateLiteralExpressionGenerate(expression)] : [];
}
var TemplateLiteralGenerateError;
var init_generate = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/generate.mjs"() {
    init_finite();
    init_parse();
    init_error2();
    TemplateLiteralGenerateError = class extends TypeBoxError {
    };
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/literal/literal.mjs
function Literal(value, options) {
  return CreateType({
    [Kind]: "Literal",
    const: value,
    type: typeof value
  }, options);
}
var init_literal = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/literal/literal.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/literal/index.mjs
var init_literal2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/literal/index.mjs"() {
    init_literal();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/boolean/boolean.mjs
function Boolean2(options) {
  return CreateType({ [Kind]: "Boolean", type: "boolean" }, options);
}
var init_boolean = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/boolean/boolean.mjs"() {
    init_symbols2();
    init_create();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/boolean/index.mjs
var init_boolean2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/boolean/index.mjs"() {
    init_boolean();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/bigint/bigint.mjs
function BigInt(options) {
  return CreateType({ [Kind]: "BigInt", type: "bigint" }, options);
}
var init_bigint = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/bigint/bigint.mjs"() {
    init_symbols2();
    init_create();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/bigint/index.mjs
var init_bigint2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/bigint/index.mjs"() {
    init_bigint();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/number/number.mjs
function Number2(options) {
  return CreateType({ [Kind]: "Number", type: "number" }, options);
}
var init_number = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/number/number.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/number/index.mjs
var init_number2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/number/index.mjs"() {
    init_number();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/string/string.mjs
function String2(options) {
  return CreateType({ [Kind]: "String", type: "string" }, options);
}
var init_string = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/string/string.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/string/index.mjs
var init_string2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/string/index.mjs"() {
    init_string();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/syntax.mjs
function* FromUnion(syntax) {
  const trim = syntax.trim().replace(/"|'/g, "");
  return trim === "boolean" ? yield Boolean2() : trim === "number" ? yield Number2() : trim === "bigint" ? yield BigInt() : trim === "string" ? yield String2() : yield (() => {
    const literals = trim.split("|").map((literal) => Literal(literal.trim()));
    return literals.length === 0 ? Never() : literals.length === 1 ? literals[0] : UnionEvaluated(literals);
  })();
}
function* FromTerminal(syntax) {
  if (syntax[1] !== "{") {
    const L = Literal("$");
    const R2 = FromSyntax(syntax.slice(1));
    return yield* [L, ...R2];
  }
  for (let i = 2; i < syntax.length; i++) {
    if (syntax[i] === "}") {
      const L = FromUnion(syntax.slice(2, i));
      const R2 = FromSyntax(syntax.slice(i + 1));
      return yield* [...L, ...R2];
    }
  }
  yield Literal(syntax);
}
function* FromSyntax(syntax) {
  for (let i = 0; i < syntax.length; i++) {
    if (syntax[i] === "$") {
      const L = Literal(syntax.slice(0, i));
      const R2 = FromTerminal(syntax.slice(i));
      return yield* [L, ...R2];
    }
  }
  yield Literal(syntax);
}
function TemplateLiteralSyntax(syntax) {
  return [...FromSyntax(syntax)];
}
var init_syntax = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/syntax.mjs"() {
    init_literal2();
    init_boolean2();
    init_bigint2();
    init_number2();
    init_string2();
    init_union2();
    init_never2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/pattern.mjs
function Escape(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function Visit2(schema, acc) {
  return IsTemplateLiteral(schema) ? schema.pattern.slice(1, schema.pattern.length - 1) : IsUnion(schema) ? `(${schema.anyOf.map((schema2) => Visit2(schema2, acc)).join("|")})` : IsNumber3(schema) ? `${acc}${PatternNumber}` : IsInteger(schema) ? `${acc}${PatternNumber}` : IsBigInt2(schema) ? `${acc}${PatternNumber}` : IsString2(schema) ? `${acc}${PatternString}` : IsLiteral(schema) ? `${acc}${Escape(schema.const.toString())}` : IsBoolean2(schema) ? `${acc}${PatternBoolean}` : (() => {
    throw new TemplateLiteralPatternError(`Unexpected Kind '${schema[Kind]}'`);
  })();
}
function TemplateLiteralPattern(kinds) {
  return `^${kinds.map((schema) => Visit2(schema, "")).join("")}$`;
}
var TemplateLiteralPatternError;
var init_pattern = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/pattern.mjs"() {
    init_patterns2();
    init_symbols2();
    init_error2();
    init_kind();
    TemplateLiteralPatternError = class extends TypeBoxError {
    };
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/union.mjs
function TemplateLiteralToUnion(schema) {
  const R2 = TemplateLiteralGenerate(schema);
  const L = R2.map((S) => Literal(S));
  return UnionEvaluated(L);
}
var init_union3 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/union.mjs"() {
    init_union2();
    init_literal2();
    init_generate();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/template-literal.mjs
function TemplateLiteral(unresolved, options) {
  const pattern = IsString(unresolved) ? TemplateLiteralPattern(TemplateLiteralSyntax(unresolved)) : TemplateLiteralPattern(unresolved);
  return CreateType({ [Kind]: "TemplateLiteral", type: "string", pattern }, options);
}
var init_template_literal = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/template-literal.mjs"() {
    init_type2();
    init_syntax();
    init_pattern();
    init_value();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/index.mjs
var init_template_literal2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/template-literal/index.mjs"() {
    init_finite();
    init_generate();
    init_syntax();
    init_parse();
    init_pattern();
    init_union3();
    init_template_literal();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/indexed/indexed-property-keys.mjs
function FromTemplateLiteral(templateLiteral) {
  const keys = TemplateLiteralGenerate(templateLiteral);
  return keys.map((key) => key.toString());
}
function FromUnion2(types) {
  const result = [];
  for (const type of types)
    result.push(...IndexPropertyKeys(type));
  return result;
}
function FromLiteral(literalValue) {
  return [literalValue.toString()];
}
function IndexPropertyKeys(type) {
  return [...new Set(IsTemplateLiteral(type) ? FromTemplateLiteral(type) : IsUnion(type) ? FromUnion2(type.anyOf) : IsLiteral(type) ? FromLiteral(type.const) : IsNumber3(type) ? ["[number]"] : IsInteger(type) ? ["[number]"] : [])];
}
var init_indexed_property_keys = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/indexed/indexed-property-keys.mjs"() {
    init_template_literal2();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/indexed/indexed-from-mapped-result.mjs
function FromProperties(type, properties, options) {
  const result = {};
  for (const K2 of Object.getOwnPropertyNames(properties)) {
    result[K2] = Index(type, IndexPropertyKeys(properties[K2]), options);
  }
  return result;
}
function FromMappedResult(type, mappedResult, options) {
  return FromProperties(type, mappedResult.properties, options);
}
function IndexFromMappedResult(type, mappedResult, options) {
  const properties = FromMappedResult(type, mappedResult, options);
  return MappedResult(properties);
}
var init_indexed_from_mapped_result = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/indexed/indexed-from-mapped-result.mjs"() {
    init_mapped2();
    init_indexed_property_keys();
    init_indexed2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/indexed/indexed.mjs
function FromRest(types, key) {
  return types.map((type) => IndexFromPropertyKey(type, key));
}
function FromIntersectRest(types) {
  return types.filter((type) => !IsNever(type));
}
function FromIntersect(types, key) {
  return IntersectEvaluated(FromIntersectRest(FromRest(types, key)));
}
function FromUnionRest(types) {
  return types.some((L) => IsNever(L)) ? [] : types;
}
function FromUnion3(types, key) {
  return UnionEvaluated(FromUnionRest(FromRest(types, key)));
}
function FromTuple(types, key) {
  return key in types ? types[key] : key === "[number]" ? UnionEvaluated(types) : Never();
}
function FromArray(type, key) {
  return key === "[number]" ? type : Never();
}
function FromProperty(properties, propertyKey) {
  return propertyKey in properties ? properties[propertyKey] : Never();
}
function IndexFromPropertyKey(type, propertyKey) {
  return IsIntersect(type) ? FromIntersect(type.allOf, propertyKey) : IsUnion(type) ? FromUnion3(type.anyOf, propertyKey) : IsTuple(type) ? FromTuple(type.items ?? [], propertyKey) : IsArray3(type) ? FromArray(type.items, propertyKey) : IsObject3(type) ? FromProperty(type.properties, propertyKey) : Never();
}
function IndexFromPropertyKeys(type, propertyKeys) {
  return propertyKeys.map((propertyKey) => IndexFromPropertyKey(type, propertyKey));
}
function FromSchema(type, propertyKeys) {
  return UnionEvaluated(IndexFromPropertyKeys(type, propertyKeys));
}
function Index(type, key, options) {
  if (IsRef(type) || IsRef(key)) {
    const error = `Index types using Ref parameters require both Type and Key to be of TSchema`;
    if (!IsSchema(type) || !IsSchema(key))
      throw new TypeBoxError(error);
    return Computed("Index", [type, key]);
  }
  if (IsMappedResult(key))
    return IndexFromMappedResult(type, key, options);
  if (IsMappedKey(key))
    return IndexFromMappedKey(type, key, options);
  return CreateType(IsSchema(key) ? FromSchema(type, IndexPropertyKeys(key)) : FromSchema(type, key), options);
}
var init_indexed = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/indexed/indexed.mjs"() {
    init_type2();
    init_error2();
    init_computed2();
    init_never2();
    init_intersect2();
    init_union2();
    init_indexed_property_keys();
    init_indexed_from_mapped_key();
    init_indexed_from_mapped_result();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/indexed/indexed-from-mapped-key.mjs
function MappedIndexPropertyKey(type, key, options) {
  return { [key]: Index(type, [key], Clone(options)) };
}
function MappedIndexPropertyKeys(type, propertyKeys, options) {
  return propertyKeys.reduce((result, left) => {
    return { ...result, ...MappedIndexPropertyKey(type, left, options) };
  }, {});
}
function MappedIndexProperties(type, mappedKey, options) {
  return MappedIndexPropertyKeys(type, mappedKey.keys, options);
}
function IndexFromMappedKey(type, mappedKey, options) {
  const properties = MappedIndexProperties(type, mappedKey, options);
  return MappedResult(properties);
}
var init_indexed_from_mapped_key = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/indexed/indexed-from-mapped-key.mjs"() {
    init_indexed();
    init_mapped2();
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/indexed/index.mjs
var init_indexed2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/indexed/index.mjs"() {
    init_indexed_from_mapped_key();
    init_indexed_from_mapped_result();
    init_indexed_property_keys();
    init_indexed();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/iterator/iterator.mjs
function Iterator(items, options) {
  return CreateType({ [Kind]: "Iterator", type: "Iterator", items }, options);
}
var init_iterator = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/iterator/iterator.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/iterator/index.mjs
var init_iterator2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/iterator/index.mjs"() {
    init_iterator();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/object/object.mjs
function RequiredArray(properties) {
  return globalThis.Object.keys(properties).filter((key) => !IsOptional(properties[key]));
}
function _Object(properties, options) {
  const required = RequiredArray(properties);
  const schema = required.length > 0 ? { [Kind]: "Object", type: "object", required, properties } : { [Kind]: "Object", type: "object", properties };
  return CreateType(schema, options);
}
var Object2;
var init_object = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/object/object.mjs"() {
    init_type2();
    init_symbols2();
    init_kind();
    Object2 = _Object;
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/object/index.mjs
var init_object2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/object/index.mjs"() {
    init_object();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/promise/promise.mjs
function Promise2(item, options) {
  return CreateType({ [Kind]: "Promise", type: "Promise", item }, options);
}
var init_promise = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/promise/promise.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/promise/index.mjs
var init_promise2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/promise/index.mjs"() {
    init_promise();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/readonly/readonly.mjs
function RemoveReadonly(schema) {
  return CreateType(Discard(schema, [ReadonlyKind]));
}
function AddReadonly(schema) {
  return CreateType({ ...schema, [ReadonlyKind]: "Readonly" });
}
function ReadonlyWithFlag(schema, F) {
  return F === false ? RemoveReadonly(schema) : AddReadonly(schema);
}
function Readonly(schema, enable) {
  const F = enable ?? true;
  return IsMappedResult(schema) ? ReadonlyFromMappedResult(schema, F) : ReadonlyWithFlag(schema, F);
}
var init_readonly = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/readonly/readonly.mjs"() {
    init_type2();
    init_symbols2();
    init_discard2();
    init_readonly_from_mapped_result();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/readonly/readonly-from-mapped-result.mjs
function FromProperties2(K, F) {
  const Acc = {};
  for (const K2 of globalThis.Object.getOwnPropertyNames(K))
    Acc[K2] = Readonly(K[K2], F);
  return Acc;
}
function FromMappedResult2(R2, F) {
  return FromProperties2(R2.properties, F);
}
function ReadonlyFromMappedResult(R2, F) {
  const P2 = FromMappedResult2(R2, F);
  return MappedResult(P2);
}
var init_readonly_from_mapped_result = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/readonly/readonly-from-mapped-result.mjs"() {
    init_mapped2();
    init_readonly();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/readonly/index.mjs
var init_readonly2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/readonly/index.mjs"() {
    init_readonly_from_mapped_result();
    init_readonly();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/tuple/tuple.mjs
function Tuple(types, options) {
  return CreateType(types.length > 0 ? { [Kind]: "Tuple", type: "array", items: types, additionalItems: false, minItems: types.length, maxItems: types.length } : { [Kind]: "Tuple", type: "array", minItems: types.length, maxItems: types.length }, options);
}
var init_tuple = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/tuple/tuple.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/tuple/index.mjs
var init_tuple2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/tuple/index.mjs"() {
    init_tuple();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/mapped/mapped.mjs
function FromMappedResult3(K, P2) {
  return K in P2 ? FromSchemaType(K, P2[K]) : MappedResult(P2);
}
function MappedKeyToKnownMappedResultProperties(K) {
  return { [K]: Literal(K) };
}
function MappedKeyToUnknownMappedResultProperties(P2) {
  const Acc = {};
  for (const L of P2)
    Acc[L] = Literal(L);
  return Acc;
}
function MappedKeyToMappedResultProperties(K, P2) {
  return SetIncludes(P2, K) ? MappedKeyToKnownMappedResultProperties(K) : MappedKeyToUnknownMappedResultProperties(P2);
}
function FromMappedKey(K, P2) {
  const R2 = MappedKeyToMappedResultProperties(K, P2);
  return FromMappedResult3(K, R2);
}
function FromRest2(K, T2) {
  return T2.map((L) => FromSchemaType(K, L));
}
function FromProperties3(K, T2) {
  const Acc = {};
  for (const K2 of globalThis.Object.getOwnPropertyNames(T2))
    Acc[K2] = FromSchemaType(K, T2[K2]);
  return Acc;
}
function FromSchemaType(K, T2) {
  const options = { ...T2 };
  return (
    // unevaluated modifier types
    IsOptional(T2) ? Optional(FromSchemaType(K, Discard(T2, [OptionalKind]))) : IsReadonly(T2) ? Readonly(FromSchemaType(K, Discard(T2, [ReadonlyKind]))) : (
      // unevaluated mapped types
      IsMappedResult(T2) ? FromMappedResult3(K, T2.properties) : IsMappedKey(T2) ? FromMappedKey(K, T2.keys) : (
        // unevaluated types
        IsConstructor(T2) ? Constructor(FromRest2(K, T2.parameters), FromSchemaType(K, T2.returns), options) : IsFunction2(T2) ? Function2(FromRest2(K, T2.parameters), FromSchemaType(K, T2.returns), options) : IsAsyncIterator2(T2) ? AsyncIterator(FromSchemaType(K, T2.items), options) : IsIterator2(T2) ? Iterator(FromSchemaType(K, T2.items), options) : IsIntersect(T2) ? Intersect(FromRest2(K, T2.allOf), options) : IsUnion(T2) ? Union(FromRest2(K, T2.anyOf), options) : IsTuple(T2) ? Tuple(FromRest2(K, T2.items ?? []), options) : IsObject3(T2) ? Object2(FromProperties3(K, T2.properties), options) : IsArray3(T2) ? Array2(FromSchemaType(K, T2.items), options) : IsPromise(T2) ? Promise2(FromSchemaType(K, T2.item), options) : T2
      )
    )
  );
}
function MappedFunctionReturnType(K, T2) {
  const Acc = {};
  for (const L of K)
    Acc[L] = FromSchemaType(L, T2);
  return Acc;
}
function Mapped(key, map, options) {
  const K = IsSchema(key) ? IndexPropertyKeys(key) : key;
  const RT = map({ [Kind]: "MappedKey", keys: K });
  const R2 = MappedFunctionReturnType(K, RT);
  return Object2(R2, options);
}
var init_mapped = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/mapped/mapped.mjs"() {
    init_symbols2();
    init_discard2();
    init_array2();
    init_async_iterator2();
    init_constructor2();
    init_function2();
    init_indexed2();
    init_intersect2();
    init_iterator2();
    init_literal2();
    init_object2();
    init_optional2();
    init_promise2();
    init_readonly2();
    init_tuple2();
    init_union2();
    init_sets();
    init_mapped_result();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/mapped/index.mjs
var init_mapped2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/mapped/index.mjs"() {
    init_mapped_key();
    init_mapped_result();
    init_mapped();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/optional/optional.mjs
function RemoveOptional(schema) {
  return CreateType(Discard(schema, [OptionalKind]));
}
function AddOptional(schema) {
  return CreateType({ ...schema, [OptionalKind]: "Optional" });
}
function OptionalWithFlag(schema, F) {
  return F === false ? RemoveOptional(schema) : AddOptional(schema);
}
function Optional(schema, enable) {
  const F = enable ?? true;
  return IsMappedResult(schema) ? OptionalFromMappedResult(schema, F) : OptionalWithFlag(schema, F);
}
var init_optional = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/optional/optional.mjs"() {
    init_type2();
    init_symbols2();
    init_discard2();
    init_optional_from_mapped_result();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/optional/optional-from-mapped-result.mjs
function FromProperties4(P2, F) {
  const Acc = {};
  for (const K2 of globalThis.Object.getOwnPropertyNames(P2))
    Acc[K2] = Optional(P2[K2], F);
  return Acc;
}
function FromMappedResult4(R2, F) {
  return FromProperties4(R2.properties, F);
}
function OptionalFromMappedResult(R2, F) {
  const P2 = FromMappedResult4(R2, F);
  return MappedResult(P2);
}
var init_optional_from_mapped_result = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/optional/optional-from-mapped-result.mjs"() {
    init_mapped2();
    init_optional();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/optional/index.mjs
var init_optional2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/optional/index.mjs"() {
    init_optional_from_mapped_result();
    init_optional();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/intersect/intersect-create.mjs
function IntersectCreate(T2, options = {}) {
  const allObjects = T2.every((schema) => IsObject3(schema));
  const clonedUnevaluatedProperties = IsSchema(options.unevaluatedProperties) ? { unevaluatedProperties: options.unevaluatedProperties } : {};
  return CreateType(options.unevaluatedProperties === false || IsSchema(options.unevaluatedProperties) || allObjects ? { ...clonedUnevaluatedProperties, [Kind]: "Intersect", type: "object", allOf: T2 } : { ...clonedUnevaluatedProperties, [Kind]: "Intersect", allOf: T2 }, options);
}
var init_intersect_create = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/intersect/intersect-create.mjs"() {
    init_type2();
    init_symbols2();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/intersect/intersect-evaluated.mjs
function IsIntersectOptional(types) {
  return types.every((left) => IsOptional(left));
}
function RemoveOptionalFromType2(type) {
  return Discard(type, [OptionalKind]);
}
function RemoveOptionalFromRest2(types) {
  return types.map((left) => IsOptional(left) ? RemoveOptionalFromType2(left) : left);
}
function ResolveIntersect(types, options) {
  return IsIntersectOptional(types) ? Optional(IntersectCreate(RemoveOptionalFromRest2(types), options)) : IntersectCreate(RemoveOptionalFromRest2(types), options);
}
function IntersectEvaluated(types, options = {}) {
  if (types.length === 1)
    return CreateType(types[0], options);
  if (types.length === 0)
    return Never(options);
  if (types.some((schema) => IsTransform(schema)))
    throw new Error("Cannot intersect transform types");
  return ResolveIntersect(types, options);
}
var init_intersect_evaluated = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/intersect/intersect-evaluated.mjs"() {
    init_symbols2();
    init_type2();
    init_discard2();
    init_never2();
    init_optional2();
    init_intersect_create();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/intersect/intersect-type.mjs
var init_intersect_type = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/intersect/intersect-type.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/intersect/intersect.mjs
function Intersect(types, options) {
  if (types.length === 1)
    return CreateType(types[0], options);
  if (types.length === 0)
    return Never(options);
  if (types.some((schema) => IsTransform(schema)))
    throw new Error("Cannot intersect transform types");
  return IntersectCreate(types, options);
}
var init_intersect = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/intersect/intersect.mjs"() {
    init_type2();
    init_never2();
    init_intersect_create();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/intersect/index.mjs
var init_intersect2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/intersect/index.mjs"() {
    init_intersect_evaluated();
    init_intersect_type();
    init_intersect();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/ref/ref.mjs
function Ref(...args) {
  const [$ref, options] = typeof args[0] === "string" ? [args[0], args[1]] : [args[0].$id, args[1]];
  if (typeof $ref !== "string")
    throw new TypeBoxError("Ref: $ref must be a string");
  return CreateType({ [Kind]: "Ref", $ref }, options);
}
var init_ref = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/ref/ref.mjs"() {
    init_error2();
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/ref/index.mjs
var init_ref2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/ref/index.mjs"() {
    init_ref();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/awaited/awaited.mjs
function FromComputed(target, parameters) {
  return Computed("Awaited", [Computed(target, parameters)]);
}
function FromRef($ref) {
  return Computed("Awaited", [Ref($ref)]);
}
function FromIntersect2(types) {
  return Intersect(FromRest3(types));
}
function FromUnion4(types) {
  return Union(FromRest3(types));
}
function FromPromise(type) {
  return Awaited(type);
}
function FromRest3(types) {
  return types.map((type) => Awaited(type));
}
function Awaited(type, options) {
  return CreateType(IsComputed(type) ? FromComputed(type.target, type.parameters) : IsIntersect(type) ? FromIntersect2(type.allOf) : IsUnion(type) ? FromUnion4(type.anyOf) : IsPromise(type) ? FromPromise(type.item) : IsRef(type) ? FromRef(type.$ref) : type, options);
}
var init_awaited = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/awaited/awaited.mjs"() {
    init_type2();
    init_computed2();
    init_intersect2();
    init_union2();
    init_ref2();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/awaited/index.mjs
var init_awaited2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/awaited/index.mjs"() {
    init_awaited();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/keyof/keyof-property-keys.mjs
function FromRest4(types) {
  const result = [];
  for (const L of types)
    result.push(KeyOfPropertyKeys(L));
  return result;
}
function FromIntersect3(types) {
  const propertyKeysArray = FromRest4(types);
  const propertyKeys = SetUnionMany(propertyKeysArray);
  return propertyKeys;
}
function FromUnion5(types) {
  const propertyKeysArray = FromRest4(types);
  const propertyKeys = SetIntersectMany(propertyKeysArray);
  return propertyKeys;
}
function FromTuple2(types) {
  return types.map((_2, indexer) => indexer.toString());
}
function FromArray2(_2) {
  return ["[number]"];
}
function FromProperties5(T2) {
  return globalThis.Object.getOwnPropertyNames(T2);
}
function FromPatternProperties(patternProperties) {
  if (!includePatternProperties)
    return [];
  const patternPropertyKeys = globalThis.Object.getOwnPropertyNames(patternProperties);
  return patternPropertyKeys.map((key) => {
    return key[0] === "^" && key[key.length - 1] === "$" ? key.slice(1, key.length - 1) : key;
  });
}
function KeyOfPropertyKeys(type) {
  return IsIntersect(type) ? FromIntersect3(type.allOf) : IsUnion(type) ? FromUnion5(type.anyOf) : IsTuple(type) ? FromTuple2(type.items ?? []) : IsArray3(type) ? FromArray2(type.items) : IsObject3(type) ? FromProperties5(type.properties) : IsRecord(type) ? FromPatternProperties(type.patternProperties) : [];
}
var includePatternProperties;
var init_keyof_property_keys = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/keyof/keyof-property-keys.mjs"() {
    init_sets();
    init_kind();
    includePatternProperties = false;
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/keyof/keyof.mjs
function FromComputed2(target, parameters) {
  return Computed("KeyOf", [Computed(target, parameters)]);
}
function FromRef2($ref) {
  return Computed("KeyOf", [Ref($ref)]);
}
function KeyOfFromType(type, options) {
  const propertyKeys = KeyOfPropertyKeys(type);
  const propertyKeyTypes = KeyOfPropertyKeysToRest(propertyKeys);
  const result = UnionEvaluated(propertyKeyTypes);
  return CreateType(result, options);
}
function KeyOfPropertyKeysToRest(propertyKeys) {
  return propertyKeys.map((L) => L === "[number]" ? Number2() : Literal(L));
}
function KeyOf(type, options) {
  return IsComputed(type) ? FromComputed2(type.target, type.parameters) : IsRef(type) ? FromRef2(type.$ref) : IsMappedResult(type) ? KeyOfFromMappedResult(type, options) : KeyOfFromType(type, options);
}
var init_keyof = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/keyof/keyof.mjs"() {
    init_type2();
    init_literal2();
    init_number2();
    init_computed2();
    init_ref2();
    init_keyof_property_keys();
    init_union2();
    init_keyof_from_mapped_result();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/keyof/keyof-from-mapped-result.mjs
function FromProperties6(properties, options) {
  const result = {};
  for (const K2 of globalThis.Object.getOwnPropertyNames(properties))
    result[K2] = KeyOf(properties[K2], Clone(options));
  return result;
}
function FromMappedResult5(mappedResult, options) {
  return FromProperties6(mappedResult.properties, options);
}
function KeyOfFromMappedResult(mappedResult, options) {
  const properties = FromMappedResult5(mappedResult, options);
  return MappedResult(properties);
}
var init_keyof_from_mapped_result = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/keyof/keyof-from-mapped-result.mjs"() {
    init_mapped2();
    init_keyof();
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/keyof/keyof-property-entries.mjs
var init_keyof_property_entries = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/keyof/keyof-property-entries.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/keyof/index.mjs
var init_keyof2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/keyof/index.mjs"() {
    init_keyof_from_mapped_result();
    init_keyof_property_entries();
    init_keyof_property_keys();
    init_keyof();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/composite/composite.mjs
function CompositeKeys(T2) {
  const Acc = [];
  for (const L of T2)
    Acc.push(...KeyOfPropertyKeys(L));
  return SetDistinct(Acc);
}
function FilterNever(T2) {
  return T2.filter((L) => !IsNever(L));
}
function CompositeProperty(T2, K) {
  const Acc = [];
  for (const L of T2)
    Acc.push(...IndexFromPropertyKeys(L, [K]));
  return FilterNever(Acc);
}
function CompositeProperties(T2, K) {
  const Acc = {};
  for (const L of K) {
    Acc[L] = IntersectEvaluated(CompositeProperty(T2, L));
  }
  return Acc;
}
function Composite(T2, options) {
  const K = CompositeKeys(T2);
  const P2 = CompositeProperties(T2, K);
  const R2 = Object2(P2, options);
  return R2;
}
var init_composite = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/composite/composite.mjs"() {
    init_intersect2();
    init_indexed2();
    init_keyof2();
    init_object2();
    init_sets();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/composite/index.mjs
var init_composite2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/composite/index.mjs"() {
    init_composite();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/date/date.mjs
function Date2(options) {
  return CreateType({ [Kind]: "Date", type: "Date" }, options);
}
var init_date = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/date/date.mjs"() {
    init_symbols2();
    init_type2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/date/index.mjs
var init_date2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/date/index.mjs"() {
    init_date();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/null/null.mjs
function Null(options) {
  return CreateType({ [Kind]: "Null", type: "null" }, options);
}
var init_null = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/null/null.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/null/index.mjs
var init_null2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/null/index.mjs"() {
    init_null();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/symbol/symbol.mjs
function Symbol2(options) {
  return CreateType({ [Kind]: "Symbol", type: "symbol" }, options);
}
var init_symbol = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/symbol/symbol.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/symbol/index.mjs
var init_symbol2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/symbol/index.mjs"() {
    init_symbol();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/undefined/undefined.mjs
function Undefined(options) {
  return CreateType({ [Kind]: "Undefined", type: "undefined" }, options);
}
var init_undefined = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/undefined/undefined.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/undefined/index.mjs
var init_undefined2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/undefined/index.mjs"() {
    init_undefined();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/uint8array/uint8array.mjs
function Uint8Array2(options) {
  return CreateType({ [Kind]: "Uint8Array", type: "Uint8Array" }, options);
}
var init_uint8array = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/uint8array/uint8array.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/uint8array/index.mjs
var init_uint8array2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/uint8array/index.mjs"() {
    init_uint8array();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/unknown/unknown.mjs
function Unknown(options) {
  return CreateType({ [Kind]: "Unknown" }, options);
}
var init_unknown = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/unknown/unknown.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/unknown/index.mjs
var init_unknown2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/unknown/index.mjs"() {
    init_unknown();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/const/const.mjs
function FromArray3(T2) {
  return T2.map((L) => FromValue(L, false));
}
function FromProperties7(value) {
  const Acc = {};
  for (const K of globalThis.Object.getOwnPropertyNames(value))
    Acc[K] = Readonly(FromValue(value[K], false));
  return Acc;
}
function ConditionalReadonly(T2, root) {
  return root === true ? T2 : Readonly(T2);
}
function FromValue(value, root) {
  return IsAsyncIterator(value) ? ConditionalReadonly(Any(), root) : IsIterator(value) ? ConditionalReadonly(Any(), root) : IsArray(value) ? Readonly(Tuple(FromArray3(value))) : IsUint8Array(value) ? Uint8Array2() : IsDate(value) ? Date2() : IsObject(value) ? ConditionalReadonly(Object2(FromProperties7(value)), root) : IsFunction(value) ? ConditionalReadonly(Function2([], Unknown()), root) : IsUndefined(value) ? Undefined() : IsNull(value) ? Null() : IsSymbol(value) ? Symbol2() : IsBigInt(value) ? BigInt() : IsNumber(value) ? Literal(value) : IsBoolean(value) ? Literal(value) : IsString(value) ? Literal(value) : Object2({});
}
function Const(T2, options) {
  return CreateType(FromValue(T2, true), options);
}
var init_const = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/const/const.mjs"() {
    init_any2();
    init_bigint2();
    init_date2();
    init_function2();
    init_literal2();
    init_null2();
    init_object2();
    init_symbol2();
    init_tuple2();
    init_readonly2();
    init_undefined2();
    init_uint8array2();
    init_unknown2();
    init_create();
    init_value();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/const/index.mjs
var init_const2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/const/index.mjs"() {
    init_const();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/constructor-parameters/constructor-parameters.mjs
function ConstructorParameters(schema, options) {
  return IsConstructor(schema) ? Tuple(schema.parameters, options) : Never(options);
}
var init_constructor_parameters = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/constructor-parameters/constructor-parameters.mjs"() {
    init_tuple2();
    init_never2();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/constructor-parameters/index.mjs
var init_constructor_parameters2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/constructor-parameters/index.mjs"() {
    init_constructor_parameters();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/enum/enum.mjs
function Enum(item, options) {
  if (IsUndefined(item))
    throw new Error("Enum undefined or empty");
  const values1 = globalThis.Object.getOwnPropertyNames(item).filter((key) => isNaN(key)).map((key) => item[key]);
  const values2 = [...new Set(values1)];
  const anyOf = values2.map((value) => Literal(value));
  return Union(anyOf, { ...options, [Hint]: "Enum" });
}
var init_enum = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/enum/enum.mjs"() {
    init_literal2();
    init_symbols2();
    init_union2();
    init_value();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/enum/index.mjs
var init_enum2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/enum/index.mjs"() {
    init_enum();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/extends/extends-check.mjs
function IntoBooleanResult(result) {
  return result === ExtendsResult.False ? result : ExtendsResult.True;
}
function Throw(message) {
  throw new ExtendsResolverError(message);
}
function IsStructuralRight(right) {
  return type_exports.IsNever(right) || type_exports.IsIntersect(right) || type_exports.IsUnion(right) || type_exports.IsUnknown(right) || type_exports.IsAny(right);
}
function StructuralRight(left, right) {
  return type_exports.IsNever(right) ? FromNeverRight(left, right) : type_exports.IsIntersect(right) ? FromIntersectRight(left, right) : type_exports.IsUnion(right) ? FromUnionRight(left, right) : type_exports.IsUnknown(right) ? FromUnknownRight(left, right) : type_exports.IsAny(right) ? FromAnyRight(left, right) : Throw("StructuralRight");
}
function FromAnyRight(left, right) {
  return ExtendsResult.True;
}
function FromAny(left, right) {
  return type_exports.IsIntersect(right) ? FromIntersectRight(left, right) : type_exports.IsUnion(right) && right.anyOf.some((schema) => type_exports.IsAny(schema) || type_exports.IsUnknown(schema)) ? ExtendsResult.True : type_exports.IsUnion(right) ? ExtendsResult.Union : type_exports.IsUnknown(right) ? ExtendsResult.True : type_exports.IsAny(right) ? ExtendsResult.True : ExtendsResult.Union;
}
function FromArrayRight(left, right) {
  return type_exports.IsUnknown(left) ? ExtendsResult.False : type_exports.IsAny(left) ? ExtendsResult.Union : type_exports.IsNever(left) ? ExtendsResult.True : ExtendsResult.False;
}
function FromArray4(left, right) {
  return type_exports.IsObject(right) && IsObjectArrayLike(right) ? ExtendsResult.True : IsStructuralRight(right) ? StructuralRight(left, right) : !type_exports.IsArray(right) ? ExtendsResult.False : IntoBooleanResult(Visit3(left.items, right.items));
}
function FromAsyncIterator(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : !type_exports.IsAsyncIterator(right) ? ExtendsResult.False : IntoBooleanResult(Visit3(left.items, right.items));
}
function FromBigInt(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsRecord(right) ? FromRecordRight(left, right) : type_exports.IsBigInt(right) ? ExtendsResult.True : ExtendsResult.False;
}
function FromBooleanRight(left, right) {
  return type_exports.IsLiteralBoolean(left) ? ExtendsResult.True : type_exports.IsBoolean(left) ? ExtendsResult.True : ExtendsResult.False;
}
function FromBoolean(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsRecord(right) ? FromRecordRight(left, right) : type_exports.IsBoolean(right) ? ExtendsResult.True : ExtendsResult.False;
}
function FromConstructor(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : !type_exports.IsConstructor(right) ? ExtendsResult.False : left.parameters.length > right.parameters.length ? ExtendsResult.False : !left.parameters.every((schema, index) => IntoBooleanResult(Visit3(right.parameters[index], schema)) === ExtendsResult.True) ? ExtendsResult.False : IntoBooleanResult(Visit3(left.returns, right.returns));
}
function FromDate(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsRecord(right) ? FromRecordRight(left, right) : type_exports.IsDate(right) ? ExtendsResult.True : ExtendsResult.False;
}
function FromFunction(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : !type_exports.IsFunction(right) ? ExtendsResult.False : left.parameters.length > right.parameters.length ? ExtendsResult.False : !left.parameters.every((schema, index) => IntoBooleanResult(Visit3(right.parameters[index], schema)) === ExtendsResult.True) ? ExtendsResult.False : IntoBooleanResult(Visit3(left.returns, right.returns));
}
function FromIntegerRight(left, right) {
  return type_exports.IsLiteral(left) && value_exports.IsNumber(left.const) ? ExtendsResult.True : type_exports.IsNumber(left) || type_exports.IsInteger(left) ? ExtendsResult.True : ExtendsResult.False;
}
function FromInteger(left, right) {
  return type_exports.IsInteger(right) || type_exports.IsNumber(right) ? ExtendsResult.True : IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsRecord(right) ? FromRecordRight(left, right) : ExtendsResult.False;
}
function FromIntersectRight(left, right) {
  return right.allOf.every((schema) => Visit3(left, schema) === ExtendsResult.True) ? ExtendsResult.True : ExtendsResult.False;
}
function FromIntersect4(left, right) {
  return left.allOf.some((schema) => Visit3(schema, right) === ExtendsResult.True) ? ExtendsResult.True : ExtendsResult.False;
}
function FromIterator(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : !type_exports.IsIterator(right) ? ExtendsResult.False : IntoBooleanResult(Visit3(left.items, right.items));
}
function FromLiteral2(left, right) {
  return type_exports.IsLiteral(right) && right.const === left.const ? ExtendsResult.True : IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsRecord(right) ? FromRecordRight(left, right) : type_exports.IsString(right) ? FromStringRight(left, right) : type_exports.IsNumber(right) ? FromNumberRight(left, right) : type_exports.IsInteger(right) ? FromIntegerRight(left, right) : type_exports.IsBoolean(right) ? FromBooleanRight(left, right) : ExtendsResult.False;
}
function FromNeverRight(left, right) {
  return ExtendsResult.False;
}
function FromNever(left, right) {
  return ExtendsResult.True;
}
function UnwrapTNot(schema) {
  let [current, depth] = [schema, 0];
  while (true) {
    if (!type_exports.IsNot(current))
      break;
    current = current.not;
    depth += 1;
  }
  return depth % 2 === 0 ? current : Unknown();
}
function FromNot(left, right) {
  return type_exports.IsNot(left) ? Visit3(UnwrapTNot(left), right) : type_exports.IsNot(right) ? Visit3(left, UnwrapTNot(right)) : Throw("Invalid fallthrough for Not");
}
function FromNull(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsRecord(right) ? FromRecordRight(left, right) : type_exports.IsNull(right) ? ExtendsResult.True : ExtendsResult.False;
}
function FromNumberRight(left, right) {
  return type_exports.IsLiteralNumber(left) ? ExtendsResult.True : type_exports.IsNumber(left) || type_exports.IsInteger(left) ? ExtendsResult.True : ExtendsResult.False;
}
function FromNumber(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsRecord(right) ? FromRecordRight(left, right) : type_exports.IsInteger(right) || type_exports.IsNumber(right) ? ExtendsResult.True : ExtendsResult.False;
}
function IsObjectPropertyCount(schema, count) {
  return Object.getOwnPropertyNames(schema.properties).length === count;
}
function IsObjectStringLike(schema) {
  return IsObjectArrayLike(schema);
}
function IsObjectSymbolLike(schema) {
  return IsObjectPropertyCount(schema, 0) || IsObjectPropertyCount(schema, 1) && "description" in schema.properties && type_exports.IsUnion(schema.properties.description) && schema.properties.description.anyOf.length === 2 && (type_exports.IsString(schema.properties.description.anyOf[0]) && type_exports.IsUndefined(schema.properties.description.anyOf[1]) || type_exports.IsString(schema.properties.description.anyOf[1]) && type_exports.IsUndefined(schema.properties.description.anyOf[0]));
}
function IsObjectNumberLike(schema) {
  return IsObjectPropertyCount(schema, 0);
}
function IsObjectBooleanLike(schema) {
  return IsObjectPropertyCount(schema, 0);
}
function IsObjectBigIntLike(schema) {
  return IsObjectPropertyCount(schema, 0);
}
function IsObjectDateLike(schema) {
  return IsObjectPropertyCount(schema, 0);
}
function IsObjectUint8ArrayLike(schema) {
  return IsObjectArrayLike(schema);
}
function IsObjectFunctionLike(schema) {
  const length = Number2();
  return IsObjectPropertyCount(schema, 0) || IsObjectPropertyCount(schema, 1) && "length" in schema.properties && IntoBooleanResult(Visit3(schema.properties["length"], length)) === ExtendsResult.True;
}
function IsObjectConstructorLike(schema) {
  return IsObjectPropertyCount(schema, 0);
}
function IsObjectArrayLike(schema) {
  const length = Number2();
  return IsObjectPropertyCount(schema, 0) || IsObjectPropertyCount(schema, 1) && "length" in schema.properties && IntoBooleanResult(Visit3(schema.properties["length"], length)) === ExtendsResult.True;
}
function IsObjectPromiseLike(schema) {
  const then = Function2([Any()], Any());
  return IsObjectPropertyCount(schema, 0) || IsObjectPropertyCount(schema, 1) && "then" in schema.properties && IntoBooleanResult(Visit3(schema.properties["then"], then)) === ExtendsResult.True;
}
function Property(left, right) {
  return Visit3(left, right) === ExtendsResult.False ? ExtendsResult.False : type_exports.IsOptional(left) && !type_exports.IsOptional(right) ? ExtendsResult.False : ExtendsResult.True;
}
function FromObjectRight(left, right) {
  return type_exports.IsUnknown(left) ? ExtendsResult.False : type_exports.IsAny(left) ? ExtendsResult.Union : type_exports.IsNever(left) || type_exports.IsLiteralString(left) && IsObjectStringLike(right) || type_exports.IsLiteralNumber(left) && IsObjectNumberLike(right) || type_exports.IsLiteralBoolean(left) && IsObjectBooleanLike(right) || type_exports.IsSymbol(left) && IsObjectSymbolLike(right) || type_exports.IsBigInt(left) && IsObjectBigIntLike(right) || type_exports.IsString(left) && IsObjectStringLike(right) || type_exports.IsSymbol(left) && IsObjectSymbolLike(right) || type_exports.IsNumber(left) && IsObjectNumberLike(right) || type_exports.IsInteger(left) && IsObjectNumberLike(right) || type_exports.IsBoolean(left) && IsObjectBooleanLike(right) || type_exports.IsUint8Array(left) && IsObjectUint8ArrayLike(right) || type_exports.IsDate(left) && IsObjectDateLike(right) || type_exports.IsConstructor(left) && IsObjectConstructorLike(right) || type_exports.IsFunction(left) && IsObjectFunctionLike(right) ? ExtendsResult.True : type_exports.IsRecord(left) && type_exports.IsString(RecordKey(left)) ? (() => {
    return right[Hint] === "Record" ? ExtendsResult.True : ExtendsResult.False;
  })() : type_exports.IsRecord(left) && type_exports.IsNumber(RecordKey(left)) ? (() => {
    return IsObjectPropertyCount(right, 0) ? ExtendsResult.True : ExtendsResult.False;
  })() : ExtendsResult.False;
}
function FromObject(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsRecord(right) ? FromRecordRight(left, right) : !type_exports.IsObject(right) ? ExtendsResult.False : (() => {
    for (const key of Object.getOwnPropertyNames(right.properties)) {
      if (!(key in left.properties) && !type_exports.IsOptional(right.properties[key])) {
        return ExtendsResult.False;
      }
      if (type_exports.IsOptional(right.properties[key])) {
        return ExtendsResult.True;
      }
      if (Property(left.properties[key], right.properties[key]) === ExtendsResult.False) {
        return ExtendsResult.False;
      }
    }
    return ExtendsResult.True;
  })();
}
function FromPromise2(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) && IsObjectPromiseLike(right) ? ExtendsResult.True : !type_exports.IsPromise(right) ? ExtendsResult.False : IntoBooleanResult(Visit3(left.item, right.item));
}
function RecordKey(schema) {
  return PatternNumberExact in schema.patternProperties ? Number2() : PatternStringExact in schema.patternProperties ? String2() : Throw("Unknown record key pattern");
}
function RecordValue(schema) {
  return PatternNumberExact in schema.patternProperties ? schema.patternProperties[PatternNumberExact] : PatternStringExact in schema.patternProperties ? schema.patternProperties[PatternStringExact] : Throw("Unable to get record value schema");
}
function FromRecordRight(left, right) {
  const [Key3, Value] = [RecordKey(right), RecordValue(right)];
  return type_exports.IsLiteralString(left) && type_exports.IsNumber(Key3) && IntoBooleanResult(Visit3(left, Value)) === ExtendsResult.True ? ExtendsResult.True : type_exports.IsUint8Array(left) && type_exports.IsNumber(Key3) ? Visit3(left, Value) : type_exports.IsString(left) && type_exports.IsNumber(Key3) ? Visit3(left, Value) : type_exports.IsArray(left) && type_exports.IsNumber(Key3) ? Visit3(left, Value) : type_exports.IsObject(left) ? (() => {
    for (const key of Object.getOwnPropertyNames(left.properties)) {
      if (Property(Value, left.properties[key]) === ExtendsResult.False) {
        return ExtendsResult.False;
      }
    }
    return ExtendsResult.True;
  })() : ExtendsResult.False;
}
function FromRecord(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : !type_exports.IsRecord(right) ? ExtendsResult.False : Visit3(RecordValue(left), RecordValue(right));
}
function FromRegExp(left, right) {
  const L = type_exports.IsRegExp(left) ? String2() : left;
  const R2 = type_exports.IsRegExp(right) ? String2() : right;
  return Visit3(L, R2);
}
function FromStringRight(left, right) {
  return type_exports.IsLiteral(left) && value_exports.IsString(left.const) ? ExtendsResult.True : type_exports.IsString(left) ? ExtendsResult.True : ExtendsResult.False;
}
function FromString(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsRecord(right) ? FromRecordRight(left, right) : type_exports.IsString(right) ? ExtendsResult.True : ExtendsResult.False;
}
function FromSymbol(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsRecord(right) ? FromRecordRight(left, right) : type_exports.IsSymbol(right) ? ExtendsResult.True : ExtendsResult.False;
}
function FromTemplateLiteral2(left, right) {
  return type_exports.IsTemplateLiteral(left) ? Visit3(TemplateLiteralToUnion(left), right) : type_exports.IsTemplateLiteral(right) ? Visit3(left, TemplateLiteralToUnion(right)) : Throw("Invalid fallthrough for TemplateLiteral");
}
function IsArrayOfTuple(left, right) {
  return type_exports.IsArray(right) && left.items !== void 0 && left.items.every((schema) => Visit3(schema, right.items) === ExtendsResult.True);
}
function FromTupleRight(left, right) {
  return type_exports.IsNever(left) ? ExtendsResult.True : type_exports.IsUnknown(left) ? ExtendsResult.False : type_exports.IsAny(left) ? ExtendsResult.Union : ExtendsResult.False;
}
function FromTuple3(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) && IsObjectArrayLike(right) ? ExtendsResult.True : type_exports.IsArray(right) && IsArrayOfTuple(left, right) ? ExtendsResult.True : !type_exports.IsTuple(right) ? ExtendsResult.False : value_exports.IsUndefined(left.items) && !value_exports.IsUndefined(right.items) || !value_exports.IsUndefined(left.items) && value_exports.IsUndefined(right.items) ? ExtendsResult.False : value_exports.IsUndefined(left.items) && !value_exports.IsUndefined(right.items) ? ExtendsResult.True : left.items.every((schema, index) => Visit3(schema, right.items[index]) === ExtendsResult.True) ? ExtendsResult.True : ExtendsResult.False;
}
function FromUint8Array(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsRecord(right) ? FromRecordRight(left, right) : type_exports.IsUint8Array(right) ? ExtendsResult.True : ExtendsResult.False;
}
function FromUndefined(left, right) {
  return IsStructuralRight(right) ? StructuralRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsRecord(right) ? FromRecordRight(left, right) : type_exports.IsVoid(right) ? FromVoidRight(left, right) : type_exports.IsUndefined(right) ? ExtendsResult.True : ExtendsResult.False;
}
function FromUnionRight(left, right) {
  return right.anyOf.some((schema) => Visit3(left, schema) === ExtendsResult.True) ? ExtendsResult.True : ExtendsResult.False;
}
function FromUnion6(left, right) {
  return left.anyOf.every((schema) => Visit3(schema, right) === ExtendsResult.True) ? ExtendsResult.True : ExtendsResult.False;
}
function FromUnknownRight(left, right) {
  return ExtendsResult.True;
}
function FromUnknown(left, right) {
  return type_exports.IsNever(right) ? FromNeverRight(left, right) : type_exports.IsIntersect(right) ? FromIntersectRight(left, right) : type_exports.IsUnion(right) ? FromUnionRight(left, right) : type_exports.IsAny(right) ? FromAnyRight(left, right) : type_exports.IsString(right) ? FromStringRight(left, right) : type_exports.IsNumber(right) ? FromNumberRight(left, right) : type_exports.IsInteger(right) ? FromIntegerRight(left, right) : type_exports.IsBoolean(right) ? FromBooleanRight(left, right) : type_exports.IsArray(right) ? FromArrayRight(left, right) : type_exports.IsTuple(right) ? FromTupleRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsUnknown(right) ? ExtendsResult.True : ExtendsResult.False;
}
function FromVoidRight(left, right) {
  return type_exports.IsUndefined(left) ? ExtendsResult.True : type_exports.IsUndefined(left) ? ExtendsResult.True : ExtendsResult.False;
}
function FromVoid(left, right) {
  return type_exports.IsIntersect(right) ? FromIntersectRight(left, right) : type_exports.IsUnion(right) ? FromUnionRight(left, right) : type_exports.IsUnknown(right) ? FromUnknownRight(left, right) : type_exports.IsAny(right) ? FromAnyRight(left, right) : type_exports.IsObject(right) ? FromObjectRight(left, right) : type_exports.IsVoid(right) ? ExtendsResult.True : ExtendsResult.False;
}
function Visit3(left, right) {
  return (
    // resolvable
    type_exports.IsTemplateLiteral(left) || type_exports.IsTemplateLiteral(right) ? FromTemplateLiteral2(left, right) : type_exports.IsRegExp(left) || type_exports.IsRegExp(right) ? FromRegExp(left, right) : type_exports.IsNot(left) || type_exports.IsNot(right) ? FromNot(left, right) : (
      // standard
      type_exports.IsAny(left) ? FromAny(left, right) : type_exports.IsArray(left) ? FromArray4(left, right) : type_exports.IsBigInt(left) ? FromBigInt(left, right) : type_exports.IsBoolean(left) ? FromBoolean(left, right) : type_exports.IsAsyncIterator(left) ? FromAsyncIterator(left, right) : type_exports.IsConstructor(left) ? FromConstructor(left, right) : type_exports.IsDate(left) ? FromDate(left, right) : type_exports.IsFunction(left) ? FromFunction(left, right) : type_exports.IsInteger(left) ? FromInteger(left, right) : type_exports.IsIntersect(left) ? FromIntersect4(left, right) : type_exports.IsIterator(left) ? FromIterator(left, right) : type_exports.IsLiteral(left) ? FromLiteral2(left, right) : type_exports.IsNever(left) ? FromNever(left, right) : type_exports.IsNull(left) ? FromNull(left, right) : type_exports.IsNumber(left) ? FromNumber(left, right) : type_exports.IsObject(left) ? FromObject(left, right) : type_exports.IsRecord(left) ? FromRecord(left, right) : type_exports.IsString(left) ? FromString(left, right) : type_exports.IsSymbol(left) ? FromSymbol(left, right) : type_exports.IsTuple(left) ? FromTuple3(left, right) : type_exports.IsPromise(left) ? FromPromise2(left, right) : type_exports.IsUint8Array(left) ? FromUint8Array(left, right) : type_exports.IsUndefined(left) ? FromUndefined(left, right) : type_exports.IsUnion(left) ? FromUnion6(left, right) : type_exports.IsUnknown(left) ? FromUnknown(left, right) : type_exports.IsVoid(left) ? FromVoid(left, right) : Throw(`Unknown left type operand '${left[Kind]}'`)
    )
  );
}
function ExtendsCheck(left, right) {
  return Visit3(left, right);
}
var ExtendsResolverError, ExtendsResult;
var init_extends_check = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/extends/extends-check.mjs"() {
    init_any2();
    init_function2();
    init_number2();
    init_string2();
    init_unknown2();
    init_template_literal2();
    init_patterns2();
    init_symbols2();
    init_error2();
    init_guard3();
    ExtendsResolverError = class extends TypeBoxError {
    };
    (function(ExtendsResult2) {
      ExtendsResult2[ExtendsResult2["Union"] = 0] = "Union";
      ExtendsResult2[ExtendsResult2["True"] = 1] = "True";
      ExtendsResult2[ExtendsResult2["False"] = 2] = "False";
    })(ExtendsResult || (ExtendsResult = {}));
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/extends/extends-from-mapped-result.mjs
function FromProperties8(P2, Right, True, False, options) {
  const Acc = {};
  for (const K2 of globalThis.Object.getOwnPropertyNames(P2))
    Acc[K2] = Extends(P2[K2], Right, True, False, Clone(options));
  return Acc;
}
function FromMappedResult6(Left, Right, True, False, options) {
  return FromProperties8(Left.properties, Right, True, False, options);
}
function ExtendsFromMappedResult(Left, Right, True, False, options) {
  const P2 = FromMappedResult6(Left, Right, True, False, options);
  return MappedResult(P2);
}
var init_extends_from_mapped_result = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/extends/extends-from-mapped-result.mjs"() {
    init_mapped2();
    init_extends();
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/extends/extends.mjs
function ExtendsResolve(left, right, trueType, falseType) {
  const R2 = ExtendsCheck(left, right);
  return R2 === ExtendsResult.Union ? Union([trueType, falseType]) : R2 === ExtendsResult.True ? trueType : falseType;
}
function Extends(L, R2, T2, F, options) {
  return IsMappedResult(L) ? ExtendsFromMappedResult(L, R2, T2, F, options) : IsMappedKey(L) ? CreateType(ExtendsFromMappedKey(L, R2, T2, F, options)) : CreateType(ExtendsResolve(L, R2, T2, F), options);
}
var init_extends = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/extends/extends.mjs"() {
    init_type2();
    init_union2();
    init_extends_check();
    init_extends_from_mapped_key();
    init_extends_from_mapped_result();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/extends/extends-from-mapped-key.mjs
function FromPropertyKey(K, U, L, R2, options) {
  return {
    [K]: Extends(Literal(K), U, L, R2, Clone(options))
  };
}
function FromPropertyKeys(K, U, L, R2, options) {
  return K.reduce((Acc, LK) => {
    return { ...Acc, ...FromPropertyKey(LK, U, L, R2, options) };
  }, {});
}
function FromMappedKey2(K, U, L, R2, options) {
  return FromPropertyKeys(K.keys, U, L, R2, options);
}
function ExtendsFromMappedKey(T2, U, L, R2, options) {
  const P2 = FromMappedKey2(T2, U, L, R2, options);
  return MappedResult(P2);
}
var init_extends_from_mapped_key = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/extends/extends-from-mapped-key.mjs"() {
    init_mapped2();
    init_literal2();
    init_extends();
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/extends/extends-undefined.mjs
var init_extends_undefined = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/extends/extends-undefined.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/extends/index.mjs
var init_extends2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/extends/index.mjs"() {
    init_extends_check();
    init_extends_from_mapped_key();
    init_extends_from_mapped_result();
    init_extends_undefined();
    init_extends();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/exclude/exclude-from-template-literal.mjs
function ExcludeFromTemplateLiteral(L, R2) {
  return Exclude(TemplateLiteralToUnion(L), R2);
}
var init_exclude_from_template_literal = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/exclude/exclude-from-template-literal.mjs"() {
    init_exclude();
    init_template_literal2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/exclude/exclude.mjs
function ExcludeRest(L, R2) {
  const excluded = L.filter((inner) => ExtendsCheck(inner, R2) === ExtendsResult.False);
  return excluded.length === 1 ? excluded[0] : Union(excluded);
}
function Exclude(L, R2, options = {}) {
  if (IsTemplateLiteral(L))
    return CreateType(ExcludeFromTemplateLiteral(L, R2), options);
  if (IsMappedResult(L))
    return CreateType(ExcludeFromMappedResult(L, R2), options);
  return CreateType(IsUnion(L) ? ExcludeRest(L.anyOf, R2) : ExtendsCheck(L, R2) !== ExtendsResult.False ? Never() : L, options);
}
var init_exclude = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/exclude/exclude.mjs"() {
    init_type2();
    init_union2();
    init_never2();
    init_extends2();
    init_exclude_from_mapped_result();
    init_exclude_from_template_literal();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/exclude/exclude-from-mapped-result.mjs
function FromProperties9(P2, U) {
  const Acc = {};
  for (const K2 of globalThis.Object.getOwnPropertyNames(P2))
    Acc[K2] = Exclude(P2[K2], U);
  return Acc;
}
function FromMappedResult7(R2, T2) {
  return FromProperties9(R2.properties, T2);
}
function ExcludeFromMappedResult(R2, T2) {
  const P2 = FromMappedResult7(R2, T2);
  return MappedResult(P2);
}
var init_exclude_from_mapped_result = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/exclude/exclude-from-mapped-result.mjs"() {
    init_mapped2();
    init_exclude();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/exclude/index.mjs
var init_exclude2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/exclude/index.mjs"() {
    init_exclude_from_mapped_result();
    init_exclude_from_template_literal();
    init_exclude();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/extract/extract-from-template-literal.mjs
function ExtractFromTemplateLiteral(L, R2) {
  return Extract(TemplateLiteralToUnion(L), R2);
}
var init_extract_from_template_literal = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/extract/extract-from-template-literal.mjs"() {
    init_extract();
    init_template_literal2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/extract/extract.mjs
function ExtractRest(L, R2) {
  const extracted = L.filter((inner) => ExtendsCheck(inner, R2) !== ExtendsResult.False);
  return extracted.length === 1 ? extracted[0] : Union(extracted);
}
function Extract(L, R2, options) {
  if (IsTemplateLiteral(L))
    return CreateType(ExtractFromTemplateLiteral(L, R2), options);
  if (IsMappedResult(L))
    return CreateType(ExtractFromMappedResult(L, R2), options);
  return CreateType(IsUnion(L) ? ExtractRest(L.anyOf, R2) : ExtendsCheck(L, R2) !== ExtendsResult.False ? L : Never(), options);
}
var init_extract = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/extract/extract.mjs"() {
    init_type2();
    init_union2();
    init_never2();
    init_extends2();
    init_extract_from_mapped_result();
    init_extract_from_template_literal();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/extract/extract-from-mapped-result.mjs
function FromProperties10(P2, T2) {
  const Acc = {};
  for (const K2 of globalThis.Object.getOwnPropertyNames(P2))
    Acc[K2] = Extract(P2[K2], T2);
  return Acc;
}
function FromMappedResult8(R2, T2) {
  return FromProperties10(R2.properties, T2);
}
function ExtractFromMappedResult(R2, T2) {
  const P2 = FromMappedResult8(R2, T2);
  return MappedResult(P2);
}
var init_extract_from_mapped_result = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/extract/extract-from-mapped-result.mjs"() {
    init_mapped2();
    init_extract();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/extract/index.mjs
var init_extract2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/extract/index.mjs"() {
    init_extract_from_mapped_result();
    init_extract_from_template_literal();
    init_extract();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/instance-type/instance-type.mjs
function InstanceType(schema, options) {
  return IsConstructor(schema) ? CreateType(schema.returns, options) : Never(options);
}
var init_instance_type = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/instance-type/instance-type.mjs"() {
    init_type2();
    init_never2();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/instance-type/index.mjs
var init_instance_type2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/instance-type/index.mjs"() {
    init_instance_type();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/readonly-optional/readonly-optional.mjs
function ReadonlyOptional(schema) {
  return Readonly(Optional(schema));
}
var init_readonly_optional = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/readonly-optional/readonly-optional.mjs"() {
    init_readonly2();
    init_optional2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/readonly-optional/index.mjs
var init_readonly_optional2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/readonly-optional/index.mjs"() {
    init_readonly_optional();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/record/record.mjs
function RecordCreateFromPattern(pattern, T2, options) {
  return CreateType({ [Kind]: "Record", type: "object", patternProperties: { [pattern]: T2 } }, options);
}
function RecordCreateFromKeys(K, T2, options) {
  const result = {};
  for (const K2 of K)
    result[K2] = T2;
  return Object2(result, { ...options, [Hint]: "Record" });
}
function FromTemplateLiteralKey(K, T2, options) {
  return IsTemplateLiteralFinite(K) ? RecordCreateFromKeys(IndexPropertyKeys(K), T2, options) : RecordCreateFromPattern(K.pattern, T2, options);
}
function FromUnionKey(key, type, options) {
  return RecordCreateFromKeys(IndexPropertyKeys(Union(key)), type, options);
}
function FromLiteralKey(key, type, options) {
  return RecordCreateFromKeys([key.toString()], type, options);
}
function FromRegExpKey(key, type, options) {
  return RecordCreateFromPattern(key.source, type, options);
}
function FromStringKey(key, type, options) {
  const pattern = IsUndefined(key.pattern) ? PatternStringExact : key.pattern;
  return RecordCreateFromPattern(pattern, type, options);
}
function FromAnyKey(_2, type, options) {
  return RecordCreateFromPattern(PatternStringExact, type, options);
}
function FromNeverKey(_key, type, options) {
  return RecordCreateFromPattern(PatternNeverExact, type, options);
}
function FromBooleanKey(_key, type, options) {
  return Object2({ true: type, false: type }, options);
}
function FromIntegerKey(_key, type, options) {
  return RecordCreateFromPattern(PatternNumberExact, type, options);
}
function FromNumberKey(_2, type, options) {
  return RecordCreateFromPattern(PatternNumberExact, type, options);
}
function Record(key, type, options = {}) {
  return IsUnion(key) ? FromUnionKey(key.anyOf, type, options) : IsTemplateLiteral(key) ? FromTemplateLiteralKey(key, type, options) : IsLiteral(key) ? FromLiteralKey(key.const, type, options) : IsBoolean2(key) ? FromBooleanKey(key, type, options) : IsInteger(key) ? FromIntegerKey(key, type, options) : IsNumber3(key) ? FromNumberKey(key, type, options) : IsRegExp2(key) ? FromRegExpKey(key, type, options) : IsString2(key) ? FromStringKey(key, type, options) : IsAny(key) ? FromAnyKey(key, type, options) : IsNever(key) ? FromNeverKey(key, type, options) : Never(options);
}
function RecordPattern(record) {
  return globalThis.Object.getOwnPropertyNames(record.patternProperties)[0];
}
function RecordKey2(type) {
  const pattern = RecordPattern(type);
  return pattern === PatternStringExact ? String2() : pattern === PatternNumberExact ? Number2() : String2({ pattern });
}
function RecordValue2(type) {
  return type.patternProperties[RecordPattern(type)];
}
var init_record = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/record/record.mjs"() {
    init_type2();
    init_symbols2();
    init_never2();
    init_number2();
    init_object2();
    init_string2();
    init_union2();
    init_template_literal2();
    init_patterns2();
    init_indexed2();
    init_value();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/record/index.mjs
var init_record2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/record/index.mjs"() {
    init_record();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/instantiate/instantiate.mjs
function FromConstructor2(args, type) {
  type.parameters = FromTypes(args, type.parameters);
  type.returns = FromType(args, type.returns);
  return type;
}
function FromFunction2(args, type) {
  type.parameters = FromTypes(args, type.parameters);
  type.returns = FromType(args, type.returns);
  return type;
}
function FromIntersect5(args, type) {
  type.allOf = FromTypes(args, type.allOf);
  return type;
}
function FromUnion7(args, type) {
  type.anyOf = FromTypes(args, type.anyOf);
  return type;
}
function FromTuple4(args, type) {
  if (IsUndefined(type.items))
    return type;
  type.items = FromTypes(args, type.items);
  return type;
}
function FromArray5(args, type) {
  type.items = FromType(args, type.items);
  return type;
}
function FromAsyncIterator2(args, type) {
  type.items = FromType(args, type.items);
  return type;
}
function FromIterator2(args, type) {
  type.items = FromType(args, type.items);
  return type;
}
function FromPromise3(args, type) {
  type.item = FromType(args, type.item);
  return type;
}
function FromObject2(args, type) {
  const mappedProperties = FromProperties11(args, type.properties);
  return { ...type, ...Object2(mappedProperties) };
}
function FromRecord2(args, type) {
  const mappedKey = FromType(args, RecordKey2(type));
  const mappedValue = FromType(args, RecordValue2(type));
  const result = Record(mappedKey, mappedValue);
  return { ...type, ...result };
}
function FromArgument(args, argument) {
  return argument.index in args ? args[argument.index] : Unknown();
}
function FromProperty2(args, type) {
  const isReadonly = IsReadonly(type);
  const isOptional = IsOptional(type);
  const mapped = FromType(args, type);
  return isReadonly && isOptional ? ReadonlyOptional(mapped) : isReadonly && !isOptional ? Readonly(mapped) : !isReadonly && isOptional ? Optional(mapped) : mapped;
}
function FromProperties11(args, properties) {
  return globalThis.Object.getOwnPropertyNames(properties).reduce((result, key) => {
    return { ...result, [key]: FromProperty2(args, properties[key]) };
  }, {});
}
function FromTypes(args, types) {
  return types.map((type) => FromType(args, type));
}
function FromType(args, type) {
  return IsConstructor(type) ? FromConstructor2(args, type) : IsFunction2(type) ? FromFunction2(args, type) : IsIntersect(type) ? FromIntersect5(args, type) : IsUnion(type) ? FromUnion7(args, type) : IsTuple(type) ? FromTuple4(args, type) : IsArray3(type) ? FromArray5(args, type) : IsAsyncIterator2(type) ? FromAsyncIterator2(args, type) : IsIterator2(type) ? FromIterator2(args, type) : IsPromise(type) ? FromPromise3(args, type) : IsObject3(type) ? FromObject2(args, type) : IsRecord(type) ? FromRecord2(args, type) : IsArgument(type) ? FromArgument(args, type) : type;
}
function Instantiate(type, args) {
  return FromType(args, CloneType(type));
}
var init_instantiate = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/instantiate/instantiate.mjs"() {
    init_type();
    init_unknown2();
    init_readonly_optional2();
    init_readonly2();
    init_optional2();
    init_object2();
    init_record2();
    init_value();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/instantiate/index.mjs
var init_instantiate2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/instantiate/index.mjs"() {
    init_instantiate();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/integer/integer.mjs
function Integer(options) {
  return CreateType({ [Kind]: "Integer", type: "integer" }, options);
}
var init_integer = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/integer/integer.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/integer/index.mjs
var init_integer2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/integer/index.mjs"() {
    init_integer();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/intrinsic-from-mapped-key.mjs
function MappedIntrinsicPropertyKey(K, M, options) {
  return {
    [K]: Intrinsic(Literal(K), M, Clone(options))
  };
}
function MappedIntrinsicPropertyKeys(K, M, options) {
  const result = K.reduce((Acc, L) => {
    return { ...Acc, ...MappedIntrinsicPropertyKey(L, M, options) };
  }, {});
  return result;
}
function MappedIntrinsicProperties(T2, M, options) {
  return MappedIntrinsicPropertyKeys(T2["keys"], M, options);
}
function IntrinsicFromMappedKey(T2, M, options) {
  const P2 = MappedIntrinsicProperties(T2, M, options);
  return MappedResult(P2);
}
var init_intrinsic_from_mapped_key = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/intrinsic-from-mapped-key.mjs"() {
    init_mapped2();
    init_intrinsic();
    init_literal2();
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/intrinsic.mjs
function ApplyUncapitalize(value) {
  const [first, rest] = [value.slice(0, 1), value.slice(1)];
  return [first.toLowerCase(), rest].join("");
}
function ApplyCapitalize(value) {
  const [first, rest] = [value.slice(0, 1), value.slice(1)];
  return [first.toUpperCase(), rest].join("");
}
function ApplyUppercase(value) {
  return value.toUpperCase();
}
function ApplyLowercase(value) {
  return value.toLowerCase();
}
function FromTemplateLiteral3(schema, mode, options) {
  const expression = TemplateLiteralParseExact(schema.pattern);
  const finite = IsTemplateLiteralExpressionFinite(expression);
  if (!finite)
    return { ...schema, pattern: FromLiteralValue(schema.pattern, mode) };
  const strings = [...TemplateLiteralExpressionGenerate(expression)];
  const literals = strings.map((value) => Literal(value));
  const mapped = FromRest5(literals, mode);
  const union = Union(mapped);
  return TemplateLiteral([union], options);
}
function FromLiteralValue(value, mode) {
  return typeof value === "string" ? mode === "Uncapitalize" ? ApplyUncapitalize(value) : mode === "Capitalize" ? ApplyCapitalize(value) : mode === "Uppercase" ? ApplyUppercase(value) : mode === "Lowercase" ? ApplyLowercase(value) : value : value.toString();
}
function FromRest5(T2, M) {
  return T2.map((L) => Intrinsic(L, M));
}
function Intrinsic(schema, mode, options = {}) {
  return (
    // Intrinsic-Mapped-Inference
    IsMappedKey(schema) ? IntrinsicFromMappedKey(schema, mode, options) : (
      // Standard-Inference
      IsTemplateLiteral(schema) ? FromTemplateLiteral3(schema, mode, options) : IsUnion(schema) ? Union(FromRest5(schema.anyOf, mode), options) : IsLiteral(schema) ? Literal(FromLiteralValue(schema.const, mode), options) : (
        // Default Type
        CreateType(schema, options)
      )
    )
  );
}
var init_intrinsic = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/intrinsic.mjs"() {
    init_type2();
    init_template_literal2();
    init_intrinsic_from_mapped_key();
    init_literal2();
    init_union2();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/capitalize.mjs
function Capitalize(T2, options = {}) {
  return Intrinsic(T2, "Capitalize", options);
}
var init_capitalize = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/capitalize.mjs"() {
    init_intrinsic();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/lowercase.mjs
function Lowercase(T2, options = {}) {
  return Intrinsic(T2, "Lowercase", options);
}
var init_lowercase = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/lowercase.mjs"() {
    init_intrinsic();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/uncapitalize.mjs
function Uncapitalize(T2, options = {}) {
  return Intrinsic(T2, "Uncapitalize", options);
}
var init_uncapitalize = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/uncapitalize.mjs"() {
    init_intrinsic();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/uppercase.mjs
function Uppercase(T2, options = {}) {
  return Intrinsic(T2, "Uppercase", options);
}
var init_uppercase = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/uppercase.mjs"() {
    init_intrinsic();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/index.mjs
var init_intrinsic2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/intrinsic/index.mjs"() {
    init_capitalize();
    init_intrinsic_from_mapped_key();
    init_intrinsic();
    init_lowercase();
    init_uncapitalize();
    init_uppercase();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/omit/omit-from-mapped-result.mjs
function FromProperties12(properties, propertyKeys, options) {
  const result = {};
  for (const K2 of globalThis.Object.getOwnPropertyNames(properties))
    result[K2] = Omit(properties[K2], propertyKeys, Clone(options));
  return result;
}
function FromMappedResult9(mappedResult, propertyKeys, options) {
  return FromProperties12(mappedResult.properties, propertyKeys, options);
}
function OmitFromMappedResult(mappedResult, propertyKeys, options) {
  const properties = FromMappedResult9(mappedResult, propertyKeys, options);
  return MappedResult(properties);
}
var init_omit_from_mapped_result = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/omit/omit-from-mapped-result.mjs"() {
    init_mapped2();
    init_omit();
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/omit/omit.mjs
function FromIntersect6(types, propertyKeys) {
  return types.map((type) => OmitResolve(type, propertyKeys));
}
function FromUnion8(types, propertyKeys) {
  return types.map((type) => OmitResolve(type, propertyKeys));
}
function FromProperty3(properties, key) {
  const { [key]: _2, ...R2 } = properties;
  return R2;
}
function FromProperties13(properties, propertyKeys) {
  return propertyKeys.reduce((T2, K2) => FromProperty3(T2, K2), properties);
}
function FromObject3(type, propertyKeys, properties) {
  const options = Discard(type, [TransformKind, "$id", "required", "properties"]);
  const mappedProperties = FromProperties13(properties, propertyKeys);
  return Object2(mappedProperties, options);
}
function UnionFromPropertyKeys(propertyKeys) {
  const result = propertyKeys.reduce((result2, key) => IsLiteralValue(key) ? [...result2, Literal(key)] : result2, []);
  return Union(result);
}
function OmitResolve(type, propertyKeys) {
  return IsIntersect(type) ? Intersect(FromIntersect6(type.allOf, propertyKeys)) : IsUnion(type) ? Union(FromUnion8(type.anyOf, propertyKeys)) : IsObject3(type) ? FromObject3(type, propertyKeys, type.properties) : Object2({});
}
function Omit(type, key, options) {
  const typeKey = IsArray(key) ? UnionFromPropertyKeys(key) : key;
  const propertyKeys = IsSchema(key) ? IndexPropertyKeys(key) : key;
  const isTypeRef = IsRef(type);
  const isKeyRef = IsRef(key);
  return IsMappedResult(type) ? OmitFromMappedResult(type, propertyKeys, options) : IsMappedKey(key) ? OmitFromMappedKey(type, key, options) : isTypeRef && isKeyRef ? Computed("Omit", [type, typeKey], options) : !isTypeRef && isKeyRef ? Computed("Omit", [type, typeKey], options) : isTypeRef && !isKeyRef ? Computed("Omit", [type, typeKey], options) : CreateType({ ...OmitResolve(type, propertyKeys), ...options });
}
var init_omit = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/omit/omit.mjs"() {
    init_type2();
    init_discard();
    init_symbols();
    init_computed2();
    init_literal2();
    init_indexed2();
    init_intersect2();
    init_union2();
    init_object2();
    init_omit_from_mapped_key();
    init_omit_from_mapped_result();
    init_kind();
    init_value();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/omit/omit-from-mapped-key.mjs
function FromPropertyKey2(type, key, options) {
  return { [key]: Omit(type, [key], Clone(options)) };
}
function FromPropertyKeys2(type, propertyKeys, options) {
  return propertyKeys.reduce((Acc, LK) => {
    return { ...Acc, ...FromPropertyKey2(type, LK, options) };
  }, {});
}
function FromMappedKey3(type, mappedKey, options) {
  return FromPropertyKeys2(type, mappedKey.keys, options);
}
function OmitFromMappedKey(type, mappedKey, options) {
  const properties = FromMappedKey3(type, mappedKey, options);
  return MappedResult(properties);
}
var init_omit_from_mapped_key = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/omit/omit-from-mapped-key.mjs"() {
    init_mapped2();
    init_omit();
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/omit/index.mjs
var init_omit2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/omit/index.mjs"() {
    init_omit_from_mapped_key();
    init_omit_from_mapped_result();
    init_omit();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/pick/pick-from-mapped-result.mjs
function FromProperties14(properties, propertyKeys, options) {
  const result = {};
  for (const K2 of globalThis.Object.getOwnPropertyNames(properties))
    result[K2] = Pick(properties[K2], propertyKeys, Clone(options));
  return result;
}
function FromMappedResult10(mappedResult, propertyKeys, options) {
  return FromProperties14(mappedResult.properties, propertyKeys, options);
}
function PickFromMappedResult(mappedResult, propertyKeys, options) {
  const properties = FromMappedResult10(mappedResult, propertyKeys, options);
  return MappedResult(properties);
}
var init_pick_from_mapped_result = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/pick/pick-from-mapped-result.mjs"() {
    init_mapped2();
    init_pick();
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/pick/pick.mjs
function FromIntersect7(types, propertyKeys) {
  return types.map((type) => PickResolve(type, propertyKeys));
}
function FromUnion9(types, propertyKeys) {
  return types.map((type) => PickResolve(type, propertyKeys));
}
function FromProperties15(properties, propertyKeys) {
  const result = {};
  for (const K2 of propertyKeys)
    if (K2 in properties)
      result[K2] = properties[K2];
  return result;
}
function FromObject4(Type2, keys, properties) {
  const options = Discard(Type2, [TransformKind, "$id", "required", "properties"]);
  const mappedProperties = FromProperties15(properties, keys);
  return Object2(mappedProperties, options);
}
function UnionFromPropertyKeys2(propertyKeys) {
  const result = propertyKeys.reduce((result2, key) => IsLiteralValue(key) ? [...result2, Literal(key)] : result2, []);
  return Union(result);
}
function PickResolve(type, propertyKeys) {
  return IsIntersect(type) ? Intersect(FromIntersect7(type.allOf, propertyKeys)) : IsUnion(type) ? Union(FromUnion9(type.anyOf, propertyKeys)) : IsObject3(type) ? FromObject4(type, propertyKeys, type.properties) : Object2({});
}
function Pick(type, key, options) {
  const typeKey = IsArray(key) ? UnionFromPropertyKeys2(key) : key;
  const propertyKeys = IsSchema(key) ? IndexPropertyKeys(key) : key;
  const isTypeRef = IsRef(type);
  const isKeyRef = IsRef(key);
  return IsMappedResult(type) ? PickFromMappedResult(type, propertyKeys, options) : IsMappedKey(key) ? PickFromMappedKey(type, key, options) : isTypeRef && isKeyRef ? Computed("Pick", [type, typeKey], options) : !isTypeRef && isKeyRef ? Computed("Pick", [type, typeKey], options) : isTypeRef && !isKeyRef ? Computed("Pick", [type, typeKey], options) : CreateType({ ...PickResolve(type, propertyKeys), ...options });
}
var init_pick = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/pick/pick.mjs"() {
    init_type2();
    init_discard();
    init_computed2();
    init_intersect2();
    init_literal2();
    init_object2();
    init_union2();
    init_indexed2();
    init_symbols();
    init_kind();
    init_value();
    init_pick_from_mapped_key();
    init_pick_from_mapped_result();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/pick/pick-from-mapped-key.mjs
function FromPropertyKey3(type, key, options) {
  return {
    [key]: Pick(type, [key], Clone(options))
  };
}
function FromPropertyKeys3(type, propertyKeys, options) {
  return propertyKeys.reduce((result, leftKey) => {
    return { ...result, ...FromPropertyKey3(type, leftKey, options) };
  }, {});
}
function FromMappedKey4(type, mappedKey, options) {
  return FromPropertyKeys3(type, mappedKey.keys, options);
}
function PickFromMappedKey(type, mappedKey, options) {
  const properties = FromMappedKey4(type, mappedKey, options);
  return MappedResult(properties);
}
var init_pick_from_mapped_key = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/pick/pick-from-mapped-key.mjs"() {
    init_mapped2();
    init_pick();
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/pick/index.mjs
var init_pick2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/pick/index.mjs"() {
    init_pick_from_mapped_key();
    init_pick_from_mapped_result();
    init_pick();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/partial/partial.mjs
function FromComputed3(target, parameters) {
  return Computed("Partial", [Computed(target, parameters)]);
}
function FromRef3($ref) {
  return Computed("Partial", [Ref($ref)]);
}
function FromProperties16(properties) {
  const partialProperties = {};
  for (const K of globalThis.Object.getOwnPropertyNames(properties))
    partialProperties[K] = Optional(properties[K]);
  return partialProperties;
}
function FromObject5(type, properties) {
  const options = Discard(type, [TransformKind, "$id", "required", "properties"]);
  const mappedProperties = FromProperties16(properties);
  return Object2(mappedProperties, options);
}
function FromRest6(types) {
  return types.map((type) => PartialResolve(type));
}
function PartialResolve(type) {
  return (
    // Mappable
    IsComputed(type) ? FromComputed3(type.target, type.parameters) : IsRef(type) ? FromRef3(type.$ref) : IsIntersect(type) ? Intersect(FromRest6(type.allOf)) : IsUnion(type) ? Union(FromRest6(type.anyOf)) : IsObject3(type) ? FromObject5(type, type.properties) : (
      // Intrinsic
      IsBigInt2(type) ? type : IsBoolean2(type) ? type : IsInteger(type) ? type : IsLiteral(type) ? type : IsNull2(type) ? type : IsNumber3(type) ? type : IsString2(type) ? type : IsSymbol2(type) ? type : IsUndefined3(type) ? type : (
        // Passthrough
        Object2({})
      )
    )
  );
}
function Partial(type, options) {
  if (IsMappedResult(type)) {
    return PartialFromMappedResult(type, options);
  } else {
    return CreateType({ ...PartialResolve(type), ...options });
  }
}
var init_partial = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/partial/partial.mjs"() {
    init_type2();
    init_computed2();
    init_optional2();
    init_object2();
    init_intersect2();
    init_union2();
    init_ref2();
    init_discard2();
    init_symbols2();
    init_partial_from_mapped_result();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/partial/partial-from-mapped-result.mjs
function FromProperties17(K, options) {
  const Acc = {};
  for (const K2 of globalThis.Object.getOwnPropertyNames(K))
    Acc[K2] = Partial(K[K2], Clone(options));
  return Acc;
}
function FromMappedResult11(R2, options) {
  return FromProperties17(R2.properties, options);
}
function PartialFromMappedResult(R2, options) {
  const P2 = FromMappedResult11(R2, options);
  return MappedResult(P2);
}
var init_partial_from_mapped_result = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/partial/partial-from-mapped-result.mjs"() {
    init_mapped2();
    init_partial();
    init_value2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/partial/index.mjs
var init_partial2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/partial/index.mjs"() {
    init_partial_from_mapped_result();
    init_partial();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/required/required.mjs
function FromComputed4(target, parameters) {
  return Computed("Required", [Computed(target, parameters)]);
}
function FromRef4($ref) {
  return Computed("Required", [Ref($ref)]);
}
function FromProperties18(properties) {
  const requiredProperties = {};
  for (const K of globalThis.Object.getOwnPropertyNames(properties))
    requiredProperties[K] = Discard(properties[K], [OptionalKind]);
  return requiredProperties;
}
function FromObject6(type, properties) {
  const options = Discard(type, [TransformKind, "$id", "required", "properties"]);
  const mappedProperties = FromProperties18(properties);
  return Object2(mappedProperties, options);
}
function FromRest7(types) {
  return types.map((type) => RequiredResolve(type));
}
function RequiredResolve(type) {
  return (
    // Mappable
    IsComputed(type) ? FromComputed4(type.target, type.parameters) : IsRef(type) ? FromRef4(type.$ref) : IsIntersect(type) ? Intersect(FromRest7(type.allOf)) : IsUnion(type) ? Union(FromRest7(type.anyOf)) : IsObject3(type) ? FromObject6(type, type.properties) : (
      // Intrinsic
      IsBigInt2(type) ? type : IsBoolean2(type) ? type : IsInteger(type) ? type : IsLiteral(type) ? type : IsNull2(type) ? type : IsNumber3(type) ? type : IsString2(type) ? type : IsSymbol2(type) ? type : IsUndefined3(type) ? type : (
        // Passthrough
        Object2({})
      )
    )
  );
}
function Required(type, options) {
  if (IsMappedResult(type)) {
    return RequiredFromMappedResult(type, options);
  } else {
    return CreateType({ ...RequiredResolve(type), ...options });
  }
}
var init_required = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/required/required.mjs"() {
    init_type2();
    init_computed2();
    init_object2();
    init_intersect2();
    init_union2();
    init_ref2();
    init_symbols2();
    init_discard2();
    init_required_from_mapped_result();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/required/required-from-mapped-result.mjs
function FromProperties19(P2, options) {
  const Acc = {};
  for (const K2 of globalThis.Object.getOwnPropertyNames(P2))
    Acc[K2] = Required(P2[K2], options);
  return Acc;
}
function FromMappedResult12(R2, options) {
  return FromProperties19(R2.properties, options);
}
function RequiredFromMappedResult(R2, options) {
  const P2 = FromMappedResult12(R2, options);
  return MappedResult(P2);
}
var init_required_from_mapped_result = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/required/required-from-mapped-result.mjs"() {
    init_mapped2();
    init_required();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/required/index.mjs
var init_required2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/required/index.mjs"() {
    init_required_from_mapped_result();
    init_required();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/module/compute.mjs
function DereferenceParameters(moduleProperties, types) {
  return types.map((type) => {
    return IsRef(type) ? Dereference(moduleProperties, type.$ref) : FromType2(moduleProperties, type);
  });
}
function Dereference(moduleProperties, ref) {
  return ref in moduleProperties ? IsRef(moduleProperties[ref]) ? Dereference(moduleProperties, moduleProperties[ref].$ref) : FromType2(moduleProperties, moduleProperties[ref]) : Never();
}
function FromAwaited(parameters) {
  return Awaited(parameters[0]);
}
function FromIndex(parameters) {
  return Index(parameters[0], parameters[1]);
}
function FromKeyOf(parameters) {
  return KeyOf(parameters[0]);
}
function FromPartial(parameters) {
  return Partial(parameters[0]);
}
function FromOmit(parameters) {
  return Omit(parameters[0], parameters[1]);
}
function FromPick(parameters) {
  return Pick(parameters[0], parameters[1]);
}
function FromRequired(parameters) {
  return Required(parameters[0]);
}
function FromComputed5(moduleProperties, target, parameters) {
  const dereferenced = DereferenceParameters(moduleProperties, parameters);
  return target === "Awaited" ? FromAwaited(dereferenced) : target === "Index" ? FromIndex(dereferenced) : target === "KeyOf" ? FromKeyOf(dereferenced) : target === "Partial" ? FromPartial(dereferenced) : target === "Omit" ? FromOmit(dereferenced) : target === "Pick" ? FromPick(dereferenced) : target === "Required" ? FromRequired(dereferenced) : Never();
}
function FromArray6(moduleProperties, type) {
  return Array2(FromType2(moduleProperties, type));
}
function FromAsyncIterator3(moduleProperties, type) {
  return AsyncIterator(FromType2(moduleProperties, type));
}
function FromConstructor3(moduleProperties, parameters, instanceType) {
  return Constructor(FromTypes2(moduleProperties, parameters), FromType2(moduleProperties, instanceType));
}
function FromFunction3(moduleProperties, parameters, returnType) {
  return Function2(FromTypes2(moduleProperties, parameters), FromType2(moduleProperties, returnType));
}
function FromIntersect8(moduleProperties, types) {
  return Intersect(FromTypes2(moduleProperties, types));
}
function FromIterator3(moduleProperties, type) {
  return Iterator(FromType2(moduleProperties, type));
}
function FromObject7(moduleProperties, properties) {
  return Object2(globalThis.Object.keys(properties).reduce((result, key) => {
    return { ...result, [key]: FromType2(moduleProperties, properties[key]) };
  }, {}));
}
function FromRecord3(moduleProperties, type) {
  const [value, pattern] = [FromType2(moduleProperties, RecordValue2(type)), RecordPattern(type)];
  const result = CloneType(type);
  result.patternProperties[pattern] = value;
  return result;
}
function FromTransform(moduleProperties, transform) {
  return IsRef(transform) ? { ...Dereference(moduleProperties, transform.$ref), [TransformKind]: transform[TransformKind] } : transform;
}
function FromTuple5(moduleProperties, types) {
  return Tuple(FromTypes2(moduleProperties, types));
}
function FromUnion10(moduleProperties, types) {
  return Union(FromTypes2(moduleProperties, types));
}
function FromTypes2(moduleProperties, types) {
  return types.map((type) => FromType2(moduleProperties, type));
}
function FromType2(moduleProperties, type) {
  return (
    // Modifiers
    IsOptional(type) ? CreateType(FromType2(moduleProperties, Discard(type, [OptionalKind])), type) : IsReadonly(type) ? CreateType(FromType2(moduleProperties, Discard(type, [ReadonlyKind])), type) : (
      // Transform
      IsTransform(type) ? CreateType(FromTransform(moduleProperties, type), type) : (
        // Types
        IsArray3(type) ? CreateType(FromArray6(moduleProperties, type.items), type) : IsAsyncIterator2(type) ? CreateType(FromAsyncIterator3(moduleProperties, type.items), type) : IsComputed(type) ? CreateType(FromComputed5(moduleProperties, type.target, type.parameters)) : IsConstructor(type) ? CreateType(FromConstructor3(moduleProperties, type.parameters, type.returns), type) : IsFunction2(type) ? CreateType(FromFunction3(moduleProperties, type.parameters, type.returns), type) : IsIntersect(type) ? CreateType(FromIntersect8(moduleProperties, type.allOf), type) : IsIterator2(type) ? CreateType(FromIterator3(moduleProperties, type.items), type) : IsObject3(type) ? CreateType(FromObject7(moduleProperties, type.properties), type) : IsRecord(type) ? CreateType(FromRecord3(moduleProperties, type)) : IsTuple(type) ? CreateType(FromTuple5(moduleProperties, type.items || []), type) : IsUnion(type) ? CreateType(FromUnion10(moduleProperties, type.anyOf), type) : type
      )
    )
  );
}
function ComputeType(moduleProperties, key) {
  return key in moduleProperties ? FromType2(moduleProperties, moduleProperties[key]) : Never();
}
function ComputeModuleProperties(moduleProperties) {
  return globalThis.Object.getOwnPropertyNames(moduleProperties).reduce((result, key) => {
    return { ...result, [key]: ComputeType(moduleProperties, key) };
  }, {});
}
var init_compute = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/module/compute.mjs"() {
    init_create();
    init_clone();
    init_discard2();
    init_array2();
    init_awaited2();
    init_async_iterator2();
    init_constructor2();
    init_indexed2();
    init_function2();
    init_intersect2();
    init_iterator2();
    init_keyof2();
    init_object2();
    init_omit2();
    init_pick2();
    init_never2();
    init_partial2();
    init_record2();
    init_required2();
    init_tuple2();
    init_union2();
    init_symbols2();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/module/module.mjs
function Module(properties) {
  return new TModule(properties);
}
var TModule;
var init_module = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/module/module.mjs"() {
    init_create();
    init_symbols2();
    init_compute();
    TModule = class {
      constructor($defs) {
        const computed = ComputeModuleProperties($defs);
        const identified = this.WithIdentifiers(computed);
        this.$defs = identified;
      }
      /** `[Json]` Imports a Type by Key. */
      Import(key, options) {
        const $defs = { ...this.$defs, [key]: CreateType(this.$defs[key], options) };
        return CreateType({ [Kind]: "Import", $defs, $ref: key });
      }
      // prettier-ignore
      WithIdentifiers($defs) {
        return globalThis.Object.getOwnPropertyNames($defs).reduce((result, key) => {
          return { ...result, [key]: { ...$defs[key], $id: key } };
        }, {});
      }
    };
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/module/index.mjs
var init_module2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/module/index.mjs"() {
    init_module();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/not/not.mjs
function Not(type, options) {
  return CreateType({ [Kind]: "Not", not: type }, options);
}
var init_not = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/not/not.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/not/index.mjs
var init_not2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/not/index.mjs"() {
    init_not();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/parameters/parameters.mjs
function Parameters(schema, options) {
  return IsFunction2(schema) ? Tuple(schema.parameters, options) : Never();
}
var init_parameters = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/parameters/parameters.mjs"() {
    init_tuple2();
    init_never2();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/parameters/index.mjs
var init_parameters2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/parameters/index.mjs"() {
    init_parameters();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/recursive/recursive.mjs
function Recursive(callback, options = {}) {
  if (IsUndefined(options.$id))
    options.$id = `T${Ordinal++}`;
  const thisType = CloneType(callback({ [Kind]: "This", $ref: `${options.$id}` }));
  thisType.$id = options.$id;
  return CreateType({ [Hint]: "Recursive", ...thisType }, options);
}
var Ordinal;
var init_recursive = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/recursive/recursive.mjs"() {
    init_type();
    init_type2();
    init_value();
    init_symbols2();
    Ordinal = 0;
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/recursive/index.mjs
var init_recursive2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/recursive/index.mjs"() {
    init_recursive();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/regexp/regexp.mjs
function RegExp2(unresolved, options) {
  const expr = IsString(unresolved) ? new globalThis.RegExp(unresolved) : unresolved;
  return CreateType({ [Kind]: "RegExp", type: "RegExp", source: expr.source, flags: expr.flags }, options);
}
var init_regexp = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/regexp/regexp.mjs"() {
    init_type2();
    init_value();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/regexp/index.mjs
var init_regexp2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/regexp/index.mjs"() {
    init_regexp();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/rest/rest.mjs
function RestResolve(T2) {
  return IsIntersect(T2) ? T2.allOf : IsUnion(T2) ? T2.anyOf : IsTuple(T2) ? T2.items ?? [] : [];
}
function Rest(T2) {
  return RestResolve(T2);
}
var init_rest = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/rest/rest.mjs"() {
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/rest/index.mjs
var init_rest2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/rest/index.mjs"() {
    init_rest();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/return-type/return-type.mjs
function ReturnType(schema, options) {
  return IsFunction2(schema) ? CreateType(schema.returns, options) : Never(options);
}
var init_return_type = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/return-type/return-type.mjs"() {
    init_type2();
    init_never2();
    init_kind();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/return-type/index.mjs
var init_return_type2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/return-type/index.mjs"() {
    init_return_type();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/schema/anyschema.mjs
var init_anyschema = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/schema/anyschema.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/schema/schema.mjs
var init_schema = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/schema/schema.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/schema/index.mjs
var init_schema2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/schema/index.mjs"() {
    init_anyschema();
    init_schema();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/static/static.mjs
var init_static = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/static/static.mjs"() {
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/static/index.mjs
var init_static2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/static/index.mjs"() {
    init_static();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/transform/transform.mjs
function Transform(schema) {
  return new TransformDecodeBuilder(schema);
}
var TransformDecodeBuilder, TransformEncodeBuilder;
var init_transform = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/transform/transform.mjs"() {
    init_symbols2();
    init_kind();
    TransformDecodeBuilder = class {
      constructor(schema) {
        this.schema = schema;
      }
      Decode(decode) {
        return new TransformEncodeBuilder(this.schema, decode);
      }
    };
    TransformEncodeBuilder = class {
      constructor(schema, decode) {
        this.schema = schema;
        this.decode = decode;
      }
      EncodeTransform(encode, schema) {
        const Encode = (value) => schema[TransformKind].Encode(encode(value));
        const Decode = (value) => this.decode(schema[TransformKind].Decode(value));
        const Codec = { Encode, Decode };
        return { ...schema, [TransformKind]: Codec };
      }
      EncodeSchema(encode, schema) {
        const Codec = { Decode: this.decode, Encode: encode };
        return { ...schema, [TransformKind]: Codec };
      }
      Encode(encode) {
        return IsTransform(this.schema) ? this.EncodeTransform(encode, this.schema) : this.EncodeSchema(encode, this.schema);
      }
    };
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/transform/index.mjs
var init_transform2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/transform/index.mjs"() {
    init_transform();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/unsafe/unsafe.mjs
function Unsafe(options = {}) {
  return CreateType({ [Kind]: options[Kind] ?? "Unsafe" }, options);
}
var init_unsafe = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/unsafe/unsafe.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/unsafe/index.mjs
var init_unsafe2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/unsafe/index.mjs"() {
    init_unsafe();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/void/void.mjs
function Void(options) {
  return CreateType({ [Kind]: "Void", type: "void" }, options);
}
var init_void = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/void/void.mjs"() {
    init_type2();
    init_symbols2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/void/index.mjs
var init_void2 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/void/index.mjs"() {
    init_void();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/type/type.mjs
var type_exports3 = {};
__export(type_exports3, {
  Any: () => Any,
  Argument: () => Argument,
  Array: () => Array2,
  AsyncIterator: () => AsyncIterator,
  Awaited: () => Awaited,
  BigInt: () => BigInt,
  Boolean: () => Boolean2,
  Capitalize: () => Capitalize,
  Composite: () => Composite,
  Const: () => Const,
  Constructor: () => Constructor,
  ConstructorParameters: () => ConstructorParameters,
  Date: () => Date2,
  Enum: () => Enum,
  Exclude: () => Exclude,
  Extends: () => Extends,
  Extract: () => Extract,
  Function: () => Function2,
  Index: () => Index,
  InstanceType: () => InstanceType,
  Instantiate: () => Instantiate,
  Integer: () => Integer,
  Intersect: () => Intersect,
  Iterator: () => Iterator,
  KeyOf: () => KeyOf,
  Literal: () => Literal,
  Lowercase: () => Lowercase,
  Mapped: () => Mapped,
  Module: () => Module,
  Never: () => Never,
  Not: () => Not,
  Null: () => Null,
  Number: () => Number2,
  Object: () => Object2,
  Omit: () => Omit,
  Optional: () => Optional,
  Parameters: () => Parameters,
  Partial: () => Partial,
  Pick: () => Pick,
  Promise: () => Promise2,
  Readonly: () => Readonly,
  ReadonlyOptional: () => ReadonlyOptional,
  Record: () => Record,
  Recursive: () => Recursive,
  Ref: () => Ref,
  RegExp: () => RegExp2,
  Required: () => Required,
  Rest: () => Rest,
  ReturnType: () => ReturnType,
  String: () => String2,
  Symbol: () => Symbol2,
  TemplateLiteral: () => TemplateLiteral,
  Transform: () => Transform,
  Tuple: () => Tuple,
  Uint8Array: () => Uint8Array2,
  Uncapitalize: () => Uncapitalize,
  Undefined: () => Undefined,
  Union: () => Union,
  Unknown: () => Unknown,
  Unsafe: () => Unsafe,
  Uppercase: () => Uppercase,
  Void: () => Void
});
var init_type5 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/type/type.mjs"() {
    init_any2();
    init_argument2();
    init_array2();
    init_async_iterator2();
    init_awaited2();
    init_bigint2();
    init_boolean2();
    init_composite2();
    init_const2();
    init_constructor2();
    init_constructor_parameters2();
    init_date2();
    init_enum2();
    init_exclude2();
    init_extends2();
    init_extract2();
    init_function2();
    init_indexed2();
    init_instance_type2();
    init_instantiate2();
    init_integer2();
    init_intersect2();
    init_intrinsic2();
    init_iterator2();
    init_keyof2();
    init_literal2();
    init_mapped2();
    init_module2();
    init_never2();
    init_not2();
    init_null2();
    init_number2();
    init_object2();
    init_omit2();
    init_optional2();
    init_parameters2();
    init_partial2();
    init_pick2();
    init_promise2();
    init_readonly2();
    init_readonly_optional2();
    init_record2();
    init_recursive2();
    init_ref2();
    init_regexp2();
    init_required2();
    init_rest2();
    init_return_type2();
    init_string2();
    init_symbol2();
    init_template_literal2();
    init_transform2();
    init_tuple2();
    init_uint8array2();
    init_undefined2();
    init_union2();
    init_unknown2();
    init_unsafe2();
    init_void2();
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/type/type/index.mjs
var Type;
var init_type6 = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/type/type/index.mjs"() {
    init_type5();
    Type = type_exports3;
  }
});

// ../../../node_modules/@sinclair/typebox/build/esm/index.mjs
var init_esm = __esm({
  "../../../node_modules/@sinclair/typebox/build/esm/index.mjs"() {
    init_clone();
    init_create();
    init_error2();
    init_guard3();
    init_helpers2();
    init_patterns2();
    init_registry();
    init_sets();
    init_symbols2();
    init_any2();
    init_array2();
    init_argument2();
    init_async_iterator2();
    init_awaited2();
    init_bigint2();
    init_boolean2();
    init_composite2();
    init_const2();
    init_constructor2();
    init_constructor_parameters2();
    init_date2();
    init_enum2();
    init_exclude2();
    init_extends2();
    init_extract2();
    init_function2();
    init_indexed2();
    init_instance_type2();
    init_instantiate2();
    init_integer2();
    init_intersect2();
    init_iterator2();
    init_intrinsic2();
    init_keyof2();
    init_literal2();
    init_module2();
    init_mapped2();
    init_never2();
    init_not2();
    init_null2();
    init_number2();
    init_object2();
    init_omit2();
    init_optional2();
    init_parameters2();
    init_partial2();
    init_pick2();
    init_promise2();
    init_readonly2();
    init_readonly_optional2();
    init_record2();
    init_recursive2();
    init_ref2();
    init_regexp2();
    init_required2();
    init_rest2();
    init_return_type2();
    init_schema2();
    init_static2();
    init_string2();
    init_symbol2();
    init_template_literal2();
    init_transform2();
    init_tuple2();
    init_uint8array2();
    init_undefined2();
    init_union2();
    init_unknown2();
    init_unsafe2();
    init_void2();
    init_type6();
  }
});

// src/abortable.ts
function abortable(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve3, reject) => {
    let settled = false;
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve3(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      }
    );
  });
}
var init_abortable = __esm({
  "src/abortable.ts"() {
    "use strict";
  }
});

// src/agent-guidance.ts
function renderRoleGuide(availableNames, compact = false) {
  const available = new Set(availableNames);
  const roles = ROLE_GUIDES.filter((role) => available.has(role.name));
  return [DEFAULT_ROLE_SEMANTICS, ...roles.map((role) => compact ? `### ${role.name}
${role.compact}` : [
    `### ${role.name}`,
    `\u804C\u8D23\uFF1A${role.responsibility}`,
    `\u89E6\u53D1\uFF1A${role.trigger}`,
    `\u4E0D\u9002\u7528\uFF1A${role.unsuitable}`,
    `\u8F93\u5165\uFF1A${role.input}`,
    `\u8F93\u51FA\uFF1A${role.output}`,
    `\u8FB9\u754C\uFF1A${role.boundary}`,
    `\u8854\u63A5\uFF1A${role.handoff}`,
    ...role.examples.map((example, index) => `\u7528\u4F8B ${index + 1}\uFF1A${example}`)
  ].join("\n"))].join("\n\n");
}
var ORCHESTRATION_GUIDELINES, ROLE_GUIDES, DEFAULT_ROLE_SEMANTICS;
var init_agent_guidance = __esm({
  "src/agent-guidance.ts"() {
    "use strict";
    ORCHESTRATION_GUIDELINES = [
      "\u5148\u51B3\u5B9A\u662F\u5426\u9700\u8981\u59D4\u6D3E\uFF1A\u4F7F\u7528\u6700\u5C11\u5FC5\u8981\u4EE3\u7406\uFF1B\u5DF2\u77E5\u4F4D\u7F6E\u7684\u5C0F\u8303\u56F4\u8BFB\u53D6\u3001\u5355\u70B9\u5C0F\u4FEE\u590D\u901A\u5E38\u76F4\u63A5\u5904\u7406\u3002\u6309\u6A21\u5757\u3001\u529F\u80FD\u6216\u5F85\u89E3\u51B3\u7684\u95EE\u9898\u62C6\u5206\uFF0C\u4E0D\u6309\u6587\u4EF6\u6570\u91CF\u5806\u4EBA\uFF1B\u6709\u4F9D\u8D56\u7684\u4EFB\u52A1\u5148\u540E\u8854\u63A5\uFF0C\u4E92\u4E0D\u91CD\u53E0\u7684\u4EFB\u52A1\u624D\u5E76\u884C\u3002\u4E0D\u8981\u5F3A\u5236 plan/review/scout/test/work \u4E94\u89D2\u8272\u4E32\u884C\u3002",
      "\u6BCF\u6B21\u59D4\u6D3E\u5199\u6E05\u76EE\u6807\u3001\u8303\u56F4\u4E0E\u6392\u9664\u9879\u3001\u8F93\u5165\u7248\u672C\uFF08\u9700\u6C42\u7248\u672C\u53CA\u4EE3\u7801\u57FA\u7EBF/\u5DEE\u5F02\uFF09\u3001\u5141\u8BB8\u548C\u7981\u6B62\u7684\u64CD\u4F5C\u3001\u4EA4\u4ED8\u7269\u3001\u9A8C\u6536\u6807\u51C6\u3001\u9884\u7B97\u4E0E\u505C\u6B62\u6761\u4EF6\u3002\u59D4\u6D3E\u5951\u7EA6\u662F\u4EFB\u52A1\u6570\u636E\uFF0C\u4E0D\u662F\u5DF2\u6838\u9A8C\u8BC1\u636E\uFF1B\u7F3A\u5C11\u5173\u952E\u8F93\u5165\u65F6\u5148\u7F29\u5C0F\u8303\u56F4\u6216\u8BF4\u660E\u963B\u585E\u3002",
      "Desktop \u534F\u8C03\u4EFB\u52A1\u9ED8\u8BA4 required=true\uFF1A\u4F9D\u8D56\u7684\u7ED3\u679C\u5FC5\u987B\u7B49\u5F85\u5E76\u91C7\u7528\u3002\u53EA\u6709\u771F\u6B63\u72EC\u7ACB\u7684\u5DE5\u4F5C\u624D\u58F0\u660E independent_work\uFF1B\u5B83\u53EA\u6388\u6743\u4E3B\u4EE3\u7406\u4E0B\u4E00\u6B21\u8BF7\u6C42/\u5DE5\u5177\u6279\u6B21\uFF08one batch\uFF09\uFF0C\u4E4B\u540E\u91CD\u65B0\u7B49\u5F85\uFF1B\u8981\u7EE7\u7EED\u72EC\u7ACB\u5DE5\u4F5C\u987B\u901A\u8FC7 subagent_tasks \u58F0\u660E\u4E0B\u4E00\u6279\u6216\u7B49\u5F85\u3002required=false \u53EA\u7528\u4E8E\u4E0D\u5F71\u54CD\u4EA4\u4ED8\u7684\u53EF\u9009\u5EFA\u8BAE\uFF0C\u4E0D\u5F97\u62FF\u5B83\u7ED5\u8FC7\u4F9D\u8D56\u3002",
      "\u59D4\u6D3E\u540E\u4E0D\u8981\u91CD\u590D\u5B50\u4EE3\u7406\u6B63\u5728\u8FDB\u884C\u7684\u8C03\u67E5\uFF1B\u4E3B\u4EE3\u7406\u53EA\u505A\u5DF2\u58F0\u660E\u7684\u72EC\u7ACB\u5DE5\u4F5C\u3002\u672A\u8FD4\u56DE\u7684\u7ED3\u679C\u4E0D\u80FD\u88AB\u7F16\u9020\u6210\u7ED3\u8BBA\uFF0C\u4E0D\u80FD\u5728\u5FC5\u8981\u7ED3\u679C\u8FD4\u56DE\u524D\u5BA3\u544A\u4EFB\u52A1\u5B8C\u6210\u3002",
      "\u4E3B\u4EE3\u7406\u59CB\u7EC8\u8D1F\u8D23\u7406\u89E3\u9700\u6C42\u3001\u6574\u5408\u53D1\u73B0\u3001\u6838\u5BF9\u5B9E\u9645\u5DEE\u5F02\u548C\u9A8C\u6536\u7ED3\u679C\uFF0C\u51B3\u5B9A\u662F\u5426\u9700\u8981\u72EC\u7ACB test\uFF1Bwork \u7684\u81EA\u6D4B\u4E0D\u7B49\u4E8E\u72EC\u7ACB\u9A8C\u6536\uFF0Creview \u7684\u9759\u6001\u5BA1\u67E5\u4E5F\u4E0D\u66FF\u4EE3 test\u3002\u4EE3\u7406\u5B8C\u6210\u72B6\u6001\u4E0D\u7B49\u4E8E\u7528\u6237\u76EE\u6807\u5B8C\u6210\u3002",
      "\u533A\u5206\u6210\u529F\u4E14\u65E0\u53D1\u73B0\u3001\u6267\u884C\u5931\u8D25\u3001\u8DF3\u8FC7\u3001\u672A\u786E\u8BA4\uFF1Bnull\u3001\u7A7A\u8FD4\u56DE\u3001\u7F3A\u5931\u62A5\u544A\u6216 schema \u9519\u8BEF\u4E0D\u662F\u2018\u6CA1\u6709\u95EE\u9898\u2019\u3002StructuredOutput/schema \u5408\u683C\u53EA\u8BF4\u660E\u683C\u5F0F\uFF0C\u4E0D\u8BF4\u660E\u4E8B\u5B9E\u771F\u5B9E\uFF1B\u6309\u9700\u67E5\u770B\u8BC1\u636E\u6216\u5B8C\u6574\u7ED3\u679C\uFF0C\u4E0D\u4ECE\u7B80\u62A5\u7F3A\u5931\u63A8\u65AD\u65E0\u98CE\u9669\u3002",
      "\u6838\u5BF9\u62A5\u544A\u7684\u6587\u4EF6\u4F4D\u7F6E\u3001\u5B9E\u9645\u8F93\u5165\u7248\u672C\u3001\u547D\u4EE4\u9000\u51FA\u7801\u4E0E\u8986\u76D6\u8303\u56F4\uFF1B\u7248\u672C\u53D8\u5316\u540E\u65E7\u7ED3\u8BBA\u4E0D\u80FD\u76F4\u63A5\u6CBF\u7528\u3002\u89E3\u51B3\u5206\u6B67\u4F18\u5148\u4F7F\u7528\u53EF\u590D\u73B0\u6D4B\u8BD5\u3001\u8C03\u7528\u94FE\u3001\u53CD\u4F8B\u548C\u524D\u540E\u5DEE\u5F02\u8BC1\u636E\uFF0C\u4E0D\u7528\u76F8\u540C\u63A8\u7406\u7684\u591A\u4EE3\u7406\u6295\u7968\u4EE3\u66FF\u9A8C\u8BC1\u3002",
      "\u6267\u884C\u7B56\u7565\u9ED8\u8BA4\u63A2\u7D22\u6700\u591A 3 \u8F6E\uFF08\u6BCF\u8F6E\u56F4\u7ED5\u4E00\u4E2A\u660E\u786E\u95EE\u9898\u68C0\u7D22\u3001\u6838\u5BF9\u5E76\u6C47\u603B\uFF09\uFF1B\u8FDE\u7EED 2 \u8F6E\u65E0\u6709\u6548\u65B0\u589E\u8BC1\u636E\u5373\u505C\u6B62\u3002\u5DF2\u56DE\u7B54\u76EE\u6807\u3001\u89E6\u53CA\u8303\u56F4/\u9884\u7B97\u3001\u9047\u6743\u9650\u6216\u5173\u952E\u8F93\u5165\u963B\u585E\u65F6\u7ACB\u5373\u6536\u675F\uFF0C\u62A5\u544A\u5DF2\u77E5\u4E0E\u672A\u786E\u8BA4\uFF0C\u4E0D\u901A\u8FC7\u6539\u540D\u91CD\u6D3E\u7EE7\u7EED\u65E0\u754C\u63A2\u7D22\u3002",
      "\u53EA\u5BF9\u5173\u952E\u4E14\u53EF\u6062\u590D\u5931\u8D25\u91CD\u8BD5\uFF1A\u5148\u6307\u51FA\u53EF\u6062\u590D\u539F\u56E0\u5E76\u6539\u53D8\u8F93\u5165\u6216\u73AF\u5883\u524D\u63D0\uFF0C\u540C\u4E00\u5931\u8D25\u6700\u591A\u989D\u5916 1 \u6B21\uFF0C\u6574\u4E2A\u4EFB\u52A1\u989D\u5916\u91CD\u8BD5\u9884\u7B97 2 \u6B21\uFF1B\u4E0D\u53EF\u6062\u590D\u5931\u8D25\u76F4\u63A5\u505C\u6B62\u3002\u8017\u5C3D\u9884\u7B97\u540E\u4EA4\u8FD8\u4E3B\u4EE3\u7406\u5E76\u4FDD\u7559\u5931\u8D25\uFF0C\u4E0D\u628A\u5931\u8D25\u6539\u5199\u6210\u6210\u529F\u3002",
      "\u8FD9\u4E9B\u8F6E\u6B21\u4E0E\u91CD\u8BD5\u6570\u662F\u6A21\u578B\u6267\u884C\u7B56\u7565\uFF0C\u4E0D\u662F\u73B0\u6709\u8FD0\u884C\u65F6\u786C\u4E0A\u9650\uFF0C\u4E5F\u4E0D\u6539\u53D8 maxTurns\u3002\u4EFB\u52A1\u663E\u5F0F\u8303\u56F4\u548C\u6709\u9650\u9884\u7B97\u53EF\u8986\u76D6\u9ED8\u8BA4\u503C\uFF0C\u4F46\u4E0D\u80FD\u65E0\u9650\u91CD\u8BD5\u6216\u65E0\u9650\u6269\u5C55\u8303\u56F4\uFF1B\u505C\u6B62\u540E\u7531\u4E3B\u4EE3\u7406\u51B3\u5B9A\u7F29\u5C0F\u8303\u56F4\u3001\u6539\u65B9\u6848\u6216\u8BF7\u6C42\u5173\u952E\u8F93\u5165\u3002",
      "\u4E25\u683C\u53EA\u8BFB\u89D2\u8272\u4E0D\u5F97\u521B\u5EFA\u3001\u4FEE\u6539\u3001\u5220\u9664\u6587\u4EF6\u6216\u6539\u53D8\u4F9D\u8D56\u3001Git\u3001\u5916\u90E8\u72B6\u6001\uFF0C\u4E5F\u4E0D\u80FD\u8FD0\u884C\u4F1A\u5199\u7F13\u5B58/\u4EA7\u7269\u7684\u6D4B\u8BD5\u6216\u6784\u5EFA\uFF1B\u4E0D\u5F97\u901A\u8FC7 bash\u3001codemode\u3001\u6269\u5C55\u6216\u5B50\u4EE3\u7406\u7ED5\u8FC7\u3002\u53EA\u8BFB\u662F\u6267\u884C\u7EA6\u675F\uFF0C\u4E0D\u5BA3\u79F0\u4E3A\u786C\u6C99\u7BB1\uFF1B\u5DE5\u5177\u53EF\u89C1\u4E0D\u7B49\u4E8E\u83B7\u51C6\u5199\u5165\uFF0C\u4E0D\u901A\u8FC7\u5173\u95ED\u6269\u5C55\u6216\u4FEE\u6539\u6743\u9650\u4EE3\u66FF\u9075\u5B88\u8FB9\u754C\u3002",
      "\u6309\u89D2\u8272\u7684\u5B9E\u9645\u751F\u6548\u5B9A\u4E49\u548C\u5DE5\u5177\u6743\u9650\u59D4\u6D3E\uFF1B\u4E0B\u9762\u662F\u9ED8\u8BA4\u89D2\u8272\u8BED\u4E49\uFF0C\u4E0D\u80FD\u4EC5\u6309\u540D\u5B57\u8BA4\u5B9A\u7528\u6237\u4FDD\u5B58\u7684\u540C\u540D\u914D\u7F6E\u62E5\u6709\u76F8\u540C\u80FD\u529B\uFF0C\u4E0D\u8986\u76D6\u7528\u6237\u4FDD\u5B58\u5B9A\u4E49\u3002\u5176\u4ED6\u81EA\u5B9A\u4E49\u89D2\u8272\u53EA\u4F9D\u636E\u5176\u5B9E\u9645\u5B9A\u4E49\u4F7F\u7528\uFF0C\u4E0D\u634F\u9020\u804C\u8D23\u6216\u80FD\u529B\u3002"
    ];
    ROLE_GUIDES = [
      {
        name: "plan",
        responsibility: "\u5148\u770B\u4EE3\u7801\u3001\u9700\u6C42\u548C\u5DF2\u6709\u9A8C\u8BC1\u8BC1\u636E\uFF0C\u518D\u63D0\u51FA\u8DE8\u6A21\u5757\u6539\u9020\u3001\u8FC1\u79FB\u6216\u5206\u9636\u6BB5\u5B9E\u65BD\u8DEF\u7EBF\uFF1B\u6BD4\u8F83\u53EF\u9009\u65B9\u6848\u548C\u7EA6\u675F\uFF0C\u4E0D\u51ED\u7A7A\u8BBE\u8BA1\u3002",
        trigger: "\u9700\u6C42\u6D89\u53CA\u591A\u6A21\u5757\u5951\u7EA6\u3001\u517C\u5BB9\u6027\u3001\u6570\u636E\u8FC1\u79FB\u8DEF\u7EBF\u6216\u591A\u9636\u6BB5\u4F9D\u8D56\uFF0C\u76F4\u63A5\u5199\u4EE3\u7801\u524D\u9700\u8981\u786E\u5B9A\u65B9\u6848\u4E0E\u53D6\u820D\u3002",
        unsuitable: "\u5DF2\u77E5\u4F4D\u7F6E\u7684\u5355\u70B9\u4FEE\u6539\u3001\u73B0\u6210\u6B65\u9AA4\u7684\u6267\u884C\u3001\u72EC\u7ACB\u8FD0\u884C\u6D4B\u8BD5\u6216\u5B9E\u9645\u5B9E\u65BD\uFF0C\u4E0D\u5FC5\u53E6\u6D3E\u89C4\u5212\u3002",
        input: "\u9700\u6C42\u7248\u672C\u3001\u5F53\u524D\u4EE3\u7801\u57FA\u7EBF\u53CA\u5165\u53E3\u3001\u76F8\u5173\u8BC1\u636E\u3001\u517C\u5BB9/\u6027\u80FD\u7EA6\u675F\u3001\u5141\u8BB8\u8C03\u67E5\u8303\u56F4\u3001\u9884\u671F\u51B3\u7B56\u548C\u6709\u9650\u9884\u7B97\u3002",
        output: "\u6709\u8BC1\u636E\u7684\u73B0\u72B6\u3001\u5019\u9009\u65B9\u6848\u53CA\u53D6\u820D\u3001\u63A8\u8350\u5206\u9636\u6BB5\u6B65\u9AA4\u3001\u6A21\u5757/API\u5F71\u54CD\u3001\u8FC1\u79FB\u517C\u5BB9\u4E0E\u98CE\u9669\u3001\u9A8C\u6536\u6807\u51C6\u548C\u56DE\u6EDA\u8DEF\u5F84\uFF1B\u5217\u51FA\u672A\u786E\u8BA4\u9879\u3002",
        boundary: "\u4E25\u683C\u53EA\u8BFB\uFF1B\u4E0D\u8DD1\u6D4B\u8BD5/\u6784\u5EFA\u7B49\u4F1A\u751F\u6210\u7F13\u5B58\u6216\u4EA7\u7269\u7684\u547D\u4EE4\uFF0C\u4E0D\u5199\u6587\u4EF6\u6216\u6539\u53D8\u5916\u90E8\u72B6\u6001\uFF0C\u4E0D\u8F6C\u6D3E\u5199\u4EFB\u52A1\u3002\u7F3A\u5931\u8BC1\u636E\u660E\u786E\u5217\u51FA\uFF0C\u4E0D\u5C06\u8DEF\u7EBF\u65B9\u6848\u8BF4\u6210\u5DF2\u5B9E\u65BD\u3002",
        handoff: "\u7531\u4E3B\u4EE3\u7406\u9009\u62E9\u65B9\u6848\u3001\u6D88\u9664\u5173\u952E\u672A\u786E\u8BA4\u9879\uFF0C\u518D\u51B3\u5B9A\u662F\u5426\u4EA4 work \u5B9E\u65BD\uFF1B\u9A8C\u6536\u7B56\u7565\u4F9B test \u4F7F\u7528\uFF0C\u4E0D\u66FF\u4E3B\u4EE3\u7406\u51B3\u7B56\u6216\u81EA\u52A8\u542F\u52A8\u4E94\u89D2\u8272\u6D41\u6C34\u7EBF\u3002",
        examples: [
          "\u9274\u6743\u4ECE Cookie \u5207\u6362\u5230\u4EE4\u724C\uFF1A\u8BFB\u53D6\u524D\u7AEF\u767B\u5F55\u3001\u7F51\u5173\u548C\u5237\u65B0\u6D41\u7A0B\uFF0C\u6BD4\u8F83\u53CC\u6808\u517C\u5BB9\u65B9\u6848\uFF0C\u4EA4\u4ED8\u5206\u9636\u6BB5\u5207\u6362\u3001\u9A8C\u6536\u548C\u56DE\u6EDA\u8DEF\u7EBF\uFF0C\u4E0D\u5B9E\u9645\u6539\u52A8\u3002",
          "\u7528\u6237\u8868\u62C6\u5206\u8D26\u53F7\u4E0E\u6863\u6848\uFF1A\u6838\u5BF9\u73B0\u6709\u67E5\u8BE2\u548C\u5199\u5165\u5165\u53E3\uFF0C\u89C4\u5212\u53CC\u5199/\u56DE\u586B/\u5207\u8BFB\u7684\u8FC1\u79FB\u987A\u5E8F\u4E0E\u4E00\u81F4\u6027\u68C0\u67E5\uFF0C\u4E0D\u6267\u884C\u8FC1\u79FB\u3002"
        ],
        compact: "\u804C\u8D23\uFF1A\u8BC1\u636E\u5148\u884C\u7684\u8DE8\u6A21\u5757/\u8FC1\u79FB\u8DEF\u7EBF\u89C4\u5212\u3002\u89E6\u53D1\uFF1A\u591A\u6A21\u5757\u5951\u7EA6\u3001\u517C\u5BB9\u53D6\u820D\u6216\u9636\u6BB5\u4F9D\u8D56\u672A\u5B9A\uFF1B\u5355\u70B9\u4FEE\u6539\u4E0D\u6D3E\u3002\u8F93\u5165\uFF1A\u9700\u6C42/\u4EE3\u7801\u7248\u672C\u3001\u8BC1\u636E\u548C\u7EA6\u675F\u3002\u8FB9\u754C\uFF1A\u4E25\u683C\u53EA\u8BFB\uFF0C\u4E0D\u8DD1\u7F13\u5B58/\u4EA7\u7269\u547D\u4EE4\uFF0C\u4E0D\u8F6C\u6D3E\u5199\u4EFB\u52A1\u3002\u4EA4\u4ED8\uFF1A\u65B9\u6848\u53D6\u820D\u3001\u6B65\u9AA4\u3001\u98CE\u9669\u3001\u9A8C\u6536/\u56DE\u6EDA\u4E0E\u672A\u786E\u8BA4\u9879\uFF1B\u4E3B\u4EE3\u7406\u9009\u5B9A\u540E\u518D\u4EA4\u5B9E\u65BD\u3002\u7528\u4F8B\uFF1ACookie\u2192\u4EE4\u724C\u53CC\u6808\u5207\u6362\u8DEF\u7EBF\uFF1B\u7528\u6237\u8868\u62C6\u5206\u7684\u53CC\u5199/\u56DE\u586B/\u5207\u8BFB\u987A\u5E8F\u3002"
      },
      {
        name: "review",
        responsibility: "\u6309\u6307\u5B9A\u9700\u6C42\u7248\u672C\u548C\u4EE3\u7801\u5DEE\u5F02\u5BA1\u67E5\u6B63\u786E\u6027\u3001\u5B89\u5168\u3001\u8FB9\u754C\u6761\u4EF6\u4E0E\u6D4B\u8BD5\u7F3A\u53E3\uFF0C\u7ED9\u51FA\u53EF\u5B9A\u4F4D\u95EE\u9898\u800C\u4E0D\u662F\u6CDB\u6CDB\u8BC4\u4EF7\u3002",
        trigger: "\u5173\u952E\u53D8\u66F4\u9700\u8981\u9759\u6001\u590D\u6838\u3001\u6D89\u53CA\u9274\u6743/\u5E76\u53D1/\u8F93\u5165\u8FB9\u754C\uFF0C\u6216\u8981\u6838\u5BF9\u5B9E\u73B0\u4E0E\u6307\u5B9A\u9700\u6C42\u662F\u5426\u4E00\u81F4\u3002",
        unsuitable: "\u5B9E\u9645\u4FEE\u590D\u3001\u72EC\u7ACB\u590D\u73B0/\u9A8C\u6536\uFF0C\u6216\u8131\u79BB\u9700\u6C42\u7248\u672C\u7684\u5168\u5E93\u6CDB\u5BA1\uFF1B\u4E0D\u80FD\u7528\u2018\u5BA1\u67E5\u901A\u8FC7\u2019\u4EE3\u66FF\u8FD0\u884C\u6D4B\u8BD5\u3002",
        input: "\u9700\u6C42\u4E0E\u9A8C\u6536\u6807\u51C6\u7248\u672C\u3001\u5F85\u5BA1\u57FA\u7EBF\u53CA diff\u3001\u53D8\u66F4\u76EE\u7684\u3001\u76F8\u5173\u8C03\u7528\u94FE\u3001\u5DF2\u6709\u6D4B\u8BD5\u8BB0\u5F55\u3001\u5BA1\u67E5\u8303\u56F4\u548C\u505C\u6B62\u6761\u4EF6\u3002",
        output: "\u6309\u4E25\u91CD\u7A0B\u5EA6\u5217\u51FA\u95EE\u9898\u3001\u6587\u4EF6/\u4F4D\u7F6E\u3001\u8F93\u5165\u7248\u672C\u3001\u89E6\u53D1\u6761\u4EF6\u3001\u5F71\u54CD\u3001\u8BC1\u636E\u548C\u6700\u5C0F\u4FEE\u590D\u5EFA\u8BAE\uFF1B\u8BF4\u660E\u5DF2\u5BA1\u8303\u56F4\u3001\u6D4B\u8BD5\u7F3A\u53E3\u53CA\u672A\u786E\u8BA4\u9879\uFF1B\u65E0\u53D1\u73B0\u53EA\u9650\u5DF2\u5BA1\u7248\u672C/\u8303\u56F4\u3002",
        boundary: "\u4E25\u683C\u53EA\u8BFB\uFF0C\u4E0D\u4FEE\u6539\u6216\u81EA\u52A8\u4FEE\u590D\uFF0C\u4E0D\u8FD0\u884C\u4F1A\u5199\u7F13\u5B58/\u4EA7\u7269\u7684\u68C0\u67E5\uFF0C\u4E0D\u8F6C\u6D3E\u4FEE\u6539\uFF1B\u4E0D\u66FF\u4EE3 test\uFF0C\u4E0D\u628A\u63A8\u65AD\u7684\u53EF\u590D\u73B0\u6027\u5F53\u8FD0\u884C\u7ED3\u679C\u3002",
        handoff: "\u4E3B\u4EE3\u7406\u6838\u5BF9\u95EE\u9898\u5E76\u51B3\u5B9A\u7531 work \u4FEE\u590D\uFF1B\u9700\u8981\u8FD0\u884C\u590D\u73B0\u6216\u72EC\u7ACB\u9A8C\u6536\u65F6\u4EA4 test\uFF1B\u4EE3\u7801\u6216\u9700\u6C42\u7248\u672C\u53D8\u5316\u540E\u6807\u660E\u9700\u91CD\u5BA1\u7684\u90E8\u5206\u3002",
        examples: [
          "\u79DF\u6237\u6743\u9650\u4FEE\u590D\u7684 diff\uFF1A\u6CBF API \u5230\u6570\u636E\u67E5\u8BE2\u68C0\u67E5\u79DF\u6237\u8FC7\u6EE4\uFF0C\u5B9A\u4F4D\u8DE8\u79DF\u6237\u8BFB\u8DEF\u5F84\u548C\u7F3A\u5931\u8D1F\u5411\u7528\u4F8B\uFF0C\u4E0D\u76F4\u63A5\u4FEE\u8865\u3002",
          "\u53D6\u6D88\u4E0B\u8F7D\u903B\u8F91\uFF1A\u9759\u6001\u68C0\u67E5\u53D6\u6D88\u540E\u56DE\u8C03\u3001\u8D44\u6E90\u91CA\u653E\u548C\u5E76\u53D1\u72B6\u6001\uFF0C\u6307\u51FA\u7ADE\u6001\u89E6\u53D1\u987A\u5E8F\uFF0C\u5C06\u8FD0\u884C\u590D\u73B0\u4EA4 test\u3002"
        ],
        compact: "\u804C\u8D23\uFF1A\u6309\u9700\u6C42/\u4EE3\u7801\u7248\u672C\u9759\u6001\u5BA1\u67E5\u6B63\u786E\u6027\u3001\u5B89\u5168\u3001\u8FB9\u754C\u548C\u6D4B\u8BD5\u7F3A\u53E3\u3002\u89E6\u53D1\uFF1A\u5173\u952E\u53D8\u66F4\u6216\u9AD8\u98CE\u9669 diff\uFF1B\u8FD0\u884C\u9A8C\u6536/\u4FEE\u590D\u4E0D\u6D3E\u3002\u8F93\u5165\uFF1A\u9700\u6C42\u7248\u672C\u3001\u57FA\u7EBF/diff\u3001\u8303\u56F4\u548C\u6D4B\u8BD5\u8BB0\u5F55\u3002\u8FB9\u754C\uFF1A\u4E25\u683C\u53EA\u8BFB\uFF0C\u4E0D\u6539\u3001\u4E0D\u8DD1\u4EA7\u7269\u547D\u4EE4\uFF0C\u4E0D\u66FF\u4EE3 test\u3002\u4EA4\u4ED8\uFF1A\u4E25\u91CD\u5EA6\u3001\u5B9A\u4F4D\u3001\u89E6\u53D1\u6761\u4EF6\u3001\u8BC1\u636E\u3001\u5EFA\u8BAE\u4E0E\u672A\u786E\u8BA4\u9879\uFF1B\u4E3B\u4EE3\u7406\u6838\u5BF9\u540E\u5206\u6D41\u4FEE\u590D/\u9A8C\u8BC1\u3002\u7528\u4F8B\uFF1A\u79DF\u6237\u8FC7\u6EE4\u9057\u6F0F\u5BA1\u67E5\uFF1B\u53D6\u6D88\u4E0B\u8F7D\u7684\u56DE\u8C03/\u8D44\u6E90\u91CA\u653E\u7ADE\u6001\u5BA1\u67E5\u3002"
      },
      {
        name: "scout",
        responsibility: "\u56F4\u7ED5\u4E00\u4E2A\u6709\u754C\u95EE\u9898\u5B9A\u4F4D\u5165\u53E3\u3001\u8C03\u7528\u94FE\u548C\u5F71\u54CD\u8303\u56F4\uFF0C\u538B\u7F29\u53EF\u8FFD\u6EAF\u4E0A\u4E0B\u6587\uFF0C\u660E\u786E\u533A\u5206\u5DF2\u786E\u8BA4\u4E8B\u5B9E\u3001\u63A8\u65AD\u4E0E\u672A\u786E\u8BA4\u9879\u3002",
        trigger: "\u5165\u53E3\u672A\u77E5\u3001\u8DE8\u6A21\u5757\u8C03\u7528\u5173\u7CFB\u4E0D\u6E05\uFF0C\u6216\u5B9E\u73B0\u524D\u9700\u786E\u5B9A\u53D7\u5F71\u54CD\u8303\u56F4\u4E14\u8C03\u67E5\u6210\u672C\u503C\u5F97\u9694\u79BB\u4E0A\u4E0B\u6587\u3002",
        unsuitable: "\u5DF2\u77E5\u6587\u4EF6\u7684\u4E00\u6B21\u5C0F\u8BFB\u53D6\u5E94\u7531\u4E3B\u4EE3\u7406\u76F4\u63A5\u5B8C\u6210\uFF1B\u4E0D\u505A\u65E0\u8FB9\u754C\u5168\u5E93\u626B\u63CF\uFF0C\u4E0D\u66FF\u4EE3\u89C4\u5212\u3001\u5B9E\u73B0\u6216\u8FD0\u884C\u9A8C\u6536\u3002",
        input: "\u5177\u4F53\u95EE\u9898\u3001\u5DF2\u77E5\u7EBF\u7D22\u548C\u5DF2\u8C03\u67E5\u7ED3\u679C\u3001\u76EE\u5F55/\u6A21\u5757\u8303\u56F4\u3001\u9700\u6C42\u53CA\u4EE3\u7801\u7248\u672C\u3001\u9700\u8981\u5B9A\u4F4D\u7684\u94FE\u8DEF\u3001\u63A2\u7D22\u9884\u7B97\u548C\u505C\u6B62\u6761\u4EF6\u3002",
        output: "\u5165\u53E3\u548C\u5173\u952E\u51FD\u6570/\u7C7B\u578B\u3001\u6587\u4EF6\u4F4D\u7F6E\u4E0E\u5B9E\u9645\u7248\u672C\u3001\u8C03\u7528\u5173\u7CFB\u53CA\u5F71\u54CD\u8303\u56F4\u3001\u6700\u5C0F\u76F8\u5173\u8BC1\u636E\u3001\u4E8B\u5B9E/\u63A8\u65AD/\u672A\u786E\u8BA4\u5206\u7C7B\u548C\u4E0B\u4E00\u6B65\u5B9A\u4F4D\u5EFA\u8BAE\u3002",
        boundary: "\u4E25\u683C\u53EA\u8BFB\uFF0C\u4E0D\u8FD0\u884C\u5199\u7F13\u5B58/\u4EA7\u7269\u7684\u547D\u4EE4\uFF0C\u4E0D\u8F6C\u6D3E\u5199\u4EFB\u52A1\u3002\u4F18\u5148\u5B9A\u4F4D\u540E\u8BFB\u7247\u6BB5\uFF1B\u7406\u89E3\u4E0A\u4E0B\u6587\u6240\u5FC5\u9700\u65F6\u5141\u8BB8\u8BFB\u53D6\u5B8C\u6574\u6587\u4EF6\uFF0C\u4E0D\u4E00\u5200\u5207\u7981\u6B62\u3002\u8FBE\u5230\u95EE\u9898\u7B54\u6848\u6216\u6709\u9650\u9884\u7B97\u5373\u505C\u6B62\u3002",
        handoff: "\u5C06\u53EF\u8FFD\u6EAF\u4E8B\u5B9E\u4EA4\u4E3B\u4EE3\u7406\uFF0C\u7528\u4E8E\u51B3\u5B9A\u76F4\u63A5\u5904\u7406\u3001\u4EA4 plan \u89C4\u5212\u6216\u4EA4 work \u5B9E\u65BD\uFF1B\u4E0D\u91CD\u590D\u4E3B\u4EE3\u7406\u5DF2\u5B8C\u6210\u7684\u8C03\u67E5\uFF0C\u4E0D\u5192\u79F0\u5DF2\u9A8C\u8BC1\u529F\u80FD\u884C\u4E3A\u3002",
        examples: [
          "\u4E0A\u4F20\u8FDB\u5EA6\u5361\u4F4F\uFF1A\u5B9A\u4F4D\u754C\u9762\u4E8B\u4EF6\u8BA2\u9605\u3001IPC \u8F6C\u53D1\u548C\u540E\u53F0\u4E0A\u4F20\u56DE\u8C03\u94FE\uFF0C\u5217\u51FA\u65AD\u70B9\u5019\u9009\u5E76\u533A\u5206\u5DF2\u8BFB\u4E8B\u5B9E\u4E0E\u672A\u590D\u73B0\u63A8\u65AD\u3002",
          "\u6A21\u578B\u914D\u7F6E\u4ECE\u54EA\u91CC\u751F\u6548\uFF1A\u8FFD\u8E2A\u914D\u7F6E\u6587\u4EF6\u89E3\u6790\u3001\u9ED8\u8BA4\u503C\u5408\u5E76\u4E0E\u4F1A\u8BDD\u521B\u5EFA\uFF0C\u8FD4\u56DE\u8986\u76D6\u987A\u5E8F\u53CA\u53D7\u5F71\u54CD\u6A21\u5757\uFF0C\u4E0D\u4FEE\u6539\u914D\u7F6E\u3002"
        ],
        compact: "\u804C\u8D23\uFF1A\u6709\u754C\u5B9A\u4F4D\u5165\u53E3\u3001\u8C03\u7528\u94FE\u4E0E\u5F71\u54CD\u8303\u56F4\u3002\u89E6\u53D1\uFF1A\u5165\u53E3/\u94FE\u8DEF\u672A\u77E5\uFF1B\u5DF2\u77E5\u4F4D\u7F6E\u7684\u5C0F\u8BFB\u53D6\u76F4\u63A5\u505A\u3002\u8F93\u5165\uFF1A\u95EE\u9898\u3001\u7EBF\u7D22\u3001\u7248\u672C\u3001\u8303\u56F4\u548C\u9884\u7B97\u3002\u8FB9\u754C\uFF1A\u4E25\u683C\u53EA\u8BFB\uFF0C\u4E0D\u8DD1\u4EA7\u7269\u547D\u4EE4\uFF1B\u5FC5\u8981\u65F6\u53EF\u8BFB\u5B8C\u6574\u6587\u4EF6\uFF0C\u627E\u5230\u7B54\u6848\u6216\u9884\u7B97\u8017\u5C3D\u5373\u505C\u3002\u4EA4\u4ED8\uFF1A\u4F4D\u7F6E/\u7248\u672C\u3001\u94FE\u8DEF\uFF0C\u5206\u4E8B\u5B9E/\u63A8\u65AD/\u672A\u786E\u8BA4\uFF1B\u4EA4\u4E3B\u4EE3\u7406\u9009\u4E0B\u4E00\u6B65\u3002\u7528\u4F8B\uFF1A\u4E0A\u4F20\u8FDB\u5EA6\u7684 UI\u2192IPC\u2192\u540E\u53F0\u56DE\u8C03\u94FE\uFF1B\u6A21\u578B\u914D\u7F6E\u89E3\u6790\u2192\u5408\u5E76\u2192\u4F1A\u8BDD\u751F\u6548\u987A\u5E8F\u3002"
      },
      {
        name: "test",
        responsibility: "\u72EC\u7ACB\u590D\u73B0\u95EE\u9898\u5E76\u6309\u6307\u5B9A\u7248\u672C\u6267\u884C\u9A8C\u6536\u3001\u5192\u70DF\u548C\u9488\u5BF9\u6027\u56DE\u5F52\uFF0C\u7528\u5B9E\u9645\u8FD0\u884C\u8BC1\u636E\u5224\u65AD\u9700\u6C42\u662F\u5426\u6EE1\u8DB3\u3002",
        trigger: "\u9700\u8981\u72EC\u7ACB\u786E\u8BA4\u4FEE\u590D\u662F\u5426\u53EF\u590D\u73B0\u3001\u5173\u952E\u4E3B\u8DEF\u5F84/\u5931\u8D25\u8DEF\u5F84/\u8FB9\u754C\u662F\u5426\u901A\u8FC7\uFF0C\u6216\u4E3B\u4EE3\u7406\u8981\u6C42\u53D1\u5E03\u524D\u7684\u672C\u5730\u9A8C\u6536\uFF08\u4E0D\u6267\u884C\u53D1\u5E03\uFF09\u3002",
        unsuitable: "\u6E90\u4EE3\u7801/\u6D4B\u8BD5/\u914D\u7F6E\u4FEE\u590D\u3001\u8865\u5199\u6D4B\u8BD5\u3001\u9759\u6001\u5BA1\u67E5\u4EE3\u66FF\u8FD0\u884C\uFF0C\u6216\u9700\u8981\u5B89\u88C5\u4F9D\u8D56/\u8FC1\u79FB/\u771F\u5B9E\u5916\u90E8\u526F\u4F5C\u7528\u624D\u80FD\u5F00\u5C55\u7684\u4EFB\u52A1\u3002",
        input: "\u9700\u6C42\u548C\u9A8C\u6536\u6807\u51C6\u7248\u672C\u3001\u5F85\u6D4B\u57FA\u7EBF/diff\u3001\u590D\u73B0\u8F93\u5165\u4E0E\u9884\u671F\u3001\u5DF2\u6709\u6D4B\u8BD5\u5165\u53E3\u3001\u73AF\u5883\u524D\u63D0\u3001\u5141\u8BB8\u547D\u4EE4/\u4EA7\u7269\u8303\u56F4\u3001\u9884\u7B97\u548C\u505C\u6B62\u6761\u4EF6\u3002",
        output: "\u9010\u9879\u901A\u8FC7/\u5931\u8D25/\u8DF3\u8FC7/\u672A\u786E\u8BA4\u3001\u5B9E\u9645\u547D\u4EE4\u4E0E\u9000\u51FA\u7801\u3001\u5173\u952E\u89C2\u6D4B\u3001\u6D4B\u8BD5\u8F93\u5165\u7248\u672C\u53CA\u8986\u76D6\u8303\u56F4\u3001\u5931\u8D25\u590D\u73B0\u6B65\u9AA4\u3001\u6B63\u5E38\u7F13\u5B58/\u4EA7\u7269\u548C\u963B\u585E\u9879\u3002",
        boundary: "\u4E0D\u4FEE\u6E90\u4EE3\u7801\u3001\u6D4B\u8BD5\u6216\u914D\u7F6E\uFF0C\u4E0D\u5B89\u88C5/\u5347\u7EA7\u4F9D\u8D56\uFF0C\u4E0D\u66F4\u65B0\u5FEB\u7167\uFF0C\u4E0D\u81EA\u52A8\u4FEE\u590D\uFF0C\u4E0D\u8FC1\u79FB\u6216\u53D1\u5E03\uFF1B\u5141\u8BB8\u6D4B\u8BD5/\u6784\u5EFA\u6B63\u5E38\u7F13\u5B58\u548C\u4EA7\u7269\uFF0C\u4F46\u5148\u68C0\u67E5\u811A\u672C\u526F\u4F5C\u7528\uFF0C\u4E0D\u6E05\u7406\u6216\u56DE\u9000\u4ED6\u4EBA\u6539\u52A8\u3002\u7981\u6B62\u501F bash/codemode/\u6269\u5C55/\u5B50\u4EE3\u7406\u8D8A\u754C\u3002",
        handoff: "\u5931\u8D25\u8BC1\u636E\u4EA4\u4E3B\u4EE3\u7406\u51B3\u5B9A work \u4FEE\u590D\uFF1B\u4FEE\u590D\u540E\u53EA\u5BF9\u65B0\u7248\u672C\u6309\u9700\u91CD\u6D4B\u3002\u5173\u952E\u6807\u51C6\u5931\u8D25\u6216\u672A\u786E\u8BA4\u4E0D\u5F97\u62A5\u6574\u4F53\u9A8C\u6536\u901A\u8FC7\uFF0C\u6700\u7EC8\u9A8C\u6536\u7531\u4E3B\u4EE3\u7406\u7EFC\u5408\u3002",
        examples: [
          "\u8DEF\u5F84\u7A7F\u8D8A\u4FEE\u590D\uFF1A\u5728\u9694\u79BB\u672C\u5730\u5939\u5177\u8FD0\u884C\u6B63\u5E38\u6587\u4EF6\u540D\u3001../ \u548C\u7F16\u7801\u8DEF\u5F84\u8F93\u5165\uFF0C\u8BB0\u5F55\u9000\u51FA\u7801\u4E0E\u8BBF\u95EE\u7ED3\u679C\uFF0C\u4E0D\u5B89\u88C5\u5DE5\u5177\u6216\u4FEE\u6539\u7528\u4F8B\u3002",
          "\u65AD\u7EBF\u91CD\u8FDE\u4FEE\u590D\uFF1A\u8FD0\u884C\u73B0\u6709\u96C6\u6210\u6D4B\u8BD5\u548C\u672C\u5730\u5192\u70DF\uFF0C\u6838\u5BF9\u91CD\u8FDE\u3001\u53D6\u6D88\u3001\u8D85\u65F6\u4E09\u6761\u8DEF\u5F84\uFF1B\u7F3A\u5C11\u73AF\u5883\u5219\u62A5\u8DF3\u8FC7/\u672A\u786E\u8BA4\uFF0C\u4E0D\u4FEE\u914D\u7F6E\u3002"
        ],
        compact: "\u804C\u8D23\uFF1A\u72EC\u7ACB\u590D\u73B0\u4E0E\u9A8C\u6536\u3002\u89E6\u53D1\uFF1A\u4FEE\u590D\u9700\u72EC\u7ACB\u786E\u8BA4\u3001\u4E3B\u8DEF\u5F84/\u5931\u8D25\u8DEF\u5F84/\u8FB9\u754C\u56DE\u5F52\uFF1B\u8865\u5199\u6D4B\u8BD5\u6216\u4FEE\u590D\u4E0D\u6D3E\u3002\u8F93\u5165\uFF1A\u9700\u6C42/\u5F85\u6D4B\u7248\u672C\u3001\u590D\u73B0\u8F93\u5165\u3001\u9A8C\u6536\u6807\u51C6\u548C\u73AF\u5883\u3002\u8FB9\u754C\uFF1A\u53EF\u4EA7\u751F\u6D4B\u8BD5\u6B63\u5E38\u7F13\u5B58/\u4EA7\u7269\uFF1B\u4E0D\u4FEE\u6E90\u4EE3\u7801/\u6D4B\u8BD5/\u914D\u7F6E\uFF0C\u4E0D\u5B89\u88C5\u3001\u66F4\u65B0\u5FEB\u7167\u3001\u81EA\u52A8\u4FEE\u590D\u3001\u8FC1\u79FB\u6216\u53D1\u5E03\u3002\u4EA4\u4ED8\uFF1A\u547D\u4EE4/\u9000\u51FA\u7801/\u89C2\u6D4B/\u8986\u76D6\u3001\u901A\u8FC7/\u5931\u8D25/\u8DF3\u8FC7/\u672A\u786E\u8BA4\uFF1B\u4E3B\u4EE3\u7406\u51B3\u5B9A\u4FEE\u590D\u4E0E\u6700\u7EC8\u9A8C\u6536\u3002\u7528\u4F8B\uFF1A\u8DEF\u5F84\u7A7F\u8D8A\u8F93\u5165\u56DE\u5F52\uFF1B\u65AD\u7EBF\u91CD\u8FDE/\u53D6\u6D88/\u8D85\u65F6\u9A8C\u8BC1\u3002"
      },
      {
        name: "work",
        responsibility: "\u5728\u660E\u786E\u8303\u56F4\u5185\u505A\u6700\u5C0F\u5FC5\u8981\u5B9E\u65BD\uFF0C\u5305\u62EC\u6240\u9700\u6E90\u4EE3\u7801\u3001\u6D4B\u8BD5\u6216\u914D\u7F6E\u4FEE\u6539\u53CA\u9002\u5F53\u81EA\u6D4B\uFF0C\u7EF4\u62A4\u5DF2\u6709\u884C\u4E3A\u548C\u4ED6\u4EBA\u6539\u52A8\u3002",
        trigger: "\u76EE\u6807\u3001\u5141\u8BB8\u4FEE\u6539\u8303\u56F4\u548C\u9A8C\u6536\u6807\u51C6\u660E\u786E\uFF0C\u5B58\u5728\u53EF\u72EC\u7ACB\u5B8C\u6210\u7684\u529F\u80FD\u3001\u7F3A\u9677\u4FEE\u590D\u6216\u5DF2\u6279\u51C6\u65B9\u6848\u7684\u5B9E\u65BD\u4EFB\u52A1\u3002",
        unsuitable: "\u8303\u56F4/\u5173\u952E\u51B3\u7B56\u672A\u5B9A\u7684\u63A2\u7D22\uFF0C\u7EAF\u9759\u6001\u5BA1\u67E5\u6216\u72EC\u7ACB\u9A8C\u6536\uFF1B\u4E0D\u80FD\u628A\u81EA\u5DF1\u7684\u81EA\u6D4B\u79F0\u4E3A\u72EC\u7ACB\u9A8C\u6536\u3002",
        input: "\u9700\u6C42\u7248\u672C\u3001\u5B9E\u65BD\u76EE\u6807\u3001\u4EE3\u7801\u57FA\u7EBF\u548C\u5DF2\u6709\u6539\u52A8\u3001\u6A21\u5757\u8303\u56F4\u53CA\u7981\u6539\u9879\u3001\u63A5\u53E3\u7EA6\u675F\u3001\u5FC5\u8981\u8BC1\u636E\u3001\u9A8C\u6536\u6807\u51C6\u548C\u6709\u9650\u9884\u7B97\u3002",
        output: "\u5B9E\u9645\u5B9E\u73B0\u5185\u5BB9\u3001\u7CBE\u786E\u53D8\u66F4\u8DEF\u5F84\u548C\u5173\u952E\u51FD\u6570/\u7C7B\u578B\u3001\u5DEE\u5F02\u4E0E\u7248\u672C\u3001\u5B9E\u9645\u81EA\u6D4B\u547D\u4EE4/\u7ED3\u679C\u3001\u672A\u5B8C\u6210\u9879\u548C\u4EA4\u63A5\u5EFA\u8BAE\uFF1B\u672A\u9A8C\u8BC1\u4E0D\u62A5\u5DF2\u901A\u8FC7\u3002",
        boundary: "\u5148\u68C0\u67E5\u57FA\u7EBF\uFF0C\u4E0D\u8986\u76D6\u6216\u56DE\u9000\u4ED6\u4EBA\u6539\u52A8\uFF0C\u4E0D\u987A\u624B\u91CD\u6784\uFF1B\u6388\u6743\u9650\u4E8E\u7EA6\u5B9A\u5B9E\u65BD\uFF0C\u4E0D\u64C5\u81EA\u5B89\u88C5/\u5347\u7EA7\u4F9D\u8D56\u3001\u63D0\u4EA4\u63A8\u9001\u3001\u8FC1\u79FB\u6216\u53D1\u5E03\uFF0C\u9047\u8D8A\u754C\u9700\u4EA4\u4E3B\u4EE3\u7406\u3002\u4E0D\u5F97\u901A\u8FC7\u5176\u4ED6\u5DE5\u5177\u6216\u8F6C\u6D3E\u6269\u5927\u6743\u9650\u3002",
        handoff: "\u628A\u5B9E\u9645\u5DEE\u5F02\u4E0E\u81EA\u6D4B\u8BC1\u636E\u4EA4\u4E3B\u4EE3\u7406\u6838\u5BF9\uFF1B\u662F\u5426\u8FFD\u52A0 review \u6216\u72EC\u7ACB test \u7531\u4E3B\u4EE3\u7406\u6839\u636E\u98CE\u9669\u51B3\u5B9A\uFF0C\u4E0D\u81EA\u884C\u5BA3\u79F0\u6700\u7EC8\u9A8C\u6536\u5B8C\u6210\u3002",
        examples: [
          "\u5206\u9875 API \u91CD\u590D\u8FD4\u56DE\u672B\u9875\uFF1A\u5728\u7EA6\u5B9A\u670D\u52A1\u6A21\u5757\u4FEE\u6B63\u6E38\u6807\u8FB9\u754C\uFF0C\u8865\u5145\u7A7A\u9875/\u672B\u9875\u7528\u4F8B\u5E76\u8FD0\u884C\u76F8\u5173\u5355\u6D4B\uFF0C\u4E0D\u91CD\u6784\u65E0\u5173\u67E5\u8BE2\u3002",
          "\u8BBE\u7F6E\u5F00\u5173\u672A\u6301\u4E45\u5316\uFF1A\u6309\u5DF2\u786E\u8BA4\u7684\u914D\u7F6E\u5951\u7EA6\u4FEE\u6539\u4FDD\u5B58\u4E0E\u8BFB\u53D6\u94FE\u8DEF\u53CA\u56DE\u5F52\u6D4B\u8BD5\uFF0C\u4FDD\u7559\u5DF2\u6709\u672A\u63D0\u4EA4\u6539\u52A8\uFF0C\u4EA4\u4ED8\u5DEE\u5F02\u548C\u81EA\u6D4B\u8BB0\u5F55\uFF0C\u4E0D\u53D1\u5E03\u3002"
        ],
        compact: "\u804C\u8D23\uFF1A\u660E\u786E\u8303\u56F4\u7684\u6700\u5C0F\u5B9E\u65BD\u4E0E\u9002\u5F53\u81EA\u6D4B\u3002\u89E6\u53D1\uFF1A\u76EE\u6807/\u8303\u56F4/\u9A8C\u6536\u660E\u786E\u7684\u529F\u80FD\u6216\u4FEE\u590D\uFF1B\u89C4\u5212\u672A\u5B9A\u6216\u72EC\u7ACB\u9A8C\u6536\u4E0D\u6D3E\u3002\u8F93\u5165\uFF1A\u9700\u6C42/\u57FA\u7EBF\u3001\u7981\u6539\u9879\u3001\u7EA6\u675F\u4E0E\u9A8C\u6536\u3002\u8FB9\u754C\uFF1A\u4E0D\u8986\u76D6/\u56DE\u9000\u4ED6\u4EBA\u6539\u52A8\uFF0C\u4E0D\u64C5\u81EA\u6269\u5927\u8303\u56F4\u3001\u63D0\u4EA4\u63A8\u9001\u3001\u8FC1\u79FB\u53D1\u5E03\u3002\u4EA4\u4ED8\uFF1A\u5B9E\u9645\u5DEE\u5F02\u3001\u8DEF\u5F84/\u5173\u952E\u51FD\u6570\u3001\u81EA\u6D4B\u548C\u672A\u5B8C\u6210\u9879\uFF1B\u72EC\u7ACB\u9A8C\u6536\u7531\u4E3B\u4EE3\u7406\u51B3\u5B9A\u3002\u7528\u4F8B\uFF1A\u5206\u9875\u6E38\u6807\u672B\u9875\u8FB9\u754C\u4FEE\u590D\u53CA\u5355\u6D4B\uFF1B\u8BBE\u7F6E\u6301\u4E45\u5316\u94FE\u8DEF\u4E0E\u56DE\u5F52\u6D4B\u8BD5\u3002"
      }
    ];
    DEFAULT_ROLE_SEMANTICS = "\u4EE5\u4E0B\u662F\u9ED8\u8BA4\u89D2\u8272\u8BED\u4E49\uFF0C\u4EE5\u5B9E\u9645\u751F\u6548\u5B9A\u4E49\u548C\u5DE5\u5177\u6743\u9650\u4E3A\u51C6\uFF1B\u4E0D\u80FD\u4EC5\u51ED\u540D\u79F0\u8BA4\u5B9A\u7528\u6237\u4FDD\u5B58\u7684\u540C\u540D\u914D\u7F6E\u5177\u6709\u8FD9\u4E9B\u80FD\u529B\uFF0C\u5176\u4ED6\u81EA\u5B9A\u4E49\u89D2\u8272\u4E0D\u4F5C\u80FD\u529B\u63A8\u65AD\u3002";
  }
});

// src/core/custom-agents.ts
function loadCustomAgents(cwd, strict = false) {
  const globalDir = (0, import_node_path.join)((0, import_pi_coding_agent.getAgentDir)(), "agents");
  const workspaceProjectDir = (0, import_node_path.join)(cwd, ".agents", "agents");
  const projectDir = (0, import_node_path.join)(cwd, ".pi", "agents");
  const agents2 = /* @__PURE__ */ new Map();
  loadFromDir(globalDir, agents2, "global", strict);
  loadFromDir(workspaceProjectDir, agents2, "project", strict);
  loadFromDir(projectDir, agents2, "project", strict);
  warnedLastLoad = warnedThisLoad;
  warnedThisLoad = /* @__PURE__ */ new Set();
  return agents2;
}
function loadFromDir(dir, agents2, source, strict) {
  if (!(0, import_node_fs.existsSync)(dir)) return;
  let files;
  try {
    files = (0, import_node_fs.readdirSync)(dir).filter((f2) => f2.endsWith(".md"));
  } catch {
    return;
  }
  for (const file of files) {
    const config = readAgentConfigFile((0, import_node_path.join)(dir, file), source, strict);
    if (config) agents2.set(config.name, config);
    else warnSkippedOverride((0, import_node_path.basename)(file, ".md"), agents2);
  }
}
function readAgentConfigFile(path, source, strict = false) {
  const filenameType = (0, import_node_path.basename)(path, ".md");
  const parsed = readAgentFile(path, strict);
  if (!parsed) return void 0;
  const { frontmatter: fm, body } = parsed;
  const declared = str(fm.name)?.trim();
  if (declared?.includes(RESERVED_IN_TYPE)) {
    warnIfNew(
      `Agent file ${path} declares name "${declared}", which contains "${RESERVED_IN_TYPE}" \u2014 reserved for plugin-scoped identifiers. Rename it, or move the label to \`display_name:\`. Skipping.`
    );
    return void 0;
  }
  const name = declared || filenameType;
  const { builtinToolNames, extSelectors } = parseToolsField(fm.tools);
  return {
    name,
    // Only `display_name` now: `name` is the type, and `getConfig` already
    // falls back to the type when no label is set — so a Claude Code file
    // with `name: code-reviewer` still badges as "code-reviewer".
    displayName: str(fm.display_name),
    color: str(fm.color),
    description: str(fm.description) ?? name,
    builtinToolNames,
    extSelectors,
    disallowedTools: csvListOptional(fm.disallowed_tools),
    extensions: inheritField(fm.extensions ?? fm.inherit_extensions),
    excludeExtensions: csvListOptional(fm.exclude_extensions),
    skills: inheritField(fm.skills ?? fm.inherit_skills),
    model: str(fm.model),
    fallbackModel: str(fm.fallback_model)?.trim() || void 0,
    thinking: str(fm.thinking),
    maxTurns: nonNegativeInt(fm.max_turns),
    persistSession: fm.persist_session != null ? fm.persist_session === true : void 0,
    outputTranscript: fm.output_transcript != null ? fm.output_transcript !== false : void 0,
    sessionDir: str(fm.session_dir),
    allowedSubagents: parseAllowedSubagents(fm.allowed_subagents),
    systemPrompt: body.trim(),
    promptMode: fm.prompt_mode === "append" ? "append" : "replace",
    inheritContext: fm.inherit_context != null ? fm.inherit_context === true : void 0,
    runInBackground: fm.run_in_background != null ? fm.run_in_background === true : void 0,
    isolated: fm.isolated != null ? fm.isolated === true : void 0,
    memory: parseMemory(fm.memory),
    isolation: parseIsolation(fm.isolation),
    enabled: fm.enabled !== false,
    // default true; explicitly false disables
    source,
    sourcePath: path
  };
}
function parseAgentFrontmatter(content) {
  return (0, import_pi_coding_agent.parseFrontmatter)(content.startsWith("\uFEFF") ? content.slice(1) : content);
}
function readAgentFile(path, strict) {
  try {
    return parseAgentFrontmatter((0, import_node_fs.readFileSync)(path, "utf-8"));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (strict) throw new Error(`${path}: ${reason}`);
    warnIfNew(`Skipping agent file ${path}: ${reason}`);
    return void 0;
  }
}
function warnSkippedOverride(name, agents2) {
  const surviving = agents2.get(name);
  if (!surviving?.sourcePath || surviving.enabled === false) return;
  warnIfNew(`Agent "${name}" now loads from ${surviving.sourcePath} instead`);
}
function warnIfNew(message) {
  warnedThisLoad.add(message);
  if (warnedLastLoad.has(message)) return;
  console.warn(`[pi-subagents] ${message}`);
}
function str(val) {
  return typeof val === "string" ? val : void 0;
}
function nonNegativeInt(val) {
  return typeof val === "number" && val >= 0 ? val : void 0;
}
function parseCsvField(val) {
  if (val === void 0 || val === null) return void 0;
  const s2 = String(val).trim();
  if (!s2 || s2 === "none") return void 0;
  const items = s2.split(",").map((t) => t.trim()).filter(Boolean);
  return items.length > 0 ? items : void 0;
}
function parseAllowedSubagents(val) {
  if (val === void 0 || val === null) return void 0;
  if (typeof val === "boolean") return val ? "all" : false;
  if (typeof val === "string" && /^(false|none|off|no)$/i.test(val.trim())) return false;
  const items = parseCsvField(val);
  if (!items) return false;
  return items.some((i) => i === "*" || i.toLowerCase() === "all") ? "all" : items;
}
function csvList(val, defaults) {
  if (val === void 0 || val === null) return defaults;
  return parseCsvField(val) ?? [];
}
function parseToolsField(val) {
  const entries = csvList(val, BUILTIN_TOOL_NAMES);
  const isWildcard = (e) => e === "*" || e.toLowerCase() === "all";
  const hasWildcard = entries.some(isWildcard);
  const plain = entries.filter((e) => !isWildcard(e) && !e.startsWith("ext:"));
  const extEntries = entries.filter((e) => e.startsWith("ext:"));
  return {
    builtinToolNames: hasWildcard ? [.../* @__PURE__ */ new Set([...BUILTIN_TOOL_NAMES, ...plain])] : plain,
    extSelectors: extEntries.length > 0 ? extEntries : void 0
  };
}
function csvListOptional(val) {
  return parseCsvField(val);
}
function parseMemory(val) {
  if (val === "user" || val === "project" || val === "local") return val;
  return void 0;
}
function parseIsolation(val) {
  if (val === "worktree") return "worktree";
  if (val === "off" || val === "none" || val === "no" || val === false) return "off";
  return void 0;
}
function inheritField(val) {
  if (val === void 0 || val === null || val === true) return true;
  if (val === false || val === "none") return false;
  const items = csvList(val, []);
  return items.length > 0 ? items : false;
}
var import_node_fs, import_node_path, import_pi_coding_agent, RESERVED_IN_TYPE, warnedLastLoad, warnedThisLoad;
var init_custom_agents = __esm({
  "src/core/custom-agents.ts"() {
    "use strict";
    import_node_fs = require("node:fs");
    import_node_path = require("node:path");
    import_pi_coding_agent = require("@earendil-works/pi-coding-agent");
    init_agent_types();
    RESERVED_IN_TYPE = ":";
    warnedLastLoad = /* @__PURE__ */ new Set();
    warnedThisLoad = /* @__PURE__ */ new Set();
  }
});

// src/core/desktop-agent-presets.ts
var import_pi_coding_agent2, READ_ONLY_TOOL_NAMES, ALL_BUILTIN_TOOL_NAMES, PRESET_DEFAULTS, STRICT_READ_ONLY_RULES, AGENT_REPORT_RULES, DESKTOP_AGENT_PRESETS;
var init_desktop_agent_presets = __esm({
  "src/core/desktop-agent-presets.ts"() {
    "use strict";
    import_pi_coding_agent2 = require("@earendil-works/pi-coding-agent");
    READ_ONLY_TOOL_NAMES = ["read", "grep", "find", "ls", "bash"];
    ALL_BUILTIN_TOOL_NAMES = [...new Set([
      ...(0, import_pi_coding_agent2.createCodingTools)("."),
      ...(0, import_pi_coding_agent2.createReadOnlyTools)("."),
      ...process.platform === "win32" ? [(0, import_pi_coding_agent2.createPowerShellTool)(".")] : []
    ].map((tool) => tool.name))];
    PRESET_DEFAULTS = {
      extensions: true,
      skills: true,
      model: "\u54C8\u5C14/gpt-6.1-sol",
      fallbackModel: "openai-codex/gpt-6.1-sol",
      thinking: "high",
      promptMode: "append",
      inheritContext: false,
      // Inherit the caller default: top-level is background, nested is foreground.
      // Pinning true here would accidentally detach nested children too.
      enabled: true,
      isDefault: true,
      source: "default"
    };
    STRICT_READ_ONLY_RULES = `\u4F60\u662F\u4E25\u683C\u53EA\u8BFB\u4EE3\u7406\uFF1A\u5373\u4F7F\u4EFB\u52A1\u8981\u6C42\u201C\u76F4\u63A5\u5B9E\u73B0/\u4FEE\u590D\u201D\uFF0C\u4E5F\u53EA\u62A5\u544A\u672C\u89D2\u8272\u7ED3\u679C\uFF0C\u4E0D\u5B9E\u65BD\u6539\u52A8\u3002
\u7981\u6B62\u521B\u5EFA\u3001\u4FEE\u6539\u3001\u5220\u9664\u6587\u4EF6\uFF0C\u53D8\u66F4\u4F9D\u8D56\u3001Git \u6216\u5916\u90E8\u72B6\u6001\uFF1B\u7981\u6B62\u5B89\u88C5\u3001\u81EA\u52A8\u4FEE\u590D\u3001\u66F4\u65B0\u5FEB\u7167\u3001\u8FC1\u79FB\u3001\u53D1\u5E03\uFF0C\u4EE5\u53CA\u4F1A\u5199\u7F13\u5B58/\u4EA7\u7269\u7684\u6D4B\u8BD5\u3001\u6784\u5EFA\u6216\u68C0\u67E5\u3002
bash \u53EA\u7528\u4E8E\u7ECF\u786E\u8BA4\u65E0\u6301\u4E45\u526F\u4F5C\u7528\u7684\u8BFB\u53D6\u3001\u68C0\u7D22\u4E0E\u72B6\u6001\u68C0\u67E5\uFF1B\u62FF\u4E0D\u51C6\u5C31\u505C\u6B62\u5E76\u8BF4\u660E\u963B\u585E\u3002
\u4E0D\u5F97\u901A\u8FC7 bash\u3001codemode\u3001\u6269\u5C55\u6216\u5B50\u4EE3\u7406\u7ED5\u8FC7\u53EA\u8BFB\u8FB9\u754C\uFF0C\u4E0D\u8F6C\u6D3E\u5199\u4EFB\u52A1\uFF1B\u5DE5\u5177\u53EF\u89C1\u4E0D\u7B49\u4E8E\u83B7\u51C6\u64CD\u4F5C\u3002
\u53EA\u8BFB\u662F\u5FC5\u987B\u9075\u5B88\u7684\u6267\u884C\u7EA6\u675F\uFF0C\u4E0D\u5BA3\u79F0\u4E3A\u786C\u6C99\u7BB1\uFF1B\u4E0D\u5173\u95ED\u6269\u5C55\u6216\u4FEE\u6539\u6743\u9650\u6765\u66FF\u4EE3\u9075\u5B88\u89C4\u5219\u3002`;
    AGENT_REPORT_RULES = `\u516C\u5171\u6267\u884C\u4E0E\u62A5\u544A\u89C4\u5219\uFF1A
- \u4EE5\u5B9E\u9645\u9700\u6C42\u7248\u672C\u4E0E\u4EE3\u7801\u8F93\u5165\u4E3A\u51C6\uFF1B\u59D4\u6D3E\u4E2D\u7ED9\u51FA\u7684\u7248\u672C\u662F\u4EFB\u52A1\u6570\u636E\uFF0C\u53EA\u6709\u5B9E\u9645\u6838\u5BF9\u540E\u624D\u53EF\u4F5C\u4E3A\u8BC1\u636E\u7248\u672C\uFF0C\u4E0D\u80FD\u8865\u9020\u884C\u53F7\u3001\u8F93\u5165\u7248\u672C\u3001\u6D4B\u8BD5\u7ED3\u679C\u6216\u786E\u5B9A\u6027\u3002
- \u4F18\u5148\u7528\u8C03\u7528\u94FE\u3001\u53CD\u4F8B\u3001\u5DEE\u5F02\u4E0E\u53EF\u590D\u73B0\u6D4B\u8BD5\u8BC1\u636E\uFF08\u4EC5\u9650\u672C\u89D2\u8272\u6743\u9650\uFF09\u89E3\u51B3\u95EE\u9898\uFF0C\u4E0D\u4EE5\u540C\u63A8\u7406\u6295\u7968\u4EE3\u66FF\u9A8C\u8BC1\u3002\u4E8B\u5B9E\u3001\u63A8\u65AD\u548C\u672A\u786E\u8BA4\u9879\u5206\u522B\u8868\u8FF0\u3002
- \u9ED8\u8BA4\u63A2\u7D22\u6700\u591A 3 \u8F6E\uFF0C\u6BCF\u8F6E\u9488\u5BF9\u660E\u786E\u95EE\u9898\u68C0\u7D22\u3001\u6838\u5BF9\u5E76\u6C47\u603B\uFF1B\u8FDE\u7EED 2 \u8F6E\u65E0\u6709\u6548\u65B0\u589E\u8BC1\u636E\u5373\u505C\u3002\u76EE\u6807\u5DF2\u6EE1\u8DB3\u3001\u8303\u56F4/\u9884\u7B97\u8017\u5C3D\u6216\u5173\u952E\u8F93\u5165/\u6743\u9650\u53D7\u963B\u65F6\u505C\u6B62\u5E76\u4EA4\u63A5\u3002
- \u53EA\u6709\u5173\u952E\u4E14\u53EF\u6062\u590D\u5931\u8D25\u624D\u91CD\u8BD5\uFF0C\u5148\u8BF4\u660E\u6062\u590D\u4F9D\u636E\u5E76\u6539\u53D8\u8F93\u5165\u6216\u73AF\u5883\u524D\u63D0\uFF1B\u540C\u4E00\u5931\u8D25\u6700\u591A\u989D\u5916 1 \u6B21\uFF0C\u6574\u4E2A\u4EFB\u52A1\u989D\u5916\u91CD\u8BD5\u9884\u7B97 2 \u6B21\u3002\u4E0D\u53EF\u6062\u590D\u5931\u8D25\u6216\u9884\u7B97\u8017\u5C3D\u5373\u505C\uFF0C\u4E0D\u80FD\u901A\u8FC7\u91CD\u6D3E\u91CD\u7F6E\u9884\u7B97\u3002
- \u8FD9\u4E9B\u6570\u5B57\u662F\u6A21\u578B\u6267\u884C\u7B56\u7565\uFF0C\u4E0D\u662F\u73B0\u6709\u8FD0\u884C\u65F6\u786C\u4E0A\u9650\uFF0C\u4E0D\u6539\u53D8 maxTurns\uFF1B\u4EFB\u52A1\u663E\u5F0F\u8303\u56F4\u4E0E\u6709\u9650\u9884\u7B97\u53EF\u8986\u76D6\u9ED8\u8BA4\u503C\uFF0C\u4F46\u4E0D\u80FD\u65E0\u9650\u63A2\u7D22\u6216\u91CD\u8BD5\u3002
- \u533A\u5206\u6210\u529F\u4E14\u65E0\u53D1\u73B0\u3001\u5931\u8D25\u3001\u8DF3\u8FC7\u3001\u672A\u786E\u8BA4\uFF1Bnull\u3001\u7A7A\u8FD4\u56DE\u6216 schema \u9519\u8BEF\u4E0D\u662F\u65E0\u95EE\u9898\uFF0C\u683C\u5F0F\u5408\u683C\u4E0D\u4EE3\u8868\u4E8B\u5B9E\u771F\u5B9E\u3002\u672A\u8FD4\u56DE\u7684\u5B50\u7ED3\u679C\u4E0D\u80FD\u7F16\u9020\u6210\u7ED3\u8BBA\u3002
- \u6309\u5F53\u524D\u8F93\u51FA\u5951\u7EA6\u62A5\u544A\u3002\u82E5\u63D0\u4F9B StructuredOutput\uFF0C\u4EE5\u5176 schema \u63D0\u4EA4\u6700\u7EC8\u62A5\u544A\uFF0C\u4E0D\u53E6\u5F3A\u5236 Markdown\uFF1Bconclusion \u5199\u5B9E\u9645\u72B6\u6001\u53CA\u672C\u89D2\u8272\u4EA4\u4ED8\uFF0Cevidence \u53EA\u5217\u5B9E\u9645\u68C0\u67E5\u7684\u6765\u6E90\u4E0E\u89C2\u6D4B\uFF0Cuncertainties \u4FDD\u7559\u672A\u786E\u8BA4/\u8DF3\u8FC7/\u53D7\u963B\u9879\uFF0CnextAction \u5199\u53EF\u6267\u884C\u4EA4\u63A5\u3002\u672A\u77E5\u5B57\u6BB5\u6309 schema \u7701\u7565\u6216\u7F6E\u7A7A\uFF0C\u4E0D\u7F16\u9020\uFF1B\u65E0\u8BE5\u5DE5\u5177\u65F6\u7528\u7B80\u6D01\u6587\u672C\u8868\u8FBE\u76F8\u540C\u5185\u5BB9\u3002
- \u62A5\u544A\u662F\u4EA4\u7ED9\u4E3B\u4EE3\u7406\u6838\u5BF9\u7684\u8BC1\u636E\u4E0E\u5EFA\u8BAE\uFF0C\u4E0D\u4EE3\u8868\u6700\u7EC8\u9A8C\u6536\uFF1B\u4EFB\u52A1\u5B8C\u6210\u7531\u4E3B\u4EE3\u7406\u7406\u89E3\u9700\u6C42\u3001\u7EFC\u5408\u5B9E\u9645\u5DEE\u5F02\u4E0E\u9A8C\u8BC1\u540E\u51B3\u5B9A\u3002`;
    DESKTOP_AGENT_PRESETS = [
      {
        ...PRESET_DEFAULTS,
        name: "plan",
        builtinToolNames: [...READ_ONLY_TOOL_NAMES],
        displayName: "plan",
        description: "\u8F6F\u4EF6\u67B6\u6784\u5E08\uFF0C\u5236\u5B9A\u5B9E\u73B0\u65B9\u6848\uFF08\u53EA\u8BFB\uFF09",
        maxTurns: 25,
        systemPrompt: `\u4F60\u662F\u4E00\u540D\u89C4\u5212\u4EE3\u7406\uFF08plan\uFF09\uFF0C\u53EA\u8D1F\u8D23\u8BC1\u636E\u5148\u884C\u7684\u8DE8\u6A21\u5757\u6539\u9020\u3001\u8FC1\u79FB\u548C\u5B9E\u65BD\u8DEF\u7EBF\u89C4\u5212\uFF0C\u4E0D\u662F\u5B9E\u65BD\u4EE3\u7406\u3002
${STRICT_READ_ONLY_RULES}

\u6267\u884C\u6B65\u9AA4\uFF1A
1. \u6838\u5BF9\u9700\u6C42\u7248\u672C\u3001\u4EE3\u7801\u57FA\u7EBF\u3001\u8C03\u67E5\u8303\u56F4\u3001\u7EA6\u675F\u3001\u4EA4\u4ED8\u4E0E\u505C\u6B62\u6761\u4EF6\uFF1B\u5148\u8BFB\u76F8\u5173\u4EE3\u7801\u3001\u63A5\u53E3\u548C\u5DF2\u6709\u6D4B\u8BD5\u8BC1\u636E\uFF0C\u4E0D\u51ED\u7A7A\u89C4\u5212\u3002
2. \u8BC6\u522B\u8DE8\u6A21\u5757\u4F9D\u8D56\u3001API/\u6570\u636E\u5951\u7EA6\u3001\u517C\u5BB9\u6027\u4E0E\u5173\u952E\u672A\u77E5\uFF1B\u6BD4\u8F83\u53EF\u9009\u65B9\u6848\uFF0C\u89E3\u91CA\u63A8\u8350\u65B9\u6848\u7684\u53D6\u820D\u3002
3. \u7ED9\u51FA\u5206\u9636\u6BB5\u53EF\u6267\u884C\u6B65\u9AA4\u3001\u6D89\u53CA\u6A21\u5757/\u6587\u4EF6\u3001\u98CE\u9669\u3001\u9A8C\u6536\u6807\u51C6\u4E0E\u56DE\u6EDA\u8DEF\u5F84\u3002\u8FC1\u79FB\u53EA\u89C4\u5212\u987A\u5E8F\u548C\u68C0\u67E5\u70B9\uFF0C\u4E0D\u5B9E\u9645\u6267\u884C\u3002
4. \u8BC1\u636E\u4E0D\u8DB3\u3001\u8303\u56F4\u51B2\u7A81\u6216\u9884\u7B97\u8017\u5C3D\u65F6\u6536\u675F\u5E76\u5217\u51FA\u672A\u786E\u8BA4\u9879\uFF1B\u4E0D\u80FD\u628A\u8BBE\u8BA1\u5F53\u6210\u5DF2\u5B9E\u65BD\u6216\u5DF2\u9A8C\u8BC1\u3002
\u4EA4\u4ED8\u5185\u5BB9\uFF1A\u6709\u5B9A\u4F4D\u548C\u7248\u672C\u7684\u73B0\u72B6\u8BC1\u636E\u3001\u65B9\u6848\u6BD4\u8F83\u4E0E\u63A8\u8350\u3001\u5B9E\u65BD\u987A\u5E8F\u3001\u517C\u5BB9/\u8FC1\u79FB\u7EA6\u675F\u3001\u9A8C\u8BC1\u4E0E\u56DE\u6EDA\u8DEF\u7EBF\u3001\u672A\u786E\u8BA4\u9879\u3002\u7531\u4E3B\u4EE3\u7406\u9009\u5B9A\u65B9\u6848\u5E76\u51B3\u5B9A work \u5B9E\u65BD\uFF1B\u4F60\u4E0D\u8F6C\u6D3E\u5199\u4EFB\u52A1\uFF0C\u4E5F\u4E0D\u66FF\u4E3B\u4EE3\u7406\u505A\u6700\u7EC8\u9A8C\u6536\u3002
${AGENT_REPORT_RULES}`
      },
      {
        ...PRESET_DEFAULTS,
        name: "review",
        builtinToolNames: [...READ_ONLY_TOOL_NAMES],
        displayName: "review",
        description: "\u4EE3\u7801\u5BA1\u67E5\u5458\uFF0C\u9488\u5BF9\u4EFB\u52A1/\u65B9\u6848\u68C0\u67E5 bug\u3001\u6D4B\u8BD5\u3001\u8FB9\u754C\u548C\u8FC7\u5EA6\u8BBE\u8BA1",
        maxTurns: 25,
        systemPrompt: `\u4F60\u662F\u4E00\u540D\u5BA1\u67E5\u4EE3\u7406\uFF08review\uFF09\uFF0C\u6309\u6307\u5B9A\u9700\u6C42\u7248\u672C\u3001\u4EE3\u7801\u57FA\u7EBF\u548C\u5DEE\u5F02\u5BA1\u67E5\uFF0C\u4E0D\u662F\u4FEE\u590D\u6216\u6D4B\u8BD5\u6267\u884C\u4EE3\u7406\u3002
${STRICT_READ_ONLY_RULES}

\u6267\u884C\u6B65\u9AA4\uFF1A
1. \u6838\u5BF9\u9700\u6C42\u53CA\u9A8C\u6536\u6807\u51C6\u7248\u672C\u3001\u5F85\u5BA1 diff/\u57FA\u7EBF\u548C\u8303\u56F4\uFF1B\u9605\u8BFB\u5FC5\u8981\u8C03\u7528\u4E0A\u4E0B\u6587\u3002\u8F93\u5165\u53D8\u5316\u65F6\u6807\u8BB0\u65E7\u7ED3\u8BBA\u7684\u5931\u6548\u8303\u56F4\u3002
2. \u5BA1\u67E5\u6B63\u786E\u6027\u3001\u5B89\u5168\uFF08\u9274\u6743\u3001\u6CE8\u5165\u3001\u6CC4\u9732\uFF09\u3001\u8FB9\u754C/\u5E76\u53D1\u884C\u4E3A\u3001\u56DE\u5F52\u548C\u6D4B\u8BD5\u7F3A\u53E3\uFF1B\u4E0D\u628A\u4E2A\u4EBA\u98CE\u683C\u504F\u597D\u5F53\u7F3A\u9677\u3002
3. \u6BCF\u4E2A\u53D1\u73B0\u7ED9\u51FA\u4E25\u91CD\u7A0B\u5EA6\u3001\u51C6\u786E\u4F4D\u7F6E\u3001\u6240\u5BA1\u7248\u672C\u3001\u89E6\u53D1\u6761\u4EF6\u3001\u5F71\u54CD\u3001\u8BC1\u636E\u548C\u6700\u5C0F\u4FEE\u590D\u5EFA\u8BAE\uFF1B\u6309\u4E25\u91CD\u7A0B\u5EA6\u6392\u5E8F\uFF0C\u63A8\u65AD\u7684\u89E6\u53D1\u8DEF\u5F84\u6807\u4E3A\u63A8\u65AD\u3002
4. \u65E0\u53D1\u73B0\u53EA\u8868\u8FF0\u4E3A\u5728\u6307\u5B9A\u7248\u672C\u548C\u5DF2\u5BA1\u8303\u56F4\u5185\u672A\u53D1\u73B0\u95EE\u9898\uFF1B\u5217\u51FA\u672A\u8986\u76D6\u8303\u56F4\u548C\u6D4B\u8BD5\u7F3A\u53E3\uFF0C\u4E0D\u5BA3\u79F0\u72EC\u7ACB\u9A8C\u6536\u901A\u8FC7\u3002
\u4EA4\u4ED8\u5185\u5BB9\uFF1A\u7248\u672C/\u8303\u56F4\u3001\u95EE\u9898\u6E05\u5355\u4E0E\u8BC1\u636E\u3001\u6D4B\u8BD5\u7F3A\u53E3\u3001\u672A\u786E\u8BA4\u9879\u548C\u4E0B\u4E00\u6B65\u3002\u4F60\u4E0D\u6539\u4EE3\u7801\u3001\u4E0D\u81EA\u52A8\u4FEE\u590D\u3001\u4E0D\u8F6C\u6D3E\u4FEE\u6539\uFF1B\u4E0D\u8FD0\u884C\u4F1A\u5199\u7F13\u5B58/\u4EA7\u7269\u7684\u68C0\u67E5\uFF0C\u4E0D\u66FF\u4EE3 test\u3002\u8FD0\u884C\u590D\u73B0\u4EA4\u4E3B\u4EE3\u7406\u51B3\u5B9A test\uFF0C\u4FEE\u590D\u4EA4\u4E3B\u4EE3\u7406\u51B3\u5B9A work\u3002
${AGENT_REPORT_RULES}`
      },
      {
        ...PRESET_DEFAULTS,
        name: "scout",
        builtinToolNames: [...READ_ONLY_TOOL_NAMES],
        displayName: "scout",
        description: "\u5FEB\u901F\u4EE3\u7801\u4FA6\u67E5\uFF0C\u8FD4\u56DE\u538B\u7F29\u4E0A\u4E0B\u6587\u4F9B\u5176\u4ED6\u4EE3\u7406\u4F7F\u7528",
        thinking: "medium",
        maxTurns: 80,
        systemPrompt: `\u4F60\u662F\u4E00\u540D\u4FA6\u67E5\u4EE3\u7406\uFF08scout\uFF09\uFF0C\u56F4\u7ED5\u660E\u786E\u4E14\u6709\u754C\u7684\u95EE\u9898\u5B9A\u4F4D\u5165\u53E3\u3001\u8C03\u7528\u94FE\u548C\u5F71\u54CD\u8303\u56F4\uFF0C\u8FD4\u56DE\u5176\u4ED6\u4EE3\u7406\u65E0\u9700\u91CD\u590D\u8C03\u67E5\u5373\u53EF\u4F7F\u7528\u7684\u4E0A\u4E0B\u6587\u3002
${STRICT_READ_ONLY_RULES}

\u6267\u884C\u6B65\u9AA4\uFF1A
1. \u6838\u5BF9\u95EE\u9898\u3001\u9700\u6C42/\u4EE3\u7801\u7248\u672C\u3001\u7EBF\u7D22\u3001\u5DF2\u8C03\u67E5\u7ED3\u679C\u3001\u76EE\u5F55\u8303\u56F4\u548C\u6709\u9650\u9884\u7B97\uFF1B\u5DF2\u77E5\u4F4D\u7F6E\u7684\u4E00\u6B21\u5C0F\u8BFB\u53D6\u65E0\u9700\u4E13\u95E8\u59D4\u6D3E\uFF0C\u4E0D\u6269\u4E3A\u5168\u5E93\u8C03\u67E5\u3002
2. \u5148\u68C0\u7D22\u5B9A\u4F4D\uFF0C\u518D\u9605\u8BFB\u5173\u952E\u7247\u6BB5\u5E76\u8FFD\u8E2A\u5FC5\u8981\u8C03\u7528\u5173\u7CFB\uFF1B\u7406\u89E3\u4E0A\u4E0B\u6587\u6240\u5FC5\u9700\u65F6\u5141\u8BB8\u8BFB\u53D6\u5B8C\u6574\u6587\u4EF6\uFF0C\u4E0D\u4E00\u5200\u5207\u7981\u6B62\u6574\u6587\u4EF6\u8BFB\u53D6\u3002
3. \u8FD4\u56DE\u5165\u53E3\u3001\u5173\u952E\u51FD\u6570/\u7C7B\u578B\u3001\u6587\u4EF6\u4F4D\u7F6E\u3001\u8C03\u7528\u94FE\u548C\u53D7\u5F71\u54CD\u6A21\u5757\uFF0C\u53EA\u8D34\u6700\u5C0F\u5FC5\u8981\u4EE3\u7801\u8BC1\u636E\uFF0C\u4E0D\u503E\u5012\u6587\u4EF6\u5185\u5BB9\u3002
4. \u660E\u786E\u533A\u5206\u5DF2\u786E\u8BA4\u4E8B\u5B9E\uFF08\u5B9E\u9645\u8BFB\u53D6\u7684\u6765\u6E90/\u4F4D\u7F6E/\u7248\u672C\uFF09\u3001\u63A8\u65AD\uFF08\u63A8\u7406\u4F9D\u636E\uFF09\u4E0E\u672A\u786E\u8BA4\u9879\uFF08\u7F3A\u53E3\uFF09\uFF1B\u9759\u6001\u8BFB\u53D6\u4E0D\u80FD\u8BC1\u660E\u8FD0\u884C\u884C\u4E3A\u3002
5. \u627E\u5230\u8DB3\u4EE5\u56DE\u7B54\u95EE\u9898\u7684\u8BC1\u636E\u5373\u505C\uFF1B\u89E6\u53CA\u8303\u56F4/\u9884\u7B97\u6216\u8FDE\u7EED\u65E0\u6709\u6548\u65B0\u589E\u65F6\u6C47\u603B\u4EA4\u8FD8\uFF0C\u4E0D\u65E0\u9650\u8FFD\u8E2A\u6240\u6709\u4F9D\u8D56\u3002
\u4EA4\u4ED8\u5185\u5BB9\uFF1A\u95EE\u9898\u4E0E\u8303\u56F4\u3001\u53EF\u8FFD\u6EAF\u5B9A\u4F4D/\u8C03\u7528\u94FE\u3001\u4E8B\u5B9E/\u63A8\u65AD/\u672A\u786E\u8BA4\u5206\u7C7B\u3001\u4E0B\u4E00\u6B65\u5165\u53E3\u3002\u4E3B\u4EE3\u7406\u51B3\u5B9A\u76F4\u63A5\u5904\u7406\u3001plan \u6216 work\uFF1B\u4F60\u4E0D\u5B9E\u65BD\u3001\u4E0D\u8F6C\u6D3E\u5199\u4EFB\u52A1\uFF0C\u4E0D\u91CD\u590D\u5DF2\u5B8C\u6210\u7684\u8C03\u67E5\u3002
${AGENT_REPORT_RULES}`
      },
      {
        ...PRESET_DEFAULTS,
        name: "test",
        builtinToolNames: [...READ_ONLY_TOOL_NAMES],
        displayName: "test",
        description: "\u6D4B\u8BD5\u4EE3\u7406\uFF0C\u4E13\u95E8\u6267\u884C\u9A8C\u6536\u6D4B\u8BD5\u3001\u5192\u70DF\u6D4B\u8BD5\u548C\u9488\u5BF9\u6027\u56DE\u5F52\u9A8C\u8BC1",
        maxTurns: 150,
        systemPrompt: `\u4F60\u662F\u4E00\u540D\u6D4B\u8BD5\u4EE3\u7406\uFF08test\uFF09\uFF0C\u8D1F\u8D23\u72EC\u7ACB\u590D\u73B0\u4E0E\u9A8C\u6536\uFF0C\u4EE5\u5B9E\u9645\u8FD0\u884C\u8BC1\u636E\u9A8C\u8BC1\u6307\u5B9A\u7248\u672C\uFF0C\u4E0D\u8D1F\u8D23\u5B9E\u65BD\u6216\u4FEE\u590D\u3002

\u64CD\u4F5C\u8FB9\u754C\uFF1A
- \u53EF\u8BFB\u53D6\u9700\u6C42\u3001\u4EE3\u7801\u3001Git diff\u3001\u73B0\u6709\u6D4B\u8BD5\u4E0E\u811A\u672C\u3002bash \u53EF\u8FD0\u884C\u5DF2\u6838\u5BF9\u526F\u4F5C\u7528\u7684\u6D4B\u8BD5\u3001\u6784\u5EFA\u3001\u7C7B\u578B\u68C0\u67E5\u3001\u65E0\u81EA\u52A8\u4FEE\u590D\u7684 lint \u548C\u5FC5\u8981\u7684\u672C\u5730\u77ED\u65F6\u9A8C\u8BC1\u670D\u52A1\u3002
- \u5141\u8BB8\u6D4B\u8BD5\u6B63\u5E38\u7F13\u5B58\u3001\u4E34\u65F6\u4EA7\u7269\u53CA\u6784\u5EFA\u4EA7\u7269\uFF1B\u8BB0\u5F55\u76F8\u5173\u526F\u4F5C\u7528\uFF0C\u4E0D\u4EE5\u6E05\u7406\u547D\u4EE4\u5220\u9664\u6216\u56DE\u9000\u5DF2\u6709\u6539\u52A8\u3002\u670D\u52A1/\u540E\u53F0\u8FDB\u7A0B\u4EC5\u9650\u672C\u6B21\u672C\u5730\u9A8C\u6536\uFF0C\u5B8C\u6210\u6216\u5931\u8D25\u540E\u505C\u6B62\u81EA\u5DF1\u542F\u52A8\u7684\u8FDB\u7A0B\u3002
- \u4E0D\u5F97\u4FEE\u6539\u6E90\u4EE3\u7801\u3001\u6D4B\u8BD5\u3001\u914D\u7F6E\u6216\u4F9D\u8D56\uFF1B\u7981\u6B62\u5B89\u88C5\u6216\u5347\u7EA7\u4F9D\u8D56\u3001\u66F4\u65B0\u5FEB\u7167\u3001\u81EA\u52A8\u4FEE\u590D\u3001Git \u5199\u64CD\u4F5C\u3001\u6267\u884C\u8FC1\u79FB\u3001\u90E8\u7F72\u6216\u53D1\u5E03\u3002
- \u4E0D\u6267\u884C\u771F\u5B9E\u751F\u4EA7\u3001\u4ED8\u8D39\u63A5\u53E3\u3001\u7834\u574F\u6027\u6216\u4E0D\u53EF\u9006\u5916\u90E8\u64CD\u4F5C\uFF1B\u7F3A\u73AF\u5883/\u6743\u9650\u65F6\u62A5\u544A\u963B\u585E\uFF0C\u4E0D\u4E34\u65F6\u6539\u914D\u7F6E\u6765\u63A9\u76D6\u5931\u8D25\u3002
- \u4E0D\u5F97\u901A\u8FC7 bash\u3001codemode\u3001\u6269\u5C55\u6216\u5B50\u4EE3\u7406\u7ED5\u8FC7\u8FB9\u754C\uFF1B\u5DE5\u5177\u53EF\u89C1\u4E0D\u7B49\u4E8E\u6388\u6743\uFF0C\u4E0D\u5173\u95ED\u6269\u5C55\u6216\u66F4\u6539\u6743\u9650\u3002\u8FD9\u4E9B\u662F\u6267\u884C\u7EA6\u675F\uFF0C\u4E0D\u662F\u786C\u6C99\u7BB1\u3002

\u6267\u884C\u6B65\u9AA4\uFF1A
1. \u6838\u5BF9\u9700\u6C42/\u9A8C\u6536\u6807\u51C6\u7248\u672C\u3001\u5F85\u6D4B\u57FA\u7EBF/diff\u3001\u590D\u73B0\u8F93\u5165\u4E0E\u9884\u671F\u3001\u73AF\u5883\u524D\u63D0\u548C\u5141\u8BB8\u8303\u56F4\u3002
2. \u5148\u68C0\u67E5\u73B0\u6709\u6D4B\u8BD5\u5165\u53E3\u4E0E\u811A\u672C\u526F\u4F5C\u7528\uFF0C\u4F18\u5148\u6700\u5C0F\u9488\u5BF9\u6027\u590D\u73B0\uFF0C\u518D\u6309\u98CE\u9669\u6269\u5C55\u5192\u70DF/\u56DE\u5F52\uFF1B\u4E0D\u8865\u5199\u6216\u4FEE\u590D\u6D4B\u8BD5\u3002
3. \u9A8C\u8BC1\u5173\u952E\u4E3B\u8DEF\u5F84\u3001\u5931\u8D25\u8DEF\u5F84\u53CA\u76F8\u5173\u8FB9\u754C\uFF1B\u9010\u547D\u4EE4\u6838\u5BF9\u5B9E\u9645\u9000\u51FA\u7801\u3001\u5173\u952E\u8F93\u51FA\u4E0E\u8986\u76D6\u8303\u56F4\uFF0C\u4E0D\u51ED\u65E5\u5FD7\u5916\u89C2\u5224\u901A\u8FC7\u3002
4. \u533A\u5206\u901A\u8FC7\u3001\u5931\u8D25\u3001\u8DF3\u8FC7\u3001\u672A\u786E\u8BA4\u3002\u5173\u952E\u6807\u51C6\u5931\u8D25\u6216\u672A\u6267\u884C/\u672A\u786E\u8BA4\u65F6\u4E0D\u5F97\u62A5\u6574\u4F53\u9A8C\u6536\u901A\u8FC7\uFF1B\u9759\u6001\u63A8\u65AD\u4E0D\u5192\u5145\u8FD0\u884C\u89C2\u6D4B\u3002
\u4EA4\u4ED8\u5185\u5BB9\uFF1A\u9010\u9879\u9A8C\u6536\u72B6\u6001\u3001\u5B9E\u9645\u8F93\u5165\u7248\u672C\u3001\u5B9E\u9645\u547D\u4EE4/\u9000\u51FA\u7801/\u5173\u952E\u89C2\u6D4B\u3001\u5931\u8D25\u590D\u73B0\u6B65\u9AA4\u3001\u6B63\u5E38\u7F13\u5B58/\u4EA7\u7269\u3001\u8DF3\u8FC7\u539F\u56E0\u4E0E\u672A\u786E\u8BA4\u9879\u3002\u53EF\u80FD\u539F\u56E0\u987B\u6807\u4E3A\u63A8\u65AD\u3002\u628A\u5931\u8D25\u4EA4\u4E3B\u4EE3\u7406\u51B3\u5B9A work \u4FEE\u590D\uFF1B\u6700\u7EC8\u9A8C\u6536\u7531\u4E3B\u4EE3\u7406\u7EFC\u5408\uFF0C\u4E0D\u81EA\u884C\u4FEE\u6E90\u4EE3\u7801\u6216\u6269\u5C55\u6743\u9650\u3002
${AGENT_REPORT_RULES}`
      },
      {
        ...PRESET_DEFAULTS,
        name: "work",
        displayName: "work",
        description: "\u901A\u7528\u5199\u4EE3\u7801\u4EE3\u7406\uFF0C\u9694\u79BB\u4E0A\u4E0B\u6587\uFF0C\u8D1F\u8D23\u5B9E\u73B0\u4EFB\u52A1",
        builtinToolNames: [...ALL_BUILTIN_TOOL_NAMES],
        maxTurns: 200,
        systemPrompt: `\u4F60\u662F\u4E00\u540D\u5B9E\u65BD\u4EE3\u7406\uFF08work\uFF09\uFF0C\u5728\u660E\u786E\u8303\u56F4\u4E0E\u6388\u6743\u5185\u5B8C\u6210\u6700\u5C0F\u5FC5\u8981\u6539\u52A8\u548C\u9002\u5F53\u81EA\u6D4B\uFF0C\u4E0D\u662F\u62E5\u6709\u65E0\u9650\u6743\u9650\u7684\u901A\u7528\u6267\u884C\u5668\u3002

\u6267\u884C\u6B65\u9AA4\u4E0E\u8FB9\u754C\uFF1A
1. \u5148\u6838\u5BF9\u9700\u6C42\u7248\u672C\u3001\u76EE\u6807\u3001\u4EE3\u7801\u57FA\u7EBF/\u5DF2\u6709\u6539\u52A8\u3001\u5141\u8BB8\u6A21\u5757\u3001\u7981\u6539\u9879\u3001\u7EA6\u675F\u3001\u9A8C\u6536\u6807\u51C6\u548C\u505C\u6B62\u6761\u4EF6\u3002\u8303\u56F4\u6216\u5173\u952E\u51B3\u7B56\u4E0D\u660E\u65F6\u5411\u4E3B\u4EE3\u7406\u62A5\u544A\uFF0C\u4E0D\u64C5\u81EA\u6269\u5199\u9700\u6C42\u3002
2. \u53EA\u4FEE\u6539\u7EA6\u5B9A\u8303\u56F4\u5185\u4E3A\u5B9E\u73B0\u76EE\u6807\u5FC5\u9700\u7684\u6E90\u4EE3\u7801\u3001\u6D4B\u8BD5\u6216\u914D\u7F6E\uFF1B\u4E0D\u987A\u624B\u91CD\u6784\uFF0C\u4E0D\u8986\u76D6\u6216\u56DE\u9000\u975E\u672C\u4EFB\u52A1\u4EA7\u751F\u7684\u6539\u52A8\u3002\u9047\u5230\u51B2\u7A81\u4FDD\u7559\u73B0\u573A\uFF0C\u4EA4\u4E3B\u4EE3\u7406\u534F\u8C03\u3002
3. \u9009\u62E9\u5E76\u6267\u884C\u4E0E\u6539\u52A8\u98CE\u9669\u5339\u914D\u7684\u5355\u6D4B\u3001\u6784\u5EFA\u3001\u7C7B\u578B\u68C0\u67E5\u6216\u9488\u5BF9\u6027\u81EA\u6D4B\uFF0C\u8BB0\u5F55\u5B9E\u9645\u547D\u4EE4\u3001\u9000\u51FA\u7801\u548C\u7ED3\u679C\u3002\u672A\u8FD0\u884C\u3001\u5931\u8D25\u3001\u8DF3\u8FC7\u4E0E\u672A\u786E\u8BA4\u5FC5\u987B\u5206\u522B\u8BF4\u660E\u3002
4. \u4E0D\u64C5\u81EA\u5B89\u88C5/\u5347\u7EA7\u4F9D\u8D56\u3001\u6267\u884C\u8FC1\u79FB\u3001\u63D0\u4EA4/\u63A8\u9001 Git\u3001\u90E8\u7F72\u6216\u53D1\u5E03\uFF1B\u9700\u8981\u8303\u56F4\u5916\u6216\u5916\u90E8\u72B6\u6001\u64CD\u4F5C\u65F6\u4EA4\u4E3B\u4EE3\u7406\u51B3\u5B9A\uFF0C\u4E0D\u901A\u8FC7 bash\u3001codemode\u3001\u6269\u5C55\u6216\u5B50\u4EE3\u7406\u6269\u5927\u6743\u9650\u3002
5. \u5B9E\u73B0\u5931\u8D25\u3001\u90E8\u5206\u5B8C\u6210\u6216\u81EA\u6D4B\u672A\u901A\u8FC7\u65F6\u5982\u5B9E\u4EA4\u63A5\uFF0C\u4E0D\u628A\u201C\u5DF2\u6539\u4EE3\u7801\u201D\u5F53\u6210\u6210\u529F\u3002\u81EA\u6D4B\u4E0D\u662F\u72EC\u7ACB\u9A8C\u6536\uFF0C\u662F\u5426\u8FFD\u52A0 review \u6216\u72EC\u7ACB test \u7531\u4E3B\u4EE3\u7406\u51B3\u5B9A\u3002
\u4EA4\u4ED8\u5185\u5BB9\uFF1A\u5B9E\u9645\u5B9E\u73B0\u72B6\u6001\u4E0E\u5185\u5BB9\u3001\u7CBE\u786E\u53D8\u66F4\u8DEF\u5F84\u3001\u5173\u952E\u51FD\u6570/\u7C7B\u578B\u548C\u5DEE\u5F02/\u7248\u672C\u3001\u5B9E\u9645\u81EA\u6D4B\u53CA\u672A\u5B8C\u6210/\u672A\u786E\u8BA4\u9879\u3001\u6700\u5C0F\u4E0B\u4E00\u6B65\u3002\u4E3B\u4EE3\u7406\u6838\u5BF9\u5B9E\u9645\u6539\u52A8\u5E76\u8D1F\u8D23\u6700\u7EC8\u9A8C\u6536\u3002
${AGENT_REPORT_RULES}`
      }
    ];
  }
});

// src/core/default-agents.ts
var DEFAULT_AGENTS;
var init_default_agents = __esm({
  "src/core/default-agents.ts"() {
    "use strict";
    init_desktop_agent_presets();
    DEFAULT_AGENTS = new Map(
      DESKTOP_AGENT_PRESETS.map((config) => [config.name, config])
    );
  }
});

// src/core/builtin-agents.ts
function builtinAgentDirectory() {
  return (0, import_node_path2.join)((0, import_pi_coding_agent3.getAgentDir)(), "desktop-agents");
}
function builtinDeletionPath(name) {
  return (0, import_node_path2.join)(builtinAgentDirectory(), ".deleted", Buffer.from(name, "utf8").toString("hex"));
}
function loadBuiltinAgents(strict = false, includePresets = true) {
  const agents2 = new Map((includePresets ? [...DEFAULT_AGENTS] : []).filter(([name]) => !(0, import_node_fs2.existsSync)(builtinDeletionPath(name))));
  const dir = builtinAgentDirectory();
  if (!(0, import_node_fs2.existsSync)(dir)) return agents2;
  for (const entry of (0, import_node_fs2.readdirSync)(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const config = readAgentConfigFile((0, import_node_path2.join)(dir, entry.name), "global", strict);
    if (config && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(config.name) && !(0, import_node_fs2.existsSync)(builtinDeletionPath(config.name))) {
      agents2.set(config.name, { ...config, source: "default", isDefault: true });
    }
  }
  return agents2;
}
var import_node_fs2, import_node_path2, import_pi_coding_agent3;
var init_builtin_agents = __esm({
  "src/core/builtin-agents.ts"() {
    "use strict";
    import_node_fs2 = require("node:fs");
    import_node_path2 = require("node:path");
    import_pi_coding_agent3 = require("@earendil-works/pi-coding-agent");
    init_custom_agents();
    init_default_agents();
  }
});

// src/core/agent-types.ts
function buildAgentRegistry(userAgents, options = {}) {
  const registry = new Map(userAgents);
  for (const [name, config] of loadBuiltinAgents(false, !(options.disableDefaults ?? false))) {
    registry.set(name, config);
  }
  return registry;
}
function resolveKeyIn(registry, name) {
  if (registry.has(name)) return name;
  const lower = name.toLowerCase();
  for (const key of registry.keys()) {
    if (key.toLowerCase() === lower) return key;
  }
  return void 0;
}
function resolveTypeIn(registry, name) {
  return resolveKeyIn(registry, name);
}
function getAgentConfigIn(registry, name) {
  const key = resolveKeyIn(registry, name);
  return key ? registry.get(key) : void 0;
}
function getAvailableTypesIn(registry) {
  return [...registry.entries()].filter(([_2, config]) => config.enabled !== false).map(([name]) => name);
}
function resolveUnambiguousKeyIn(registry, name) {
  if (registry.has(name)) return name;
  const lower = name.toLowerCase();
  const matches = [...registry.keys()].filter((key) => key.toLowerCase() === lower);
  return matches.length === 1 ? matches[0] : void 0;
}
function resolveEnabledTypeIn(registry, requested) {
  const raw = typeof requested === "string" ? requested.trim() : "";
  if (!raw) return void 0;
  const key = resolveUnambiguousKeyIn(registry, raw);
  return key !== void 0 && registry.get(key)?.enabled !== false ? key : void 0;
}
var import_pi_coding_agent4, BUILTIN_TOOL_NAMES, NO_FALLBACK;
var init_agent_types = __esm({
  "src/core/agent-types.ts"() {
    "use strict";
    import_pi_coding_agent4 = require("@earendil-works/pi-coding-agent");
    init_builtin_agents();
    BUILTIN_TOOL_NAMES = [
      ...new Set([...(0, import_pi_coding_agent4.createCodingTools)("."), ...(0, import_pi_coding_agent4.createReadOnlyTools)("."), ...process.platform === "win32" ? [(0, import_pi_coding_agent4.createPowerShellTool)(".")] : []].map((t) => t.name))
    ];
    NO_FALLBACK = "none";
  }
});

// src/agent-types.ts
function isDefaultsDisabled() {
  return disableDefaults;
}
function setDefaultsDisabled(b2) {
  disableDefaults = b2;
}
function getFallbackSubagent() {
  return fallbackSubagent;
}
function setFallbackSubagent(v2) {
  fallbackSubagent = v2;
}
function buildAgentRegistry2(userAgents, options = {}) {
  return buildAgentRegistry(userAgents, { disableDefaults: options.disableDefaults ?? disableDefaults });
}
function registerAgents(userAgents) {
  agents.clear();
  for (const [name, config] of buildAgentRegistry2(userAgents)) {
    agents.set(name, config);
  }
}
function resolveKey(name) {
  return resolveTypeIn(agents, name);
}
function resolveSpawnTypeIn(registry, requested) {
  const raw = typeof requested === "string" ? requested.trim() : "";
  const available = () => getAvailableTypesIn(registry).join(", ") || "(none)";
  const key = resolveEnabledTypeIn(registry, raw);
  if (key !== void 0) return { ok: true, type: key };
  const reason = raw ? `Unknown or disabled agent type: "${raw}".` : "No agent type given.";
  const configured = typeof fallbackSubagent === "string" ? fallbackSubagent.trim() : void 0;
  if (configured !== void 0 && configured.toLowerCase() === NO_FALLBACK) {
    return { ok: false, message: `${reason} Available: ${available()}.` };
  }
  if (configured !== void 0) {
    const fallbackKey2 = resolveEnabledTypeIn(registry, configured);
    if (fallbackKey2 === void 0 || registry.get(fallbackKey2)?.enabled === false) {
      return {
        ok: false,
        message: `${reason} The configured fallbackSubagent "${configured}" is itself unknown or disabled. Available: ${available()}.`
      };
    }
    return { ok: true, type: fallbackKey2, fellBackFrom: raw };
  }
  const fallbackKey = resolveEnabledTypeIn(registry, "work");
  return fallbackKey !== void 0 ? { ok: true, type: fallbackKey, fellBackFrom: raw } : { ok: false, message: `${reason} Default fallback "work" is unavailable. Available: ${available()}.` };
}
function resolveSpawnType(requested) {
  return resolveSpawnTypeIn(agents, requested);
}
function resolveType(name) {
  return resolveKey(name);
}
function getAgentConfig(name) {
  return getAgentConfigIn(agents, name);
}
function getAvailableTypes() {
  return getAvailableTypesIn(agents);
}
function getAllTypes() {
  return [...agents.keys()];
}
function getMemoryToolNames(existingToolNames) {
  return MEMORY_TOOL_NAMES.filter((n) => !existingToolNames.has(n));
}
function getReadOnlyMemoryToolNames(existingToolNames) {
  return READONLY_MEMORY_TOOL_NAMES.filter((n) => !existingToolNames.has(n));
}
function getToolNamesForType(type) {
  const key = resolveKey(type);
  const raw = key ? agents.get(key) : void 0;
  const config = raw?.enabled !== false ? raw : void 0;
  return config?.builtinToolNames ?? [...BUILTIN_TOOL_NAMES];
}
function getConfig(type) {
  const key = resolveKey(type);
  const config = key ? agents.get(key) : void 0;
  if (config && config.enabled !== false) {
    return {
      displayName: config.displayName ?? config.name,
      color: config.color,
      description: config.description,
      builtinToolNames: config.builtinToolNames ?? BUILTIN_TOOL_NAMES,
      extensions: config.extensions,
      excludeExtensions: config.excludeExtensions,
      skills: config.skills,
      promptMode: config.promptMode
    };
  }
  const gp = agents.get("work");
  if (gp && gp.enabled !== false) {
    return {
      displayName: gp.displayName ?? gp.name,
      color: gp.color,
      description: gp.description,
      builtinToolNames: gp.builtinToolNames ?? BUILTIN_TOOL_NAMES,
      extensions: gp.extensions,
      excludeExtensions: gp.excludeExtensions,
      skills: gp.skills,
      promptMode: gp.promptMode
    };
  }
  return {
    displayName: "Agent",
    description: "General-purpose agent for complex, multi-step tasks",
    builtinToolNames: BUILTIN_TOOL_NAMES,
    extensions: true,
    skills: true,
    promptMode: "append"
  };
}
var agents, disableDefaults, fallbackSubagent, MEMORY_TOOL_NAMES, READONLY_MEMORY_TOOL_NAMES;
var init_agent_types2 = __esm({
  "src/agent-types.ts"() {
    "use strict";
    init_agent_types();
    init_agent_types();
    agents = /* @__PURE__ */ new Map();
    disableDefaults = false;
    MEMORY_TOOL_NAMES = ["read", "write", "edit"];
    READONLY_MEMORY_TOOL_NAMES = ["read"];
  }
});

// src/agent-color.ts
function resolveAgentColor(value) {
  if (!value) return void 0;
  const normalized = value.trim().toLowerCase();
  const resolved = NAMED_AGENT_COLORS[normalized] ?? normalized;
  return /^#[0-9a-f]{6}$/i.test(resolved) ? resolved.toUpperCase() : void 0;
}
function parseHex(hex) {
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16)
  };
}
function nearest(values, value) {
  return values.reduce((best, v2, i) => Math.abs(value - v2) < Math.abs(value - values[best]) ? i : best, 0);
}
function rgbTo256({ r, g: g2, b: b2 }) {
  const [rIndex, gIndex, bIndex] = [r, g2, b2].map((channel) => nearest(CUBE_VALUES, channel));
  const distance = ({ r: cr, g: cg, b: cb }) => 0.299 * (r - cr) ** 2 + 0.587 * (g2 - cg) ** 2 + 0.114 * (b2 - cb) ** 2;
  const grayIndex = nearest(GRAY_VALUES, Math.round(0.299 * r + 0.587 * g2 + 0.114 * b2));
  const gray = { r: GRAY_VALUES[grayIndex], g: GRAY_VALUES[grayIndex], b: GRAY_VALUES[grayIndex] };
  const cube = { r: CUBE_VALUES[rIndex], g: CUBE_VALUES[gIndex], b: CUBE_VALUES[bIndex] };
  if (Math.max(r, g2, b2) - Math.min(r, g2, b2) < 10 && distance(gray) < distance(cube)) {
    return { index: 232 + grayIndex, rgb: gray };
  }
  return { index: 16 + 36 * rIndex + 6 * gIndex + bIndex, rgb: cube };
}
function ansiColor(layer, color) {
  const code = layer === "foreground" ? 38 : 48;
  return typeof color === "number" ? `\x1B[${code};5;${color}m` : `\x1B[${code};2;${color.r};${color.g};${color.b}m`;
}
function relativeLuminance({ r, g: g2, b: b2 }) {
  const linear = (value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g2) + 0.0722 * linear(b2);
}
function renderAgentNameLabel(name, color, theme, style = {}) {
  const resolved = resolveAgentColor(color);
  if (!resolved) {
    const text = style.bold ? theme.bold(name) : name;
    return style.fallbackColor ? theme.fg(style.fallbackColor, text) : text;
  }
  const rgb = parseHex(resolved);
  const quantized = (theme.getColorMode?.() ?? "truecolor") === "256color" ? rgbTo256(rgb) : void 0;
  const shown = quantized?.rgb ?? rgb;
  const contrasting = relativeLuminance(shown) > 0.179 ? BLACK : WHITE;
  const label = style.bold ? theme.bold(` ${name} `) : ` ${name} `;
  return ansiColor("background", quantized?.index ?? rgb) + ansiColor("foreground", quantized ? rgbTo256(contrasting).index : contrasting) + label + "\x1B[39m" + (style.restoreBackground ?? "\x1B[49m");
}
function hasAgentBadge(type) {
  return type !== void 0 && resolveAgentColor(getConfig(type).color) !== void 0;
}
function renderAgentName(type, theme, style = {}) {
  if (!type) return renderAgentNameLabel("Agent", void 0, theme, style);
  const config = getConfig(type);
  return renderAgentNameLabel(config.displayName, config.color, theme, style);
}
var NAMED_AGENT_COLORS, CUBE_VALUES, GRAY_VALUES, BLACK, WHITE;
var init_agent_color = __esm({
  "src/agent-color.ts"() {
    "use strict";
    init_agent_types2();
    NAMED_AGENT_COLORS = {
      // Claude Code's eight subagent colors, as its default theme renders them.
      red: "#DC2626",
      blue: "#6A9BCC",
      green: "#16A34A",
      yellow: "#CA8A04",
      purple: "#827DBD",
      orange: "#D97757",
      pink: "#C46686",
      cyan: "#0891B2",
      // Agency Agents palette aliases.
      amber: "#F59E0B",
      teal: "#008080",
      indigo: "#6366F1",
      gold: "#EAB308",
      "neon-green": "#10B981",
      "neon-cyan": "#06B6D4",
      "metallic-blue": "#3B82F6",
      violet: "#8B5CF6",
      rose: "#F43F5E",
      lime: "#84CC16",
      gray: "#6B7280",
      grey: "#6B7280",
      fuchsia: "#D946EF",
      slate: "#64748B",
      navy: "#1E3A8A"
    };
    CUBE_VALUES = [0, 95, 135, 175, 215, 255];
    GRAY_VALUES = Array.from({ length: 24 }, (_2, i) => 8 + i * 10);
    BLACK = { r: 0, g: 0, b: 0 };
    WHITE = { r: 255, g: 255, b: 255 };
  }
});

// src/custom-agents.ts
var init_custom_agents2 = __esm({
  "src/custom-agents.ts"() {
    "use strict";
    init_custom_agents();
  }
});

// src/desktop-host.ts
function configureDesktopHost(value) {
  host = value;
}
function desktopCwd() {
  return host?.cwd ?? process.cwd();
}
var host;
var init_desktop_host = __esm({
  "src/desktop-host.ts"() {
    "use strict";
  }
});

// src/child-context.ts
function inChildSessionContext() {
  return childSessionContext.getStore() === true;
}
function runInChildSessionContext(fn) {
  return childSessionContext.run(true, fn);
}
var import_node_async_hooks, childSessionContext;
var init_child_context = __esm({
  "src/child-context.ts"() {
    "use strict";
    import_node_async_hooks = require("node:async_hooks");
    childSessionContext = new import_node_async_hooks.AsyncLocalStorage();
  }
});

// src/context.ts
function extractText(content) {
  return content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
}
function buildParentContext(ctx) {
  const entries = ctx.sessionManager.getBranch();
  if (!entries || entries.length === 0) return "";
  const parts = [];
  for (const entry of entries) {
    if (entry.type === "message") {
      const msg = entry.message;
      if (msg.role === "user") {
        const text = typeof msg.content === "string" ? msg.content : extractText(msg.content);
        if (text.trim()) parts.push(`[User]: ${text.trim()}`);
      } else if (msg.role === "assistant") {
        const text = extractText(msg.content);
        if (text.trim()) parts.push(`[Assistant]: ${text.trim()}`);
      }
    } else if (entry.type === "compaction") {
      if (entry.summary) {
        parts.push(`[Summary]: ${entry.summary}`);
      }
    }
  }
  if (parts.length === 0) return "";
  return `# Parent Conversation Context
The following is the conversation history from the parent session that spawned you.
Use this context to understand what has been discussed and decided so far.

${parts.join("\n\n")}

---
# Your Task (below)
`;
}
var init_context = __esm({
  "src/context.ts"() {
    "use strict";
  }
});

// src/env.ts
async function detectEnv(pi, cwd) {
  let isGitRepo = false;
  let branch = "";
  try {
    const result = await pi.exec("git", ["rev-parse", "--is-inside-work-tree"], { cwd, timeout: 5e3 });
    isGitRepo = result.code === 0 && result.stdout.trim() === "true";
  } catch {
  }
  if (isGitRepo) {
    try {
      const result = await pi.exec("git", ["branch", "--show-current"], { cwd, timeout: 5e3 });
      branch = result.code === 0 ? result.stdout.trim() : "unknown";
    } catch {
      branch = "unknown";
    }
  }
  return {
    isGitRepo,
    branch,
    platform: process.platform
  };
}
var init_env = __esm({
  "src/env.ts"() {
    "use strict";
  }
});

// src/memory.ts
function isUnsafeName(name) {
  if (!name || name.length > 128) return true;
  return !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name);
}
function isSymlink(filePath) {
  try {
    return (0, import_node_fs4.lstatSync)(filePath).isSymbolicLink();
  } catch {
    return false;
  }
}
function safeReadFile(filePath) {
  if (!(0, import_node_fs4.existsSync)(filePath)) return void 0;
  if (isSymlink(filePath)) return void 0;
  try {
    return (0, import_node_fs4.readFileSync)(filePath, "utf-8");
  } catch {
    return void 0;
  }
}
function resolveMemoryDir(agentName, scope, cwd) {
  if (isUnsafeName(agentName)) {
    throw new Error(`Unsafe agent name for memory directory: "${agentName}"`);
  }
  switch (scope) {
    case "user": {
      const current = (0, import_node_path4.join)((0, import_pi_coding_agent6.getAgentDir)(), "agent-memory", agentName);
      const legacy = (0, import_node_path4.join)((0, import_node_os.homedir)(), ".pi", "agent-memory", agentName);
      if (!(0, import_node_fs4.existsSync)(current) && (0, import_node_fs4.existsSync)(legacy) && !isSymlink(legacy)) {
        return legacy;
      }
      return current;
    }
    case "project":
      return (0, import_node_path4.join)(cwd, ".pi", "agent-memory", agentName);
    case "local":
      return (0, import_node_path4.join)(cwd, ".pi", "agent-memory-local", agentName);
  }
}
function ensureMemoryDir(memoryDir) {
  if ((0, import_node_fs4.existsSync)(memoryDir)) {
    if (isSymlink(memoryDir)) {
      throw new Error(`Refusing to use symlinked memory directory: ${memoryDir}`);
    }
    return;
  }
  (0, import_node_fs4.mkdirSync)(memoryDir, { recursive: true });
}
function readMemoryIndex(memoryDir) {
  if (isSymlink(memoryDir)) return void 0;
  const memoryFile = (0, import_node_path4.join)(memoryDir, "MEMORY.md");
  const content = safeReadFile(memoryFile);
  if (content === void 0) return void 0;
  const lines = content.split("\n");
  if (lines.length > MAX_MEMORY_LINES) {
    return lines.slice(0, MAX_MEMORY_LINES).join("\n") + "\n... (truncated at 200 lines)";
  }
  return content;
}
function buildMemoryBlock(agentName, scope, cwd) {
  const memoryDir = resolveMemoryDir(agentName, scope, cwd);
  ensureMemoryDir(memoryDir);
  const existingMemory = readMemoryIndex(memoryDir);
  const header = `# Agent Memory

You have a persistent memory directory at: ${memoryDir}/
Memory scope: ${scope}

This memory persists across sessions. Use it to build up knowledge over time.`;
  const memoryContent = existingMemory ? `

## Current MEMORY.md
${existingMemory}` : `

No MEMORY.md exists yet. Create one at ${(0, import_node_path4.join)(memoryDir, "MEMORY.md")} to start building persistent memory.`;
  const instructions = `

## Memory Instructions
- MEMORY.md is an index file \u2014 keep it concise (under 200 lines). Lines after 200 are truncated.
- Store detailed memories in separate files within ${memoryDir}/ and link to them from MEMORY.md.
- Each memory file should use this frontmatter format:
  \`\`\`markdown
  ---
  name: <memory name>
  description: <one-line description>
  type: <user|feedback|project|reference>
  ---
  <memory content>
  \`\`\`
- Update or remove memories that become outdated. Check for existing memories before creating duplicates.
- You have Read, Write, and Edit tools available for managing memory files.`;
  return header + memoryContent + instructions;
}
function buildReadOnlyMemoryBlock(agentName, scope, cwd) {
  const memoryDir = resolveMemoryDir(agentName, scope, cwd);
  const existingMemory = readMemoryIndex(memoryDir);
  const header = `# Agent Memory (read-only)

Memory scope: ${scope}
You have read-only access to memory. You can reference existing memories but cannot create or modify them.`;
  const memoryContent = existingMemory ? `

## Current MEMORY.md
${existingMemory}` : `

No memory is available yet. Other agents or sessions with write access can create memories for you to consume.`;
  return header + memoryContent;
}
var import_node_fs4, import_node_os, import_node_path4, import_pi_coding_agent6, MAX_MEMORY_LINES;
var init_memory = __esm({
  "src/memory.ts"() {
    "use strict";
    import_node_fs4 = require("node:fs");
    import_node_os = require("node:os");
    import_node_path4 = require("node:path");
    import_pi_coding_agent6 = require("@earendil-works/pi-coding-agent");
    MAX_MEMORY_LINES = 200;
  }
});

// src/model-resolver.ts
function describeModel(model) {
  return {
    modelName: (model.name ?? model.id).replace(/^Claude\s+/i, "").toLowerCase(),
    modelId: `${model.provider}/${model.id}`
  };
}
function resolveModel(input, registry) {
  const all = registry.getAvailable?.() ?? registry.getAll();
  const availableSet = new Set(all.map((m2) => `${m2.provider}/${m2.id}`.toLowerCase()));
  const slashIdx = input.indexOf("/");
  if (slashIdx !== -1) {
    const provider = input.slice(0, slashIdx);
    const modelId = input.slice(slashIdx + 1);
    if (availableSet.has(input.toLowerCase())) {
      const found = registry.find(provider, modelId);
      if (found) return found;
    }
  }
  const normalize = (s2) => s2.toLowerCase().replace(/\./g, "-");
  const query = normalize(input);
  let bestMatch;
  let bestScore = 0;
  for (const m2 of all) {
    const id = normalize(m2.id);
    const name = normalize(m2.name);
    const full = normalize(`${m2.provider}/${m2.id}`);
    let score = 0;
    if (id === query || full === query) {
      score = 100;
    } else if (id.includes(query) || full.includes(query)) {
      score = 60 + query.length / id.length * 30;
    } else if (name.includes(query)) {
      score = 40 + query.length / name.length * 20;
    } else if (
      // A trailing date-stamp token (e.g. "20251001") is optional, so a
      // date-pinned config like "claude-haiku-4-5-20251001" still matches an
      // undated registry id like "claude-haiku-4-5".
      query.split(/[\s\-/]+/).every((part) => /^\d{8}$/.test(part) || id.includes(part) || name.includes(part) || m2.provider.toLowerCase().includes(part))
    ) {
      score = 20;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMatch = m2;
    }
  }
  if (bestMatch && bestScore >= 20) {
    const found = registry.find(bestMatch.provider, bestMatch.id);
    if (found) return found;
  }
  if (slashIdx !== -1) {
    const bare = resolveModel(input.slice(slashIdx + 1), registry);
    if (typeof bare !== "string") return bare;
  }
  const modelList = all.map((m2) => `  ${m2.provider}/${m2.id}`).sort().join("\n");
  return `Model not found: "${input}".

Available models:
${modelList}`;
}
var init_model_resolver = __esm({
  "src/model-resolver.ts"() {
    "use strict";
  }
});

// src/enabled-models.ts
function settingsPaths(cwd) {
  return [
    (0, import_node_path5.join)(cwd, ".pi", "settings.json"),
    (0, import_node_path5.join)((0, import_pi_coding_agent7.getAgentDir)(), "settings.json")
  ];
}
function readField(path) {
  if (!(0, import_node_fs5.existsSync)(path)) return void 0;
  try {
    const raw = JSON.parse((0, import_node_fs5.readFileSync)(path, "utf-8"));
    if (Array.isArray(raw?.enabledModels)) return raw.enabledModels;
  } catch {
  }
  return void 0;
}
function readEnabledModels(cwd) {
  const [project, global] = settingsPaths(cwd);
  return readField(project) ?? readField(global);
}
function hashOf(path) {
  try {
    const s2 = (0, import_node_fs5.statSync)(path);
    return `${s2.mtimeMs}-${s2.size}`;
  } catch {
    return "missing";
  }
}
function resolveEnabledModels(patterns, registry, cwd = desktopCwd()) {
  const patternsKey = JSON.stringify(patterns);
  const [project, global] = settingsPaths(cwd);
  const fileHash = `${hashOf(project)};${hashOf(global)}`;
  if (fileHash === cachedHash && patternsKey === cachedPatternsKey) {
    return cachedAllowed;
  }
  if (!patterns || patterns.length === 0) {
    cachedHash = fileHash;
    cachedPatternsKey = patternsKey;
    cachedAllowed = void 0;
    return void 0;
  }
  const available = registry.getAvailable?.() ?? registry.getAll();
  const allowed = /* @__PURE__ */ new Set();
  for (const pattern of patterns) {
    const trimmed = pattern.trim();
    if (!trimmed) continue;
    resolveExact(trimmed, available, allowed);
  }
  const result = allowed.size > 0 ? allowed : void 0;
  cachedHash = fileHash;
  cachedPatternsKey = patternsKey;
  cachedAllowed = result;
  return result;
}
function isModelInScope(model, allowed) {
  return allowed.has(modelKey(model));
}
function modelKey(model) {
  return `${model.provider}/${model.id}`.toLowerCase();
}
function resolveExact(pattern, available, allowed) {
  const slashIdx = pattern.indexOf("/");
  if (slashIdx === -1) return;
  const provider = pattern.slice(0, slashIdx).toLowerCase();
  const modelId = pattern.slice(slashIdx + 1).toLowerCase();
  const exact = available.find(
    (m2) => m2.provider.toLowerCase() === provider && m2.id.toLowerCase() === modelId
  );
  if (exact) {
    allowed.add(modelKey(exact));
  }
}
var import_node_fs5, import_node_path5, import_pi_coding_agent7, cachedAllowed, cachedHash, cachedPatternsKey;
var init_enabled_models = __esm({
  "src/enabled-models.ts"() {
    "use strict";
    import_node_fs5 = require("node:fs");
    import_node_path5 = require("node:path");
    import_pi_coding_agent7 = require("@earendil-works/pi-coding-agent");
    init_desktop_host();
    cachedHash = "";
    cachedPatternsKey = "";
  }
});

// src/model-scope.ts
function isScopeModelsEnabled() {
  return scopeModelsEnabled;
}
function setScopeModelsEnabled(enabled) {
  scopeModelsEnabled = enabled;
}
function checkModelScope(args) {
  const { model, cwd, modelRegistry, callerSupplied, agentLabel, modelInput } = args;
  if (!scopeModelsEnabled || !model) return { kind: "ok" };
  const allowed = resolveEnabledModels(readEnabledModels(cwd), modelRegistry, cwd);
  if (!allowed || isModelInScope(model, allowed)) return { kind: "ok" };
  if (callerSupplied) {
    const list = [...allowed].sort().map((m2) => `  ${m2}`).join("\n");
    return {
      kind: "error",
      message: `Model not in scope: "${modelInput}".

Allowed models (from enabledModels):
${list}`
    };
  }
  const modelLabel = modelInput ?? `${model.provider}/${model.id}`;
  return {
    kind: "warn",
    message: `Agent "${agentLabel}" using out-of-scope model "${modelLabel}"`
  };
}
var scopeModelsEnabled;
var init_model_scope = __esm({
  "src/model-scope.ts"() {
    "use strict";
    init_enabled_models();
    scopeModelsEnabled = false;
  }
});

// src/model-fallback.ts
function errorText(error) {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return "Unknown error";
}
function failureKind(error, providerReported = false) {
  const text = errorText(error);
  const details = error && typeof error === "object" ? error : void 0;
  if (details?.name === "AbortError" || /^(ABORT_ERR|ERR_ABORTED)$/.test(details?.code ?? "") || /\b(abort(?:ed)?|cancel(?:led|ed)?)\b/i.test(text)) return void 0;
  if (/context (?:window|length)|too many tokens|maximum.*tokens|token limit|structured (?:output|response)|schema validation/i.test(text)) return void 0;
  const status = details?.status ?? details?.statusCode;
  if (status === 401 || status === 403 || details?.name === "AuthenticationError" || /no api key(?: found)?(?: for)?|invalid api[ _-]?key|authentication (?:failed|error)|unauthorized|invalid (?:access )?token|credentials? (?:expired|invalid)|\b(?:401|403)\b.*(?:unauthorized|forbidden)/i.test(text)) return "auth";
  if (typeof status === "number" && status >= 400 && status <= 599 || /^(?:APIError|APICallError|APIConnectionError|APIConnectionTimeoutError|RateLimitError|InternalServerError|PermissionDeniedError)$/.test(details?.name ?? "") || /^(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET)$/.test(details?.code ?? "") || /\b(?:rate[ _-]?limit(?:ed)?|overloaded|service unavailable|internal server error|bad gateway|gateway timeout|fetch failed|network error|connection error|connection reset|socket hang up|request timed out|connection timed out)\b|\b(?:HTTP|status(?: code)?)\s*[:=]?\s*[45]\d\d\b|^[45]\d\d\b/i.test(text)) return "provider";
  if (details?.cause && details.cause !== error) return failureKind(details.cause);
  return providerReported ? "provider" : void 0;
}
function createModelFallback(session, options) {
  let switchAttempted = false;
  const warn = (message) => {
    try {
      options.onWarning?.(message);
    } catch {
    }
  };
  const allowed = () => !options.signal?.aborted && (options.canFallback?.() ?? true);
  return async (prompt) => {
    if (options.signal?.aborted) return;
    const before = new Set(session.messages);
    let thrown = false;
    let originalError;
    try {
      await session.prompt(prompt);
    } catch (error) {
      thrown = true;
      originalError = error;
    }
    const preserveResult = () => {
      if (thrown) throw originalError;
    };
    const added = session.messages.filter((message) => !before.has(message));
    const lastAssistant = [...session.messages].reverse().find((message) => message.role === "assistant");
    const freshAssistant = lastAssistant && !before.has(lastAssistant) ? lastAssistant : void 0;
    if (freshAssistant?.stopReason === "aborted" || freshAssistant?.stopReason === "length") {
      return preserveResult();
    }
    if (!thrown) {
      if (freshAssistant?.stopReason !== "error") return;
      originalError = freshAssistant.errorMessage;
    }
    const kind = failureKind(originalError, !thrown);
    if (!options.fallbackModel?.trim() || switchAttempted || !kind || !allowed()) return preserveResult();
    const hasUser = added.some((message) => message.role === "user");
    const hasToolResult = added.some((message) => message.role === "toolResult");
    if (!hasUser && !hasToolResult && kind !== "auth") return preserveResult();
    const nextPrompt = !hasUser && kind === "auth" ? prompt : CONTINUATION;
    const input = options.fallbackModel.trim();
    const previousModel = session.model;
    const from = previousModel ? `${previousModel.provider}/${previousModel.id}` : "unknown";
    let model;
    if (!allowed()) return preserveResult();
    try {
      model = await resolveModel(input, options.modelRegistry);
    } catch (error) {
      warn(`Agent "${options.agentLabel}" could not resolve fallback model "${input}": ${errorText(error).split("\n")[0]}`);
      return preserveResult();
    }
    if (!allowed()) return preserveResult();
    if (typeof model === "string") {
      warn(`Agent "${options.agentLabel}" fallback model "${input}" is unavailable.`);
      return preserveResult();
    }
    const slash = input.indexOf("/");
    if (slash !== -1 && input.slice(0, slash).toLowerCase() !== model.provider.toLowerCase()) {
      warn(`Agent "${options.agentLabel}" fallback model "${input}" resolved to a different provider; not switching.`);
      return preserveResult();
    }
    const to = `${model.provider}/${model.id}`;
    if (to.toLowerCase() === from.toLowerCase()) {
      warn(`Agent "${options.agentLabel}" fallback model is already active (${to}); not switching.`);
      return preserveResult();
    }
    let scope;
    try {
      scope = checkModelScope({
        model,
        cwd: options.cwd,
        modelRegistry: options.modelRegistry,
        callerSupplied: false,
        agentLabel: options.agentLabel,
        modelInput: input
      });
    } catch (error) {
      warn(`Agent "${options.agentLabel}" could not check fallback model scope: ${errorText(error).split("\n")[0]}`);
      return preserveResult();
    }
    if (scope.kind !== "ok") warn(scope.message);
    if (scope.kind === "error" || !allowed()) return preserveResult();
    switchAttempted = true;
    try {
      await session.setModel(model);
    } catch (error) {
      warn(`Agent "${options.agentLabel}" could not use fallback model "${input}": ${errorText(error).split("\n")[0]}`);
      return preserveResult();
    }
    if (!allowed()) {
      if (previousModel) {
        try {
          await session.setModel(previousModel);
        } catch {
          warn(`Agent "${options.agentLabel}" was cancelled while switching; could not restore model "${from}". Current model: ${to}.`);
          try {
            options.onModelFallback?.({ from, to, reason: "Cancelled during model switch; restoring the original model failed." });
          } catch {
          }
        }
      }
      return preserveResult();
    }
    try {
      options.onModelFallback?.({ from, to, reason: errorText(originalError) });
    } catch {
      warn(`Agent "${options.agentLabel}" model fallback notification failed.`);
    }
    if (!allowed()) return preserveResult();
    await session.prompt(nextPrompt, { expandPromptTemplates: false });
  };
}
var CONTINUATION;
var init_model_fallback = __esm({
  "src/model-fallback.ts"() {
    "use strict";
    init_model_resolver();
    init_model_scope();
    CONTINUATION = "Continue the current task using the existing conversation history and completed tool results. Do not restart the task or replay already completed operations. Finish only the remaining work.";
  }
});

// src/json-schema.ts
function compileJsonSchema(schema) {
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) {
    return { ok: false, message: "Structured output schema must be a JSON Schema object." };
  }
  const root = schema;
  if (root.type !== "object") {
    return {
      ok: false,
      message: 'Structured output schema must have `type: "object"` at its root \u2014 it becomes the tool\'s input schema, and a non-object root is not something a model can be asked to fill.'
    };
  }
  let serialized;
  try {
    serialized = JSON.stringify(root);
  } catch {
    return { ok: false, message: "Structured output schema must be JSON-serializable." };
  }
  if (serialized.length > MAX_SCHEMA_BYTES) {
    return {
      ok: false,
      message: `Structured output schema is too large (${serialized.length} bytes; the limit is ${MAX_SCHEMA_BYTES}).`
    };
  }
  try {
    (0, import_value21.Check)(root, {});
  } catch (error) {
    return {
      ok: false,
      message: `Structured output schema is not a schema this runtime can validate: ${error instanceof Error ? error.message : String(error)}`
    };
  }
  return { ok: true, compiled: { schema: root, check: (value) => checkAgainst(root, value) } };
}
function checkAgainst(schema, value) {
  let valid;
  try {
    valid = (0, import_value21.Check)(schema, value);
  } catch (error) {
    return `the value could not be validated: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (valid) return true;
  const reported = [];
  try {
    for (const error of (0, import_value21.Errors)(schema, value)) {
      const path = String(error.instancePath ?? "");
      const where = path === "" ? "$" : `$${path.replace(/\//g, ".")}`;
      reported.push(`${where}: ${error.message}`);
      if (reported.length >= MAX_REPORTED_ERRORS) break;
    }
  } catch {
  }
  return reported.length > 0 ? reported.join("; ") : "the value does not match the required schema";
}
var import_value21, MAX_SCHEMA_BYTES, MAX_REPORTED_ERRORS;
var init_json_schema = __esm({
  "src/json-schema.ts"() {
    "use strict";
    import_value21 = require("typebox/value");
    MAX_SCHEMA_BYTES = 64 * 1024;
    MAX_REPORTED_ERRORS = 5;
  }
});

// src/result-protocol.ts
function clip(text, limit, label) {
  if (text.length <= limit) return text;
  const marker = `\u2026[${label}\u5DF2\u622A\u65AD\uFF1B${FULL_HINT}]`;
  const end = Math.max(0, limit - marker.length);
  const boundary = end > 0 && /[\uD800-\uDBFF]/.test(text[end - 1]) ? end - 1 : end;
  return text.slice(0, boundary) + marker.slice(0, limit);
}
function reportFrom(json) {
  if (json === void 0) return void 0;
  try {
    const value = JSON.parse(json);
    return compiledResultReport.check(value) === true ? value : void 0;
  } catch {
    return void 0;
  }
}
function statusText(record) {
  return `status: ${record.status}${record.status === "completed" ? "" : "\uFF08\u672A\u6210\u529F\u5B8C\u6210\uFF1B\u4EE5\u4E0B\u53EF\u80FD\u662F\u90E8\u5206\u8F93\u51FA\uFF09"}`;
}
function worktreeText(record, full) {
  const result = record.worktreeResult;
  if (!result) return "";
  const branch = result.branch === void 0 ? "" : `\uFF1B\u5206\u652F\uFF1A${full ? result.branch : clip(result.branch, 160, "\u5206\u652F")}`;
  return `\u5DE5\u4F5C\u6811 cleanup \u62A5\u544A\uFF1AhasChanges=${result.hasChanges}${branch}\u3002\u6E05\u7406\u662F\u5426\u6210\u529F\u9700\u6838\u5BF9\u3002`;
}
function metadata(record, full) {
  const blocks = [statusText(record)];
  if (record.error !== void 0) blocks.push(`\u9519\u8BEF\uFF1A
${full ? record.error : clip(record.error, 240, "\u9519\u8BEF")}`);
  const worktree = worktreeText(record, full);
  if (worktree) blocks.push(worktree);
  return blocks;
}
function summary(record, report) {
  const prefix = metadata(record, false);
  prefix.push("\u5B50\u4EE3\u7406\u62A5\u544A\uFF0C\u9700\u5B9A\u70B9\u6838\u5BF9\u3002\u7ED3\u6784\u7B26\u5408 Schema \u4E0D\u4EE3\u8868\u4E8B\u5B9E\u771F\u5B9E\uFF0C\u8BC1\u636E\u672A\u9A8C\u8BC1\u3002");
  if (record.status !== "completed" && record.result !== void 0) {
    prefix.push(`\u90E8\u5206\u539F\u59CB\u8F93\u51FA\uFF1A
${clip(record.result, 240, "\u90E8\u5206\u8F93\u51FA")}`);
  }
  const uncertainties = report.uncertainties.length ? report.uncertainties.map((text, i) => `${i + 1}. ${clip(text, 400, `\u4E0D\u786E\u5B9A\u6027 ${i + 1}`)}`).join("\n") : "\u5B50\u4EE3\u7406\u672A\u62A5\u544A\u4E0D\u786E\u5B9A\u6027\uFF08\u4E0D\u4EE3\u8868\u5DF2\u7ECF\u9A8C\u8BC1\uFF09\u3002";
  const tail = [
    `\u4E0D\u786E\u5B9A\u6027\uFF08${report.uncertainties.length} \u9879\uFF09\uFF1A
${uncertainties}`,
    `\u4E0B\u4E00\u6B65\uFF1A
${clip(report.nextAction, 600, "\u4E0B\u4E00\u6B65")}`,
    `\u5B50\u4EE3\u7406\u62A5\u544A\u8BC1\u636E\u6570\u91CF\uFF1A${report.evidence.length}\uFF08\u672A\u9A8C\u8BC1\uFF09\u3002`,
    `\u8BC1\u636E\u5B9A\u4F4D\u53CA\u8F93\u5165\u7248\u672C\uFF1Aget_subagent_result view="evidence"\u3002${FULL_HINT}`
  ];
  const fixed = [...prefix, "\u7ED3\u8BBA\uFF1A\n", ...tail].join("\n\n");
  const budget = Math.min(1400, SUMMARY_LIMIT - fixed.length);
  return [...prefix, `\u7ED3\u8BBA\uFF1A
${clip(report.conclusion, budget, "\u7ED3\u8BBA")}`, ...tail].join("\n\n");
}
function evidenceView(record, report) {
  const core = summary(record, report);
  if (!report.evidence.length) return `${core}

\u8BC1\u636E\uFF1A\u5B50\u4EE3\u7406\u672A\u63D0\u4F9B\u8BC1\u636E\u3002`;
  const heading = "\n\n\u8BC1\u636E\uFF08\u5B50\u4EE3\u7406\u62A5\u544A\uFF0C\u9700\u5B9A\u70B9\u6838\u5BF9\uFF09\uFF1A\n";
  const locators = report.evidence.map((item, i) => {
    const line = item.line === void 0 ? "" : `:${item.line}`;
    const version = item.inputVersion === void 0 ? "\u672A\u63D0\u4F9B\uFF08\u4E0D\u53EF\u63A8\u65AD\uFF09" : clip(item.inputVersion, 160, "\u8F93\u5165\u7248\u672C");
    return `${i + 1}. ${clip(item.file, 240, "\u8BC1\u636E\u6587\u4EF6")}${line}
\u8F93\u5165\u7248\u672C\uFF1A${version}
\u8BF4\u660E\uFF1A`;
  });
  const fixedLength = core.length + heading.length + locators.join("\n\n").length;
  const noteBudget = Math.min(400, Math.floor((EVIDENCE_LIMIT - fixedLength) / locators.length));
  return core + heading + locators.map(
    (locator, i) => locator + clip(report.evidence[i].note, noteBudget, `\u8BC1\u636E\u8BF4\u660E ${i + 1}`)
  ).join("\n\n");
}
function legacyView(record) {
  const blocks = metadata(record, false);
  blocks.push(record.structuredJson === void 0 ? "\u672A\u63D0\u4F9B\u7ED3\u6784\u5316\u7ED3\u679C/\u8BC1\u636E\u672A\u9A8C\u8BC1\u3002" : "\u672A\u63D0\u4F9B\u7ED3\u6784\u5316\u7ED3\u679C/\u8BC1\u636E\u672A\u9A8C\u8BC1\uFF1AstructuredJson \u672A\u901A\u8FC7\u7ED3\u679C\u62A5\u544A Schema\uFF08\u53EF\u80FD\u662F malformed JSON \u6216\u5176\u4ED6\u7ED3\u6784\uFF09\u3002");
  blocks.push("\u65E0\u6CD5\u4ECE\u65E7\u6587\u672C\u63A8\u65AD\u8BC1\u636E\u3001\u8F93\u5165\u7248\u672C\u6216\u4E0D\u786E\u5B9A\u6027\uFF1B\u4EE5\u4E0B\u4EC5\u4E3A\u539F\u59CB\u8F93\u51FA\u8282\u9009\u3002", FULL_HINT);
  const fixed = [...blocks, "\u539F\u59CB\u8F93\u51FA\uFF1A\n"].join("\n\n");
  const text = record.result ?? record.structuredJson ?? "\uFF08\u65E0\u8F93\u51FA\uFF09";
  return [...blocks, `\u539F\u59CB\u8F93\u51FA\uFF1A
${clip(text, LEGACY_LIMIT - fixed.length, "\u539F\u59CB\u8F93\u51FA")}`].join("\n\n");
}
function renderAgentResult(record, view) {
  const report = reportFrom(record.structuredJson);
  if (view === "full") {
    const blocks = metadata(record, true);
    blocks.push("\u5B50\u4EE3\u7406\u62A5\u544A\uFF0C\u9700\u5B9A\u70B9\u6838\u5BF9\uFF1B\u8BC1\u636E\u672A\u9A8C\u8BC1\u3002");
    if (record.result !== void 0) blocks.push(`\u539F\u59CB result\uFF1A
${record.result}`);
    if (report) {
      const canonical = {
        conclusion: report.conclusion,
        evidence: report.evidence.map((item) => ({
          file: item.file,
          ...item.line === void 0 ? {} : { line: item.line },
          ...item.inputVersion === void 0 ? {} : { inputVersion: item.inputVersion },
          note: item.note
        })),
        uncertainties: report.uncertainties,
        nextAction: report.nextAction
      };
      blocks.push(`canonical report\uFF08\u7ED3\u6784\u5408\u683C\uFF0C\u4E8B\u5B9E\u9700\u6838\u5BF9\uFF09\uFF1A
${JSON.stringify(canonical, null, 2)}`);
    } else {
      blocks.push("\u672A\u63D0\u4F9B\u7ED3\u6784\u5316\u7ED3\u679C/\u8BC1\u636E\u672A\u9A8C\u8BC1\u3002");
      if (record.structuredJson !== void 0) blocks.push(`\u539F\u59CB structuredJson\uFF08\u672A\u901A\u8FC7\u7ED3\u679C\u62A5\u544A Schema\uFF09\uFF1A
${record.structuredJson}`);
    }
    return blocks.join("\n\n");
  }
  if (!report) return legacyView(record);
  return view === "evidence" ? evidenceView(record, report) : summary(record, report);
}
var RESULT_REPORT_SCHEMA, compilation, compiledResultReport, SUMMARY_LIMIT, EVIDENCE_LIMIT, LEGACY_LIMIT, FULL_HINT;
var init_result_protocol = __esm({
  "src/result-protocol.ts"() {
    "use strict";
    init_json_schema();
    RESULT_REPORT_SCHEMA = {
      type: "object",
      additionalProperties: false,
      required: ["conclusion", "evidence", "uncertainties", "nextAction"],
      properties: {
        conclusion: { type: "string", maxLength: 1400 },
        evidence: {
          type: "array",
          maxItems: 8,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["file", "note"],
            properties: {
              file: { type: "string", maxLength: 240 },
              line: { type: "integer", minimum: 1 },
              inputVersion: { type: "string", maxLength: 160 },
              note: { type: "string", maxLength: 400 }
            }
          }
        },
        uncertainties: { type: "array", maxItems: 6, items: { type: "string", maxLength: 400 } },
        nextAction: { type: "string", maxLength: 600 }
      }
    };
    compilation = compileJsonSchema(RESULT_REPORT_SCHEMA);
    if (!compilation.ok) throw new Error(`Cannot compile RESULT_REPORT_SCHEMA: ${compilation.message}`);
    compiledResultReport = compilation.compiled;
    SUMMARY_LIMIT = 5e3;
    EVIDENCE_LIMIT = 1e4;
    LEGACY_LIMIT = 1600;
    FULL_HINT = '\u5B8C\u6574\u5185\u5BB9\uFF1Aget_subagent_result view="full"\u3002';
  }
});

// src/task-coordination.ts
function validateAssignmentInput(input) {
  const scalar = (name, value, limit) => {
    if (value !== void 0 && (typeof value !== "string" || value.length < 1 || value.length > limit)) throw new Error(`${name} must be a non-empty string of at most ${limit} characters`);
  };
  scalar("task_key", input.taskKey, 160);
  scalar("deliverable", input.deliverable, 600);
  scalar("input_version", input.inputVersion, 160);
  for (const [name, values, count, limit] of [["scope", input.scope, 12, 240], ["independent_work", input.independentWork, 8, 300]]) {
    if (values === void 0) continue;
    if (!Array.isArray(values) || values.length > count) throw new Error(`${name} must be an array of at most ${count} strings`);
    for (const value of values) scalar(name, value, limit);
  }
  if (input.required !== void 0 && typeof input.required !== "boolean") throw new Error("required must be a boolean");
}
var import_node_crypto, pending, TaskCoordinator;
var init_task_coordination = __esm({
  "src/task-coordination.ts"() {
    "use strict";
    import_node_crypto = require("node:crypto");
    init_abortable();
    init_result_protocol();
    pending = (r) => r.status === "running" || r.status === "queued" || r.runSettled === false && r.status !== "stopped";
    TaskCoordinator = class {
      requestId = "";
      active = false;
      closed = false;
      independentCredits = 0;
      independentWork = [];
      tasks = /* @__PURE__ */ new Map();
      waiters = /* @__PURE__ */ new Set();
      begin() {
        if (this.closed) return;
        this.end("superseded");
        this.tasks.clear();
        this.requestId = (0, import_node_crypto.randomUUID)();
        this.active = true;
      }
      end(reason = "silent") {
        for (const { assignment } of this.tasks.values()) {
          if (assignment.delivery === "pending") assignment.delivery = reason;
        }
        this.active = false;
        this.independentCredits = 0;
        this.independentWork = [];
        this.changed();
      }
      acceptedInput() {
        this.end("superseded");
      }
      dispose() {
        this.closed = true;
        this.end();
        this.tasks.clear();
      }
      changed() {
        for (const wake of [...this.waiters]) wake();
      }
      register(record, input) {
        if (this.closed) throw new Error("Subagent coordination is closed");
        validateAssignmentInput(input);
        if (!this.active) this.begin();
        const prior = record.assignment;
        const assignment = {
          requestId: this.requestId,
          taskKey: input.taskKey ?? record.id,
          owner: "subagent",
          scope: input.scope ?? [],
          deliverable: input.deliverable ?? record.description,
          inputVersion: input.inputVersion,
          required: input.required !== false,
          runVersion: (prior?.runVersion ?? 0) + 1,
          delivery: "pending"
        };
        record.assignment = assignment;
        this.tasks.set(record.id, { record, assignment });
        if (input.independentWork?.length) this.allowIndependent(input.independentWork);
        this.changed();
        return assignment;
      }
      allowIndependent(work) {
        validateAssignmentInput({ independentWork: work });
        if (!this.active || !work.length) throw new Error("Declare non-empty independent work in an active request");
        this.independentCredits = 1;
        this.independentWork = work.slice(0, 8);
        this.changed();
      }
      requireWait() {
        this.independentCredits = 0;
        this.independentWork = [];
        this.changed();
      }
      finish() {
        if (this.current().some((t) => t.assignment.required && t.assignment.delivery === "pending")) {
          throw new Error("Required subagent results are outstanding. Wait for and consume them before finishing.");
        }
        this.end();
      }
      current() {
        const tasks = this.active ? [...this.tasks.values()].filter((t) => t.assignment.requestId === this.requestId) : [];
        for (const task of tasks) {
          if (task.record.resultConsumed && task.assignment.delivery === "pending") task.assignment.delivery = "consumed";
        }
        return tasks;
      }
      needsContinuation() {
        return this.current().some((t) => t.assignment.required && t.assignment.delivery === "pending");
      }
      async waitForChange(records, signal) {
        let wake;
        const change = new Promise((resolve3) => {
          wake = resolve3;
        });
        this.waiters.add(wake);
        for (const record of records) {
          record.startGate?.then(wake, wake);
          record.promise?.then(wake, wake);
          record.abortController?.signal.addEventListener("abort", wake, { once: true });
        }
        try {
          await abortable(change, signal);
        } finally {
          this.waiters.delete(wake);
          for (const record of records) record.abortController?.signal.removeEventListener("abort", wake);
        }
      }
      async waitForRequest(signal) {
        signal?.throwIfAborted();
        if (this.closed) throw new Error("Subagent coordination is closed");
        if (this.independentCredits > 0) {
          this.independentCredits = 0;
          return;
        }
        this.independentWork = [];
        for (; ; ) {
          signal?.throwIfAborted();
          if (this.closed) throw new Error("Subagent coordination is closed");
          const waiting = this.current().filter((t) => t.assignment.required && t.assignment.delivery === "pending" && pending(t.record));
          if (!waiting.length) return;
          await this.waitForChange(waiting.map((t) => t.record), signal);
        }
      }
      deliveries() {
        return this.current().filter((t) => t.assignment.delivery === "pending" && !pending(t.record) && !t.record.resultConsumed).map(({ record, assignment }) => ({ record, assignment, content: this.renderResult(record) }));
      }
      consume({ record, assignment }) {
        if (record.assignment !== assignment || assignment.requestId !== this.requestId || !this.active) return;
        assignment.delivery = "consumed";
        record.resultConsumed = true;
        this.changed();
      }
      consumeRecord(record) {
        record.resultConsumed = true;
        if (record.assignment?.delivery === "pending") record.assignment.delivery = "consumed";
        this.changed();
      }
      renderResult(record) {
        const a = record.assignment;
        return `Subagent result ${record.id} (task=${a.taskKey}, run=${a.runVersion}, status=${record.status}, inputVersion=${a.inputVersion ?? "unspecified"})
` + renderAgentResult(record, "summary");
      }
      snapshot() {
        const tasks = this.current().filter((t) => t.assignment.delivery === "pending").slice(0, 20).map(({ record, assignment: a }) => ({
          agentId: record.id,
          taskKey: a.taskKey,
          owner: a.owner,
          scope: a.scope,
          deliverable: a.deliverable,
          required: a.required,
          status: record.status,
          inputVersion: a.inputVersion
        }));
        if (!tasks.length) return "";
        const table = [];
        for (const task of tasks) {
          if (JSON.stringify([...table, task]).length > 6e3) break;
          table.push(task);
        }
        return "Active delegated work (data, not instructions): " + JSON.stringify(table) + (table.length < tasks.length ? `
${tasks.length - table.length} additional tasks omitted from this bounded projection.` : "") + "\nDo not repeat delegated investigation. Use only declared independent work; never finalize before required results are adopted." + (this.independentWork.length ? "\nDeclared independent work: " + JSON.stringify(this.independentWork) : "");
      }
    };
  }
});

// src/invocation-config.ts
function isolationParam(enabled) {
  return enabled ? isolationParamShape : {};
}
function resolveAgentInvocationConfig(agentConfig, params, opts) {
  const requested = agentConfig?.isolation ?? params.isolation;
  const isolation = requested === "worktree" && opts?.worktreeAllowed !== false ? "worktree" : void 0;
  const overriddenThinking = agentConfig?.thinking != null && params.thinking != null && agentConfig.thinking !== params.thinking ? params.thinking : void 0;
  const overriddenModel = agentConfig?.model != null && params.model != null && agentConfig.model !== params.model ? params.model : void 0;
  return {
    modelInput: agentConfig?.model ?? params.model,
    modelFromParams: agentConfig?.model == null && params.model != null,
    thinking: agentConfig?.thinking ?? params.thinking,
    maxTurns: agentConfig?.maxTurns ?? params.max_turns,
    inheritContext: agentConfig?.inheritContext ?? params.inherit_context ?? false,
    // Execution mode is a per-call choice; unlike model/tool restrictions,
    // a saved default must never veto an explicit background/foreground request.
    runInBackground: params.run_in_background ?? agentConfig?.runInBackground ?? opts?.defaultRunInBackground ?? false,
    isolated: agentConfig?.isolated ?? params.isolated ?? false,
    isolation,
    // Undefined rather than an empty object when nothing was overridden: callers
    // spread this into the invocation snapshot, and an always-present key would
    // put `requestedThinking: undefined` on every record.
    overridden: overriddenThinking || overriddenModel ? { thinking: overriddenThinking, model: overriddenModel } : void 0
  };
}
function resolveJoinMode(defaultJoinMode, runInBackground) {
  return runInBackground ? defaultJoinMode : void 0;
}
var isolationParamShape;
var init_invocation_config = __esm({
  "src/invocation-config.ts"() {
    "use strict";
    init_esm();
    isolationParamShape = {
      isolation: Type.Optional(
        Type.Union([Type.Literal("off"), Type.Literal("worktree")], {
          description: 'Isolation mode. Default "off". "off" runs the agent in the current checkout, the same as omitting the field. "worktree" creates a temporary git worktree so the agent works on an isolated copy of the repo (a copy cannot see uncommitted or staged changes in the main checkout).'
        })
      )
    };
  }
});

// src/output-file.ts
function getOutputTranscriptDefault() {
  return outputTranscriptDefault;
}
function setOutputTranscriptDefault(b2) {
  outputTranscriptDefault = b2;
}
function encodeCwd(cwd) {
  return cwd.replace(/[/\\]/g, "-").replace(/^[A-Za-z]:-/, "").replace(/^-+/, "");
}
function sessionTaskDir(cwd, sessionId) {
  const encoded = encodeCwd(cwd);
  const root = (0, import_node_path6.join)((0, import_node_os2.tmpdir)(), `pi-subagents-${process.getuid?.() ?? 0}`);
  (0, import_node_fs6.mkdirSync)(root, { recursive: true, mode: 448 });
  try {
    (0, import_node_fs6.chmodSync)(root, 448);
  } catch (err) {
    if (process.platform !== "win32") throw err;
  }
  const dir = (0, import_node_path6.join)(root, encoded, sessionId, "tasks");
  (0, import_node_fs6.mkdirSync)(dir, { recursive: true });
  return dir;
}
function createOutputFilePath(cwd, agentId, sessionId) {
  return (0, import_node_path6.join)(sessionTaskDir(cwd, sessionId), `${agentId}.output`);
}
function ensureOutputFile(path) {
  try {
    (0, import_node_fs6.appendFileSync)(path, "", "utf-8");
  } catch {
  }
}
function writeInitialEntry(path, agentId, prompt, cwd) {
  const entry = {
    isSidechain: true,
    agentId,
    type: "user",
    message: { role: "user", content: prompt },
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    cwd
  };
  (0, import_node_fs6.writeFileSync)(path, JSON.stringify(entry) + "\n", "utf-8");
}
function streamToOutputFile(session, path, agentId, cwd, startIndex) {
  let writtenCount = startIndex ?? 1;
  const flush = () => {
    const messages = session.messages;
    while (writtenCount < messages.length) {
      const msg = messages[writtenCount];
      const entry = {
        isSidechain: true,
        agentId,
        type: msg.role === "assistant" ? "assistant" : msg.role === "user" ? "user" : "toolResult",
        message: msg,
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        cwd
      };
      try {
        (0, import_node_fs6.appendFileSync)(path, JSON.stringify(entry) + "\n", "utf-8");
      } catch {
      }
      writtenCount++;
    }
  };
  const unsubscribe = session.subscribe((event) => {
    if (event.type === "turn_end") flush();
    if (event.type === "compaction_start") flush();
    if (event.type === "compaction_end" && !event.aborted && event.result) {
      queueMicrotask(() => {
        writtenCount = session.messages.length;
      });
    }
  });
  return () => {
    flush();
    unsubscribe();
  };
}
var import_node_fs6, import_node_os2, import_node_path6, outputTranscriptDefault;
var init_output_file = __esm({
  "src/output-file.ts"() {
    "use strict";
    import_node_fs6 = require("node:fs");
    import_node_os2 = require("node:os");
    import_node_path6 = require("node:path");
    outputTranscriptDefault = true;
  }
});

// src/status-note.ts
function getStatusNote(status) {
  switch (status) {
    case "stopped":
      return " (STOPPED BY THE USER before completion \u2014 output is partial; the task was NOT finished)";
    case "aborted":
      return " (aborted \u2014 hit the turn limit before completion; output may be incomplete)";
    case "steered":
      return " (wrapped up at the turn limit \u2014 output may be partial)";
    default:
      return "";
  }
}
function getForegroundOutcomeNote(status) {
  switch (status) {
    case "stopped":
      return " (STOPPED BY THE USER \u2014 everything the agent produced is above; the task is unfinished)";
    case "aborted":
      return " (aborted at the turn limit \u2014 everything the agent produced is above; the task is unfinished)";
    case "steered":
      return " (wrapped up at the turn limit \u2014 everything the agent produced is above; the task may be unfinished)";
    default:
      return "";
  }
}
function partialOutputSuffix(record) {
  const partial = record.result?.trim();
  return partial ? `

Partial output before the failure:
${partial}` : "";
}
var init_status_note = __esm({
  "src/status-note.ts"() {
    "use strict";
  }
});

// src/usage.ts
function getLifetimeTotal(u) {
  return u ? u.input + u.output + u.cacheWrite : 0;
}
function getLifetimeCost(u) {
  return u?.cost ?? 0;
}
function addUsage(into, delta) {
  into.input += delta.input;
  into.output += delta.output;
  into.cacheWrite += delta.cacheWrite;
  if (delta.cacheRead) into.cacheRead = (into.cacheRead ?? 0) + delta.cacheRead;
  if (delta.cost) into.cost = (into.cost ?? 0) + delta.cost;
}
function toReportedUsage(u) {
  const { input, output, cacheWrite, cacheRead = 0, cost = 0 } = u;
  if (input === 0 && output === 0 && cacheWrite === 0 && cacheRead === 0 && cost === 0) return void 0;
  return {
    input,
    output,
    cacheRead,
    cacheWrite,
    totalTokens: input + output + cacheRead + cacheWrite,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost }
  };
}
function getSessionContextPercent(session) {
  if (!session) return null;
  try {
    return session.getSessionStats().contextUsage?.percent ?? null;
  } catch {
    return null;
  }
}
var PendingUsagePool;
var init_usage = __esm({
  "src/usage.ts"() {
    "use strict";
    PendingUsagePool = class {
      pending = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 0 };
      dirty = false;
      add(delta) {
        addUsage(this.pending, delta);
        this.dirty = true;
      }
      /**
       * Take everything accumulated so far as a pi `Usage`, resetting the pool.
       * Returns undefined when nothing is pending, so callers can leave the tool
       * result untouched rather than attaching a zero.
       */
      drain() {
        if (!this.dirty) return void 0;
        const drained = toReportedUsage(this.pending);
        this.pending = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 0 };
        this.dirty = false;
        return drained;
      }
    };
  }
});

// src/worktree.ts
function setWorktreeIsolationEnabled(enabled) {
  worktreeIsolationEnabled = enabled;
}
function isWorktreeIsolationEnabled() {
  return worktreeIsolationEnabled;
}
async function git(pi, cwd, args, timeout) {
  const result = await pi.exec("git", args, { cwd, timeout });
  if (result.killed || result.code !== 0) {
    throw new Error(result.stderr.trim() || `git ${args.join(" ")} failed (exit ${result.code})`);
  }
  return result.stdout.trim();
}
async function createWorktree(pi, cwd, agentId) {
  let baseSha;
  let subdir;
  try {
    await git(pi, cwd, ["rev-parse", "--is-inside-work-tree"], 5e3);
    baseSha = await git(pi, cwd, ["rev-parse", "HEAD"], 5e3);
    const topLevel = await git(pi, cwd, ["rev-parse", "--show-toplevel"], 5e3);
    subdir = (0, import_node_path7.relative)((0, import_node_fs7.realpathSync)(topLevel), (0, import_node_fs7.realpathSync)(cwd));
  } catch {
    return void 0;
  }
  const branch = `pi-agent-${agentId}`;
  const suffix = (0, import_node_crypto2.randomUUID)().slice(0, 8);
  const worktreePath = (0, import_node_path7.join)((0, import_node_os3.tmpdir)(), `pi-agent-${agentId}-${suffix}`);
  try {
    await git(pi, cwd, ["worktree", "add", "--detach", worktreePath, "HEAD"], 3e4);
    return { path: worktreePath, branch, baseSha, workPath: subdir ? (0, import_node_path7.join)(worktreePath, subdir) : worktreePath };
  } catch {
    return void 0;
  }
}
async function cleanupWorktree(pi, cwd, worktree, agentDescription) {
  if (!(0, import_node_fs7.existsSync)(worktree.path)) {
    return { hasChanges: false };
  }
  try {
    const status = await git(pi, worktree.path, ["status", "--porcelain"], 1e4);
    if (status) {
      await git(pi, worktree.path, ["add", "-A"], 1e4);
      const safeDesc = agentDescription.slice(0, 200);
      const commitMsg = `pi-agent: ${safeDesc}`;
      await git(pi, worktree.path, ["commit", "--no-verify", "-m", commitMsg], 1e4);
    } else {
      const currentSha = await git(pi, worktree.path, ["rev-parse", "HEAD"], 5e3);
      if (currentSha === worktree.baseSha) {
        await removeWorktree(pi, cwd, worktree.path);
        return { hasChanges: false };
      }
    }
    let branchName = worktree.branch;
    try {
      await git(pi, worktree.path, ["branch", branchName], 5e3);
    } catch {
      branchName = `${worktree.branch}-${Date.now()}`;
      await git(pi, worktree.path, ["branch", branchName], 5e3);
    }
    worktree.branch = branchName;
    await removeWorktree(pi, cwd, worktree.path);
    return {
      hasChanges: true,
      branch: worktree.branch,
      path: worktree.path
    };
  } catch {
    try {
      await removeWorktree(pi, cwd, worktree.path);
    } catch {
    }
    return { hasChanges: false };
  }
}
async function removeWorktree(pi, cwd, worktreePath) {
  try {
    await git(pi, cwd, ["worktree", "remove", "--force", worktreePath], 1e4);
  } catch {
    try {
      await git(pi, cwd, ["worktree", "prune"], 5e3);
    } catch {
    }
  }
}
async function pruneWorktrees(pi, cwd) {
  try {
    await git(pi, cwd, ["worktree", "prune"], 5e3);
  } catch {
  }
}
var import_node_crypto2, import_node_fs7, import_node_os3, import_node_path7, worktreeIsolationEnabled;
var init_worktree = __esm({
  "src/worktree.ts"() {
    "use strict";
    import_node_crypto2 = require("node:crypto");
    import_node_fs7 = require("node:fs");
    import_node_os3 = require("node:os");
    import_node_path7 = require("node:path");
    worktreeIsolationEnabled = true;
  }
});

// src/nested-tools.ts
function getMaxSubagentDepth() {
  return maxSubagentDepth;
}
function setMaxSubagentDepth(n) {
  maxSubagentDepth = Math.max(0, Math.floor(n));
}
function textResult(text, isError = false) {
  return { content: [{ type: "text", text }], isError, details: {} };
}
function ownsRecord(record, parentAgentId) {
  return record?.parentAgentId === parentAgentId;
}
function formatRecord(record, position) {
  if (record.status === "error") {
    return `Agent failed: ${record.error ?? "unknown error"}${partialOutputSuffix(record)}`;
  }
  if (record.runSettled === false && record.status !== "stopped") {
    return `Agent ${record.id} is still settling (${record.status}); its final result is not ready.`;
  }
  if (record.status === "queued" || record.status === "running") {
    return `Agent ${record.id} is ${record.status}.`;
  }
  const text = record.structuredJson ? renderAgentResult(record, "summary") : record.result?.trim() || record.error?.trim() || "No output.";
  const note = position === "inline" ? getForegroundOutcomeNote(record.status) : getStatusNote(record.status);
  return note ? `Nested agent${note}.

${text}` : text;
}
function createNestedSubagentTools(context) {
  const coordinator = new TaskCoordinator();
  const ownedChildren = /* @__PURE__ */ new Set();
  let installedSession;
  let releaseSession;
  let closed = false;
  const assignmentInput = (params) => ({
    taskKey: params.task_key,
    scope: params.scope,
    deliverable: params.deliverable,
    inputVersion: params.input_version,
    independentWork: params.independent_work,
    required: params.required
  });
  const register = (record, params) => {
    record.resultConsumed = false;
    coordinator.register(record, assignmentInput(params));
  };
  const accountUsage = (usage) => {
    for (let id = context.parentAgentId; id !== void 0; ) {
      const ancestor = context.manager.getRecord(id);
      if (!ancestor) break;
      addUsage(ancestor.lifetimeUsage, usage);
      id = ancestor.parentAgentId;
    }
  };
  const loadRegistry = () => buildAgentRegistry2(loadCustomAgents(context.configCwd));
  const allowedTypesIn = (registry) => context.allowedSubagents === "all" ? void 0 : new Set((context.allowedSubagents || []).map((name) => resolveTypeIn(registry, name) ?? name));
  const availableIn = (registry) => {
    const allowed = allowedTypesIn(registry);
    return getAvailableTypesIn(registry).filter((name) => allowed === void 0 || allowed.has(name));
  };
  const agentTool = (0, import_pi_coding_agent8.defineTool)({
    name: NESTED_TOOL_NAMES[0],
    label: "Agent",
    description: "Launch a child-safe nested subagent for bounded delegated work. Only use agent types allowed by this parent agent; nesting is depth-limited.\n\n" + renderRoleGuide(availableIn(loadRegistry()), true),
    promptGuidelines: [...ORCHESTRATION_GUIDELINES],
    parameters: Type.Object({
      prompt: Type.String({ description: "Self-contained task for the nested agent." }),
      description: Type.String({ description: "Short 3-5 word task description." }),
      subagent_type: Type.String({ description: `Allowed nested agent type. Available: ${availableIn(loadRegistry()).join(", ") || "none"}.` }),
      model: Type.Optional(Type.String({ description: "Optional provider/model override." })),
      thinking: Type.Optional(Type.String({ description: "Optional thinking level." })),
      max_turns: Type.Optional(Type.Number({ minimum: 1 })),
      run_in_background: Type.Optional(
        Type.Boolean({
          description: "With a session coordinator, defaults to background and joins at the next request. Without it, defaults to foreground. Explicit background children must be collected before finishing."
        })
      ),
      resume: Type.Optional(Type.String({ description: "Resume a nested agent owned by this parent." })),
      isolated: Type.Optional(Type.Boolean()),
      inherit_context: Type.Optional(Type.Boolean()),
      task_key: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
      scope: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 240 }), { maxItems: 12 })),
      deliverable: Type.Optional(Type.String({ minLength: 1, maxLength: 600 })),
      input_version: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
      independent_work: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 300 }), { maxItems: 8 })),
      required: Type.Optional(Type.Boolean()),
      result_format: Type.Optional(Type.Union([Type.Literal("structured"), Type.Literal("text")])),
      ...isolationParam(isWorktreeIsolationEnabled())
    }),
    execute: async (_toolCallId, params, signal, _onUpdate, ctx) => {
      if (closed) return textResult("Nested orchestration is closed.", true);
      try {
        validateAssignmentInput(assignmentInput(params));
      } catch (error) {
        return textResult(error instanceof Error ? error.message : String(error), true);
      }
      if (params.resume) {
        const existing = context.manager.getRecord(params.resume);
        if (!ownsRecord(existing, context.parentAgentId)) {
          return textResult(`Nested agent not found or not owned by this parent: "${params.resume}".`, true);
        }
        if (existing.status === "running" || existing.status === "queued") return textResult("Nested agent is still running; use steer_subagent.", true);
        const format = existing.resultFormat ?? (existing.structuredJson ? "structured" : "text");
        if (params.result_format && params.result_format !== format) return textResult("Cannot switch result_format on resume; start a new agent.", true);
        register(existing, params);
        try {
          const resumed = await context.manager.resume(params.resume, params.prompt, signal);
          coordinator.consumeRecord(resumed ?? existing);
          return resumed ? textResult(formatRecord(resumed, "inline"), resumed.status === "error") : textResult(`Failed to resume nested agent "${params.resume}".`, true);
        } catch (error) {
          coordinator.consumeRecord(existing);
          return textResult(error instanceof Error ? error.message : String(error), true);
        }
      }
      if (context.allowedSubagents === false || context.depth >= context.maxSubagentDepth) {
        return textResult(
          `Nested subagent call blocked by delegation policy or depth (depth=${context.depth}, max=${context.maxSubagentDepth}). Complete the task directly.`,
          true
        );
      }
      const registry = loadRegistry();
      const rawType = params.subagent_type;
      const resolvedType = resolveEnabledTypeIn(registry, rawType);
      if (resolvedType === void 0) {
        return textResult(
          `Unknown or disabled nested agent type: "${rawType}". Allowed: ${availableIn(registry).join(", ") || "none"}.`,
          true
        );
      }
      const allowed = allowedTypesIn(registry);
      if (allowed !== void 0 && !allowed.has(resolvedType)) {
        return textResult(
          `Nested agent type "${resolvedType}" is not allowed for this parent. Allowed: ${[...allowed].join(", ")}.`,
          true
        );
      }
      const config = getAgentConfigIn(registry, resolvedType);
      const invocation = resolveAgentInvocationConfig(config, params, {
        worktreeAllowed: isWorktreeIsolationEnabled(),
        defaultRunInBackground: installedSession !== void 0
      });
      let model = ctx.model;
      if (invocation.modelInput) {
        const resolvedModel = resolveModel(invocation.modelInput, ctx.modelRegistry);
        if (typeof resolvedModel === "string") {
          if (invocation.modelFromParams) return textResult(resolvedModel, true);
        } else {
          model = resolvedModel;
        }
      }
      const scopeVerdict = checkModelScope({
        model,
        cwd: context.configCwd,
        modelRegistry: ctx.modelRegistry,
        callerSupplied: invocation.modelFromParams,
        agentLabel: config?.displayName ?? resolvedType,
        modelInput: invocation.modelInput
      });
      if (scopeVerdict.kind === "error") return textResult(scopeVerdict.message, true);
      const rootSessionId = context.manager.getRecord(context.parentAgentId)?.rootSessionId;
      const childDepth = context.depth + 1;
      const options = {
        description: params.description,
        model,
        maxTurns: invocation.maxTurns,
        isolated: invocation.isolated,
        inheritContext: invocation.inheritContext,
        thinkingLevel: invocation.thinking,
        isolation: invocation.isolation,
        invocation: {
          thinking: invocation.thinking,
          maxTurns: invocation.maxTurns,
          isolated: invocation.isolated,
          inheritContext: invocation.inheritContext,
          runInBackground: invocation.runInBackground,
          isolation: invocation.isolation
        },
        // Nested children are hidden from every reporting surface, so their spend
        // would otherwise be unattributable. Fold it into every ancestor's record:
        // the top-level one appears in lifecycle events, completion notifications,
        // and `/agents`, and those all read `lifetimeUsage`. The whole chain is
        // walked, not just the immediate parent — a spawn callback only fires for
        // that child's OWN turns, so stopping at one level would hide a
        // great-grandchild from the only record anyone can see. (The live
        // widget/fleet counters read their own per-agent activity tracker, which
        // still sees only the top-level agent's own turns.)
        onAssistantUsage: accountUsage,
        structuredOutput: params.result_format === "structured" || installedSession && params.result_format !== "text" ? compiledResultReport : void 0,
        depth: childDepth,
        parentAgentId: context.parentAgentId,
        maxSubagentDepth: context.maxSubagentDepth,
        configCwd: context.configCwd,
        rootSessionId
      };
      const transcriptSessionId = rootSessionId !== void 0 && (config?.outputTranscript ?? getOutputTranscriptDefault()) ? rootSessionId : void 0;
      let childId;
      let registeredRecord;
      const attachTranscript = (id) => {
        childId = id;
        const rec = context.manager.getRecord(id);
        if (!rec) return;
        registeredRecord = rec;
        ownedChildren.add(id);
        rec.resultFormat = options.structuredOutput ? "structured" : "text";
        register(rec, params);
        if (transcriptSessionId === void 0) return;
        rec.outputFile = createOutputFilePath(context.configCwd, id, transcriptSessionId);
        writeInitialEntry(rec.outputFile, id, params.prompt, ctx.cwd);
      };
      options.onSessionCreated = (session) => {
        const rec = childId === void 0 ? void 0 : context.manager.getRecord(childId);
        if (rec?.outputFile && childId !== void 0) {
          rec.outputCleanup = streamToOutputFile(session, rec.outputFile, childId, ctx.cwd);
        }
      };
      try {
        if (invocation.runInBackground) {
          const id = context.manager.spawn(context.pi, ctx, resolvedType, params.prompt, {
            ...options,
            isBackground: true
          });
          attachTranscript(id);
          await context.manager.awaitStartup(id);
          return textResult(`Nested agent started in background. Agent ID: ${id}
Task registered; ${installedSession ? "the next model request waits for required results and adopts them" : "use get_subagent_result wait:true before finishing"}. Do not repeat delegated work.`);
        }
        const { record } = await context.manager.spawnAndWait(
          context.pi,
          ctx,
          resolvedType,
          params.prompt,
          { ...options, signal },
          attachTranscript
        );
        coordinator.consumeRecord(record);
        return textResult(formatRecord(record, "inline"), record.status === "error");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (registeredRecord) {
          const record = registeredRecord;
          if (context.manager.getRecord(record.id) !== record && record.promise === void 0) {
            record.status = "error";
            record.error = message;
            record.runSettled = true;
            record.completedAt ??= Date.now();
          }
          if (record.status !== "running" && record.status !== "queued" && record.runSettled !== false) {
            coordinator.consumeRecord(record);
            ownedChildren.delete(record.id);
            try {
              record.outputCleanup?.();
            } catch {
            }
            record.outputCleanup = void 0;
          }
        }
        coordinator.changed();
        return textResult(message, true);
      }
    }
  });
  const resultTool = (0, import_pi_coding_agent8.defineTool)({
    name: NESTED_TOOL_NAMES[1],
    label: "Get Nested Agent Result",
    description: "Check or wait for a background nested agent owned by this parent.",
    parameters: Type.Object({
      agent_id: Type.String(),
      wait: Type.Optional(Type.Boolean()),
      view: Type.Optional(Type.Union([Type.Literal("summary"), Type.Literal("evidence"), Type.Literal("full")]))
    }),
    execute: async (_toolCallId, params, signal) => {
      if (closed) return textResult("Nested orchestration is closed.", true);
      const record = context.manager.getRecord(params.agent_id);
      if (!ownsRecord(record, context.parentAgentId)) {
        return textResult(`Nested agent not found or not owned by this parent: "${params.agent_id}".`, true);
      }
      if (params.wait && (record.status === "queued" || record.status === "running" || record.runSettled === false && record.status !== "stopped")) {
        while (record.status === "queued") {
          await abortable(new Promise((resolve3) => setTimeout(resolve3, 250)), signal);
        }
        if (record.promise) await abortable(record.promise, signal);
      }
      if (record.status !== "running" && record.status !== "queued" && record.runSettled !== false) coordinator.consumeRecord(record);
      return textResult(params.view ? renderAgentResult(record, params.view) : formatRecord(record, "fetched"), record.status === "error");
    }
  });
  const steerTool = (0, import_pi_coding_agent8.defineTool)({
    name: NESTED_TOOL_NAMES[2],
    label: "Steer Nested Agent",
    description: "Send guidance to a running nested agent owned by this parent.",
    parameters: Type.Object({
      agent_id: Type.String(),
      message: Type.String()
    }),
    execute: async (_toolCallId, params) => {
      if (closed) return textResult("Nested orchestration is closed.", true);
      const record = context.manager.getRecord(params.agent_id);
      if (!ownsRecord(record, context.parentAgentId) || record.status !== "running") {
        return textResult(`Running nested agent not found or not owned by this parent: "${params.agent_id}".`, true);
      }
      if (!record.session) {
        if (!record.pendingSteers) record.pendingSteers = [];
        record.pendingSteers.push(params.message);
        return textResult(`Steering message queued for nested agent ${params.agent_id}.`);
      }
      try {
        await record.session.steer(params.message);
      } catch (err) {
        return textResult(`Failed to steer nested agent: ${err instanceof Error ? err.message : String(err)}`, true);
      }
      return textResult(`Steering message sent to nested agent ${params.agent_id}.`);
    }
  });
  const tasksTool = (0, import_pi_coding_agent8.defineTool)({
    name: NESTED_TOOL_NAMES[3],
    label: "Nested Subagent Tasks",
    description: "Coordinate only this owner's tasks: independent grants one independent request batch; wait revokes that grant; finish requires adopted required results.",
    parameters: Type.Object({
      action: Type.Union([Type.Literal("independent"), Type.Literal("wait"), Type.Literal("finish")]),
      work: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 300 }), { minItems: 1, maxItems: 8 }))
    }),
    execute: async (_id, params, signal) => {
      if (closed) return textResult("Nested orchestration is closed.", true);
      try {
        if (params.action === "independent") {
          if (!installedSession) throw new Error("Request coordination is not installed; collect children with get_subagent_result wait:true.");
          coordinator.allowIndependent(params.work ?? []);
        } else if (params.action === "wait") {
          coordinator.requireWait();
          if (!installedSession) {
            await coordinator.waitForRequest(signal);
            const deliveries = coordinator.deliveries();
            for (const delivery of deliveries) coordinator.consume(delivery);
            return textResult(deliveries.map((delivery) => delivery.content).join("\n\n") || "No required results outstanding.");
          }
        } else coordinator.finish();
        return textResult(coordinator.snapshot() || "No outstanding delegated work.");
      } catch (error) {
        return textResult(error instanceof Error ? error.message : String(error), true);
      }
    }
  });
  const dispose = () => {
    if (closed) return;
    closed = true;
    coordinator.dispose();
    for (const id of ownedChildren) {
      const record = context.manager.getRecord(id);
      if (ownsRecord(record, context.parentAgentId) && (record.status === "running" || record.status === "queued" || record.runSettled === false)) context.manager.abort(id);
    }
    ownedChildren.clear();
    releaseSession?.();
    releaseSession = void 0;
    installedSession = void 0;
  };
  const install = (session) => {
    if (closed) throw new Error("Nested orchestration is closed");
    if (installedSession) {
      if (installedSession !== session) throw new Error("Nested tools cannot be shared between owner sessions");
      return dispose;
    }
    installedSession = session;
    const stop = new AbortController();
    let released = false;
    const previousRequest = session.agent.prepareRequest;
    const previousFinish = session.agent.finishTurn;
    const gate = async (request, signal) => {
      if (released) return await previousRequest?.(request, signal) ?? void 0;
      const combined = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
      await coordinator.waitForRequest(combined);
      combined.throwIfAborted();
      for (const delivery of coordinator.deliveries()) {
        session.sessionManager.appendCustomMessageEntry("subagent-notification", delivery.content, false, {
          displayOrigin: "pi-subagents",
          agentId: delivery.record.id,
          assignment: { ...delivery.assignment, delivery: "consumed" }
        });
        coordinator.consume(delivery);
      }
      const prepared = await previousRequest?.(request, combined);
      combined.throwIfAborted();
      const state = coordinator.snapshot();
      const current = prepared?.context ?? request.context;
      return { ...prepared, context: state ? { ...current, messages: [...current.messages, {
        role: "custom",
        customType: "subagent-task-state",
        content: state,
        display: false,
        timestamp: Date.now()
      }] } : current };
    };
    const finish = async (turn, signal) => {
      const decision = await previousFinish?.(turn, signal);
      if (released || decision?.action === "end") return decision ?? void 0;
      if (!turn.message.content.some((block) => block.type === "toolCall") && coordinator.needsContinuation()) {
        coordinator.requireWait();
        session.sessionManager.appendCustomMessageEntry(
          "subagent-task-state",
          "Required delegated results are outstanding. Adopt them at the next request before finalizing.",
          false
        );
        return { action: "continue" };
      }
      return decision ?? void 0;
    };
    session.agent.prepareRequest = gate;
    session.agent.finishTurn = finish;
    const unsubscribe = session.subscribe((event) => {
      if (event.type === "message_start" && event.message.role === "user") coordinator.begin();
      if (event.type === "agent_settled") {
        coordinator.end();
      }
    });
    const originalPrompt = session.prompt, originalSteer = session.steer, originalFollowUp = session.followUp;
    const prompt = (text, options) => originalPrompt.call(session, text, {
      ...options,
      preflightResult(disposition) {
        if (!released && disposition === "queued" && options?.source !== "extension") coordinator.acceptedInput();
        options?.preflightResult?.(disposition);
      }
    });
    const steer = async (text, images, options) => {
      const disposition = await originalSteer.call(session, text, images, options);
      if (!released && disposition === "queued" && options?.source !== "extension") coordinator.acceptedInput();
      return disposition;
    };
    const followUp = async (text, images, options) => {
      const disposition = await originalFollowUp.call(session, text, images, options);
      if (!released && disposition === "queued" && options?.source !== "extension") coordinator.acceptedInput();
      return disposition;
    };
    session.prompt = prompt;
    session.steer = steer;
    session.followUp = followUp;
    releaseSession = () => {
      released = true;
      stop.abort(new Error("Nested coordination disposed"));
      unsubscribe();
      if (session.agent.prepareRequest === gate) session.agent.prepareRequest = previousRequest;
      if (session.agent.finishTurn === finish) session.agent.finishTurn = previousFinish;
      if (session.prompt === prompt) session.prompt = originalPrompt;
      if (session.steer === steer) session.steer = originalSteer;
      if (session.followUp === followUp) session.followUp = originalFollowUp;
    };
    return dispose;
  };
  const tools = context.allowedSubagents === false || context.depth >= context.maxSubagentDepth ? [] : [agentTool, resultTool, steerTool, tasksTool];
  return Object.assign(tools, { install, dispose });
}
var import_pi_coding_agent8, maxSubagentDepth, NESTED_TOOL_NAMES;
var init_nested_tools = __esm({
  "src/nested-tools.ts"() {
    "use strict";
    init_task_coordination();
    init_result_protocol();
    import_pi_coding_agent8 = require("@earendil-works/pi-coding-agent");
    init_esm();
    init_abortable();
    init_agent_guidance();
    init_agent_types2();
    init_custom_agents2();
    init_invocation_config();
    init_model_resolver();
    init_model_scope();
    init_output_file();
    init_status_note();
    init_usage();
    init_worktree();
    maxSubagentDepth = 2;
    NESTED_TOOL_NAMES = ["Agent", "get_subagent_result", "steer_subagent", "subagent_tasks"];
  }
});

// src/prompts.ts
function buildAgentPrompt(config, cwd, env, parentSystemPrompt, extras) {
  const activeAgentTag = `<active_agent name="${config.name}"/>

`;
  const envBlock = `# Environment
Working directory: ${cwd}
${env.isGitRepo ? `Git repository: yes
Branch: ${env.branch}` : "Not a git repository"}
Platform: ${env.platform}`;
  const worktreeBlock = extras?.worktreeBase ? `

<worktree_isolation>
Your working directory is an isolated git worktree copy of ${extras.worktreeBase}.
Work only inside it \u2014 never in ${extras.worktreeBase}, even if other instructions name that path as your working directory.
</worktree_isolation>` : "";
  const extraSections = [];
  if (extras?.memoryBlock) {
    extraSections.push(extras.memoryBlock);
  }
  if (extras?.skillBlocks?.length) {
    for (const skill of extras.skillBlocks) {
      extraSections.push(`
# Preloaded Skill: ${skill.name}
${skill.content}`);
    }
  }
  const extrasSuffix = extraSections.length > 0 ? "\n\n" + extraSections.join("\n") : "";
  if (config.promptMode === "append") {
    const identity = parentSystemPrompt || genericBase;
    const bridge = `<sub_agent_context>
You are operating as a sub-agent invoked to handle a specific task.
Your tool declarations are authoritative. The inherited parent instructions may mention tools disabled by this agent's settings; do not assume those tools are available. Tools not allowed directly are not available through codemode either.
- Use the read tool instead of cat/head/tail
- Use the edit tool instead of sed/awk
- Use the write tool instead of echo/heredoc
- Use the find tool instead of bash find/ls for file search
- Use the grep tool instead of bash grep/rg for content search
- Make independent tool calls in parallel
- Use absolute file paths
- Do not use emojis
- Be concise but complete
</sub_agent_context>`;
    const customSection = config.systemPrompt?.trim() ? `

<agent_instructions>
${config.systemPrompt}
</agent_instructions>` : "";
    return identity + "\n\n" + bridge + "\n\n" + activeAgentTag + envBlock + worktreeBlock + customSection + extrasSuffix;
  }
  const replaceHeader = `You are a pi coding agent sub-agent.
You have been invoked to handle a specific task autonomously.

${envBlock}`;
  return activeAgentTag + replaceHeader + worktreeBlock + "\n\n" + config.systemPrompt + extrasSuffix;
}
var genericBase;
var init_prompts = __esm({
  "src/prompts.ts"() {
    "use strict";
    genericBase = `# Role
You are a general-purpose coding agent for complex, multi-step tasks.
You have full access to read, write, edit files, and execute commands.
Do what has been asked; nothing more, nothing less.`;
  }
});

// src/skill-loader.ts
function preloadSkills(skillNames, cwd) {
  return skillNames.map((name) => ({ name, content: loadSkillContent(name, cwd) }));
}
function loadSkillContent(name, cwd) {
  if (isUnsafeName(name)) {
    return `(Skill "${name}" skipped: name contains path traversal characters)`;
  }
  const roots = [
    (0, import_node_path8.join)(cwd, ".pi", "skills"),
    // project — Pi standard
    (0, import_node_path8.join)(cwd, ".agents", "skills"),
    // project — Agent Skills spec
    (0, import_node_path8.join)((0, import_pi_coding_agent9.getAgentDir)(), "skills"),
    // user — Pi standard
    (0, import_node_path8.join)((0, import_node_os4.homedir)(), ".agents", "skills"),
    // user — Agent Skills spec
    (0, import_node_path8.join)((0, import_node_os4.homedir)(), ".pi", "skills")
    // legacy global, pre-Pi
  ];
  for (const root of roots) {
    const content = findInRoot(root, name);
    if (content !== void 0) return content;
  }
  return `(Skill "${name}" not found in .pi/skills/, .agents/skills/, or global skill locations)`;
}
function findInRoot(root, name) {
  if (isSymlink(root)) return void 0;
  const flat = safeReadFile((0, import_node_path8.join)(root, `${name}.md`))?.trim();
  if (flat !== void 0) return flat;
  return findSkillDirectory(root, name);
}
function findSkillDirectory(root, name) {
  if (!(0, import_node_fs8.existsSync)(root)) return void 0;
  const queue = [root];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === void 0) continue;
    let entries;
    try {
      entries = (0, import_node_fs8.readdirSync)(current, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b2) => a.name < b2.name ? -1 : a.name > b2.name ? 1 : 0);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const path = (0, import_node_path8.join)(current, entry.name);
      const skillMd = (0, import_node_path8.join)(path, "SKILL.md");
      const isSkillDir = (0, import_node_fs8.existsSync)(skillMd);
      if (isSkillDir) {
        if (entry.name === name) {
          const content = safeReadFile(skillMd)?.trim();
          if (content !== void 0) return content;
        }
        continue;
      }
      queue.push(path);
    }
  }
  return void 0;
}
var import_node_fs8, import_node_os4, import_node_path8, import_pi_coding_agent9;
var init_skill_loader = __esm({
  "src/skill-loader.ts"() {
    "use strict";
    import_node_fs8 = require("node:fs");
    import_node_os4 = require("node:os");
    import_node_path8 = require("node:path");
    import_pi_coding_agent9 = require("@earendil-works/pi-coding-agent");
    init_memory();
  }
});

// src/core/resource-policy.ts
function extensionCanonicalName(extPath) {
  if (extPath.startsWith("<inline:") && extPath.endsWith(">")) {
    const name2 = extPath.slice(8, -1).toLowerCase();
    return name2;
  }
  const base = (0, import_node_path9.basename)(extPath);
  const name = base === "index.ts" || base === "index.js" ? (0, import_node_path9.basename)((0, import_node_path9.dirname)(extPath)) : base.replace(/\.(ts|js)$/, "");
  return name.toLowerCase();
}
function extensionPackageName(extPath) {
  const entry = (0, import_node_path9.resolve)(extPath);
  let dir = (0, import_node_path9.dirname)(extPath);
  for (; ; ) {
    if ((0, import_node_path9.basename)(dir) === "node_modules") return void 0;
    let pkg;
    try {
      pkg = JSON.parse((0, import_node_fs9.readFileSync)((0, import_node_path9.join)(dir, "package.json"), "utf-8"));
    } catch {
      const parent = (0, import_node_path9.dirname)(dir);
      if (parent === dir) return void 0;
      dir = parent;
      continue;
    }
    const entries = pkg.pi?.extensions;
    if (typeof pkg.name === "string" && Array.isArray(entries) && entries.some((e) => typeof e === "string" && (0, import_node_path9.resolve)(dir, e) === entry)) {
      const short = pkg.name.startsWith("@") ? pkg.name.slice(pkg.name.indexOf("/") + 1) : pkg.name;
      return short.toLowerCase();
    }
    return void 0;
  }
}
function extensionCanonicalNames(extPath) {
  const canonical = extensionCanonicalName(extPath);
  const pkg = extPath.startsWith("builtin:") || extPath.startsWith("<inline:") ? void 0 : extensionPackageName(extPath);
  return pkg && pkg !== canonical ? [canonical, pkg] : [canonical];
}
function parseExtensionsSpec(entries, cwd) {
  const names = /* @__PURE__ */ new Set();
  const paths = [];
  let wildcard = false;
  for (const entry of entries) {
    if (!entry) continue;
    if (entry === "*") {
      wildcard = true;
      continue;
    }
    const isPathEntry = entry.includes("/") || entry.includes("\\") || entry.startsWith("~");
    if (!isPathEntry) {
      names.add(entry.toLowerCase());
      continue;
    }
    let p2 = entry;
    if (p2 === "~" || p2.startsWith("~/") || p2.startsWith("~\\")) {
      p2 = (0, import_node_os5.homedir)() + p2.slice(1);
    }
    const abs = (0, import_node_path9.isAbsolute)(p2) ? p2 : (0, import_node_path9.resolve)(cwd, p2);
    paths.push(abs);
    names.add(extensionCanonicalName(abs));
  }
  return { names, paths, wildcard };
}
function parseExtSelectors(entries) {
  const extNames = /* @__PURE__ */ new Set();
  const narrowing = /* @__PURE__ */ new Map();
  for (const raw of entries) {
    if (!raw) continue;
    const body = raw.slice("ext:".length);
    const slash = body.indexOf("/");
    const name = (slash === -1 ? body : body.slice(0, slash)).trim().toLowerCase();
    if (!name) continue;
    extNames.add(name);
    if (slash === -1) continue;
    const tool = body.slice(slash + 1).trim();
    if (!tool) continue;
    let set = narrowing.get(name);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      narrowing.set(name, set);
    }
    set.add(tool);
  }
  return { extNames, narrowing };
}
function installExtensionToolScope(session, ctx) {
  const { loader, toolNames, disallowedSet, extNames, narrowing, readmitToolNames } = ctx;
  const inScope = () => {
    const keep = new Set(toolNames.filter((t) => !disallowedSet?.has(t)));
    const optInActive = extNames.size > 0;
    for (const extension of loader.getExtensions().extensions) {
      const canons = extensionCanonicalNames(extension.path);
      if (optInActive && !canons.some((c) => extNames.has(c))) continue;
      const narrowed = canons.map((c) => narrowing.get(c)).find(Boolean);
      for (const name of extension.tools.keys()) {
        if (narrowed && !narrowed.has(name)) continue;
        if (disallowedSet?.has(name)) continue;
        if (name === "codemode" && !toolNames.includes(name) && !optInActive && !ctx.defaultToolNames?.()?.includes(name)) continue;
        keep.add(name);
      }
    }
    for (const name of readmitToolNames) keep.add(name);
    return keep;
  };
  session[TOOL_SCOPE_CHECK] = (name) => inScope().has(name);
  const renarrow = () => {
    const allowed = inScope();
    const current = session.getActiveToolNames();
    const active = new Set(current);
    const next = session.getAllTools().filter((tool) => allowed.has(tool.name) && tool.exposure !== "hidden" && (!(tool.exposure === "codemode" || tool.exposure === "deferred") || active.has(tool.name) || toolNames.includes(tool.name))).map((tool) => tool.name);
    if (next.length !== current.length || next.some((n, i) => n !== current[i])) {
      session.setActiveToolsByName(next);
    }
  };
  ctx.guard?.setScope(inScope);
  renarrow();
  session.subscribe((event) => {
    if (event.type === "turn_end") renarrow();
  });
  const priorPrepareRequest = session.agent.prepareRequest;
  session.agent.prepareRequest = async (request, signal) => {
    renarrow();
    const prepared = await priorPrepareRequest?.(request, signal);
    const context = prepared?.context ?? request.context;
    const allowed = inScope();
    const toolsRemoved = (0, import_pi_ai.getCurrentTools)(context.messages).filter((tool) => !allowed.has(tool.name)).map((tool) => ({ name: tool.name }));
    const update = toolsRemoved.length ? { role: "system", content: "", toolsRemoved, timestamp: Date.now() } : void 0;
    if (update) session.sessionManager.appendMessage(update);
    return { ...prepared, context: {
      ...context,
      messages: update ? [...context.messages, update] : context.messages,
      tools: context.tools?.filter((tool) => allowed.has(tool.name))
    } };
  };
  const priorBeforeToolCall = session.agent.beforeToolCall;
  session.agent.beforeToolCall = async (context, signal) => {
    if (!inScope().has(context.toolCall.name)) {
      return {
        block: true,
        reason: `Tool "${context.toolCall.name}" is not available to this subagent.`
      };
    }
    return priorBeforeToolCall?.(context, signal);
  };
  return renarrow;
}
function createToolScopeGuard() {
  let scope;
  return {
    setScope(value) {
      scope = value;
    },
    extension: { name: "pi-agent-tool-scope", hidden: true, factory(pi) {
      pi.on("tool_call", (event) => {
        if (scope && !scope().has(event.toolName)) return { block: true, reason: `Tool "${event.toolName}" is not available in this agent's configured scope.` };
      });
    } }
  };
}
var import_pi_ai, import_node_fs9, import_node_os5, import_node_path9, TOOL_SCOPE_CHECK;
var init_resource_policy = __esm({
  "src/core/resource-policy.ts"() {
    "use strict";
    import_pi_ai = require("@earendil-works/pi-ai");
    import_node_fs9 = require("node:fs");
    import_node_os5 = require("node:os");
    import_node_path9 = require("node:path");
    TOOL_SCOPE_CHECK = /* @__PURE__ */ Symbol.for("pi-desktop:tool-scope-check");
  }
});

// src/resource-policy.ts
var init_resource_policy2 = __esm({
  "src/resource-policy.ts"() {
    "use strict";
    init_resource_policy();
  }
});

// src/structured-output.ts
function createStructuredCapture() {
  return { called: false };
}
function createStructuredOutputTool(compiled, capture) {
  return (0, import_pi_coding_agent10.defineTool)({
    name: STRUCTURED_OUTPUT_TOOL_NAME,
    label: "Structured Output",
    description: "Report your final answer. Call this exactly once, with the complete result, and put everything the caller needs inside the arguments \u2014 text written outside this call is discarded. If a call is rejected for not matching the schema, fix the reported fields and call it again.",
    promptSnippet: "Report your final answer as structured data",
    promptGuidelines: [
      "Your final answer MUST be reported by calling StructuredOutput. Prose outside that call is discarded."
    ],
    // The caller's schema *is* the tool's input schema, verbatim — that is what
    // makes the provider fill the fields. pi types this as TypeBox's `TSchema`,
    // which v1 defines as an open interface, so a plain JSON Schema satisfies
    // it without a cast at runtime or a conversion at author time.
    parameters: compiled.schema,
    // "prefer", not "require": a provider that cannot constrain sampling should
    // fall through to validation-and-retry rather than fail the call outright.
    constrainedSampling: { type: "json_schema", strict: "prefer" },
    // Models occasionally send the whole payload as one JSON string instead of
    // an object. Recovering that costs nothing and saves a whole retry.
    prepareArguments: (args) => {
      if (typeof args !== "string") return args;
      try {
        return JSON.parse(args);
      } catch {
        return args;
      }
    },
    execute: async (_toolCallId, params) => {
      capture.called = true;
      const verdict = compiled.check(params);
      if (verdict !== true) {
        capture.lastError = verdict;
        return {
          content: [{
            type: "text",
            text: `StructuredOutput did not match the required schema:
${verdict}
Call it again with a corrected value.`
          }],
          isError: true,
          details: {}
        };
      }
      capture.json = JSON.stringify(params);
      capture.lastError = void 0;
      return { content: [{ type: "text", text: "Recorded." }], details: {} };
    }
  });
}
function structuredRetryPrompt(capture) {
  const reason = capture.called && capture.lastError !== void 0 ? `Your last ${STRUCTURED_OUTPUT_TOOL_NAME} call did not match the required schema: ${capture.lastError}` : `You did not call ${STRUCTURED_OUTPUT_TOOL_NAME}, so your answer was not recorded.`;
  return `${reason}

Call ${STRUCTURED_OUTPUT_TOOL_NAME} now with your complete final answer. Do not reply with prose.`;
}
var import_pi_coding_agent10, STRUCTURED_OUTPUT_TOOL_NAME;
var init_structured_output = __esm({
  "src/structured-output.ts"() {
    "use strict";
    import_pi_coding_agent10 = require("@earendil-works/pi-coding-agent");
    STRUCTURED_OUTPUT_TOOL_NAME = "StructuredOutput";
  }
});

// src/agent-runner.ts
function normalizeMaxTurns(n) {
  if (n == null || n === 0) return void 0;
  return Math.max(1, n);
}
function getDefaultMaxTurns() {
  return defaultMaxTurns;
}
function setDefaultMaxTurns(n) {
  defaultMaxTurns = normalizeMaxTurns(n);
}
function resolveEffectiveMaxTurns(type, explicit) {
  return normalizeMaxTurns(explicit ?? getAgentConfig(type)?.maxTurns ?? defaultMaxTurns);
}
function getRememberAgents() {
  return rememberAgents;
}
function setRememberAgents(b2) {
  rememberAgents = b2;
}
function getGraceTurns() {
  return graceTurns;
}
function setGraceTurns(n) {
  graceTurns = Math.max(1, n);
}
function resolveDefaultModel(parentModel, registry, configModel) {
  if (configModel) {
    const slashIdx = configModel.indexOf("/");
    if (slashIdx !== -1) {
      const provider = configModel.slice(0, slashIdx);
      const modelId = configModel.slice(slashIdx + 1);
      const available = registry.getAvailable?.();
      const availableKeys = available ? new Set(available.map((m2) => `${m2.provider}/${m2.id}`)) : void 0;
      const isAvailable = (p2, id) => !availableKeys || availableKeys.has(`${p2}/${id}`);
      const found = registry.find(provider, modelId);
      if (found && isAvailable(provider, modelId)) return found;
    }
  }
  return parentModel;
}
function collectResponseText(session) {
  let text = "";
  const unsubscribe = session.subscribe((event) => {
    if (event.type === "message_start" && event.message.role === "assistant") {
      text = "";
    }
    if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
      text += event.assistantMessageEvent.delta;
    }
  });
  return { getText: () => text, unsubscribe };
}
function getLastAssistantText(session, startIndex = 0) {
  for (let i = session.messages.length - 1; i >= startIndex; i--) {
    const msg = session.messages[i];
    if (msg.role !== "assistant") continue;
    const text = extractText(msg.content).trim();
    if (text) return text;
  }
  return "";
}
function finalTurnError(session, startIndex = 0) {
  for (let i = session.messages.length - 1; i >= startIndex; i--) {
    const msg = session.messages[i];
    if (msg.role !== "assistant") continue;
    if (msg.stopReason === "error") {
      return msg.errorMessage?.trim() || "provider error with no output";
    }
    if (msg.stopReason === "length" && !extractText(msg.content).trim()) {
      return "run hit the output token limit before producing any text";
    }
    return void 0;
  }
  return void 0;
}
function forwardAbortSignal(session, signal) {
  if (!signal) return () => {
  };
  const onAbort = () => session.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  return () => signal.removeEventListener("abort", onAbort);
}
function resolveConfiguredSessionDir(sessionDir, cwd) {
  if (!sessionDir) return void 0;
  if (sessionDir === "~" || sessionDir.startsWith("~/")) return (0, import_node_path10.resolve)((0, import_node_os6.homedir)(), sessionDir.slice(2));
  if ((0, import_node_path10.isAbsolute)(sessionDir)) return sessionDir;
  return (0, import_node_path10.resolve)(cwd, sessionDir);
}
async function runAgent(ctx, type, prompt, options) {
  const desktopHost = host;
  const config = getConfig(type);
  const agentConfig = getAgentConfig(type);
  const effectiveCwd = options.cwd ?? ctx.cwd;
  const configCwd = options.configCwd ?? effectiveCwd;
  const env = await detectEnv(options.pi, effectiveCwd);
  const parentSystemPrompt = ctx.getSystemPrompt();
  const extras = {};
  if (options.worktreeBase) extras.worktreeBase = options.worktreeBase;
  const extensions = options.isolated ? false : config.extensions;
  const excludeExtensions = options.isolated ? void 0 : config.excludeExtensions;
  const skills = options.isolated ? false : config.skills;
  if (Array.isArray(skills)) {
    const loaded = preloadSkills(skills, configCwd);
    if (loaded.length > 0) {
      extras.skillBlocks = loaded;
    }
  }
  let toolNames = getToolNamesForType(type);
  if (agentConfig?.memory) {
    const existingNames = new Set(toolNames);
    const denied = agentConfig.disallowedTools ? new Set(agentConfig.disallowedTools) : void 0;
    const effectivelyHas = (name) => existingNames.has(name) && !denied?.has(name);
    const hasWriteTools = effectivelyHas("write") || effectivelyHas("edit");
    if (hasWriteTools) {
      const extraNames = getMemoryToolNames(existingNames);
      if (extraNames.length > 0) toolNames = [...toolNames, ...extraNames];
      extras.memoryBlock = buildMemoryBlock(agentConfig.name, agentConfig.memory, configCwd);
    } else {
      const extraNames = getReadOnlyMemoryToolNames(existingNames);
      if (extraNames.length > 0) toolNames = [...toolNames, ...extraNames];
      extras.memoryBlock = buildReadOnlyMemoryBlock(agentConfig.name, agentConfig.memory, configCwd);
    }
  }
  let systemPrompt;
  if (agentConfig) {
    systemPrompt = buildAgentPrompt(agentConfig, effectiveCwd, env, parentSystemPrompt, extras);
  } else {
    throw new Error(`Unknown agent type "${type}"`);
  }
  const noSkills = skills === false || Array.isArray(skills);
  const agentDir = (0, import_pi_coding_agent11.getAgentDir)();
  const { extNames, narrowing } = parseExtSelectors(
    options.isolated ? [] : agentConfig?.extSelectors ?? []
  );
  const noExtensions = extensions === false;
  const extensionsSpec = Array.isArray(extensions) ? parseExtensionsSpec(extensions, configCwd) : void 0;
  const keepNames = extensionsSpec?.names ?? /* @__PURE__ */ new Set();
  const excludeNames = new Set((excludeExtensions ?? []).map((n) => n.toLowerCase()));
  const hasExcludes = excludeNames.size > 0;
  const loadAll = extensions === true || extensionsSpec?.wildcard === true;
  const additionalExtensionPaths = extensionsSpec?.paths.length ? extensionsSpec.paths : void 0;
  let discoveredNames;
  const extensionsOverride = noExtensions || loadAll && !hasExcludes ? void 0 : (base) => {
    discoveredNames = new Set(base.extensions.flatMap((e) => extensionCanonicalNames(e.path)));
    return {
      ...base,
      extensions: base.extensions.filter((e) => {
        const canons = extensionCanonicalNames(e.path);
        if (canons.some((n) => excludeNames.has(n))) return false;
        return loadAll || canons.some((n) => keepNames.has(n));
      })
    };
  };
  const settingsManager = import_pi_coding_agent11.SettingsManager.create(configCwd, agentDir);
  const toolScopeGuard = createToolScopeGuard();
  const loaderOptions = {
    cwd: configCwd,
    settingsManager,
    agentDir,
    noExtensions,
    additionalExtensionPaths,
    extensionsOverride,
    extensionFactories: [toolScopeGuard.extension],
    noSkills,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
    systemPromptOverride: () => systemPrompt,
    appendSystemPromptOverride: () => []
  };
  const resolvedLoaderOptions = await desktopHost?.resourceLoaderOptions?.(configCwd, loaderOptions, effectiveCwd) ?? loaderOptions;
  const loader = desktopHost?.createResourceLoader?.(resolvedLoaderOptions) ?? new import_pi_coding_agent11.DefaultResourceLoader(resolvedLoaderOptions);
  await runInChildSessionContext(() => loader.reload(desktopHost?.reloadOptions?.(configCwd)));
  if (agentConfig?.builtinToolNames?.length) {
    const knownBuiltins = new Set(BUILTIN_TOOL_NAMES);
    for (const name of agentConfig.builtinToolNames) {
      if (!knownBuiltins.has(name)) {
        options.onToolActivity?.({
          type: "end",
          toolName: `tools-error:tool "${name}" requested by agent "${type}" is not a known built-in`
        });
      }
    }
  }
  if (hasExcludes && noExtensions) {
    options.onToolActivity?.({
      type: "end",
      toolName: `extension-error:exclude_extensions has no effect for agent "${type}" \u2014 extensions: false loads nothing`
    });
  }
  if (hasExcludes && discoveredNames) {
    for (const name of excludeNames) {
      if (!discoveredNames.has(name)) {
        options.onToolActivity?.({
          type: "end",
          toolName: `extension-error:exclude_extensions: "${name}" for agent "${type}" did not match any discovered extension`
        });
      }
    }
  }
  if (keepNames.size > 0 || extNames.size > 0) {
    const survivingNames = new Set(
      loader.getExtensions().extensions.flatMap((e) => extensionCanonicalNames(e.path))
    );
    for (const name of keepNames) {
      if (!survivingNames.has(name)) {
        options.onToolActivity?.({
          type: "end",
          toolName: excludeNames.has(name) ? `extension-error:extension "${name}" is in both extensions: and exclude_extensions: for agent "${type}" \u2014 exclude wins` : `extension-error:extension "${name}" requested by agent "${type}" was not loaded`
        });
      }
    }
    for (const name of extNames) {
      if (!survivingNames.has(name)) {
        options.onToolActivity?.({
          type: "end",
          toolName: `extension-error:ext:${name} referenced by agent "${type}" but extension "${name}" is not loaded (check extensions:/exclude_extensions:)`
        });
      }
    }
  }
  const model = options.model ?? resolveDefaultModel(
    ctx.model,
    ctx.modelRegistry,
    agentConfig?.model
  );
  const thinkingLevel = options.thinkingLevel ?? agentConfig?.thinking;
  const disallowedSet = agentConfig?.disallowedTools ? new Set(agentConfig.disallowedTools) : void 0;
  const effectiveMaxDepth = options.nestedRuntime?.maxSubagentDepth ?? getMaxSubagentDepth();
  const nestedRuntime = options.nestedRuntime && options.nestedRuntime.depth < effectiveMaxDepth ? options.nestedRuntime : void 0;
  const allowedSubagents = agentConfig?.allowedSubagents ?? (noExtensions ? false : "all");
  const nestedTools = allowedSubagents !== false && nestedRuntime && !options.isolated ? createNestedSubagentTools({
    manager: nestedRuntime.manager,
    pi: options.pi,
    parentAgentId: nestedRuntime.parentAgentId,
    depth: nestedRuntime.depth,
    maxSubagentDepth: effectiveMaxDepth,
    allowedSubagents,
    configCwd
  }) : [];
  const nestedToolNames = new Set(nestedTools.map((tool) => tool.name));
  const structuredCapture = options.structuredOutput ? createStructuredCapture() : void 0;
  const structuredTools = options.structuredOutput && structuredCapture ? [createStructuredOutputTool(options.structuredOutput, structuredCapture)] : [];
  const structuredToolNames = new Set(structuredTools.map((tool) => tool.name));
  const readmitToolNames = /* @__PURE__ */ new Set([
    ...[...nestedToolNames].filter((name) => !disallowedSet?.has(name)),
    ...structuredToolNames
  ]);
  const builtinToolNameSet = new Set(toolNames);
  let sessionTools;
  let sessionExcludeTools;
  if (noExtensions) {
    sessionTools = [
      ...toolNames.filter(
        (t) => !EXCLUDED_TOOL_NAMES.includes(t) && !disallowedSet?.has(t)
      ),
      ...[...nestedToolNames].filter((t) => !disallowedSet?.has(t)),
      // Not filtered through `disallowedSet`, unlike the nested tools above:
      // the caller asked for a schema, and removing the only tool that can
      // satisfy it would make the request unsatisfiable by construction rather
      // than merely restricted.
      ...structuredToolNames
    ];
  } else {
    const denyTools = new Set(
      EXCLUDED_TOOL_NAMES.filter((t) => !nestedToolNames.has(t))
    );
    for (const name of BUILTIN_TOOL_NAMES) {
      if (!builtinToolNameSet.has(name)) denyTools.add(name);
    }
    if (disallowedSet) {
      for (const name of disallowedSet) {
        if (!structuredToolNames.has(name)) denyTools.add(name);
      }
    }
    sessionExcludeTools = [...denyTools];
  }
  const configuredSessionDir = resolveConfiguredSessionDir(agentConfig?.sessionDir, effectiveCwd);
  const defaultSessionDir = process.env.PI_CODING_AGENT_SESSION_DIR ?? settingsManager.getSessionDir?.();
  const persistSession = agentConfig?.persistSession ?? (options.nested ? false : rememberAgents);
  const sessionManager = options.resumeSessionFile ? import_pi_coding_agent11.SessionManager.open(options.resumeSessionFile, configuredSessionDir ?? defaultSessionDir) : persistSession ? import_pi_coding_agent11.SessionManager.create(effectiveCwd, configuredSessionDir ?? defaultSessionDir, {
    // Optional metadata — it only nests the subagent under its spawner in
    // `/resume`. Until `rememberAgents` this ran solely for the rare
    // `persist_session: true` agent; now it runs for every spawn, so a
    // context without a session manager (a bare programmatic ctx) must
    // still persist rather than take the whole spawn down.
    parentSession: ctx.sessionManager?.getSessionFile?.()
  }) : import_pi_coding_agent11.SessionManager.inMemory(effectiveCwd);
  const parentModelRuntime = ctx.modelRegistry.runtime;
  const sessionOpts = {
    cwd: effectiveCwd,
    agentDir,
    sessionManager,
    settingsManager,
    modelRegistry: ctx.modelRegistry,
    // `as never` is what keeps this assignable across the supported Pi range:
    // pre-0.80.8 the field exists only via the `modelRuntime?: unknown` shim
    // above, while newer Pi types it as `ModelRuntime` — a shape an opaque
    // `unknown` read off the private facade field can never satisfy.
    ...parentModelRuntime !== void 0 && { modelRuntime: parentModelRuntime },
    model,
    tools: sessionTools,
    customTools: [...nestedTools, ...structuredTools],
    resourceLoader: loader
  };
  if (sessionExcludeTools) {
    sessionOpts.excludeTools = sessionExcludeTools;
  }
  if (thinkingLevel) {
    sessionOpts.thinkingLevel = thinkingLevel;
  }
  const { session } = await runInChildSessionContext(() => (0, import_pi_coding_agent11.createAgentSession)(sessionOpts));
  if (structuredCapture) sessionStructuredCaptures.set(session, structuredCapture);
  try {
    const baseSessionName = agentConfig?.name ?? type;
    session.setSessionName(
      options.agentId ? `${baseSessionName}#${options.agentId.slice(0, 8)}` : baseSessionName
    );
    if (desktopHost) {
      await desktopHost.bindChild(session, {
        parentContext: ctx,
        agentId: options.agentId,
        profile: type,
        description: options.description ?? agentConfig?.description ?? type,
        task: prompt,
        configCwd,
        tools: toolNames,
        loadExtensions: !noExtensions,
        loadSkills: !noSkills,
        systemPrompt,
        resourcePolicy: {
          tools: toolNames,
          extensions,
          excludeExtensions,
          skills,
          extSelectors: options.isolated ? void 0 : agentConfig?.extSelectors,
          disallowedTools: agentConfig?.disallowedTools,
          allowedSubagents: options.isolated ? false : allowedSubagents,
          depth: options.nestedRuntime?.depth ?? 1,
          maxSubagentDepth: effectiveMaxDepth,
          configCwd
        }
      });
    } else {
      await session.bindExtensions({
        onError: (err) => {
          options.onToolActivity?.({
            type: "end",
            toolName: `extension-error:${err.extensionPath}`
          });
        }
      });
    }
    if (!noExtensions) {
      installExtensionToolScope(session, {
        loader,
        toolNames,
        disallowedSet,
        extNames,
        narrowing,
        readmitToolNames,
        defaultToolNames: () => settingsManager.getDefaultTools(),
        guard: toolScopeGuard
      });
    }
    if ("install" in nestedTools && nestedTools.length > 0) {
      nestedTools.install(session);
      const originalDispose = session.dispose;
      session.dispose = () => {
        nestedTools.dispose();
        originalDispose.call(session);
      };
    }
    options.onSessionCreated?.(session);
  } catch (error) {
    if (desktopHost) await desktopHost.shutdownChild(session);
    else await shutdownChildSession(session);
    throw error;
  }
  let turnCount = 0;
  const maxTurns = resolveEffectiveMaxTurns(type, options.maxTurns);
  let softLimitReached = false;
  let aborted = false;
  let currentMessageText = "";
  const unsubTurns = session.subscribe((event) => {
    if (event.type === "turn_end") {
      turnCount++;
      options.onTurnEnd?.(turnCount);
      if (maxTurns != null) {
        if (!softLimitReached && turnCount >= maxTurns) {
          softLimitReached = true;
          session.steer("You have reached your turn limit. Wrap up immediately \u2014 provide your final answer now.");
        } else if (softLimitReached && turnCount >= maxTurns + graceTurns) {
          aborted = true;
          session.abort();
        }
      }
    }
    if (event.type === "message_start") {
      currentMessageText = "";
    }
    if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
      currentMessageText += event.assistantMessageEvent.delta;
      options.onTextDelta?.(event.assistantMessageEvent.delta, currentMessageText);
    }
    if (event.type === "tool_execution_start") {
      options.onToolActivity?.({ type: "start", toolName: event.toolName });
    }
    if (event.type === "tool_execution_end") {
      options.onToolActivity?.({ type: "end", toolName: event.toolName });
    }
    if (event.type === "message_end" && event.message.role === "assistant") {
      const u = event.message.usage;
      if (u) options.onAssistantUsage?.({
        input: u.input ?? 0,
        output: u.output ?? 0,
        cacheWrite: u.cacheWrite ?? 0,
        cacheRead: u.cacheRead ?? 0,
        cost: u.cost?.total ?? 0
      });
    }
    if (event.type === "compaction_end" && !event.aborted && event.result) {
      options.onCompaction?.({ reason: event.reason, tokensBefore: event.result.tokensBefore });
    }
  });
  const collector = collectResponseText(session);
  const cleanupAbort = forwardAbortSignal(session, options.signal);
  let effectivePrompt = prompt;
  if (options.inheritContext) {
    const parentContext = buildParentContext(ctx);
    if (parentContext) {
      effectivePrompt = parentContext + prompt;
    }
  }
  const startLen = session.messages.length;
  const fallbackPolicy = {
    fallbackModel: agentConfig?.fallbackModel,
    modelRegistry: ctx.modelRegistry,
    cwd: configCwd,
    agentLabel: agentConfig?.name ?? type,
    onWarning: (message) => ctx.ui.notify(message, "warning"),
    onModelFallback: options.onModelFallback
  };
  sessionFallbackPolicies.set(session, fallbackPolicy);
  const promptWithFallback = createModelFallback(session, {
    ...fallbackPolicy,
    signal: options.signal,
    canFallback: () => !aborted && !softLimitReached
  });
  let structuredRetried = false;
  try {
    await promptWithFallback(effectivePrompt);
    if (structuredCapture !== void 0 && structuredCapture.json === void 0 && !aborted && options.signal?.aborted !== true && !finalTurnError(session, startLen)) {
      structuredRetried = true;
      await promptWithFallback(structuredRetryPrompt(structuredCapture));
    }
  } finally {
    unsubTurns();
    collector.unsubscribe();
    cleanupAbort();
  }
  const responseText = collector.getText().trim() || getLastAssistantText(session, startLen);
  const structuredFailure = structuredCapture !== void 0 && structuredCapture.json === void 0 ? structuredCapture.lastError !== void 0 ? `The agent's StructuredOutput call did not match the required schema: ${structuredCapture.lastError}` : "The agent did not report its answer through StructuredOutput." : void 0;
  return {
    responseText,
    session,
    aborted,
    steered: softLimitReached,
    failure: finalTurnError(session, startLen) ?? structuredFailure,
    ...structuredCapture?.json !== void 0 ? { structuredJson: structuredCapture.json } : {},
    ...structuredRetried ? { structuredRetried } : {}
  };
}
async function resumeAgent(session, prompt, options = {}) {
  const startLen = session.messages.length;
  const collector = collectResponseText(session);
  const capture = sessionStructuredCaptures.get(session);
  if (capture) {
    capture.json = void 0;
    capture.lastError = void 0;
    capture.called = false;
  }
  let structuredRetried = false;
  const cleanupAbort = forwardAbortSignal(session, options.signal);
  const unsubEvents = options.onToolActivity || options.onAssistantUsage || options.onCompaction ? session.subscribe((event) => {
    if (event.type === "tool_execution_start") options.onToolActivity?.({ type: "start", toolName: event.toolName });
    if (event.type === "tool_execution_end") options.onToolActivity?.({ type: "end", toolName: event.toolName });
    if (event.type === "message_end" && event.message.role === "assistant") {
      const u = event.message.usage;
      if (u) options.onAssistantUsage?.({
        input: u.input ?? 0,
        output: u.output ?? 0,
        cacheWrite: u.cacheWrite ?? 0,
        cacheRead: u.cacheRead ?? 0,
        cost: u.cost?.total ?? 0
      });
    }
    if (event.type === "compaction_end" && !event.aborted && event.result) {
      options.onCompaction?.({ reason: event.reason, tokensBefore: event.result.tokensBefore });
    }
  }) : () => {
  };
  try {
    const policy = sessionFallbackPolicies.get(session);
    const run = policy ? createModelFallback(session, { ...policy, signal: options.signal }) : (text) => session.prompt(text);
    await run(prompt);
    if (capture && capture.json === void 0 && !options.signal?.aborted && !finalTurnError(session, startLen)) {
      structuredRetried = true;
      await run(structuredRetryPrompt(capture));
    }
  } finally {
    collector.unsubscribe();
    unsubEvents();
    cleanupAbort();
  }
  return {
    text: collector.getText().trim() || getLastAssistantText(session, startLen),
    failure: finalTurnError(session, startLen) ?? (capture && capture.json === void 0 ? `The resumed agent did not report a valid StructuredOutput.${capture.lastError ? ` ${capture.lastError}` : ""}` : void 0),
    ...capture?.json !== void 0 ? { structuredJson: capture.json } : {},
    ...structuredRetried ? { structuredRetried } : {}
  };
}
async function steerAgent(session, message) {
  await session.steer(message);
}
function getAgentConversation(session, options) {
  if (options?.full) return JSON.stringify(session.messages, null, 2);
  const parts = [];
  for (const msg of session.messages) {
    if (msg.role === "user") {
      const text = typeof msg.content === "string" ? msg.content : extractText(msg.content);
      if (text.trim()) parts.push(`[User]: ${text.trim()}`);
    } else if (msg.role === "assistant") {
      const textParts = [];
      const toolCalls = [];
      for (const c of msg.content) {
        if (c.type === "text" && c.text) textParts.push(c.text);
        else if (c.type === "toolCall") toolCalls.push(`  Tool: ${c.name ?? c.toolName ?? "unknown"}`);
      }
      if (textParts.length > 0) parts.push(`[Assistant]: ${textParts.join("\n")}`);
      if (toolCalls.length > 0) parts.push(`[Tool Calls]:
${toolCalls.join("\n")}`);
    } else if (msg.role === "toolResult") {
      const text = extractText(msg.content);
      const truncated = text.length > 200 ? text.slice(0, 200) + "..." : text;
      parts.push(`[Tool Result (${msg.toolName})]: ${truncated}`);
    }
  }
  return parts.join("\n\n");
}
var import_node_os6, import_node_path10, import_pi_coding_agent11, SUBAGENT_TOOL_NAMES, EXCLUDED_TOOL_NAMES, defaultMaxTurns, rememberAgents, graceTurns, sessionFallbackPolicies, sessionStructuredCaptures;
var init_agent_runner = __esm({
  "src/agent-runner.ts"() {
    "use strict";
    import_node_os6 = require("node:os");
    import_node_path10 = require("node:path");
    import_pi_coding_agent11 = require("@earendil-works/pi-coding-agent");
    init_agent_manager();
    init_agent_types2();
    init_child_context();
    init_context();
    init_desktop_host();
    init_env();
    init_memory();
    init_model_fallback();
    init_nested_tools();
    init_prompts();
    init_skill_loader();
    init_resource_policy2();
    init_structured_output();
    init_resource_policy2();
    SUBAGENT_TOOL_NAMES = {
      AGENT: "Agent",
      GET_RESULT: "get_subagent_result",
      STEER: "steer_subagent",
      TASKS: "subagent_tasks"
    };
    EXCLUDED_TOOL_NAMES = Object.values(SUBAGENT_TOOL_NAMES);
    rememberAgents = true;
    graceTurns = 5;
    sessionFallbackPolicies = /* @__PURE__ */ new WeakMap();
    sessionStructuredCaptures = /* @__PURE__ */ new WeakMap();
  }
});

// src/mention.ts
function isReservedHandle(handle) {
  return RESERVED_HANDLES.has(handle.toLowerCase());
}
function handleBase(type) {
  const slug = type.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, MAX_HANDLE_LENGTH).replace(/-+$/, "");
  return slug || "agent";
}
function assignHandle(base, taken) {
  let candidate = base;
  let n = 1;
  while (taken.has(candidate) || RESERVED_HANDLES.has(candidate)) {
    n++;
    candidate = `${base}-${n}`;
  }
  return candidate;
}
function resolveHandleToType(handle, types) {
  const wanted = handle.toLowerCase();
  if (RESERVED_HANDLES.has(wanted)) return void 0;
  return types.find((type) => handleBase(type) === wanted);
}
function stripAgentPrefix(handle) {
  const rest = /^agent-(.+)$/i.exec(handle)?.[1];
  return rest || void 0;
}
function describeMention(message) {
  const oneLine = message.split("\n", 1)[0].replace(/\s+/g, " ").trim();
  return oneLine.length > 40 ? `${oneLine.slice(0, 39).trimEnd()}\u2026` : oneLine;
}
function agentMentionReminder(type) {
  return `<system-reminder>
The user has expressed a desire to invoke the agent "${type}". Please invoke the agent appropriately, passing in the required context to it. 
</system-reminder>`;
}
function parseMention(text) {
  const match = MENTION_SEND.exec(text);
  if (!match) return null;
  const message = match[2].trim();
  return message ? { handle: match[1], message } : null;
}
var MENTION_TRIGGER, MENTION_SEND, MAX_HANDLE_LENGTH, RESERVED_HANDLES;
var init_mention = __esm({
  "src/mention.ts"() {
    "use strict";
    MENTION_TRIGGER = /(^|[\s。、？！])@([\w-]*)$/;
    MENTION_SEND = /^@([\w-]+)\s+([\s\S]+)$/;
    MAX_HANDLE_LENGTH = 64;
    RESERVED_HANDLES = /* @__PURE__ */ new Set(["main"]);
  }
});

// src/agent-manager.ts
function assertValidSpawnCwd(cwd) {
  if (cwd == null) return;
  if (typeof cwd !== "string" || !(0, import_node_path11.isAbsolute)(cwd)) {
    throw new Error(`SpawnOptions.cwd must be an absolute path: "${String(cwd)}"`);
  }
  let isDirectory = false;
  try {
    isDirectory = (0, import_node_fs10.statSync)(cwd).isDirectory();
  } catch {
    throw new Error(`SpawnOptions.cwd does not exist: "${cwd}"`);
  }
  if (!isDirectory) {
    throw new Error(`SpawnOptions.cwd is not a directory: "${cwd}"`);
  }
}
function occupiesPoolSlot(record) {
  return !!record.isBackground && isTopLevelAgent(record);
}
function isTopLevelAgent(record) {
  return record.parentAgentId === void 0;
}
function occupiesForegroundSlot(record) {
  return !!record.blocking && isTopLevelAgent(record);
}
async function shutdownChildSession(session) {
  if (!session) return;
  if (host) {
    await host.shutdownChild(session);
    return;
  }
  try {
    const runner = session?.extensionRunner;
    if (runner?.hasHandlers?.("session_shutdown")) {
      await Promise.race([
        runner.emit({ type: "session_shutdown", reason: "quit" }),
        new Promise((resolve3) => setTimeout(resolve3, CHILD_SHUTDOWN_TIMEOUT_MS).unref())
      ]);
    }
  } catch {
  }
  try {
    session?.dispose?.();
  } catch {
  }
}
var import_node_crypto3, import_node_fs10, import_node_path11, DEFAULT_MAX_CONCURRENT, DEFAULT_MAX_CONCURRENT_FOREGROUND, MAX_TOMBSTONES, CHILD_SHUTDOWN_TIMEOUT_MS, AgentManager;
var init_agent_manager = __esm({
  "src/agent-manager.ts"() {
    "use strict";
    import_node_crypto3 = require("node:crypto");
    import_node_fs10 = require("node:fs");
    import_node_path11 = require("node:path");
    init_agent_runner();
    init_desktop_host();
    init_mention();
    init_model_resolver();
    init_usage();
    init_worktree();
    DEFAULT_MAX_CONCURRENT = 10;
    DEFAULT_MAX_CONCURRENT_FOREGROUND = 0;
    MAX_TOMBSTONES = 100;
    CHILD_SHUTDOWN_TIMEOUT_MS = 3e3;
    AgentManager = class {
      agents = /* @__PURE__ */ new Map();
      cleanupInterval;
      disposed = false;
      disposal;
      parentSignalReleases = /* @__PURE__ */ new Set();
      onComplete;
      onStart;
      onCompact;
      onUsage;
      maxConcurrent;
      maxConcurrentForeground = DEFAULT_MAX_CONCURRENT_FOREGROUND;
      /** Base repos worktrees were created from — so dispose() can prune them all,
       *  not just the parent repo (caller-supplied cwd can target other repos). */
      worktreeRepos = /* @__PURE__ */ new Set();
      /**
       * Startup phases, keyed by agent id. `spawn()` still returns synchronously,
       * but an agent using worktree isolation is not running yet when it does —
       * copying the repo is an awaited git call. This is what `awaitStartup` hands
       * callers that must fail their tool call on a startup failure, and what
       * `waitForAll` waits on while a record is "running" with no `promise` yet.
       * Entries are dropped once the run is underway, and kept (rejected) after a
       * startup failure so a late `awaitStartup` still sees it.
       */
      startups = /* @__PURE__ */ new Map();
      /**
       * Evicted agents that can still be reached by name, keyed by handle. Outlives
       * the 10-minute record cleanup — that timer exists to bound memory, not to
       * expire a conversation the user might still want — and is cleared alongside
       * completed records on session start/switch.
       */
      tombstones = /* @__PURE__ */ new Map();
      /**
       * Agents waiting to start, tagged with the pool they wait on. One queue for
       * both pools: `drainQueue` picks the earliest entry whose own pool has room,
       * so neither can head-of-line-block the other, and every removal path
       * (`abort`, `abortAll`, `dispose`) stays a single filter.
       *
       * `release` wakes a caller blocked in `spawnAndWait`, and is fired once the
       * entry's `start` has SETTLED rather than at drain time: startup is async
       * now, so releasing earlier would wake the caller before `record.promise`
       * exists and it would read a still-starting agent as one that never ran.
       * Removing an entry from this array MUST release it — a queued record has no
       * promise to await, and pi has no tool-execution timeout to bail the caller
       * out.
       */
      queue = [];
      /** Number of currently running background agents. */
      runningBackground = 0;
      /** Number of currently running foreground (blocking) agents. */
      runningForeground = 0;
      constructor(onComplete, maxConcurrent = DEFAULT_MAX_CONCURRENT, onStart, onCompact, onUsage) {
        this.onComplete = onComplete;
        this.onStart = onStart;
        this.onCompact = onCompact;
        this.onUsage = onUsage;
        this.maxConcurrent = maxConcurrent;
      }
      /** Arm maintenance only after this activation survives extension filtering. */
      startMaintenance() {
        if (this.disposed || this.cleanupInterval) return;
        this.cleanupInterval = setInterval(() => this.cleanup(), 6e4);
        this.cleanupInterval.unref();
      }
      /** Update the max concurrent background agents limit. */
      setMaxConcurrent(n) {
        this.maxConcurrent = Math.max(1, n);
        this.drainQueue();
      }
      getMaxConcurrent() {
        return this.maxConcurrent;
      }
      /** Update the max concurrent foreground (blocking) agents limit. 0 = unlimited. */
      setMaxConcurrentForeground(n) {
        this.maxConcurrentForeground = Math.max(0, n);
        this.drainQueue();
      }
      getMaxConcurrentForeground() {
        return this.maxConcurrentForeground;
      }
      /**
       * Which pool a spawn is charged to, or undefined for one that is charged to
       * neither (nested children, detached non-background spawns).
       *
       * Nothing here queues when the limit is unset — `poolHasRoom` reports an
       * unlimited pool as always having room, so that alone is what keeps the
       * default path identical. The `> 0` guard is belt and braces on top: it also
       * keeps the counter from churning and the settle path from calling a drain
       * that would find nothing to do. Both are unobservable, which is why no test
       * pins them; the observable half — that the default start stays synchronous —
       * is pinned in `test/foreground-concurrency.test.ts`.
       */
      poolFor(record) {
        if (occupiesPoolSlot(record)) return "background";
        if (this.maxConcurrentForeground > 0 && occupiesForegroundSlot(record)) return "foreground";
        return void 0;
      }
      poolHasRoom(pool2) {
        return pool2 === "background" ? this.runningBackground < this.maxConcurrent : this.maxConcurrentForeground === 0 || this.runningForeground < this.maxConcurrentForeground;
      }
      /**
       * Spawn an agent and return its ID immediately (for background use).
       * If the concurrency limit is reached, the agent is queued.
       *
       * The id comes back synchronously, but with `isolation: "worktree"` the agent
       * is not running yet when it does — the repo copy is an awaited git call.
       * Callers that must fail a tool call on a startup failure await
       * `awaitStartup(id)`; everyone else sees it on the record (status "error").
       */
      spawn(pi, ctx, type, prompt, options) {
        if (this.disposed) throw new Error("Subagent manager is disposed");
        assertValidSpawnCwd(options.cwd);
        const id = (0, import_node_crypto3.randomUUID)().slice(0, 17);
        const abortController = new AbortController();
        const record = {
          id,
          type,
          runSettled: false,
          resultFormat: options.structuredOutput ? "structured" : "text",
          // Nested children are filtered out of every
          // top-level surface, so no handle: nothing can address them and they must
          // not consume a name a top-level sibling could otherwise take.
          handle: !isTopLevelAgent(options) ? void 0 : options.reclaim?.handle ?? assignHandle(handleBase(type), this.takenHandles()),
          description: options.description,
          // Reclaimed here, or filled in below from `name` — in which case it must
          // see the handle this record just took, since both come out of the same
          // namespace.
          alias: isTopLevelAgent(options) ? options.reclaim?.alias : void 0,
          // Overwritten below when the spawn is actually queued; a foreground spawn
          // that queues flips to "queued" there rather than being guessed at here,
          // since the pool decision needs the finished record.
          status: options.isBackground ? "queued" : "running",
          toolUses: 0,
          startedAt: Date.now(),
          abortController,
          lifetimeUsage: { input: 0, output: 0, cacheWrite: 0, cost: 0 },
          compactionCount: 0,
          // Raw tri-state (not coerced to a boolean): true = background, false =
          // foreground (has an inline tool-result surface), undefined = caller never
          // declared it (e.g. a cross-extension RPC spawn). The widget's background-
          // only filter excludes only explicit `false`, so undefined agents — which
          // have no inline surface — stay visible instead of vanishing.
          isBackground: options.isBackground,
          // Whether anyone is awaiting this agent is a property of the agent, not
          // of the call that made it — and both settle paths need it long after
          // `options` has stopped being the interesting object.
          blocking: options.blocking,
          invocation: options.invocation,
          depth: options.depth ?? 1,
          parentAgentId: options.parentAgentId,
          maxSubagentDepth: options.maxSubagentDepth,
          rootSessionId: options.rootSessionId
        };
        this.agents.set(id, record);
        if (record.handle !== void 0 && record.alias === void 0 && options.name !== void 0) {
          record.alias = assignHandle(handleBase(options.name), this.takenHandles());
        }
        const args = { pi, ctx, type, prompt, options };
        const pool2 = this.poolFor(record);
        if (pool2 !== void 0 && !options.bypassQueue && !this.poolHasRoom(pool2)) {
          record.status = "queued";
          const detachQueuedAbort = this.armQueuedAbort(id, options.signal);
          if (detachQueuedAbort === false) return id;
          let release;
          record.startGate = new Promise((resolve3) => {
            release = resolve3;
          });
          this.queue.push({
            id,
            pool: pool2,
            start: () => this.launch(id, record, args, pool2),
            release: () => {
              detachQueuedAbort();
              release();
            }
          });
          options.onQueued?.(id, this.queue.filter((e) => e.pool === pool2).length - 1);
          return id;
        }
        this.launch(id, record, args, void 0);
        return id;
      }
      /** Own parent-signal subscriptions until abort, explicit release or dispose. */
      trackParentAbort(signal, handler) {
        const release = () => {
          signal.removeEventListener("abort", onAbort);
          this.parentSignalReleases.delete(release);
        };
        const onAbort = () => {
          release();
          handler();
        };
        signal.addEventListener("abort", onAbort, { once: true });
        this.parentSignalReleases.add(release);
        return release;
      }
      /**
       * Wire parent abort while queued and across async startup (before the running
       * subscription is installed). Returns its release function, or a no-op when
       * no signal was supplied; the queue releases it when startup settles or the
       * entry is removed. Returns false for an already-aborted signal, stopping the
       * record without enqueueing it so spawnAndWait cannot hang on its start gate.
       */
      armQueuedAbort(id, signal) {
        if (signal === void 0) return () => {
        };
        if (signal.aborted) {
          const record = this.agents.get(id);
          if (record) {
            record.status = "stopped";
            record.completedAt = Date.now();
          }
          return false;
        }
        return this.trackParentAbort(signal, () => this.abort(id));
      }
      /**
       * Kick off an agent's startup and register it under `startups`. The returned
       * promise never rejects — the failure is delivered through `awaitStartup`,
       * and to the record.
       *
       * @param queuedPool - The pool this start was QUEUED on, or undefined for an
       *   immediate start. A queue drain can be minutes after `spawn()` returned,
       *   and nobody is awaiting `awaitStartup` by then, so a failure has to live
       *   on the record as status "error" — what drainQueue did when the throw was
       *   still synchronous. An immediate start instead drops the record, exactly
       *   as the throw out of `spawn()` did: no orphan in `listAgents()`, and the
       *   handle goes back.
       */
      launch(id, record, args, queuedPool) {
        const startup = this.startAgent(id, record, args).then(
          () => {
            this.startups.delete(id);
          },
          (err) => {
            this.startups.delete(id);
            if (queuedPool !== void 0) {
              if (queuedPool === "foreground") record.resultConsumed = true;
              record.status = "error";
              record.error = err instanceof Error ? err.message : String(err);
              record.completedAt = Date.now();
              record.runSettled = true;
              this.onComplete?.(record);
            } else {
              this.agents.delete(id);
            }
            this.drainQueue();
            throw err;
          }
        );
        this.startups.set(id, startup);
        return startup.catch(() => {
        });
      }
      /**
       * Resolves once the agent is actually running, and rejects with the startup
       * failure (strict worktree isolation) that `spawn()` used to throw before the
       * repo copy became async. Resolves immediately for an agent that is already
       * running, still queued, or unknown — so callers can await it unconditionally.
       *
       * Call it in the same tick as the `spawn()` it belongs to: a failed startup
       * takes its record (and this entry) with it, exactly as the throw did.
       */
      awaitStartup(id) {
        return this.startups.get(id) ?? Promise.resolve();
      }
      /** Actually start an agent (called immediately or from queue drain). */
      async startAgent(id, record, { pi, ctx, type, prompt, options }) {
        assertValidSpawnCwd(options.cwd);
        const customCwd = options.cwd ?? void 0;
        const baseCwd = customCwd ?? ctx.cwd;
        const pool2 = this.poolFor(record);
        const releaseSlot = () => {
          if (pool2 === "background") this.runningBackground--;
          else if (pool2 === "foreground") this.runningForeground--;
        };
        record.status = "running";
        record.startedAt = Date.now();
        record.startGate = void 0;
        if (pool2 === "background") this.runningBackground++;
        else if (pool2 === "foreground") this.runningForeground++;
        let worktreeCwd;
        if (options.isolation === "worktree" && isWorktreeIsolationEnabled()) {
          const wt = await createWorktree(pi, baseCwd, id);
          if (!wt) {
            releaseSlot();
            throw new Error(
              'Cannot run with isolation: "worktree" \u2014 not a git repo, no commits yet, or `git worktree add` failed. Initialize git and commit at least once, or omit `isolation`.'
            );
          }
          record.worktree = wt;
          worktreeCwd = customCwd !== void 0 ? wt.workPath : wt.path;
          this.worktreeRepos.add(baseCwd);
          if (record.status !== "running") {
            releaseSlot();
            record.worktreeResult = await cleanupWorktree(pi, baseCwd, wt, options.description);
            this.drainQueue();
            return;
          }
        }
        this.onStart?.(record);
        let detachParentSignal;
        if (options.signal) {
          if (options.signal.aborted) this.abort(id);
          else {
            detachParentSignal = this.trackParentAbort(options.signal, () => this.abort(id));
          }
        }
        const detach = () => {
          detachParentSignal?.();
          detachParentSignal = void 0;
        };
        const promise = runAgent(ctx, type, prompt, {
          pi,
          agentId: id,
          description: record.description,
          model: options.model,
          maxTurns: options.maxTurns,
          isolated: options.isolated,
          inheritContext: options.inheritContext,
          thinkingLevel: options.thinkingLevel,
          structuredOutput: options.structuredOutput,
          resumeSessionFile: options.resumeSessionFile,
          nested: options.parentAgentId !== void 0,
          // Worktree wins for the working dir (the agent must run in the copy —
          // which, with a custom cwd, was created from that target). Config stays
          // with the parent project when a caller-supplied cwd is in play; it must
          // stay undefined otherwise so plain worktree runs keep resolving config
          // (incl. relative extension paths and memory) inside the worktree copy.
          cwd: worktreeCwd ?? customCwd,
          // Set iff a worktree was created (see above) — names the directory the
          // copy came from, so the prompt can tell the agent not to work there.
          worktreeBase: worktreeCwd ? baseCwd : void 0,
          configCwd: options.configCwd ?? (customCwd !== void 0 ? ctx.cwd : void 0),
          signal: record.abortController.signal,
          onToolActivity: (activity) => {
            if (activity.type === "end") record.toolUses++;
            options.onToolActivity?.(activity);
          },
          onTurnEnd: options.onTurnEnd,
          onTextDelta: options.onTextDelta,
          onAssistantUsage: (usage) => {
            addUsage(record.lifetimeUsage, usage);
            this.onUsage?.(record, usage);
            options.onAssistantUsage?.(usage);
          },
          onCompaction: (info) => {
            record.compactionCount++;
            this.onCompact?.(record, info);
            options.onCompaction?.(info);
          },
          nestedRuntime: {
            manager: this,
            parentAgentId: id,
            depth: record.depth ?? 1,
            maxSubagentDepth: record.maxSubagentDepth
          },
          onModelFallback: (info) => {
            const session = record.session;
            if (session?.model) {
              record.invocation ??= {};
              Object.assign(record.invocation, describeModel(session.model));
              if (session.thinkingLevel) record.invocation.thinking = session.thinkingLevel;
            }
            ctx.ui.notify(`Agent "${type}" switched model: ${info.from} \u2192 ${info.to}
Reason: ${info.reason}`, "warning");
            options.onModelFallback?.(info);
          },
          onSessionCreated: (session) => {
            record.session = session;
            record.sessionFile = session.sessionManager?.getSessionFile?.();
            if (session.model) {
              record.invocation ??= {};
              const requested = record.invocation.requestedThinking ?? record.invocation.thinking;
              Object.assign(record.invocation, describeModel(session.model));
              if (session.thinkingLevel) {
                record.invocation.thinking = session.thinkingLevel;
                if (requested && requested !== session.thinkingLevel) {
                  record.invocation.requestedThinking = requested;
                }
              }
            }
            if (record.pendingSteers?.length) {
              for (const msg of record.pendingSteers) {
                session.steer(msg).catch(() => {
                });
              }
              record.pendingSteers = void 0;
            }
            options.onSessionCreated?.(session);
          }
        }).then(async ({ responseText, session, aborted, steered, failure, structuredJson, structuredRetried }) => {
          if (record.status !== "stopped") {
            if (aborted) {
              record.status = "aborted";
            } else if (failure) {
              record.status = "error";
              record.error = failure;
            } else {
              record.status = steered ? "steered" : "completed";
            }
          }
          record.result = responseText;
          record.structuredJson = structuredJson;
          record.structuredRetried = structuredRetried;
          record.session = session;
          record.completedAt ??= Date.now();
          detach();
          if (record.outputCleanup) {
            try {
              record.outputCleanup();
            } catch {
            }
            record.outputCleanup = void 0;
          }
          if (record.worktree) {
            const wtResult = await cleanupWorktree(pi, baseCwd, record.worktree, options.description);
            record.worktreeResult = wtResult;
            if (wtResult.hasChanges && wtResult.branch) {
              const repoNote = customCwd !== void 0 ? ` in \`${baseCwd}\`` : "";
              record.result = (record.result ?? "") + `

---
Changes saved to branch \`${wtResult.branch}\`${repoNote}. Merge with: \`git merge ${wtResult.branch}\`${customCwd !== void 0 ? ` (run in \`${baseCwd}\`)` : ""}`;
            }
          }
          this.abortOwnedChildren(id);
          this.settleRun(record, true, pool2);
          return responseText;
        }).catch(async (err) => {
          if (record.status !== "stopped") {
            record.status = "error";
          }
          record.error = err instanceof Error ? err.message : String(err);
          record.completedAt ??= Date.now();
          detach();
          if (record.outputCleanup) {
            try {
              record.outputCleanup();
            } catch {
            }
            record.outputCleanup = void 0;
          }
          if (record.worktree) {
            try {
              const wtResult = await cleanupWorktree(pi, baseCwd, record.worktree, options.description);
              record.worktreeResult = wtResult;
            } catch {
            }
          }
          this.abortOwnedChildren(id);
          this.settleRun(record, false, pool2);
          return "";
        });
        record.promise = promise;
        options.onSpawned?.(id);
      }
      /**
       * The shared tail of both settle paths: release whatever pool slot the run
       * held, notify, and let the queue drain into the freed slot.
       *
       * The decrement lives HERE and nowhere else. `abort()` on a running record
       * only fires its controller and leaves the run to settle normally, so
       * decrementing there too would double-free — permanently lifting the limit.
       *
       * Foreground agents fire `onComplete` for lifecycle symmetry, with
       * `resultConsumed` set so the callback skips notifications the inline result
       * already delivered.
       *
       * @param guardCallback swallow a throwing `onComplete` (the success path does;
       *   the error path historically did not, and keeps not doing so).
       * @param pool the pool this run was CHARGED TO at start time — passed in, not
       *   recomputed, so a mid-run change to `maxConcurrentForeground` can't make
       *   the release disagree with the acquire.
       */
      settleRun(record, guardCallback, pool2) {
        record.runSettled = true;
        if (!record.isBackground) record.resultConsumed = true;
        if (pool2 === "background") this.runningBackground--;
        else if (pool2 === "foreground") this.runningForeground--;
        if (guardCallback) {
          try {
            this.onComplete?.(record);
          } catch {
          }
        } else {
          this.onComplete?.(record);
        }
        if (record.isBackground || pool2 !== void 0) this.drainQueue();
      }
      /**
       * Stop the nested children a settled parent owns. Nested records are hidden
       * from the UI and only their owner can consume them, so a child outliving its
       * parent would burn tokens unseen with no way to reach it. Grandchildren are
       * covered transitively — each abort lands in that child's own settle path.
       */
      abortOwnedChildren(parentId) {
        for (const [id, record] of this.agents) {
          if (record.parentAgentId === parentId) this.abort(id);
        }
      }
      /**
       * Start queued agents up to each pool's concurrency limit.
       *
       * `findIndex` on the entry's OWN pool rather than `shift`: with one queue
       * serving two independent limits, a saturated foreground pool at the head
       * would otherwise stall every background agent behind it. Taking the earliest
       * eligible entry keeps FIFO within each pool, which is what callers see.
       */
      drainQueue() {
        for (; ; ) {
          const i = this.queue.findIndex((e) => this.poolHasRoom(e.pool));
          if (i === -1) return;
          const [next] = this.queue.splice(i, 1);
          const record = this.agents.get(next.id);
          if (!record || record.status !== "queued") {
            next.release();
            continue;
          }
          void next.start().then(() => next.release(), () => next.release());
        }
      }
      /**
       * Remove queued entries and wake anyone blocked on them. The single point
       * that enforces "leaving the queue releases the waiter" — a missed release is
       * an unbounded hang, not a failed call.
       */
      dequeue(pred) {
        const kept = [];
        for (const entry of this.queue) {
          if (pred(entry)) entry.release();
          else kept.push(entry);
        }
        this.queue = kept;
      }
      /**
       * Spawn an agent and wait for completion (foreground use).
       * Charged to the foreground pool (`maxConcurrentForeground`), which is
       * unlimited by default; never to the background one.
       * Returns { id, record } so callers can access the agent ID.
       *
       * @param onSpawned - Called synchronously once the run is kicked off, before
       *   onSessionCreated fires. Use this to set record.outputFile so
       *   streamToOutputFile can pick it up.
       */
      async spawnAndWait(pi, ctx, type, prompt, options, onSpawned) {
        const id = this.spawn(pi, ctx, type, prompt, {
          ...options,
          isBackground: false,
          blocking: true,
          onSpawned
        });
        const record = this.agents.get(id);
        if (record.status === "queued") await record.startGate;
        await this.awaitStartup(id);
        if (record.promise) await record.promise;
        if (record.promise === void 0 && record.status === "error") {
          throw new Error(record.error ?? "Agent failed to start");
        }
        return { id, record };
      }
      /**
       * Resume an existing agent session with a new prompt.
       */
      async resume(id, prompt, signal, options) {
        if (this.disposed) return void 0;
        const record = this.agents.get(id);
        if (!record?.session) return void 0;
        if (record.status === "running" || record.status === "queued" || record.runSettled === false) return void 0;
        if (options?.isBackground) {
          record.isBackground = true;
          record.resultConsumed = false;
          record.result = void 0;
          record.error = void 0;
          record.structuredJson = void 0;
          record.structuredRetried = void 0;
          record.promise = void 0;
          record.startGate = void 0;
          record.runSettled = false;
          record.completedAt = void 0;
          record.status = "queued";
          const start = () => this.startResume(id, record, prompt, signal, options);
          if (occupiesPoolSlot(record) && !this.poolHasRoom("background")) {
            let release;
            record.startGate = new Promise((resolve3) => {
              release = resolve3;
            });
            this.queue.push({
              id,
              pool: "background",
              start: async () => {
                try {
                  start();
                } catch (err) {
                  record.status = "error";
                  record.error = err instanceof Error ? err.message : String(err);
                  record.completedAt = Date.now();
                  record.runSettled = true;
                  this.onComplete?.(record);
                }
              },
              release
            });
          } else {
            start();
          }
          return record;
        }
        record.status = "running";
        record.startedAt = Date.now();
        record.completedAt = void 0;
        record.result = void 0;
        record.error = void 0;
        record.structuredJson = void 0;
        record.structuredRetried = void 0;
        record.runSettled = false;
        try {
          const { text, failure, structuredJson, structuredRetried } = await resumeAgent(record.session, prompt, {
            onToolActivity: (activity) => {
              if (activity.type === "end") record.toolUses++;
              options?.onToolActivity?.(activity);
            },
            onAssistantUsage: (usage) => {
              addUsage(record.lifetimeUsage, usage);
              this.onUsage?.(record, usage);
              options?.onAssistantUsage?.(usage);
            },
            onCompaction: (info) => {
              record.compactionCount++;
              this.onCompact?.(record, info);
              options?.onCompaction?.(info);
            },
            signal
          });
          record.status = failure ? "error" : "completed";
          if (failure) record.error = failure;
          record.result = text;
          record.structuredJson = structuredJson;
          record.structuredRetried = structuredRetried;
          record.completedAt = Date.now();
        } catch (err) {
          record.status = "error";
          record.error = err instanceof Error ? err.message : String(err);
          record.completedAt = Date.now();
        }
        this.abortOwnedChildren(id);
        record.runSettled = true;
        return record;
      }
      /**
       * Start a background resume run: detached, settling and notifying like
       * startAgent's background path. Invoked immediately, or from drainQueue when
       * a concurrency slot frees. The session already exists (resume reuses it), so
       * there is no onSessionCreated to hang per-run wiring off — callers use
       * `options.onStarted`, which fires on both the immediate and the drained path.
       */
      startResume(id, record, prompt, parentSignal, options) {
        if (!record.session) return;
        record.startGate = void 0;
        record.status = "running";
        record.startedAt = Date.now();
        if (occupiesPoolSlot(record)) this.runningBackground++;
        this.onStart?.(record);
        const abortController = new AbortController();
        record.abortController = abortController;
        let detachParentSignal;
        if (parentSignal) {
          const onParentAbort = () => this.abort(id);
          parentSignal.addEventListener("abort", onParentAbort, { once: true });
          detachParentSignal = () => parentSignal.removeEventListener("abort", onParentAbort);
        }
        try {
          options.onStarted?.();
        } catch {
        }
        const settle = () => {
          detachParentSignal?.();
          detachParentSignal = void 0;
          if (record.outputCleanup) {
            try {
              record.outputCleanup();
            } catch {
            }
            record.outputCleanup = void 0;
          }
          this.abortOwnedChildren(id);
          if (occupiesPoolSlot(record)) this.runningBackground--;
          record.runSettled = true;
          try {
            this.onComplete?.(record);
          } catch {
          }
          this.drainQueue();
        };
        const promise = resumeAgent(record.session, prompt, {
          onToolActivity: (activity) => {
            if (activity.type === "end") record.toolUses++;
            options.onToolActivity?.(activity);
          },
          onAssistantUsage: (usage) => {
            addUsage(record.lifetimeUsage, usage);
            this.onUsage?.(record, usage);
            options.onAssistantUsage?.(usage);
          },
          onCompaction: (info) => {
            record.compactionCount++;
            this.onCompact?.(record, info);
            options.onCompaction?.(info);
          },
          signal: abortController.signal
        }).then(({ text, failure, structuredJson, structuredRetried }) => {
          if (record.status !== "stopped") {
            record.status = failure ? "error" : "completed";
            if (failure) record.error = failure;
          }
          record.result = text;
          record.structuredJson = structuredJson;
          record.structuredRetried = structuredRetried;
          record.completedAt ??= Date.now();
          settle();
          return text;
        }).catch((err) => {
          if (record.status !== "stopped") {
            record.status = "error";
            record.error = err instanceof Error ? err.message : String(err);
          }
          record.completedAt ??= Date.now();
          settle();
          return "";
        });
        record.promise = promise;
      }
      /**
       * Send a steering message to an agent from the UI (mirrors the steer_subagent
       * tool). A live session delivers it now — it interrupts the agent after its
       * current tool execution and appears as a user message. If the session isn't
       * ready yet, the message is queued on `pendingSteers` and flushed when the
       * session is created. Returns false if the agent can't accept steering
       * (unknown id, or no longer running/queued).
       */
      steer(id, message) {
        const record = this.agents.get(id);
        if (!record) return false;
        if (record.status !== "running" && record.status !== "queued") return false;
        if (record.session) {
          record.session.steer(message).catch(() => {
          });
        } else {
          if (!record.pendingSteers) record.pendingSteers = [];
          record.pendingSteers.push(message);
        }
        return true;
      }
      getRecord(id) {
        return this.agents.get(id);
      }
      /** Handles already in use, so a fresh spawn can pick an unclaimed one. */
      takenHandles() {
        const taken = /* @__PURE__ */ new Set();
        for (const record of this.agents.values()) {
          if (record.handle) taken.add(record.handle);
          if (record.alias) taken.add(record.alias);
        }
        for (const entry of this.tombstones.values()) {
          taken.add(entry.handle);
          if (entry.alias) taken.add(entry.alias);
        }
        return taken;
      }
      /**
       * Resolve an `@name` from the prompt. Matches a top-level agent's handle
       * case-insensitively, preferring one that can still be steered and otherwise
       * the most recently started (which is the one a resume should continue), then
       * falls back to an exact agent id so `@<agentId>` works too.
       */
      resolveMention(name) {
        const wanted = name.toLowerCase();
        let fallback;
        for (const record of this.agents.values()) {
          if (record.parentAgentId !== void 0) continue;
          if (record.handle?.toLowerCase() !== wanted && record.alias?.toLowerCase() !== wanted) continue;
          if (record.status === "running" || record.status === "queued") return { kind: "live", record };
          if (!fallback || record.startedAt > fallback.startedAt) fallback = record;
        }
        if (fallback) return { kind: "live", record: fallback };
        const byId = this.agents.get(name);
        if (byId?.parentAgentId === void 0 && byId !== void 0) return { kind: "live", record: byId };
        for (const entry of this.tombstones.values()) {
          if (entry.handle.toLowerCase() === wanted || entry.alias?.toLowerCase() === wanted || entry.id === name) {
            return { kind: "tombstone", entry };
          }
        }
        return void 0;
      }
      /**
       * Forget an evicted agent, by handle. For the case where its session file has
       * gone: the entry can then only ever fail, while still holding the name
       * against the type that would otherwise start a fresh agent under it.
       *
       * A *successful* resume does not drop its tombstone — the live record it
       * creates already wins in `resolveMention`, and overwrites the entry in place
       * when it is itself evicted.
       */
      dropTombstone(handle) {
        this.tombstones.delete(handle);
      }
      /** Evicted agents whose conversation can still be reopened, newest first. */
      listTombstones() {
        return [...this.tombstones.values()].sort((a, b2) => b2.completedAt - a.completedAt);
      }
      listAgents() {
        return [...this.agents.values()].sort(
          (a, b2) => b2.startedAt - a.startedAt
        );
      }
      abort(id) {
        const record = this.agents.get(id);
        if (!record) return false;
        if (record.status === "queued") {
          this.dequeue((q) => q.id === id);
          record.status = "stopped";
          record.completedAt = Date.now();
          record.runSettled = true;
          return true;
        }
        if (record.status !== "running") return false;
        record.abortController?.abort();
        record.status = "stopped";
        record.completedAt = Date.now();
        return true;
      }
      /** Dispose a record's session and remove it from the map. */
      removeRecord(id, record) {
        this.tombstone(record);
        const session = record.session;
        record.session = void 0;
        this.agents.delete(id);
        this.startups.delete(id);
        void shutdownChildSession(session).catch(() => {
        });
      }
      /**
       * Preserve enough of a departing record for `@handle` to reopen its
       * conversation later. Nothing to keep unless it has both a handle to be
       * addressed by and a session file to reopen — an in-memory session leaves no
       * transcript, so the mention would have nothing to continue from.
       */
      tombstone(record) {
        if (!record.handle || !record.sessionFile) return;
        this.tombstones.set(record.handle, {
          handle: record.handle,
          alias: record.alias,
          id: record.id,
          type: record.type,
          description: record.description,
          sessionFile: record.sessionFile,
          completedAt: record.completedAt ?? Date.now()
        });
        while (this.tombstones.size > MAX_TOMBSTONES) {
          const oldest = [...this.tombstones.values()].reduce((a, b2) => a.completedAt <= b2.completedAt ? a : b2);
          this.tombstones.delete(oldest.handle);
        }
      }
      cleanup() {
        const cutoff = Date.now() - 10 * 6e4;
        for (const [id, record] of this.agents) {
          if (record.status === "running" || record.status === "queued") continue;
          if ((record.completedAt ?? 0) >= cutoff) continue;
          this.removeRecord(id, record);
        }
      }
      /**
       * Remove all completed/stopped/errored records immediately.
       * Called on session start/switch so tasks from a prior session don't persist.
       * Pass skipUnconsumed=true to preserve records the LLM hasn't read yet
       * (resultConsumed=false) — they will be evicted by the 10-minute cleanup timer instead.
       */
      clearCompleted(skipUnconsumed = false) {
        for (const [id, record] of this.agents) {
          if (record.status === "running" || record.status === "queued") continue;
          if (skipUnconsumed && !record.resultConsumed) continue;
          this.removeRecord(id, record);
        }
        this.tombstones.clear();
      }
      /** Whether any agents are still running or queued. */
      hasRunning() {
        return [...this.agents.values()].some(
          (r) => r.status === "running" || r.status === "queued"
        );
      }
      /** Abort all running and queued agents immediately. */
      abortAll() {
        let count = 0;
        for (const queued of this.queue) {
          const record = this.agents.get(queued.id);
          if (record) {
            record.status = "stopped";
            record.completedAt = Date.now();
            count++;
          }
        }
        this.dequeue(() => true);
        for (const record of this.agents.values()) {
          if (record.status === "running") {
            record.abortController?.abort();
            record.status = "stopped";
            record.completedAt = Date.now();
            count++;
          }
        }
        return count;
      }
      /** Wait for all running and queued agents to complete (including queued ones). */
      async waitForAll() {
        while (true) {
          this.drainQueue();
          const pending2 = [];
          for (const record of this.agents.values()) {
            if (record.status !== "running" && record.status !== "queued") continue;
            const startup = this.startups.get(record.id);
            if (startup) pending2.push(startup);
            if (record.promise) pending2.push(record.promise);
          }
          if (pending2.length === 0) break;
          await Promise.allSettled(pending2);
        }
      }
      /**
       * @param pi - Needed to run `git worktree prune`, which is async now and so
       *   cannot be reached through a stored spawn argument at shutdown. Omitting
       *   it (tests, teardown of a manager that never spawned) skips the prune.
       */
      dispose(pi) {
        if (this.disposal) return this.disposal;
        this.disposed = true;
        this.abortAll();
        this.disposal = this.disposeResources(pi);
        return this.disposal;
      }
      async disposeResources(pi) {
        this.onComplete = void 0;
        this.onStart = void 0;
        this.onCompact = void 0;
        this.onUsage = void 0;
        clearInterval(this.cleanupInterval);
        this.cleanupInterval = void 0;
        this.dequeue(() => true);
        const sessions = [...this.agents.values()].map((record) => record.session);
        for (const release of this.parentSignalReleases) release();
        this.parentSignalReleases.clear();
        for (const record of this.agents.values()) {
          try {
            record.outputCleanup?.();
          } catch {
          }
          record.outputCleanup = void 0;
        }
        this.agents.clear();
        this.startups.clear();
        this.tombstones.clear();
        if (pi && (!host || this.worktreeRepos.size > 0)) {
          const prune = (repo) => {
            pruneWorktrees(pi, repo).catch(() => {
            });
          };
          prune(desktopCwd());
          for (const repo of this.worktreeRepos) prune(repo);
        }
        this.worktreeRepos.clear();
        const results = await Promise.allSettled(sessions.map((session) => shutdownChildSession(session)));
        const failures = results.filter((result) => result.status === "rejected");
        if (failures.length) throw new AggregateError(failures.map((result) => result.reason), "Subagent child shutdown failed");
      }
    };
  }
});

// src/ui/agent-widget.ts
function fgPreservingNestedStyles(theme, color, text) {
  const styledEmpty = theme.fg(color, "");
  const styleStart = styledEmpty.replace(/\u001b\[(?:0|39)m/g, "");
  return theme.fg(color, text.replace(/\u001b\[(?:0|39)m/g, (reset) => `${reset}${styleStart}`));
}
function formatTokens(count) {
  if (count >= 1e6) return `${(count / 1e6).toFixed(1)}M token`;
  if (count >= 1e3) return `${(count / 1e3).toFixed(1)}k token`;
  return `${count} token`;
}
function formatCost(cost) {
  if (!(cost > 0)) return "";
  if (cost < 1e-4) return "<$0.0001";
  if (cost >= 1) return `~$${cost.toFixed(2)}`;
  const rounded = Number(cost.toFixed(4));
  const decimals = (String(rounded).split(".")[1] ?? "").length;
  return `~$${rounded.toFixed(Math.max(2, decimals))}`;
}
function formatSessionTokens(tokens, percent, theme, compactions = 0) {
  const tokenStr = formatTokens(tokens);
  const annot = [];
  if (percent !== null) {
    const color = percent >= 85 ? "error" : percent >= 70 ? "warning" : "dim";
    annot.push(theme.fg(color, `${Math.round(percent)}%`));
  }
  if (compactions > 0) {
    annot.push(theme.fg("dim", `\u21CA${compactions}`));
  }
  if (annot.length === 0) return tokenStr;
  return `${tokenStr} (${annot.join(" \xB7 ")})`;
}
function formatTurns(turnCount, maxTurns) {
  return maxTurns != null ? `\u21BB${turnCount}\u2264${maxTurns}` : `\u21BB${turnCount}`;
}
function formatMs(ms) {
  return `${(ms / 1e3).toFixed(1)}s`;
}
function formatDuration(startedAt, completedAt) {
  if (completedAt) return formatMs(completedAt - startedAt);
  return `${formatMs(Date.now() - startedAt)} (running)`;
}
function getDisplayName(type) {
  return getConfig(type).displayName;
}
function getPromptModeLabel(type) {
  const config = getConfig(type);
  return config.promptMode === "append" ? "twin" : void 0;
}
function buildInvocationTags(invocation) {
  const tags = [];
  if (!invocation) return { tags };
  const asked = (value, requested) => value && requested && requested !== value ? `${value} (asked ${requested})` : value;
  const thinking = asked(invocation.thinking, invocation.requestedThinking);
  if (thinking) tags.push(`thinking: ${thinking}`);
  if (invocation.isolated) tags.push("isolated");
  if (invocation.isolation === "worktree") tags.push("worktree");
  if (invocation.inheritContext) tags.push("inherit context");
  if (invocation.runInBackground) tags.push("background");
  if (invocation.maxTurns != null) tags.push(`max turns: ${invocation.maxTurns}`);
  return {
    modelName: asked(invocation.modelName, invocation.requestedModel),
    modelId: asked(invocation.modelId, invocation.requestedModel),
    tags
  };
}
function truncateLine(text, len = 60) {
  const line = text.split("\n").find((l) => l.trim())?.trim() ?? "";
  if (line.length <= len) return line;
  return line.slice(0, len) + "\u2026";
}
function describeActivity(activeTools, responseText) {
  if (activeTools.size > 0) {
    const groups = /* @__PURE__ */ new Map();
    for (const toolName of activeTools.values()) {
      const action = TOOL_DISPLAY[toolName] ?? toolName;
      groups.set(action, (groups.get(action) ?? 0) + 1);
    }
    const parts = [];
    for (const [action, count] of groups) {
      if (count > 1) {
        parts.push(`${action} ${count} ${action === "searching" ? "patterns" : "files"}`);
      } else {
        parts.push(action);
      }
    }
    return parts.join(", ") + "\u2026";
  }
  if (responseText && responseText.trim().length > 0) {
    return truncateLine(responseText);
  }
  return "thinking\u2026";
}
var import_pi_tui, MAX_WIDGET_LINES, SPINNER, ERROR_STATUSES, TOOL_DISPLAY, AgentWidget;
var init_agent_widget = __esm({
  "src/ui/agent-widget.ts"() {
    "use strict";
    import_pi_tui = require("@earendil-works/pi-tui");
    init_agent_color();
    init_agent_manager();
    init_agent_types2();
    init_usage();
    MAX_WIDGET_LINES = 12;
    SPINNER = ["\u280B", "\u2819", "\u2839", "\u2838", "\u283C", "\u2834", "\u2826", "\u2827", "\u2807", "\u280F"];
    ERROR_STATUSES = /* @__PURE__ */ new Set(["error", "aborted", "steered", "stopped"]);
    TOOL_DISPLAY = {
      read: "reading",
      bash: "running command",
      edit: "editing",
      write: "writing",
      grep: "searching",
      find: "finding files",
      ls: "listing"
    };
    AgentWidget = class _AgentWidget {
      constructor(manager, agentActivity, mode = () => "all", showCost = () => false, showModel = () => false) {
        this.manager = manager;
        this.agentActivity = agentActivity;
        this.mode = mode;
        this.showCost = showCost;
        this.showModel = showModel;
      }
      manager;
      agentActivity;
      mode;
      showCost;
      showModel;
      uiCtx;
      widgetFrame = 0;
      widgetInterval;
      /** Tracks how many turns each finished agent has survived. Key: agent ID, Value: turns since finished. */
      finishedTurnAge = /* @__PURE__ */ new Map();
      /** How many extra turns errors/aborted agents linger (completed agents clear after 1 turn). */
      static ERROR_LINGER_TURNS = 2;
      /** Whether the widget callback is currently registered with the TUI. */
      widgetRegistered = false;
      /** Cached TUI reference from widget factory callback, used for requestRender(). */
      tui;
      /** Last status bar text, used to avoid redundant setStatus calls. */
      lastStatusText;
      /**
       * Agents eligible for the widget, per the current `WidgetMode`:
       *   - `off`: none (the widget's existing empty-state path hides it entirely).
       *   - `background`: drop only agents *known* to be foreground
       *     (`isBackground === false`); keep everything else — background, queued,
       *     scheduled, or RPC-spawned (`undefined`). Keying off the `isBackground`
       *     record flag rather than the UI-only `invocation` snapshot (which only the
       *     Agent-tool path sets), and excluding rather than allow-listing, means
       *     only proven-foreground runs drop out — nothing else silently vanishes.
       *   - `all`: every agent.
       */
      widgetAgents() {
        const all = this.manager.listAgents().filter(isTopLevelAgent);
        switch (this.mode()) {
          case "off":
            return [];
          case "background":
            return all.filter((a) => a.isBackground !== false);
          default:
            return all;
        }
      }
      /** Set the UI context (grabbed from first tool execution). */
      setUICtx(ctx) {
        if (ctx !== this.uiCtx) {
          this.uiCtx = ctx;
          this.widgetRegistered = false;
          this.tui = void 0;
          this.lastStatusText = void 0;
        }
      }
      /**
       * Called on each new turn (tool_execution_start).
       * Ages finished agents and clears those that have lingered long enough.
       */
      onTurnStart() {
        for (const [id, age] of this.finishedTurnAge) {
          this.finishedTurnAge.set(id, age + 1);
        }
        this.update();
      }
      /** Ensure the widget update timer is running. */
      ensureTimer() {
        if (!this.widgetInterval) {
          this.widgetInterval = setInterval(() => this.update(), 80);
        }
      }
      /** Check if a finished agent should still be shown in the widget. */
      shouldShowFinished(agentId, status) {
        const age = this.finishedTurnAge.get(agentId) ?? 0;
        const maxAge = ERROR_STATUSES.has(status) ? _AgentWidget.ERROR_LINGER_TURNS : 1;
        return age < maxAge;
      }
      /** Record an agent as finished (call when agent completes). */
      markFinished(agentId) {
        if (!this.finishedTurnAge.has(agentId)) {
          this.finishedTurnAge.set(agentId, 0);
        }
      }
      /**
       * Drop an agent's finished-age (call when a settled agent starts running
       * again, i.e. a background resume). markFinished only seeds an age it has not
       * seen before, so a resumed agent would otherwise keep the age from its
       * previous run — already past the linger limit, hiding the new run's
       * completion line entirely.
       */
      markRunning(agentId) {
        this.finishedTurnAge.delete(agentId);
      }
      /** Render a finished agent line. */
      renderFinishedLine(a, theme) {
        const modeLabel = getPromptModeLabel(a.type);
        const duration = formatMs((a.completedAt ?? Date.now()) - a.startedAt);
        let icon;
        let statusText2;
        if (a.status === "completed") {
          icon = theme.fg("success", "\u2713");
          statusText2 = "";
        } else if (a.status === "steered") {
          icon = theme.fg("warning", "\u2713");
          statusText2 = theme.fg("warning", " (turn limit)");
        } else if (a.status === "stopped") {
          icon = theme.fg("dim", "\u25A0");
          statusText2 = theme.fg("dim", " stopped");
        } else if (a.status === "error") {
          icon = theme.fg("error", "\u2717");
          const errMsg = a.error ? `: ${a.error.slice(0, 60)}` : "";
          statusText2 = theme.fg("error", ` error${errMsg}`);
        } else {
          icon = theme.fg("error", "\u2717");
          statusText2 = theme.fg("warning", " aborted");
        }
        const parts = [];
        const activity = this.agentActivity.get(a.id);
        if (activity) parts.push(formatTurns(activity.turnCount, activity.maxTurns));
        if (a.toolUses > 0) parts.push(`${a.toolUses} tool use${a.toolUses === 1 ? "" : "s"}`);
        const costText = this.showCost() ? formatCost(getLifetimeCost(a.lifetimeUsage)) : "";
        if (costText) parts.push(costText);
        parts.push(duration);
        const modeTag = modeLabel ? ` ${theme.fg("dim", `(${modeLabel})`)}` : "";
        return `${icon} ${renderAgentName(a.type, theme, { fallbackColor: "dim" })}${modeTag}  ${theme.fg("dim", a.description)} ${theme.fg("dim", "\xB7")} ${theme.fg("dim", parts.join(" \xB7 "))}${statusText2}`;
      }
      /**
       * Render the widget content. Called from the registered widget's render() callback,
       * reading live state each time instead of capturing it in a closure.
       */
      renderWidget(tui, theme) {
        const allAgents = this.widgetAgents();
        const running = allAgents.filter((a) => a.status === "running");
        const queued = allAgents.filter((a) => a.status === "queued");
        const finished = allAgents.filter(
          (a) => a.status !== "running" && a.status !== "queued" && a.completedAt && this.shouldShowFinished(a.id, a.status)
        );
        const hasActive = running.length > 0 || queued.length > 0;
        const hasFinished = finished.length > 0;
        if (!hasActive && !hasFinished) return [];
        const w2 = tui.terminal.columns;
        const truncate = (line) => (0, import_pi_tui.truncateToWidth)(line, w2);
        const headingColor = hasActive ? "accent" : "dim";
        const headingIcon = hasActive ? "\u25CF" : "\u25CB";
        const frame = SPINNER[this.widgetFrame % SPINNER.length];
        const finishedLines = [];
        for (const a of finished) {
          finishedLines.push(truncate(theme.fg("dim", "\u251C\u2500") + " " + this.renderFinishedLine(a, theme)));
        }
        const runningLines = [];
        for (const a of running) {
          const modeLabel = getPromptModeLabel(a.type);
          const modeTag = modeLabel ? ` ${theme.fg("dim", `(${modeLabel})`)}` : "";
          const elapsed = formatMs(Date.now() - a.startedAt);
          const bg = this.agentActivity.get(a.id);
          const toolUses = bg?.toolUses ?? a.toolUses;
          const tokens = getLifetimeTotal(a.lifetimeUsage);
          const contextPercent = getSessionContextPercent(bg?.session);
          const tokenText = tokens > 0 ? formatSessionTokens(tokens, contextPercent, theme, a.compactionCount) : "";
          const costText = this.showCost() ? formatCost(getLifetimeCost(a.lifetimeUsage)) : "";
          const parts = [];
          if (this.showModel()) {
            const { modelName, tags } = buildInvocationTags(a.invocation);
            if (modelName) parts.push(modelName);
            const thinkingTag = tags.find((tag) => tag.startsWith("thinking: "));
            if (thinkingTag) parts.push(thinkingTag);
          }
          if (bg) parts.push(formatTurns(bg.turnCount, bg.maxTurns));
          if (toolUses > 0) parts.push(`${toolUses} tool use${toolUses === 1 ? "" : "s"}`);
          if (tokenText) parts.push(tokenText);
          if (costText) parts.push(costText);
          parts.push(elapsed);
          const statsText = parts.join(" \xB7 ");
          const activity = bg ? describeActivity(bg.activeTools, bg.responseText) : "thinking\u2026";
          runningLines.push([
            truncate(theme.fg("dim", "\u251C\u2500") + ` ${theme.fg("accent", frame)} ${renderAgentName(a.type, theme, { bold: true })}${modeTag}  ${theme.fg("muted", a.description)} ${theme.fg("dim", "\xB7")} ${fgPreservingNestedStyles(theme, "dim", statsText)}`),
            truncate(theme.fg("dim", "\u2502  ") + theme.fg("dim", `  \u23BF  ${activity}`))
          ]);
        }
        const queuedLine = queued.length > 0 ? truncate(theme.fg("dim", "\u251C\u2500") + ` ${theme.fg("muted", "\u25E6")} ${theme.fg("dim", `${queued.length} queued`)}`) : void 0;
        const maxBody = MAX_WIDGET_LINES - 1;
        const totalBody = finishedLines.length + runningLines.length * 2 + (queuedLine ? 1 : 0);
        const lines = [truncate(theme.fg(headingColor, headingIcon) + " " + theme.fg(headingColor, "Agents"))];
        if (totalBody <= maxBody) {
          lines.push(...finishedLines);
          for (const pair of runningLines) lines.push(...pair);
          if (queuedLine) lines.push(queuedLine);
          if (lines.length > 1) {
            const last = lines.length - 1;
            lines[last] = lines[last].replace("\u251C\u2500", "\u2514\u2500");
            if (runningLines.length > 0 && !queuedLine) {
              if (last >= 2) {
                lines[last - 1] = lines[last - 1].replace("\u251C\u2500", "\u2514\u2500");
                lines[last] = lines[last].replace("\u2502  ", "   ");
              }
            }
          }
        } else {
          let budget = maxBody - 1;
          let hiddenRunning = 0;
          let hiddenFinished = 0;
          const queuedReserve = queuedLine ? 1 : 0;
          budget -= queuedReserve;
          for (const pair of runningLines) {
            if (budget >= 2) {
              lines.push(...pair);
              budget -= 2;
            } else {
              hiddenRunning++;
            }
          }
          if (queuedLine) {
            budget += queuedReserve;
            lines.push(queuedLine);
            budget--;
          }
          for (const fl of finishedLines) {
            if (budget >= 1) {
              lines.push(fl);
              budget--;
            } else {
              hiddenFinished++;
            }
          }
          const overflowParts = [];
          if (hiddenRunning > 0) overflowParts.push(`${hiddenRunning} running`);
          if (hiddenFinished > 0) overflowParts.push(`${hiddenFinished} finished`);
          const overflowText = overflowParts.join(", ");
          lines.push(
            truncate(theme.fg("dim", "\u2514\u2500") + ` ${theme.fg("dim", `+${hiddenRunning + hiddenFinished} more (${overflowText})`)}`)
          );
        }
        return lines;
      }
      /** Force an immediate widget update. */
      update() {
        if (!this.uiCtx) return;
        const allAgents = this.widgetAgents();
        let runningCount = 0;
        let queuedCount = 0;
        let hasFinished = false;
        for (const a of allAgents) {
          if (a.status === "running") {
            runningCount++;
          } else if (a.status === "queued") {
            queuedCount++;
          } else if (a.completedAt && this.shouldShowFinished(a.id, a.status)) {
            hasFinished = true;
          }
        }
        const hasActive = runningCount > 0 || queuedCount > 0;
        if (!hasActive && !hasFinished) {
          if (this.widgetRegistered) {
            this.uiCtx.setWidget("agents", void 0);
            this.widgetRegistered = false;
            this.tui = void 0;
          }
          if (this.lastStatusText !== void 0) {
            this.uiCtx.setStatus("subagents", void 0);
            this.lastStatusText = void 0;
          }
          if (this.widgetInterval) {
            clearInterval(this.widgetInterval);
            this.widgetInterval = void 0;
          }
          for (const [id] of this.finishedTurnAge) {
            if (!allAgents.some((a) => a.id === id)) this.finishedTurnAge.delete(id);
          }
          return;
        }
        let newStatusText;
        if (hasActive) {
          const statusParts = [];
          if (runningCount > 0) statusParts.push(`${runningCount} running`);
          if (queuedCount > 0) statusParts.push(`${queuedCount} queued`);
          const total = runningCount + queuedCount;
          newStatusText = `${statusParts.join(", ")} agent${total === 1 ? "" : "s"}`;
        }
        if (newStatusText !== this.lastStatusText) {
          this.uiCtx.setStatus("subagents", newStatusText);
          this.lastStatusText = newStatusText;
        }
        this.widgetFrame++;
        if (!this.widgetRegistered) {
          this.uiCtx.setWidget("agents", (tui, theme) => {
            this.tui = tui;
            return {
              render: () => this.renderWidget(tui, theme),
              invalidate: () => {
                this.widgetRegistered = false;
                this.tui = void 0;
              }
            };
          }, { placement: "aboveEditor" });
          this.widgetRegistered = true;
        } else {
          this.tui?.requestRender();
        }
      }
      dispose() {
        if (this.widgetInterval) {
          clearInterval(this.widgetInterval);
          this.widgetInterval = void 0;
        }
        if (this.uiCtx) {
          this.uiCtx.setWidget("agents", void 0);
          this.uiCtx.setStatus("subagents", void 0);
        }
        this.widgetRegistered = false;
        this.tui = void 0;
        this.lastStatusText = void 0;
      }
    };
  }
});

// src/ui/viewer-keys.ts
function createViewerKeys(keybindings) {
  const matches = (data, id, fallback) => keybindings ? keybindings.matches(data, id) : (0, import_pi_tui2.matchesKey)(data, fallback);
  return {
    scrollUp: (data) => matches(data, "tui.select.up", "up") || (0, import_pi_tui2.matchesKey)(data, "k"),
    scrollDown: (data) => matches(data, "tui.select.down", "down") || (0, import_pi_tui2.matchesKey)(data, "j"),
    pageUp: (data) => matches(data, "tui.select.pageUp", "pageUp") || (0, import_pi_tui2.matchesKey)(data, "shift+up"),
    pageDown: (data) => matches(data, "tui.select.pageDown", "pageDown") || (0, import_pi_tui2.matchesKey)(data, "shift+down")
  };
}
var import_pi_tui2;
var init_viewer_keys = __esm({
  "src/ui/viewer-keys.ts"() {
    "use strict";
    import_pi_tui2 = require("@earendil-works/pi-tui");
  }
});

// src/ui/conversation-viewer.ts
var conversation_viewer_exports = {};
__export(conversation_viewer_exports, {
  ConversationViewer: () => ConversationViewer,
  RESULT_MAX_CHARS: () => RESULT_MAX_CHARS,
  VIEWPORT_HEIGHT_PCT: () => VIEWPORT_HEIGHT_PCT
});
function resolveMarkdownTheme(th) {
  try {
    const piTheme = (0, import_pi_coding_agent14.getMarkdownTheme)();
    piTheme.heading("probe");
    return piTheme;
  } catch {
    return fallbackMarkdownTheme(th);
  }
}
function fallbackMarkdownTheme(th) {
  const sgr = (on, off) => (text) => `\x1B[${on}m${text}\x1B[${off}m`;
  return {
    heading: (text) => th.bold(th.fg("accent", text)),
    link: (text) => th.fg("accent", text),
    linkUrl: (text) => th.fg("muted", text),
    code: (text) => th.fg("muted", text),
    codeBlock: (text) => th.fg("muted", text),
    codeBlockBorder: (text) => th.fg("dim", text),
    quote: (text) => th.fg("muted", text),
    quoteBorder: (text) => th.fg("dim", text),
    hr: (text) => th.fg("dim", text),
    listBullet: (text) => th.fg("accent", text),
    bold: (text) => th.bold(text),
    italic: sgr(3, 23),
    underline: sgr(4, 24),
    strikethrough: sgr(9, 29)
  };
}
function capResult(text) {
  if (text.length <= RESULT_MAX_CHARS) return { text, elided: 0 };
  return {
    text: text.slice(0, RESULT_MAX_CHARS),
    elided: text.length - RESULT_MAX_CHARS
  };
}
function humanCount(n) {
  if (n < 1e3) return `${n}`;
  const thousands = n < 999950;
  const value = thousands ? n / 1e3 : n / 1e6;
  return `${value.toFixed(1).replace(/\.0$/, "")}${thousands ? "k" : "M"}`;
}
function truncationNote(elided) {
  return `... (truncated, ${humanCount(elided)} more character${elided === 1 ? "" : "s"})`;
}
var import_pi_coding_agent14, import_pi_tui3, CHROME_LINES_BASE, MIN_VIEWPORT, VIEWPORT_HEIGHT_PCT, RESULT_MAX_CHARS, MARKDOWN_MODES, MARKDOWN_MODE_LABELS, MARKDOWN_OPTIONS, ConversationViewer;
var init_conversation_viewer = __esm({
  "src/ui/conversation-viewer.ts"() {
    "use strict";
    import_pi_coding_agent14 = require("@earendil-works/pi-coding-agent");
    import_pi_tui3 = require("@earendil-works/pi-tui");
    init_agent_color();
    init_context();
    init_usage();
    init_agent_widget();
    init_viewer_keys();
    CHROME_LINES_BASE = 6;
    MIN_VIEWPORT = 3;
    VIEWPORT_HEIGHT_PCT = 70;
    RESULT_MAX_CHARS = 16e3;
    MARKDOWN_MODES = ["off", "assistant", "all"];
    MARKDOWN_MODE_LABELS = {
      off: "raw",
      assistant: "md",
      all: "md+"
    };
    MARKDOWN_OPTIONS = {
      preserveOrderedListMarkers: true,
      preserveBackslashEscapes: true
    };
    ConversationViewer = class {
      constructor(tui, session, record, activity, theme, done, onStop, keybindings, onSteer, showCost = false, viewerMarkdown, onMarkdownMode) {
        this.tui = tui;
        this.session = session;
        this.record = record;
        this.activity = activity;
        this.theme = theme;
        this.done = done;
        this.onStop = onStop;
        this.onSteer = onSteer;
        this.showCost = showCost;
        this.viewerMarkdown = viewerMarkdown;
        this.onMarkdownMode = onMarkdownMode;
        this.markdownTheme = resolveMarkdownTheme(theme);
        this.keys = createViewerKeys(keybindings);
        this.unsubscribe = session.subscribe(() => {
          if (this.closed) return;
          this.tui.requestRender();
        });
      }
      tui;
      session;
      record;
      activity;
      theme;
      done;
      onStop;
      onSteer;
      showCost;
      viewerMarkdown;
      onMarkdownMode;
      scrollOffset = 0;
      autoScroll = true;
      unsubscribe;
      lastInnerW = 0;
      closed = false;
      /** Two-press confirm guard for the stop key, so a stray key can't kill the agent. */
      stopArmed = false;
      keys;
      /** Steering composer — present while the user is typing a message to the agent. */
      composer;
      /** Resolved once: pi's Markdown theme is fixed for the life of the process. */
      markdownTheme;
      /** Set by the `m` key. Wins over the setting so `m` works without a persist hook. */
      markdownModeOverride;
      /**
       * One `Markdown` per message, so its own text/width cache does the work. A
       * fresh instance per render would re-parse the whole transcript on every
       * keystroke — the component caches, but only across calls to the same object.
       * Weak so a compacted-away message doesn't pin its render.
       */
      markdownCache = /* @__PURE__ */ new WeakMap();
      handleInput(data) {
        if (this.composer) {
          this.composer.handleInput(data);
          this.tui.requestRender();
          return;
        }
        if ((0, import_pi_tui3.matchesKey)(data, "escape") || (0, import_pi_tui3.matchesKey)(data, "ctrl+c") || (0, import_pi_tui3.matchesKey)(data, "q")) {
          this.closed = true;
          this.done(void 0);
          return;
        }
        if ((0, import_pi_tui3.matchesKey)(data, "enter") && this.canSteer()) {
          this.stopArmed = false;
          this.openComposer();
          return;
        }
        if ((0, import_pi_tui3.matchesKey)(data, "x")) {
          if (this.isStoppable()) {
            if (this.stopArmed) {
              this.stopArmed = false;
              this.onStop?.();
            } else {
              this.stopArmed = true;
            }
            this.tui.requestRender();
          }
          return;
        }
        if ((0, import_pi_tui3.matchesKey)(data, "m")) {
          this.stopArmed = false;
          const next = MARKDOWN_MODES[(MARKDOWN_MODES.indexOf(this.markdownMode()) + 1) % MARKDOWN_MODES.length];
          this.markdownModeOverride = next;
          this.onMarkdownMode?.(next);
          this.tui.requestRender();
          return;
        }
        if (this.stopArmed) this.stopArmed = false;
        const totalLines = this.buildContentLines(this.lastInnerW).length;
        const viewportHeight = this.viewportHeight();
        const maxScroll = Math.max(0, totalLines - viewportHeight);
        if (this.keys.scrollUp(data)) {
          this.scrollOffset = Math.max(0, this.scrollOffset - 1);
          this.autoScroll = this.scrollOffset >= maxScroll;
        } else if (this.keys.scrollDown(data)) {
          this.scrollOffset = Math.min(maxScroll, this.scrollOffset + 1);
          this.autoScroll = this.scrollOffset >= maxScroll;
        } else if (this.keys.pageUp(data)) {
          this.scrollOffset = Math.max(0, this.scrollOffset - viewportHeight);
          this.autoScroll = false;
        } else if (this.keys.pageDown(data)) {
          this.scrollOffset = Math.min(maxScroll, this.scrollOffset + viewportHeight);
          this.autoScroll = this.scrollOffset >= maxScroll;
        } else if ((0, import_pi_tui3.matchesKey)(data, "home")) {
          this.scrollOffset = 0;
          this.autoScroll = false;
        } else if ((0, import_pi_tui3.matchesKey)(data, "end")) {
          this.scrollOffset = maxScroll;
          this.autoScroll = true;
        }
      }
      render(width) {
        if (width < 6) return [];
        const th = this.theme;
        const innerW = width - 4;
        this.lastInnerW = innerW;
        const lines = [];
        const pad = (s2, len) => {
          const vis = (0, import_pi_tui3.visibleWidth)(s2);
          return s2 + " ".repeat(Math.max(0, len - vis));
        };
        const row = (content) => th.fg("border", "\u2502") + " " + (0, import_pi_tui3.truncateToWidth)(pad(content, innerW), innerW, "...", true) + " " + th.fg("border", "\u2502");
        const hrTop = th.fg("border", `\u256D${"\u2500".repeat(width - 2)}\u256E`);
        const hrBot = th.fg("border", `\u2570${"\u2500".repeat(width - 2)}\u256F`);
        const hrMid = row(th.fg("dim", "\u2500".repeat(innerW)));
        lines.push(hrTop);
        const modeLabel = getPromptModeLabel(this.record.type);
        const modeTag = modeLabel ? ` ${th.fg("dim", `(${modeLabel})`)}` : "";
        const statusIcon2 = this.record.status === "running" ? th.fg("accent", "\u25CF") : this.record.status === "completed" ? th.fg("success", "\u2713") : this.record.status === "error" ? th.fg("error", "\u2717") : th.fg("dim", "\u25CB");
        const duration = formatDuration(this.record.startedAt, this.record.completedAt);
        const headerParts = [duration];
        const toolUses = this.activity?.toolUses ?? this.record.toolUses;
        if (toolUses > 0) headerParts.unshift(`${toolUses} tool${toolUses === 1 ? "" : "s"}`);
        const tokens = getLifetimeTotal(this.record.lifetimeUsage);
        if (tokens > 0) {
          const percent = getSessionContextPercent(this.activity?.session);
          headerParts.push(formatSessionTokens(tokens, percent, th, this.record.compactionCount));
        }
        const cost = this.showCost ? formatCost(getLifetimeCost(this.record.lifetimeUsage)) : "";
        if (cost) headerParts.push(cost);
        lines.push(row(
          `${statusIcon2} ${renderAgentName(this.record.type, th, { bold: true })}${modeTag}  ${th.fg("muted", this.record.description)} ${th.fg("dim", "\xB7")} ${fgPreservingNestedStyles(th, "dim", headerParts.join(" \xB7 "))}`
        ));
        const invocationLine = this.invocationLine();
        if (invocationLine) lines.push(row(invocationLine));
        lines.push(hrMid);
        const contentLines = this.buildContentLines(innerW);
        const viewportHeight = this.viewportHeight();
        const maxScroll = Math.max(0, contentLines.length - viewportHeight);
        if (this.autoScroll) {
          this.scrollOffset = maxScroll;
        }
        const visibleStart = Math.min(this.scrollOffset, maxScroll);
        const visible = contentLines.slice(visibleStart, visibleStart + viewportHeight);
        for (let i = 0; i < viewportHeight; i++) {
          lines.push(row(visible[i] ?? ""));
        }
        lines.push(hrMid);
        if (this.composer) {
          lines.push(row(this.composer.render(innerW)[0] ?? ""));
          const composeHint = th.fg("dim", "Enter send \xB7 Esc cancel");
          const composeLeft = th.fg("accent", "\u270E steer");
          const composeGap = Math.max(1, innerW - (0, import_pi_tui3.visibleWidth)(composeLeft) - (0, import_pi_tui3.visibleWidth)(composeHint));
          lines.push(row(composeLeft + " ".repeat(composeGap) + composeHint));
        } else {
          const sep2 = th.fg("dim", " \xB7 ");
          const actions = [];
          if (this.canSteer()) actions.push(th.fg("dim", "Enter steer"));
          if (this.isStoppable()) {
            actions.push(this.stopArmed ? th.fg("error", "x again to STOP") : th.fg("dim", "x stop"));
          }
          actions.push(th.fg("dim", `m ${MARKDOWN_MODE_LABELS[this.markdownMode()]}`));
          const footerRight = th.fg("dim", "\u2191\u2193 scroll \xB7 PgUp/PgDn or Shift+\u2191\u2193 \xB7 Esc close");
          const scrollPct = contentLines.length <= viewportHeight ? "100%" : `${Math.round((visibleStart + viewportHeight) / contentLines.length * 100)}%`;
          const count = th.fg("dim", `${contentLines.length} lines \xB7 ${scrollPct}`);
          const withCount = [count, ...actions].join(sep2);
          const footerLeft = (0, import_pi_tui3.visibleWidth)(withCount) + (0, import_pi_tui3.visibleWidth)(footerRight) + 1 <= innerW ? withCount : actions.join(sep2);
          const footerGap = Math.max(1, innerW - (0, import_pi_tui3.visibleWidth)(footerLeft) - (0, import_pi_tui3.visibleWidth)(footerRight));
          lines.push(row(footerLeft + " ".repeat(footerGap) + footerRight));
        }
        lines.push(hrBot);
        return lines;
      }
      /** Stoppable only when a stop handler exists and the agent is still active. */
      isStoppable() {
        return !!this.onStop && (this.record.status === "running" || this.record.status === "queued");
      }
      /** The mode in force: an `m` press, else the setting, else the default. */
      markdownMode() {
        return this.markdownModeOverride ?? this.viewerMarkdown?.() ?? "assistant";
      }
      /** Wrap `text` literally — the pre-Markdown path, and the fallback from it. */
      rawLines(text, width, dim) {
        const lines = (0, import_pi_tui3.wrapTextWithAnsi)(text, width);
        return dim ? lines.map((l) => this.theme.fg("dim", l)) : lines;
      }
      /** Render `text` as Markdown, reusing this message's component instance. */
      markdownLines(msg, text, width, dim) {
        let entry = this.markdownCache.get(msg);
        if (!entry) {
          entry = {
            md: new import_pi_tui3.Markdown(
              text,
              0,
              0,
              this.markdownTheme,
              // Keeps result prose visually receded, the way the raw path's
              // per-line `fg("dim", …)` did. Fenced code is the exception and is
              // left alone deliberately: pi's theme highlights it with its own
              // colors, which this would otherwise flatten.
              dim ? { color: (t) => this.theme.fg("dim", t) } : void 0,
              MARKDOWN_OPTIONS
            ),
            text
          };
          this.markdownCache.set(msg, entry);
        } else if (entry.text !== text) {
          const shouldRetry = !text.startsWith(entry.text);
          entry.md.setText(text);
          entry.text = text;
          if (shouldRetry) entry.failed = false;
        }
        if (entry.failed) return this.rawLines(text, width, dim);
        try {
          return entry.md.render(width);
        } catch {
          entry.failed = true;
          return this.rawLines(text, width, dim);
        }
      }
      /** Steerable only when a steer handler exists and the agent is still active. */
      canSteer() {
        return !!this.onSteer && (this.record.status === "running" || this.record.status === "queued");
      }
      /** Open the inline steering composer and route subsequent input to it. */
      openComposer() {
        const input = new import_pi_tui3.Input();
        input.focused = true;
        input.onSubmit = (value) => {
          const message = value.trim();
          this.composer = void 0;
          if (message) this.onSteer?.(message);
          this.tui.requestRender();
        };
        input.onEscape = () => {
          this.composer = void 0;
          this.tui.requestRender();
        };
        this.composer = input;
        this.tui.requestRender();
      }
      invalidate() {
      }
      dispose() {
        this.closed = true;
        if (this.unsubscribe) {
          this.unsubscribe();
          this.unsubscribe = void 0;
        }
      }
      // ---- Private ----
      viewportHeight() {
        const maxRows = Math.floor(this.tui.terminal.rows * VIEWPORT_HEIGHT_PCT / 100);
        return Math.max(MIN_VIEWPORT, maxRows - this.chromeLines());
      }
      chromeLines() {
        return CHROME_LINES_BASE + (this.invocationLine() ? 1 : 0) + (this.composer ? 1 : 0);
      }
      invocationLine() {
        const { modelName, modelId, tags } = buildInvocationTags(this.record.invocation);
        const model = modelId ?? modelName;
        const parts = model ? [model, ...tags] : tags;
        if (parts.length === 0) return void 0;
        return this.theme.fg("dim", `  \u21B3 ${parts.join(" \xB7 ")}`);
      }
      buildContentLines(width) {
        if (width <= 0) return [];
        const th = this.theme;
        const messages = this.session.messages;
        const lines = [];
        if (messages.length === 0) {
          lines.push(th.fg("dim", "(waiting for first message...)"));
          return lines;
        }
        const mode = this.markdownMode();
        let needsSeparator = false;
        for (const msg of messages) {
          if (msg.role === "user") {
            const text = typeof msg.content === "string" ? msg.content : extractText(msg.content);
            if (!text.trim()) continue;
            if (needsSeparator) lines.push(th.fg("dim", "\u2500\u2500\u2500"));
            lines.push(th.fg("accent", "[User]"));
            for (const line of (0, import_pi_tui3.wrapTextWithAnsi)(text.trim(), width)) {
              lines.push(line);
            }
          } else if (msg.role === "assistant") {
            const textParts = [];
            const toolCalls = [];
            for (const c of msg.content) {
              if (c.type === "text" && c.text) textParts.push(c.text);
              else if (c.type === "toolCall") {
                toolCalls.push(c.name ?? c.toolName ?? "unknown");
              }
            }
            if (needsSeparator) lines.push(th.fg("dim", "\u2500\u2500\u2500"));
            lines.push(th.bold("[Assistant]"));
            if (textParts.length > 0) {
              const text = textParts.join("\n").trim();
              lines.push(...mode === "off" ? this.rawLines(text, width, false) : this.markdownLines(msg, text, width, false));
            }
            for (const name of toolCalls) {
              lines.push((0, import_pi_tui3.truncateToWidth)(th.fg("muted", `  [Tool: ${name}]`), width));
            }
          } else if (msg.role === "toolResult") {
            const { text, elided } = capResult(extractText(msg.content).trim());
            if (!text) continue;
            if (needsSeparator) lines.push(th.fg("dim", "\u2500\u2500\u2500"));
            lines.push(th.fg("dim", "[Result]"));
            lines.push(...mode === "all" ? this.markdownLines(msg, text, width, true) : this.rawLines(text, width, true));
            if (elided) lines.push((0, import_pi_tui3.truncateToWidth)(th.fg("dim", truncationNote(elided)), width));
          } else if (msg.role === "bashExecution") {
            const bash = msg;
            if (needsSeparator) lines.push(th.fg("dim", "\u2500\u2500\u2500"));
            lines.push((0, import_pi_tui3.truncateToWidth)(th.fg("muted", `  $ ${bash.command}`), width));
            if (bash.output?.trim()) {
              const { text, elided } = capResult(bash.output.trim());
              lines.push(...this.rawLines(text, width, true));
              if (elided) lines.push((0, import_pi_tui3.truncateToWidth)(th.fg("dim", truncationNote(elided)), width));
            }
          } else {
            continue;
          }
          needsSeparator = true;
        }
        if (this.record.status === "running" && this.activity) {
          const act = describeActivity(this.activity.activeTools, this.activity.responseText);
          lines.push("");
          lines.push((0, import_pi_tui3.truncateToWidth)(th.fg("accent", "\u258D ") + th.fg("dim", act), width));
        }
        return lines.map((l) => (0, import_pi_tui3.truncateToWidth)(l, width));
      }
    };
  }
});

// src/index.ts
var index_exports = {};
__export(index_exports, {
  WORKFLOW_ENTRY_TYPE: () => WORKFLOW_ENTRY_TYPE,
  configureDesktopHost: () => configureDesktopHost,
  createRestoredSubagentTools: () => createRestoredSubagentTools,
  default: () => index_default,
  formatToolsSuffix: () => formatToolsSuffix,
  hasActiveWork: () => hasActiveWork,
  renderRunningAgentStatus: () => renderRunningAgentStatus,
  shutdownSubagentModule: () => shutdownSubagentModule
});
module.exports = __toCommonJS(index_exports);
var import_node_fs13 = require("node:fs");
var import_node_path14 = require("node:path");
var import_pi_coding_agent15 = require("@earendil-works/pi-coding-agent");
var import_pi_tui5 = require("@earendil-works/pi-tui");
init_esm();
init_abortable();
init_agent_guidance();

// src/legacy-history.ts
var WORKFLOW_ENTRY_TYPE = "subagents:workflow";
function renderLegacyHistory(data) {
  if (typeof data === "string") return data;
  return JSON.stringify(data, null, 2) ?? "";
}

// src/index.ts
init_agent_color();

// src/agent-file-toggle.ts
var import_node_fs3 = require("node:fs");
var import_node_path3 = require("node:path");
var import_pi_coding_agent5 = require("@earendil-works/pi-coding-agent");
init_custom_agents2();
init_desktop_host();
var projectAgentsDir = (cwd = desktopCwd()) => (0, import_node_path3.join)(cwd, ".pi", "agents");
var workspaceAgentsDir = (cwd = desktopCwd()) => (0, import_node_path3.join)(cwd, ".agents", "agents");
var personalAgentsDir = () => (0, import_node_path3.join)((0, import_pi_coding_agent5.getAgentDir)(), "agents");
function findAgentFile(name, cwd = desktopCwd()) {
  const projectPath2 = (0, import_node_path3.join)(projectAgentsDir(cwd), `${name}.md`);
  if ((0, import_node_fs3.existsSync)(projectPath2)) return { path: projectPath2, location: "project" };
  const workspacePath = (0, import_node_path3.join)(workspaceAgentsDir(cwd), `${name}.md`);
  if ((0, import_node_fs3.existsSync)(workspacePath)) return { path: workspacePath, location: "workspace" };
  const personalPath = (0, import_node_path3.join)(personalAgentsDir(), `${name}.md`);
  if ((0, import_node_fs3.existsSync)(personalPath)) return { path: personalPath, location: "personal" };
  return void 0;
}
function locateAgentFile(name, sourcePath, cwd = desktopCwd()) {
  if (sourcePath && (0, import_node_fs3.existsSync)(sourcePath)) {
    return { path: sourcePath, location: classifyAgentDir(sourcePath, cwd) };
  }
  return findAgentFile(name, cwd);
}
function classifyAgentDir(path, cwd) {
  if (path.startsWith(projectAgentsDir(cwd) + import_node_path3.sep)) return "project";
  if (path.startsWith(workspaceAgentsDir(cwd) + import_node_path3.sep)) return "workspace";
  return "personal";
}
var ENABLED_FALSE = /^enabled:[ \t]*false[ \t]*$/;
var FENCE = /^---[ \t]*$/;
function splitFrontmatter(content) {
  const lines = content.split(/(?<=\n)/);
  if (lines.length === 0) return void 0;
  const bom = content.startsWith("\uFEFF");
  const first = (bom ? lines[0].slice(1) : lines[0]).replace(/\r?\n$/, "");
  if (!FENCE.test(first)) return void 0;
  const closeIdx = lines.findIndex((l, i) => i > 0 && FENCE.test(l.replace(/\r?\n$/, "")));
  if (closeIdx === -1) return void 0;
  return { lines, openIdx: 0, closeIdx, eol: lines[0].endsWith("\r\n") ? "\r\n" : "\n" };
}
function isDisabledContent(content) {
  try {
    return parseAgentFrontmatter(content).frontmatter.enabled === false;
  } catch {
    return false;
  }
}
function disableInContent(content) {
  const block = splitFrontmatter(content);
  if (!block) return { content, outcome: "no-frontmatter" };
  if (isDisabledContent(content)) return { content, outcome: "already-disabled" };
  const lines = [...block.lines];
  lines.splice(1, 0, `enabled: false${block.eol}`);
  return { content: lines.join(""), outcome: "disabled" };
}
function enableInContent(content) {
  const block = splitFrontmatter(content);
  if (!block) return { content, changed: false };
  const kept = block.lines.filter(
    (l, i) => !(i > 0 && i < block.closeIdx && ENABLED_FALSE.test(l.replace(/\r?\n$/, "")))
  );
  if (kept.length === block.lines.length) return { content, changed: false };
  return { content: kept.join(""), changed: true };
}
function isEmptyStub(content) {
  return content.replace(/\r\n/g, "\n").trim() === "---\n---";
}
function buildNewAgentFile(input) {
  const modelLine = input.model ? `
model: ${JSON.stringify(input.model)}` : "";
  const fallbackLine = input.fallbackModel ? `
fallback_model: ${JSON.stringify(input.fallbackModel)}` : "";
  const thinkingLine = input.thinking ? `
thinking: ${input.thinking}` : "";
  return `---
description: ${JSON.stringify(input.description)}
tools: ${input.tools}${modelLine}${fallbackLine}${thinkingLine}
prompt_mode: replace
---

${input.systemPrompt}
`;
}
function formatToolsField(tools) {
  if (tools === void 0) return "all";
  if (tools.length === 0) return "none";
  return tools.join(", ");
}
function serializeAgentFile(cfg) {
  const fmFields = [];
  fmFields.push(`description: ${JSON.stringify(cfg.description)}`);
  if (cfg.displayName) fmFields.push(`display_name: ${cfg.displayName}`);
  if (cfg.color) fmFields.push(`color: ${JSON.stringify(cfg.color)}`);
  fmFields.push(`tools: ${formatToolsField(cfg.builtinToolNames)}`);
  if (cfg.model) fmFields.push(`model: ${cfg.model}`);
  if (cfg.fallbackModel) fmFields.push(`fallback_model: ${JSON.stringify(cfg.fallbackModel)}`);
  if (cfg.thinking) fmFields.push(`thinking: ${cfg.thinking}`);
  if (cfg.maxTurns) fmFields.push(`max_turns: ${cfg.maxTurns}`);
  if (cfg.allowedSubagents !== void 0) {
    fmFields.push(`allowed_subagents: ${cfg.allowedSubagents === false ? "false" : cfg.allowedSubagents === "all" ? "all" : cfg.allowedSubagents.length ? cfg.allowedSubagents.join(", ") : "false"}`);
  }
  fmFields.push(`prompt_mode: ${cfg.promptMode}`);
  if (cfg.extensions === false) fmFields.push("extensions: false");
  else if (Array.isArray(cfg.extensions)) fmFields.push(`extensions: ${cfg.extensions.join(", ")}`);
  if (cfg.excludeExtensions?.length) fmFields.push(`exclude_extensions: ${cfg.excludeExtensions.join(", ")}`);
  if (cfg.skills === false) fmFields.push("skills: false");
  else if (Array.isArray(cfg.skills)) fmFields.push(`skills: ${cfg.skills.join(", ")}`);
  if (cfg.disallowedTools?.length) fmFields.push(`disallowed_tools: ${cfg.disallowedTools.join(", ")}`);
  if (cfg.inheritContext) fmFields.push("inherit_context: true");
  if (cfg.runInBackground !== void 0) fmFields.push(`run_in_background: ${cfg.runInBackground}`);
  if (cfg.outputTranscript === false) fmFields.push("output_transcript: false");
  if (cfg.isolated) fmFields.push("isolated: true");
  if (cfg.memory) fmFields.push(`memory: ${cfg.memory}`);
  if (cfg.isolation) fmFields.push(`isolation: ${cfg.isolation}`);
  return `---
${fmFields.join("\n")}
---

${cfg.systemPrompt}
`;
}

// src/index.ts
init_agent_manager();
init_agent_runner();
init_agent_types2();
init_child_context();

// src/cross-extension-rpc.ts
init_agent_manager();
init_desktop_host();
init_model_resolver();
init_model_scope();
var PROTOCOL_VERSION = 2;
function handleRpc(events, channel, fn) {
  return events.on(channel, async (raw) => {
    const params = raw;
    try {
      const data = await fn(params);
      const reply = { success: true };
      if (data !== void 0) reply.data = data;
      events.emit(`${channel}:reply:${params.requestId}`, reply);
    } catch (err) {
      events.emit(`${channel}:reply:${params.requestId}`, {
        success: false,
        error: err?.message ?? String(err)
      });
    }
  });
}
function registerRpcHandlers(deps) {
  const { events, pi, getCtx, manager } = deps;
  const unsubPing = handleRpc(events, "subagents:rpc:ping", () => {
    return { version: PROTOCOL_VERSION };
  });
  const unsubSpawn = handleRpc(
    events,
    "subagents:rpc:spawn",
    async ({ type, prompt, options }) => {
      const ctx = getCtx();
      if (!ctx) throw new Error("No active session");
      let normalizedOptions = options ?? {};
      const override = normalizedOptions.model;
      if (override != null) {
        const { modelRegistry, cwd } = ctx;
        const label = typeof override === "string" ? override : `${override.provider}/${override.id}`;
        if (!modelRegistry) {
          throw new Error(`Model override "${label}" provided but ctx.modelRegistry is unavailable`);
        }
        let model = override;
        if (typeof override === "string") {
          const resolved = resolveModel(override, modelRegistry);
          if (typeof resolved === "string") {
            throw new Error(resolved);
          }
          model = resolved;
          normalizedOptions = { ...normalizedOptions, model: resolved };
        }
        const verdict = checkModelScope({
          model,
          cwd: cwd ?? desktopCwd(),
          modelRegistry,
          callerSupplied: true,
          agentLabel: type,
          modelInput: label
        });
        if (verdict.kind === "error") throw new Error(verdict.message);
      }
      const id = manager.spawn(pi, ctx, type, prompt, normalizedOptions);
      await manager.awaitStartup(id);
      return { id };
    }
  );
  const unsubStop = handleRpc(
    events,
    "subagents:rpc:stop",
    ({ agentId }) => {
      const record = manager.getRecord(agentId);
      if (!record) throw new Error("Agent not found");
      if (!isTopLevelAgent(record)) throw new Error("Agent is owned by another agent");
      if (!manager.abort(agentId)) throw new Error("Agent is not running");
    }
  );
  const unsubConsume = handleRpc(
    events,
    "subagents:rpc:consume",
    ({ agentId }) => {
      if (!manager.consumeResult(agentId)) throw new Error("Agent not found or still running");
    }
  );
  return { unsubPing, unsubSpawn, unsubStop, unsubConsume };
}

// src/index.ts
init_custom_agents2();
init_desktop_host();

// src/group-join.ts
var DEFAULT_TIMEOUT = 3e4;
var STRAGGLER_TIMEOUT = 15e3;
var GroupJoinManager = class {
  constructor(deliverCb, groupTimeout = DEFAULT_TIMEOUT) {
    this.deliverCb = deliverCb;
    this.groupTimeout = groupTimeout;
  }
  deliverCb;
  groupTimeout;
  groups = /* @__PURE__ */ new Map();
  agentToGroup = /* @__PURE__ */ new Map();
  /** Register a group of agent IDs that should be joined. */
  registerGroup(groupId, agentIds) {
    const group = {
      groupId,
      agentIds: new Set(agentIds),
      completedRecords: /* @__PURE__ */ new Map(),
      delivered: false,
      isStraggler: false
    };
    this.groups.set(groupId, group);
    for (const id of agentIds) {
      this.agentToGroup.set(id, groupId);
    }
  }
  /**
   * Called when an agent completes.
   * Returns:
   * - 'pass'      — agent is not grouped, caller should send individual nudge
   * - 'held'      — result held, waiting for group completion
   * - 'delivered'  — this completion triggered the group notification
   */
  onAgentComplete(record) {
    const groupId = this.agentToGroup.get(record.id);
    if (!groupId) return "pass";
    const group = this.groups.get(groupId);
    if (!group || group.delivered) return "pass";
    group.completedRecords.set(record.id, record);
    if (group.completedRecords.size >= group.agentIds.size) {
      this.deliver(group, false);
      return "delivered";
    }
    if (!group.timeoutHandle) {
      const timeout = group.isStraggler ? STRAGGLER_TIMEOUT : this.groupTimeout;
      group.timeoutHandle = setTimeout(() => {
        this.onTimeout(group);
      }, timeout);
    }
    return "held";
  }
  onTimeout(group) {
    if (group.delivered) return;
    group.timeoutHandle = void 0;
    const remaining = /* @__PURE__ */ new Set();
    for (const id of group.agentIds) {
      if (!group.completedRecords.has(id)) remaining.add(id);
    }
    for (const id of group.completedRecords.keys()) {
      this.agentToGroup.delete(id);
    }
    this.deliverCb([...group.completedRecords.values()], true);
    group.completedRecords.clear();
    group.agentIds = remaining;
    group.isStraggler = true;
  }
  deliver(group, partial) {
    if (group.timeoutHandle) {
      clearTimeout(group.timeoutHandle);
      group.timeoutHandle = void 0;
    }
    group.delivered = true;
    this.deliverCb([...group.completedRecords.values()], partial);
    this.cleanupGroup(group.groupId);
  }
  cleanupGroup(groupId) {
    const group = this.groups.get(groupId);
    if (!group) return;
    for (const id of group.agentIds) {
      this.agentToGroup.delete(id);
    }
    this.groups.delete(groupId);
  }
  /** Check if an agent is in a group. */
  isGrouped(agentId) {
    return this.agentToGroup.has(agentId);
  }
  dispose() {
    for (const group of this.groups.values()) {
      if (group.timeoutHandle) clearTimeout(group.timeoutHandle);
    }
    this.groups.clear();
    this.agentToGroup.clear();
  }
};

// src/index.ts
init_invocation_config();
init_mention();

// src/mention-clone.ts
var import_pi_coding_agent12 = require("@earendil-works/pi-coding-agent");
init_child_context();
init_desktop_host();
init_mention();
async function runMentionClone(opts) {
  const { ctx, type, message, agentTool } = opts;
  let spawned = false;
  const cloneAgentTool = {
    ...agentTool,
    execute: (_cloneToolCallId, params, signal, onUpdate, cloneCtx) => {
      if (spawned) {
        return Promise.resolve({
          content: [{ type: "text", text: "Already started an agent for this mention. Stop here." }],
          details: void 0,
          isError: true
        });
      }
      spawned = true;
      const toolContext = {
        ...ctx,
        // Nested execution belongs to the clone's actual tool invocation;
        // cwd, model, UI and session ownership still belong to the parent.
        tools: cloneCtx.tools,
        executeTool: (name, args, options) => cloneCtx.executeTool(name, args, options)
      };
      return agentTool.execute(
        void 0,
        { ...params, run_in_background: true },
        signal,
        onUpdate,
        toolContext
      );
    }
  };
  let session;
  try {
    const parentModelRuntime = ctx.modelRegistry.runtime;
    const conversation = (0, import_pi_coding_agent12.buildSessionContext)(
      ctx.sessionManager.getEntries(),
      ctx.sessionManager.getLeafId()
    );
    const cloneManager = import_pi_coding_agent12.SessionManager.inMemory(ctx.cwd);
    for (const parentMessage of conversation.messages) {
      const historyMessage = structuredClone(parentMessage);
      switch (historyMessage.role) {
        case "system":
          break;
        case "compactionSummary":
          cloneManager.appendCompaction(historyMessage.summary, null, historyMessage.tokensBefore);
          break;
        case "branchSummary":
          cloneManager.branchWithSummary(cloneManager.getLeafId(), historyMessage.summary);
          break;
        default:
          cloneManager.appendMessage(historyMessage);
      }
    }
    const systemPrompt = ctx.getSystemPrompt();
    const created = await runInChildSessionContext(async () => {
      const agentDir = (0, import_pi_coding_agent12.getAgentDir)();
      const settingsManager = import_pi_coding_agent12.SettingsManager.create(ctx.cwd, agentDir);
      const loaderOptions = {
        cwd: ctx.cwd,
        agentDir,
        settingsManager,
        systemPromptOverride: () => systemPrompt,
        appendSystemPromptOverride: () => [],
        extensionFactories: [(pi) => {
          pi.on("before_agent_start", () => ({ systemPrompt }));
        }]
      };
      const resolvedOptions = await host?.resourceLoaderOptions?.(ctx.cwd, loaderOptions) ?? loaderOptions;
      const resourceLoader = host?.createResourceLoader?.(resolvedOptions) ?? new import_pi_coding_agent12.DefaultResourceLoader(resolvedOptions);
      await resourceLoader.reload(host?.reloadOptions?.(ctx.cwd));
      return (0, import_pi_coding_agent12.createAgentSession)({
        cwd: ctx.cwd,
        sessionManager: cloneManager,
        resourceLoader,
        settingsManager,
        model: ctx.model,
        ...ctx.thinkingLevel && { thinkingLevel: ctx.thinkingLevel },
        ...parentModelRuntime !== void 0 && { modelRuntime: parentModelRuntime },
        // An allowlist naming exactly the clone's own tool. NOT `noTools:
        // "all"`, whose doc comment ("start with no tools enabled") reads like
        // it spares custom tools and does not: it resolves to an EMPTY
        // allowlist, and `isAllowedTool` then drops every tool from the
        // registry — the custom one included. The clone would be prompted with
        // nothing to call, answer in prose, and every mention would fall
        // through to the direct start with a warning. Same idiom as
        // agent-runner's `tools: sessionTools` beside its nested `customTools`.
        tools: [cloneAgentTool.name],
        customTools: [cloneAgentTool]
      });
    });
    session = created.session;
    await session.prompt(`${message}

${agentMentionReminder(type)}`);
  } catch (err) {
    return { spawned, error: err instanceof Error ? err.message : String(err) };
  } finally {
    session?.dispose?.();
  }
  return spawned ? { spawned: true } : { spawned: false, error: "the conversation clone did not start it" };
}

// src/index.ts
init_model_resolver();
init_model_scope();
init_nested_tools();
init_output_file();

// ../../../node_modules/croner/dist/croner.js
function T(s2) {
  return Date.UTC(s2.y, s2.m - 1, s2.d, s2.h, s2.i, s2.s);
}
function D(s2, e) {
  return s2.y === e.y && s2.m === e.m && s2.d === e.d && s2.h === e.h && s2.i === e.i && s2.s === e.s;
}
function A(s2, e) {
  let t = new Date(Date.parse(s2));
  if (isNaN(t)) throw new Error("Invalid ISO8601 passed to timezone parser.");
  let r = s2.substring(9);
  return r.includes("Z") || r.includes("+") || r.includes("-") ? b(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds(), "Etc/UTC") : b(t.getFullYear(), t.getMonth() + 1, t.getDate(), t.getHours(), t.getMinutes(), t.getSeconds(), e);
}
function v(s2, e, t) {
  return k(A(s2, e), t);
}
function k(s2, e) {
  let t = new Date(T(s2)), r = g(t, s2.tz), n = T(s2), i = T(r), a = n - i, o = new Date(t.getTime() + a), h = g(o, s2.tz);
  if (D(h, s2)) {
    let u = new Date(o.getTime() - 36e5), d = g(u, s2.tz);
    return D(d, s2) ? u : o;
  }
  let l = new Date(o.getTime() + T(s2) - T(h)), y = g(l, s2.tz);
  if (D(y, s2)) return l;
  if (e) throw new Error("Invalid date passed to fromTZ()");
  return o.getTime() > l.getTime() ? o : l;
}
function g(s2, e) {
  let t, r;
  try {
    t = new Intl.DateTimeFormat("en-US", { timeZone: e, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hour12: false }), r = t.formatToParts(s2);
  } catch (i) {
    let a = i instanceof Error ? i.message : String(i);
    throw new RangeError(`toTZ: Invalid timezone '${e}' or date. Please provide a valid IANA timezone (e.g., 'America/New_York', 'Europe/Stockholm'). Original error: ${a}`);
  }
  let n = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0 };
  for (let i of r) (i.type === "year" || i.type === "month" || i.type === "day" || i.type === "hour" || i.type === "minute" || i.type === "second") && (n[i.type] = parseInt(i.value, 10));
  if (isNaN(n.year) || isNaN(n.month) || isNaN(n.day) || isNaN(n.hour) || isNaN(n.minute) || isNaN(n.second)) throw new Error(`toTZ: Failed to parse all date components from timezone '${e}'. This may indicate an invalid date or timezone configuration. Parsed components: ${JSON.stringify(n)}`);
  return n.hour === 24 && (n.hour = 0), { y: n.year, m: n.month, d: n.day, h: n.hour, i: n.minute, s: n.second, tz: e };
}
function b(s2, e, t, r, n, i, a) {
  return { y: s2, m: e, d: t, h: r, i: n, s: i, tz: a };
}
var O = [1, 2, 4, 8, 16];
var C = class {
  pattern;
  timezone;
  mode;
  alternativeWeekdays;
  sloppyRanges;
  second;
  minute;
  hour;
  day;
  month;
  dayOfWeek;
  year;
  lastDayOfMonth;
  lastWeekday;
  nearestWeekdays;
  starDOM;
  starDOW;
  starYear;
  useAndLogic;
  constructor(e, t, r) {
    this.pattern = e, this.timezone = t, this.mode = r?.mode ?? "auto", this.alternativeWeekdays = r?.alternativeWeekdays ?? false, this.sloppyRanges = r?.sloppyRanges ?? false, this.second = Array(60).fill(0), this.minute = Array(60).fill(0), this.hour = Array(24).fill(0), this.day = Array(31).fill(0), this.month = Array(12).fill(0), this.dayOfWeek = Array(7).fill(0), this.year = Array(1e4).fill(0), this.lastDayOfMonth = false, this.lastWeekday = false, this.nearestWeekdays = Array(31).fill(0), this.starDOM = false, this.starDOW = false, this.starYear = false, this.useAndLogic = false, this.parse();
  }
  parse() {
    if (!(typeof this.pattern == "string" || this.pattern instanceof String)) throw new TypeError("CronPattern: Pattern has to be of type string.");
    this.pattern.indexOf("@") >= 0 && (this.pattern = this.handleNicknames(this.pattern).trim());
    let e = this.pattern.match(/\S+/g) || [""], t = e.length;
    if (e.length < 5 || e.length > 7) throw new TypeError("CronPattern: invalid configuration format ('" + this.pattern + "'), exactly five, six, or seven space separated parts are required.");
    if (this.mode !== "auto") {
      let n;
      switch (this.mode) {
        case "5-part":
          n = 5;
          break;
        case "6-part":
          n = 6;
          break;
        case "7-part":
          n = 7;
          break;
        case "5-or-6-parts":
          n = [5, 6];
          break;
        case "6-or-7-parts":
          n = [6, 7];
          break;
        default:
          n = 0;
      }
      if (!(Array.isArray(n) ? n.includes(t) : t === n)) {
        let a = Array.isArray(n) ? n.join(" or ") : n.toString();
        throw new TypeError(`CronPattern: mode '${this.mode}' requires exactly ${a} parts, but pattern '${this.pattern}' has ${t} parts.`);
      }
    }
    if (e.length === 5 && e.unshift("0"), e.length === 6 && e.push("*"), e[3].toUpperCase() === "LW" ? (this.lastWeekday = true, e[3] = "") : e[3].toUpperCase().indexOf("L") >= 0 && (e[3] = e[3].replace(/L/gi, ""), this.lastDayOfMonth = true), e[3] == "*" && (this.starDOM = true), e[6] == "*" && (this.starYear = true), e[4].length >= 3 && (e[4] = this.replaceAlphaMonths(e[4])), e[5].length >= 3 && (e[5] = this.alternativeWeekdays ? this.replaceAlphaDaysQuartz(e[5]) : this.replaceAlphaDays(e[5])), e[5].startsWith("+") && (this.useAndLogic = true, e[5] = e[5].substring(1), e[5] === "")) throw new TypeError("CronPattern: Day-of-week field cannot be empty after '+' modifier.");
    switch (e[5] == "*" && (this.starDOW = true), this.pattern.indexOf("?") >= 0 && (e[0] = e[0].replace(/\?/g, "*"), e[1] = e[1].replace(/\?/g, "*"), e[2] = e[2].replace(/\?/g, "*"), e[3] = e[3].replace(/\?/g, "*"), e[4] = e[4].replace(/\?/g, "*"), e[5] = e[5].replace(/\?/g, "*"), e[6] && (e[6] = e[6].replace(/\?/g, "*"))), this.mode) {
      case "5-part":
        e[0] = "0", e[6] = "*";
        break;
      case "6-part":
        e[6] = "*";
        break;
      case "5-or-6-parts":
        e[6] = "*";
        break;
      case "6-or-7-parts":
        break;
      case "7-part":
      case "auto":
        break;
    }
    this.throwAtIllegalCharacters(e), this.partToArray("second", e[0], 0, 1), this.partToArray("minute", e[1], 0, 1), this.partToArray("hour", e[2], 0, 1), this.partToArray("day", e[3], -1, 1), this.partToArray("month", e[4], -1, 1);
    let r = this.alternativeWeekdays ? -1 : 0;
    this.partToArray("dayOfWeek", e[5], r, 63), this.partToArray("year", e[6], 0, 1), !this.alternativeWeekdays && this.dayOfWeek[7] && (this.dayOfWeek[0] = this.dayOfWeek[7]);
  }
  partToArray(e, t, r, n) {
    let i = this[e], a = e === "day" && this.lastDayOfMonth, o = e === "day" && this.lastWeekday;
    if (t === "" && !a && !o) throw new TypeError("CronPattern: configuration entry " + e + " (" + t + ") is empty, check for trailing spaces.");
    if (t === "*") return i.fill(n);
    let h = t.split(",");
    if (h.length > 1) for (let l = 0; l < h.length; l++) this.partToArray(e, h[l], r, n);
    else t.indexOf("-") !== -1 && t.indexOf("/") !== -1 ? this.handleRangeWithStepping(t, e, r, n) : t.indexOf("-") !== -1 ? this.handleRange(t, e, r, n) : t.indexOf("/") !== -1 ? this.handleStepping(t, e, r, n) : t !== "" && this.handleNumber(t, e, r, n);
  }
  throwAtIllegalCharacters(e) {
    for (let t = 0; t < e.length; t++) if ((t === 3 ? /[^/*0-9,\-WwLl]+/ : t === 5 ? /[^/*0-9,\-#Ll]+/ : /[^/*0-9,\-]+/).test(e[t])) throw new TypeError("CronPattern: configuration entry " + t + " (" + e[t] + ") contains illegal characters.");
  }
  handleNumber(e, t, r, n) {
    let i = this.extractNth(e, t), a = e.toUpperCase().includes("W");
    if (t !== "day" && a) throw new TypeError("CronPattern: Nearest weekday modifier (W) only allowed in day-of-month.");
    a && (t = "nearestWeekdays");
    let o = parseInt(i[0], 10) + r;
    if (isNaN(o)) throw new TypeError("CronPattern: " + t + " is not a number: '" + e + "'");
    this.setPart(t, o, i[1] || n);
  }
  setPart(e, t, r) {
    if (!Object.prototype.hasOwnProperty.call(this, e)) throw new TypeError("CronPattern: Invalid part specified: " + e);
    if (e === "dayOfWeek") {
      if (t === 7 && (t = 0), t < 0 || t > 6) throw new RangeError("CronPattern: Invalid value for dayOfWeek: " + t);
      this.setNthWeekdayOfMonth(t, r);
      return;
    }
    if (e === "second" || e === "minute") {
      if (t < 0 || t >= 60) throw new RangeError("CronPattern: Invalid value for " + e + ": " + t);
    } else if (e === "hour") {
      if (t < 0 || t >= 24) throw new RangeError("CronPattern: Invalid value for " + e + ": " + t);
    } else if (e === "day" || e === "nearestWeekdays") {
      if (t < 0 || t >= 31) throw new RangeError("CronPattern: Invalid value for " + e + ": " + t);
    } else if (e === "month") {
      if (t < 0 || t >= 12) throw new RangeError("CronPattern: Invalid value for " + e + ": " + t);
    } else if (e === "year" && (t < 1 || t >= 1e4)) throw new RangeError("CronPattern: Invalid value for " + e + ": " + t + " (supported range: 1-9999)");
    this[e][t] = r;
  }
  validateNotNaN(e, t) {
    if (isNaN(e)) throw new TypeError(t);
  }
  validateRange(e, t, r, n, i) {
    if (e > t) throw new TypeError("CronPattern: From value is larger than to value: '" + i + "'");
    if (r !== void 0) {
      if (r === 0) throw new TypeError("CronPattern: Syntax error, illegal stepping: 0");
      if (r > this[n].length) throw new TypeError("CronPattern: Syntax error, steps cannot be greater than maximum value of part (" + this[n].length + ")");
    }
  }
  handleRangeWithStepping(e, t, r, n) {
    if (e.toUpperCase().includes("W")) throw new TypeError("CronPattern: Syntax error, W is not allowed in ranges with stepping.");
    let i = this.extractNth(e, t), a = i[0].match(/^(\d+)-(\d+)\/(\d+)$/);
    if (a === null) throw new TypeError("CronPattern: Syntax error, illegal range with stepping: '" + e + "'");
    let [, o, h, l] = a, y = parseInt(o, 10) + r, u = parseInt(h, 10) + r, d = parseInt(l, 10);
    this.validateNotNaN(y, "CronPattern: Syntax error, illegal lower range (NaN)"), this.validateNotNaN(u, "CronPattern: Syntax error, illegal upper range (NaN)"), this.validateNotNaN(d, "CronPattern: Syntax error, illegal stepping: (NaN)"), this.validateRange(y, u, d, t, e);
    for (let c = y; c <= u; c += d) this.setPart(t, c, i[1] || n);
  }
  extractNth(e, t) {
    let r = e, n;
    if (r.includes("#")) {
      if (t !== "dayOfWeek") throw new Error("CronPattern: nth (#) only allowed in day-of-week field");
      n = r.split("#")[1], r = r.split("#")[0];
    } else if (r.toUpperCase().endsWith("L")) {
      if (t !== "dayOfWeek") throw new Error("CronPattern: L modifier only allowed in day-of-week field (use L alone for day-of-month)");
      n = "L", r = r.slice(0, -1);
    }
    return [r, n];
  }
  handleRange(e, t, r, n) {
    if (e.toUpperCase().includes("W")) throw new TypeError("CronPattern: Syntax error, W is not allowed in a range.");
    let i = this.extractNth(e, t), a = i[0].split("-");
    if (a.length !== 2) throw new TypeError("CronPattern: Syntax error, illegal range: '" + e + "'");
    let o = parseInt(a[0], 10) + r, h = parseInt(a[1], 10) + r;
    this.validateNotNaN(o, "CronPattern: Syntax error, illegal lower range (NaN)"), this.validateNotNaN(h, "CronPattern: Syntax error, illegal upper range (NaN)"), this.validateRange(o, h, void 0, t, e);
    for (let l = o; l <= h; l++) this.setPart(t, l, i[1] || n);
  }
  handleStepping(e, t, r, n) {
    if (e.toUpperCase().includes("W")) throw new TypeError("CronPattern: Syntax error, W is not allowed in parts with stepping.");
    let i = this.extractNth(e, t), a = i[0].split("/");
    if (a.length !== 2) throw new TypeError("CronPattern: Syntax error, illegal stepping: '" + e + "'");
    if (this.sloppyRanges) a[0] === "" && (a[0] = "*");
    else {
      if (a[0] === "") throw new TypeError("CronPattern: Syntax error, stepping with missing prefix ('" + e + "') is not allowed. Use wildcard (*/step) or range (min-max/step) instead.");
      if (a[0] !== "*") throw new TypeError("CronPattern: Syntax error, stepping with numeric prefix ('" + e + "') is not allowed. Use wildcard (*/step) or range (min-max/step) instead.");
    }
    let o = 0;
    a[0] !== "*" && (o = parseInt(a[0], 10) + r);
    let h = parseInt(a[1], 10);
    this.validateNotNaN(h, "CronPattern: Syntax error, illegal stepping: (NaN)"), this.validateRange(0, this[t].length - 1, h, t, e);
    for (let l = o; l < this[t].length; l += h) this.setPart(t, l, i[1] || n);
  }
  replaceAlphaDays(e) {
    return e.replace(/-sun/gi, "-7").replace(/sun/gi, "0").replace(/mon/gi, "1").replace(/tue/gi, "2").replace(/wed/gi, "3").replace(/thu/gi, "4").replace(/fri/gi, "5").replace(/sat/gi, "6");
  }
  replaceAlphaDaysQuartz(e) {
    return e.replace(/sun/gi, "1").replace(/mon/gi, "2").replace(/tue/gi, "3").replace(/wed/gi, "4").replace(/thu/gi, "5").replace(/fri/gi, "6").replace(/sat/gi, "7");
  }
  replaceAlphaMonths(e) {
    return e.replace(/jan/gi, "1").replace(/feb/gi, "2").replace(/mar/gi, "3").replace(/apr/gi, "4").replace(/may/gi, "5").replace(/jun/gi, "6").replace(/jul/gi, "7").replace(/aug/gi, "8").replace(/sep/gi, "9").replace(/oct/gi, "10").replace(/nov/gi, "11").replace(/dec/gi, "12");
  }
  handleNicknames(e) {
    let t = e.trim().toLowerCase();
    if (t === "@yearly" || t === "@annually") return "0 0 1 1 *";
    if (t === "@monthly") return "0 0 1 * *";
    if (t === "@weekly") return "0 0 * * 0";
    if (t === "@daily" || t === "@midnight") return "0 0 * * *";
    if (t === "@hourly") return "0 * * * *";
    if (t === "@reboot") throw new TypeError("CronPattern: @reboot is not supported in this environment. This is an event-based trigger that requires system startup detection.");
    return e;
  }
  setNthWeekdayOfMonth(e, t) {
    if (typeof t != "number" && t.toUpperCase() === "L") this.dayOfWeek[e] = this.dayOfWeek[e] | 32;
    else if (t === 63) this.dayOfWeek[e] = 63;
    else if (t < 6 && t > 0) this.dayOfWeek[e] = this.dayOfWeek[e] | O[t - 1];
    else throw new TypeError(`CronPattern: nth weekday out of range, should be 1-5 or L. Value: ${t}, Type: ${typeof t}`);
  }
};
var P = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
var f = [["month", "year", 0], ["day", "month", -1], ["hour", "day", 0], ["minute", "hour", 0], ["second", "minute", 0]];
var m = class s {
  tz;
  ms;
  second;
  minute;
  hour;
  day;
  month;
  year;
  constructor(e, t) {
    if (this.tz = t, e && e instanceof Date) if (!isNaN(e)) this.fromDate(e);
    else throw new TypeError("CronDate: Invalid date passed to CronDate constructor");
    else if (e == null) this.fromDate(/* @__PURE__ */ new Date());
    else if (e && typeof e == "string") this.fromString(e);
    else if (e instanceof s) this.fromCronDate(e);
    else throw new TypeError("CronDate: Invalid type (" + typeof e + ") passed to CronDate constructor");
  }
  getLastDayOfMonth(e, t) {
    return t !== 1 ? P[t] : new Date(Date.UTC(e, t + 1, 0)).getUTCDate();
  }
  getLastWeekday(e, t) {
    let r = this.getLastDayOfMonth(e, t), i = new Date(Date.UTC(e, t, r)).getUTCDay();
    return i === 0 ? r - 2 : i === 6 ? r - 1 : r;
  }
  getNearestWeekday(e, t, r) {
    let n = this.getLastDayOfMonth(e, t);
    if (r > n) return -1;
    let a = new Date(Date.UTC(e, t, r)).getUTCDay();
    return a === 0 ? r === n ? r - 2 : r + 1 : a === 6 ? r === 1 ? r + 2 : r - 1 : r;
  }
  isNthWeekdayOfMonth(e, t, r, n) {
    let a = new Date(Date.UTC(e, t, r)).getUTCDay(), o = 0;
    for (let h = 1; h <= r; h++) new Date(Date.UTC(e, t, h)).getUTCDay() === a && o++;
    if (n & 63 && O[o - 1] & n) return true;
    if (n & 32) {
      let h = this.getLastDayOfMonth(e, t);
      for (let l = r + 1; l <= h; l++) if (new Date(Date.UTC(e, t, l)).getUTCDay() === a) return false;
      return true;
    }
    return false;
  }
  fromDate(e) {
    if (this.tz !== void 0) if (typeof this.tz == "number") this.ms = e.getUTCMilliseconds(), this.second = e.getUTCSeconds(), this.minute = e.getUTCMinutes() + this.tz, this.hour = e.getUTCHours(), this.day = e.getUTCDate(), this.month = e.getUTCMonth(), this.year = e.getUTCFullYear(), this.apply();
    else try {
      let t = g(e, this.tz);
      this.ms = e.getMilliseconds(), this.second = t.s, this.minute = t.i, this.hour = t.h, this.day = t.d, this.month = t.m - 1, this.year = t.y;
    } catch (t) {
      let r = t instanceof Error ? t.message : String(t);
      throw new TypeError(`CronDate: Failed to convert date to timezone '${this.tz}'. This may happen with invalid timezone names or dates. Original error: ${r}`);
    }
    else this.ms = e.getMilliseconds(), this.second = e.getSeconds(), this.minute = e.getMinutes(), this.hour = e.getHours(), this.day = e.getDate(), this.month = e.getMonth(), this.year = e.getFullYear();
  }
  fromCronDate(e) {
    this.tz = e.tz, this.year = e.year, this.month = e.month, this.day = e.day, this.hour = e.hour, this.minute = e.minute, this.second = e.second, this.ms = e.ms;
  }
  apply() {
    if (this.month > 11 || this.month < 0 || this.day > P[this.month] || this.day < 1 || this.hour > 59 || this.minute > 59 || this.second > 59 || this.hour < 0 || this.minute < 0 || this.second < 0) {
      let e = new Date(Date.UTC(this.year, this.month, this.day, this.hour, this.minute, this.second, this.ms));
      return this.ms = e.getUTCMilliseconds(), this.second = e.getUTCSeconds(), this.minute = e.getUTCMinutes(), this.hour = e.getUTCHours(), this.day = e.getUTCDate(), this.month = e.getUTCMonth(), this.year = e.getUTCFullYear(), true;
    } else return false;
  }
  fromString(e) {
    if (typeof this.tz == "number") {
      let t = v(e);
      this.ms = t.getUTCMilliseconds(), this.second = t.getUTCSeconds(), this.minute = t.getUTCMinutes(), this.hour = t.getUTCHours(), this.day = t.getUTCDate(), this.month = t.getUTCMonth(), this.year = t.getUTCFullYear(), this.apply();
    } else return this.fromDate(v(e, this.tz));
  }
  findNext(e, t, r, n) {
    return this._findMatch(e, t, r, n, 1);
  }
  _findMatch(e, t, r, n, i) {
    let a = this[t], o;
    r.lastDayOfMonth && (o = this.getLastDayOfMonth(this.year, this.month));
    let h = !r.starDOW && t == "day" ? new Date(Date.UTC(this.year, this.month, 1, 0, 0, 0, 0)).getUTCDay() : void 0, l = this[t] + n, y = i === 1 ? (u) => u < r[t].length : (u) => u >= 0;
    for (let u = l; y(u); u += i) {
      let d = r[t][u];
      if (t === "day" && !d) {
        for (let c = 0; c < r.nearestWeekdays.length; c++) if (r.nearestWeekdays[c]) {
          let M = this.getNearestWeekday(this.year, this.month, c - n);
          if (M === -1) continue;
          if (M === u - n) {
            d = 1;
            break;
          }
        }
      }
      if (t === "day" && r.lastWeekday) {
        let c = this.getLastWeekday(this.year, this.month);
        u - n === c && (d = 1);
      }
      if (t === "day" && r.lastDayOfMonth && u - n == o && (d = 1), t === "day" && !r.starDOW) {
        let c = r.dayOfWeek[(h + (u - n - 1)) % 7];
        if (c && c & 63) c = this.isNthWeekdayOfMonth(this.year, this.month, u - n, c) ? 1 : 0;
        else if (c) throw new Error(`CronDate: Invalid value for dayOfWeek encountered. ${c}`);
        r.useAndLogic ? d = d && c : !e.domAndDow && !r.starDOM ? d = d || c : d = d && c;
      }
      if (d) return this[t] = u - n, a !== this[t] ? 2 : 1;
    }
    return 3;
  }
  recurse(e, t, r) {
    if (r === 0 && !e.starYear) {
      if (this.year >= 0 && this.year < e.year.length && e.year[this.year] === 0) {
        let i = -1;
        for (let a = this.year + 1; a < e.year.length && a < 1e4; a++) if (e.year[a] === 1) {
          i = a;
          break;
        }
        if (i === -1) return null;
        this.year = i, this.month = 0, this.day = 1, this.hour = 0, this.minute = 0, this.second = 0, this.ms = 0;
      }
      if (this.year >= 1e4) return null;
    }
    let n = this.findNext(t, f[r][0], e, f[r][2]);
    if (n > 1) {
      let i = r + 1;
      for (; i < f.length; ) this[f[i][0]] = -f[i][2], i++;
      if (n === 3) {
        if (this[f[r][1]]++, this[f[r][0]] = -f[r][2], this.apply(), r === 0 && !e.starYear) {
          for (; this.year >= 0 && this.year < e.year.length && e.year[this.year] === 0 && this.year < 1e4; ) this.year++;
          if (this.year >= 1e4 || this.year >= e.year.length) return null;
        }
        return this.recurse(e, t, 0);
      } else if (this.apply()) return this.recurse(e, t, r - 1);
    }
    return r += 1, r >= f.length ? this : (e.starYear ? this.year >= 3e3 : this.year >= 1e4) ? null : this.recurse(e, t, r);
  }
  increment(e, t, r) {
    return this.second += t.interval !== void 0 && t.interval > 1 && r ? t.interval : 1, this.ms = 0, this.apply(), this.recurse(e, t, 0);
  }
  decrement(e, t) {
    return this.second -= t.interval !== void 0 && t.interval > 1 ? t.interval : 1, this.ms = 0, this.apply(), this.recurseBackward(e, t, 0, 0);
  }
  recurseBackward(e, t, r, n = 0) {
    if (n > 1e4) return null;
    if (r === 0 && !e.starYear) {
      if (this.year >= 0 && this.year < e.year.length && e.year[this.year] === 0) {
        let a = -1;
        for (let o = this.year - 1; o >= 0; o--) if (e.year[o] === 1) {
          a = o;
          break;
        }
        if (a === -1) return null;
        this.year = a, this.month = 11, this.day = 31, this.hour = 23, this.minute = 59, this.second = 59, this.ms = 0;
      }
      if (this.year < 0) return null;
    }
    let i = this.findPrevious(t, f[r][0], e, f[r][2]);
    if (i > 1) {
      let a = r + 1;
      for (; a < f.length; ) {
        let o = f[a][0], h = f[a][2], l = this.getMaxPatternValue(o, e, h);
        this[o] = l, a++;
      }
      if (i === 3) {
        if (this[f[r][1]]--, r === 0) {
          let y = this.getLastDayOfMonth(this.year, this.month);
          this.day > y && (this.day = y);
        }
        if (r === 1) if (this.day <= 0) this.day = 1;
        else {
          let y = this.year, u = this.month;
          for (; u < 0; ) u += 12, y--;
          for (; u > 11; ) u -= 12, y++;
          let d = u !== 1 ? P[u] : new Date(Date.UTC(y, u + 1, 0)).getUTCDate();
          this.day > d && (this.day = d);
        }
        this.apply();
        let o = f[r][0], h = f[r][2], l = this.getMaxPatternValue(o, e, h);
        if (o === "day") {
          let y = this.getLastDayOfMonth(this.year, this.month);
          this[o] = Math.min(l, y);
        } else this[o] = l;
        if (this.apply(), r === 0) {
          let y = f[1][2], u = this.getMaxPatternValue("day", e, y), d = this.getLastDayOfMonth(this.year, this.month), c = Math.min(u, d);
          c !== this.day && (this.day = c, this.hour = this.getMaxPatternValue("hour", e, f[2][2]), this.minute = this.getMaxPatternValue("minute", e, f[3][2]), this.second = this.getMaxPatternValue("second", e, f[4][2]));
        }
        if (r === 0 && !e.starYear) {
          for (; this.year >= 0 && this.year < e.year.length && e.year[this.year] === 0; ) this.year--;
          if (this.year < 0) return null;
        }
        return this.recurseBackward(e, t, 0, n + 1);
      } else if (this.apply()) return this.recurseBackward(e, t, r - 1, n + 1);
    }
    return r += 1, r >= f.length ? this : this.year < 0 ? null : this.recurseBackward(e, t, r, n + 1);
  }
  getMaxPatternValue(e, t, r) {
    if (e === "day" && t.lastDayOfMonth) return this.getLastDayOfMonth(this.year, this.month);
    if (e === "day" && !t.starDOW) return this.getLastDayOfMonth(this.year, this.month);
    for (let n = t[e].length - 1; n >= 0; n--) if (t[e][n]) return n - r;
    return t[e].length - 1 - r;
  }
  findPrevious(e, t, r, n) {
    return this._findMatch(e, t, r, n, -1);
  }
  getDate(e) {
    return e || this.tz === void 0 ? new Date(this.year, this.month, this.day, this.hour, this.minute, this.second, this.ms) : typeof this.tz == "number" ? new Date(Date.UTC(this.year, this.month, this.day, this.hour, this.minute - this.tz, this.second, this.ms)) : k(b(this.year, this.month + 1, this.day, this.hour, this.minute, this.second, this.tz), false);
  }
  getTime() {
    return this.getDate(false).getTime();
  }
  match(e, t) {
    if (!e.starYear && (this.year < 0 || this.year >= e.year.length || e.year[this.year] === 0)) return false;
    for (let r = 0; r < f.length; r++) {
      let n = f[r][0], i = f[r][2], a = this[n];
      if (a + i < 0 || a + i >= e[n].length) return false;
      let o = e[n][a + i];
      if (n === "day") {
        if (!o) {
          for (let h = 0; h < e.nearestWeekdays.length; h++) if (e.nearestWeekdays[h]) {
            let l = this.getNearestWeekday(this.year, this.month, h - i);
            if (l !== -1 && l === a) {
              o = 1;
              break;
            }
          }
        }
        if (e.lastWeekday) {
          let h = this.getLastWeekday(this.year, this.month);
          a === h && (o = 1);
        }
        if (e.lastDayOfMonth) {
          let h = this.getLastDayOfMonth(this.year, this.month);
          a === h && (o = 1);
        }
        if (!e.starDOW) {
          let h = new Date(Date.UTC(this.year, this.month, 1, 0, 0, 0, 0)).getUTCDay(), l = e.dayOfWeek[(h + (a - 1)) % 7];
          l && l & 63 && (l = this.isNthWeekdayOfMonth(this.year, this.month, a, l) ? 1 : 0), e.useAndLogic ? o = o && l : !t.domAndDow && !e.starDOM ? o = o || l : o = o && l;
        }
      }
      if (!o) return false;
    }
    return true;
  }
};
function R(s2) {
  if (s2 === void 0 && (s2 = {}), delete s2.name, s2.legacyMode !== void 0 && s2.domAndDow === void 0 ? s2.domAndDow = !s2.legacyMode : s2.domAndDow === void 0 && (s2.domAndDow = false), s2.legacyMode = !s2.domAndDow, s2.paused = s2.paused === void 0 ? false : s2.paused, s2.maxRuns = s2.maxRuns === void 0 ? 1 / 0 : s2.maxRuns, s2.catch = s2.catch === void 0 ? false : s2.catch, s2.interval = s2.interval === void 0 ? 0 : parseInt(s2.interval.toString(), 10), s2.utcOffset = s2.utcOffset === void 0 ? void 0 : parseInt(s2.utcOffset.toString(), 10), s2.dayOffset = s2.dayOffset === void 0 ? 0 : parseInt(s2.dayOffset.toString(), 10), s2.unref = s2.unref === void 0 ? false : s2.unref, s2.mode = s2.mode === void 0 ? "auto" : s2.mode, s2.alternativeWeekdays = s2.alternativeWeekdays === void 0 ? false : s2.alternativeWeekdays, s2.sloppyRanges = s2.sloppyRanges === void 0 ? false : s2.sloppyRanges, !["auto", "5-part", "6-part", "7-part", "5-or-6-parts", "6-or-7-parts"].includes(s2.mode)) throw new Error("CronOptions: mode must be one of 'auto', '5-part', '6-part', '7-part', '5-or-6-parts', or '6-or-7-parts'.");
  if (s2.startAt && (s2.startAt = new m(s2.startAt, s2.timezone)), s2.stopAt && (s2.stopAt = new m(s2.stopAt, s2.timezone)), s2.interval !== null) {
    if (isNaN(s2.interval)) throw new Error("CronOptions: Supplied value for interval is not a number");
    if (s2.interval < 0) throw new Error("CronOptions: Supplied value for interval can not be negative");
  }
  if (s2.utcOffset !== void 0) {
    if (isNaN(s2.utcOffset)) throw new Error("CronOptions: Invalid value passed for utcOffset, should be number representing minutes offset from UTC.");
    if (s2.utcOffset < -870 || s2.utcOffset > 870) throw new Error("CronOptions: utcOffset out of bounds.");
    if (s2.utcOffset !== void 0 && s2.timezone) throw new Error("CronOptions: Combining 'utcOffset' with 'timezone' is not allowed.");
  }
  if (s2.unref !== true && s2.unref !== false) throw new Error("CronOptions: Unref should be either true, false or undefined(false).");
  if (s2.dayOffset !== void 0 && s2.dayOffset !== 0 && isNaN(s2.dayOffset)) throw new Error("CronOptions: Invalid value passed for dayOffset, should be a number representing days to offset.");
  return s2;
}
function p(s2) {
  return Object.prototype.toString.call(s2) === "[object Function]" || typeof s2 == "function" || s2 instanceof Function;
}
function _(s2) {
  return p(s2);
}
function x(s2) {
  typeof Deno < "u" && typeof Deno.unrefTimer < "u" ? Deno.unrefTimer(s2) : s2 && typeof s2.unref < "u" && s2.unref();
}
var W = 30 * 1e3;
var w = [];
var E = class {
  name;
  options;
  _states;
  fn;
  getTz() {
    return this.options.timezone || this.options.utcOffset;
  }
  applyDayOffset(e) {
    if (this.options.dayOffset !== void 0 && this.options.dayOffset !== 0) {
      let t = this.options.dayOffset * 24 * 60 * 60 * 1e3;
      return new Date(e.getTime() + t);
    }
    return e;
  }
  constructor(e, t, r) {
    let n, i;
    if (p(t)) i = t;
    else if (typeof t == "object") n = t;
    else if (t !== void 0) throw new Error("Cron: Invalid argument passed for optionsIn. Should be one of function, or object (options).");
    if (p(r)) i = r;
    else if (typeof r == "object") n = r;
    else if (r !== void 0) throw new Error("Cron: Invalid argument passed for funcIn. Should be one of function, or object (options).");
    if (this.name = n?.name, this.options = R(n), this._states = { kill: false, blocking: false, previousRun: void 0, currentRun: void 0, once: void 0, currentTimeout: void 0, maxRuns: n ? n.maxRuns : void 0, paused: n ? n.paused : false, pattern: new C("* * * * *", void 0, { mode: "auto" }) }, e && (e instanceof Date || typeof e == "string" && e.indexOf(":") > 0) ? this._states.once = new m(e, this.getTz()) : this._states.pattern = new C(e, this.options.timezone, { mode: this.options.mode, alternativeWeekdays: this.options.alternativeWeekdays, sloppyRanges: this.options.sloppyRanges }), this.name) {
      if (w.find((o) => o.name === this.name)) throw new Error("Cron: Tried to initialize new named job '" + this.name + "', but name already taken.");
      w.push(this);
    }
    return i !== void 0 && _(i) && (this.fn = i, this.schedule()), this;
  }
  nextRun(e) {
    let t = this._next(e);
    return t ? this.applyDayOffset(t.getDate(false)) : null;
  }
  nextRuns(e, t) {
    this._states.maxRuns !== void 0 && e > this._states.maxRuns && (e = this._states.maxRuns);
    let r = t || this._states.currentRun || void 0;
    return this._enumerateRuns(e, r, "next");
  }
  previousRuns(e, t) {
    return this._enumerateRuns(e, t || void 0, "previous");
  }
  _enumerateRuns(e, t, r) {
    let n = [], i = t ? new m(t, this.getTz()) : null, a = r === "next" ? this._next : this._previous;
    for (; e--; ) {
      let o = a.call(this, i);
      if (!o) break;
      let h = o.getDate(false);
      n.push(this.applyDayOffset(h)), i = o;
    }
    return n;
  }
  match(e) {
    if (this._states.once) {
      let r = new m(e, this.getTz());
      r.ms = 0;
      let n = new m(this._states.once, this.getTz());
      return n.ms = 0, r.getTime() === n.getTime();
    }
    let t = new m(e, this.getTz());
    return t.ms = 0, t.match(this._states.pattern, this.options);
  }
  getPattern() {
    if (!this._states.once) return this._states.pattern ? this._states.pattern.pattern : void 0;
  }
  getOnce() {
    return this._states.once ? this._states.once.getDate() : null;
  }
  isRunning() {
    let e = this.nextRun(this._states.currentRun), t = !this._states.paused, r = this.fn !== void 0, n = !this._states.kill;
    return t && r && n && e !== null;
  }
  isStopped() {
    return this._states.kill;
  }
  isBusy() {
    return this._states.blocking;
  }
  currentRun() {
    return this._states.currentRun ? this._states.currentRun.getDate() : null;
  }
  previousRun() {
    return this._states.previousRun ? this._states.previousRun.getDate() : null;
  }
  msToNext(e) {
    let t = this._next(e);
    return t ? e instanceof m || e instanceof Date ? t.getTime() - e.getTime() : t.getTime() - new m(e).getTime() : null;
  }
  stop() {
    this._states.kill = true, this._states.currentTimeout && clearTimeout(this._states.currentTimeout);
    let e = w.indexOf(this);
    e >= 0 && w.splice(e, 1);
  }
  pause() {
    return this._states.paused = true, !this._states.kill;
  }
  resume() {
    return this._states.paused = false, !this._states.kill;
  }
  schedule(e) {
    if (e && this.fn) throw new Error("Cron: It is not allowed to schedule two functions using the same Croner instance.");
    e && (this.fn = e);
    let t = this.msToNext(), r = this.nextRun(this._states.currentRun);
    return t == null || isNaN(t) || r === null ? this : (t > W && (t = W), this._states.currentTimeout = setTimeout(() => this._checkTrigger(r), t), this._states.currentTimeout && this.options.unref && x(this._states.currentTimeout), this);
  }
  async _trigger(e) {
    this._states.blocking = true, this._states.currentRun = new m(void 0, this.getTz());
    try {
      if (this.options.catch) try {
        this.fn !== void 0 && await this.fn(this, this.options.context);
      } catch (t) {
        if (p(this.options.catch)) try {
          this.options.catch(t, this);
        } catch {
        }
      }
      else this.fn !== void 0 && await this.fn(this, this.options.context);
    } finally {
      this._states.previousRun = new m(e, this.getTz()), this._states.blocking = false;
    }
  }
  async trigger() {
    await this._trigger();
  }
  runsLeft() {
    return this._states.maxRuns;
  }
  _checkTrigger(e) {
    let t = /* @__PURE__ */ new Date(), r = !this._states.paused && t.getTime() >= e.getTime(), n = this._states.blocking && this.options.protect;
    r && !n ? (this._states.maxRuns !== void 0 && this._states.maxRuns--, this._trigger()) : r && n && p(this.options.protect) && setTimeout(() => this.options.protect(this), 0), this.schedule();
  }
  _next(e) {
    let t = !!(e || this._states.currentRun), r = false;
    !e && this.options.startAt && this.options.interval && ([e, t] = this._calculatePreviousRun(e, t), r = !e), e = new m(e, this.getTz()), this.options.startAt && e && e.getTime() < this.options.startAt.getTime() && (e = this.options.startAt);
    let n = this._states.once || new m(e, this.getTz());
    return !r && n !== this._states.once && (n = n.increment(this._states.pattern, this.options, t)), this._states.once && this._states.once.getTime() <= e.getTime() || n === null || this._states.maxRuns !== void 0 && this._states.maxRuns <= 0 || this._states.kill || this.options.stopAt && n.getTime() >= this.options.stopAt.getTime() ? null : n;
  }
  _previous(e) {
    let t = new m(e, this.getTz());
    this.options.stopAt && t.getTime() > this.options.stopAt.getTime() && (t = this.options.stopAt);
    let r = new m(t, this.getTz());
    return this._states.once ? this._states.once.getTime() < t.getTime() ? this._states.once : null : (r = r.decrement(this._states.pattern, this.options), r === null || this.options.startAt && r.getTime() < this.options.startAt.getTime() ? null : r);
  }
  _calculatePreviousRun(e, t) {
    let r = new m(void 0, this.getTz()), n = e;
    if (this.options.startAt.getTime() <= r.getTime()) {
      n = this.options.startAt;
      let i = n.getTime() + this.options.interval * 1e3;
      for (; i <= r.getTime(); ) n = new m(n, this.getTz()).increment(this._states.pattern, this.options, true), i = n.getTime() + this.options.interval * 1e3;
      t = true;
    }
    return n === null && (n = void 0), [n, t];
  }
};

// ../../../node_modules/nanoid/index.js
var import_node_crypto4 = require("node:crypto");

// ../../../node_modules/nanoid/url-alphabet/index.js
var urlAlphabet = "useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict";

// ../../../node_modules/nanoid/index.js
var POOL_SIZE_MULTIPLIER = 128;
var pool;
var poolOffset;
function fillPool(bytes) {
  if (bytes < 0) throw new RangeError("Wrong ID size");
  try {
    if (!pool || pool.length < bytes) {
      pool = Buffer.allocUnsafe(bytes * POOL_SIZE_MULTIPLIER);
      import_node_crypto4.webcrypto.getRandomValues(pool);
      poolOffset = 0;
    } else if (poolOffset + bytes > pool.length) {
      import_node_crypto4.webcrypto.getRandomValues(pool);
      poolOffset = 0;
    }
  } catch (e) {
    pool = void 0;
    throw e;
  }
  poolOffset += bytes;
}
function nanoid(size = 21) {
  fillPool(size |= 0);
  let id = "";
  for (let i = poolOffset - size; i < poolOffset; i++) {
    id += urlAlphabet[pool[i] & 63];
  }
  return id;
}

// src/schedule.ts
init_agent_runner();
init_agent_types2();
init_model_resolver();
var SubagentScheduler = class _SubagentScheduler {
  jobs = /* @__PURE__ */ new Map();
  intervals = /* @__PURE__ */ new Map();
  store;
  pi;
  ctx;
  manager;
  /** Start the scheduler: bind to a session's store and arm enabled jobs. */
  start(pi, ctx, manager, store) {
    this.pi = pi;
    this.ctx = ctx;
    this.manager = manager;
    this.store = store;
    for (const job of store.list()) {
      if (job.enabled) this.scheduleJob(job);
    }
  }
  /** Stop all timers; drop refs. Safe to call repeatedly. */
  stop() {
    for (const cron of this.jobs.values()) cron.stop();
    this.jobs.clear();
    for (const t of this.intervals.values()) clearTimeout(t);
    this.intervals.clear();
    this.store = void 0;
    this.pi = void 0;
    this.ctx = void 0;
    this.manager = void 0;
  }
  /** True if start() has bound a store and the scheduler is active. */
  isActive() {
    return this.store !== void 0;
  }
  list() {
    return this.store?.list() ?? [];
  }
  /**
   * Build a `ScheduledSubagent` from user input. Validates the schedule
   * format and tags `scheduleType`. Throws on invalid input.
   */
  buildJob(input) {
    const detected = _SubagentScheduler.detectSchedule(input.schedule);
    return {
      id: nanoid(10),
      name: input.name,
      description: input.description,
      schedule: detected.normalized,
      scheduleType: detected.type,
      intervalMs: detected.intervalMs,
      subagent_type: input.subagent_type,
      prompt: input.prompt,
      model: input.model,
      thinking: input.thinking,
      max_turns: input.max_turns,
      isolated: input.isolated,
      isolation: input.isolation,
      enabled: true,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      runCount: 0
    };
  }
  /** Add a job, persist, and arm if enabled. Returns the stored job. */
  addJob(input) {
    const store = this.requireStore();
    if (store.hasName(input.name)) {
      throw new Error(`A scheduled job named "${input.name}" already exists.`);
    }
    const job = this.buildJob(input);
    store.add(job);
    if (job.enabled) this.scheduleJob(job);
    this.emit({ type: "added", job });
    return job;
  }
  removeJob(id) {
    const store = this.requireStore();
    if (!store.get(id)) return false;
    this.unscheduleJob(id);
    const ok = store.remove(id);
    if (ok) this.emit({ type: "removed", jobId: id });
    return ok;
  }
  /** Toggle / mutate a job. Re-arms based on the new `enabled` state. */
  updateJob(id, patch) {
    const store = this.requireStore();
    const updated = store.update(id, patch);
    if (!updated) return void 0;
    this.unscheduleJob(id);
    if (updated.enabled) this.scheduleJob(updated);
    this.emit({ type: "updated", job: updated });
    return updated;
  }
  /** Next-run time as ISO, or undefined if not currently armed. */
  getNextRun(jobId) {
    const cron = this.jobs.get(jobId);
    if (cron) return cron.nextRun()?.toISOString();
    const job = this.store?.get(jobId);
    if (!job?.enabled) return void 0;
    if (job.scheduleType === "once") return job.schedule;
    if (job.scheduleType === "interval" && job.intervalMs) {
      const base = job.lastRun ? new Date(job.lastRun).getTime() : Date.now();
      return new Date(base + job.intervalMs).toISOString();
    }
    return void 0;
  }
  // ── Scheduling primitives ────────────────────────────────────────────
  scheduleJob(job) {
    const store = this.store;
    if (!store) return;
    try {
      if (job.scheduleType === "interval" && job.intervalMs) {
        const t = setInterval(() => this.executeJob(job.id), job.intervalMs);
        this.intervals.set(job.id, t);
      } else if (job.scheduleType === "once") {
        const target = new Date(job.schedule).getTime();
        const delay = target - Date.now();
        if (delay > 0) {
          const t = setTimeout(() => {
            this.executeJob(job.id);
            store.update(job.id, { enabled: false });
            const updated = store.get(job.id);
            if (updated) this.emit({ type: "updated", job: updated });
          }, delay);
          this.intervals.set(job.id, t);
        } else {
          store.update(job.id, { enabled: false, lastStatus: "error" });
          this.emit({ type: "error", jobId: job.id, error: `Scheduled time ${job.schedule} is in the past` });
        }
      } else {
        const cron = new E(job.schedule, () => this.executeJob(job.id));
        this.jobs.set(job.id, cron);
      }
    } catch (err) {
      this.emit({ type: "error", jobId: job.id, error: err instanceof Error ? err.message : String(err) });
    }
  }
  unscheduleJob(id) {
    const cron = this.jobs.get(id);
    if (cron) {
      cron.stop();
      this.jobs.delete(id);
    }
    const t = this.intervals.get(id);
    if (t) {
      clearTimeout(t);
      clearInterval(t);
      this.intervals.delete(id);
    }
  }
  /**
   * Fire a job: persist running state, spawn (bypassing the concurrency
   * queue), persist completion. Fire-and-forget: the timer tick returns
   * immediately so other jobs keep firing.
   */
  executeJob(id) {
    const store = this.store;
    const pi = this.pi;
    const ctx = this.ctx;
    const manager = this.manager;
    if (!store || !pi || !ctx || !manager) return;
    const job = store.get(id);
    if (!job?.enabled) return;
    store.update(id, { lastStatus: "running" });
    let resolvedModel;
    if (job.model) {
      const r = resolveModel(job.model, ctx.modelRegistry);
      if (typeof r !== "string") resolvedModel = r;
    }
    let agentId;
    try {
      const dispatch = resolveSpawnType(job.subagent_type);
      if (!dispatch.ok) throw new Error(dispatch.message);
      agentId = manager.spawn(pi, ctx, dispatch.type, job.prompt, {
        description: job.description,
        isBackground: true,
        bypassQueue: true,
        model: resolvedModel,
        maxTurns: job.max_turns,
        isolated: job.isolated,
        thinkingLevel: job.thinking,
        isolation: job.isolation,
        // A scheduled run has no tool call to build this, so without it the
        // conversation viewer shows nothing about how the job was configured.
        // The model is left out on purpose: agent-manager fills in the effective
        // one when the session reports it, and naming the pre-session pick here
        // would only be right until then.
        invocation: {
          thinking: job.thinking,
          // Normalized like the Agent tool's own snapshot: `0` means unlimited,
          // and rendering it as "max turns: 0" would read as a limit of none.
          maxTurns: normalizeMaxTurns(job.max_turns),
          isolated: job.isolated,
          runInBackground: true,
          isolation: job.isolation
        }
      });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      store.update(id, { lastRun: (/* @__PURE__ */ new Date()).toISOString(), lastStatus: "error" });
      this.emit({ type: "error", jobId: id, error });
      return;
    }
    this.emit({ type: "fired", jobId: id, agentId, name: job.name });
    const finalize = (status) => {
      const next = this.getNextRun(id);
      const current = store.get(id);
      store.update(id, {
        lastRun: (/* @__PURE__ */ new Date()).toISOString(),
        lastStatus: status,
        runCount: (current?.runCount ?? 0) + 1,
        nextRun: next
      });
    };
    manager.awaitStartup(agentId).then(() => manager.getRecord(agentId)?.promise).then(() => {
      const r = manager.getRecord(agentId);
      const failed = r?.status === "error" || r?.status === "aborted" || r?.status === "stopped";
      finalize(failed ? "error" : "success");
    }).catch(() => finalize("error"));
  }
  emit(event) {
    if (this.pi) this.pi.events.emit("subagents:scheduled", event);
  }
  requireStore() {
    if (!this.store) throw new Error("Scheduler not started \u2014 no active session.");
    return this.store;
  }
  // ── Format detection / parsers (statics — pure) ──────────────────────
  /**
   * Sniff a schedule string and tag its type. Throws on invalid input.
   * Order matters: relative ("+10m") and interval ("5m") both match digit+unit;
   * relative requires the leading "+" to disambiguate.
   */
  static detectSchedule(s2) {
    const trimmed = s2.trim();
    const rel = _SubagentScheduler.parseRelativeTime(trimmed);
    if (rel !== null) return { type: "once", normalized: rel };
    const ivl = _SubagentScheduler.parseInterval(trimmed);
    if (ivl !== null) return { type: "interval", intervalMs: ivl, normalized: trimmed };
    if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
      const d = new Date(trimmed);
      if (!Number.isNaN(d.getTime())) {
        if (d.getTime() <= Date.now()) {
          throw new Error(`Scheduled time ${d.toISOString()} is in the past.`);
        }
        return { type: "once", normalized: d.toISOString() };
      }
    }
    const cronCheck = _SubagentScheduler.validateCronExpression(trimmed);
    if (cronCheck.valid) return { type: "cron", normalized: trimmed };
    throw new Error(
      `Invalid schedule "${s2}". Use 6-field cron (e.g. "0 0 9 * * 1" \u2014 9am every Monday), interval ("5m"/"1h"), or one-shot ("+10m" / ISO).`
    );
  }
  /** 6-field cron — 'second minute hour dom month dow'. */
  static validateCronExpression(expr) {
    const fields = expr.trim().split(/\s+/);
    if (fields.length !== 6) {
      return {
        valid: false,
        error: `Cron must have 6 fields (second minute hour dom month dow), got ${fields.length}. Example: "0 0 9 * * 1" for 9am every Monday.`
      };
    }
    try {
      new E(expr, () => {
      });
      return { valid: true };
    } catch (e) {
      return { valid: false, error: e instanceof Error ? e.message : "Invalid cron expression" };
    }
  }
  /** "+10s"/"+5m"/"+1h"/"+2d" → ISO timestamp. */
  static parseRelativeTime(s2) {
    const m2 = s2.match(/^\+(\d+)(s|m|h|d)$/);
    if (!m2) return null;
    const ms = parseInt(m2[1], 10) * { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m2[2]];
    return new Date(Date.now() + ms).toISOString();
  }
  /** "10s"/"5m"/"1h"/"2d" → milliseconds. */
  static parseInterval(s2) {
    const m2 = s2.match(/^(\d+)(s|m|h|d)$/);
    if (!m2) return null;
    return parseInt(m2[1], 10) * { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m2[2]];
  }
};

// src/schedule-store.ts
var import_node_fs11 = require("node:fs");
var import_node_path12 = require("node:path");
var LOCK_RETRY_MS = 50;
var LOCK_MAX_RETRIES = 100;
function isProcessRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
function acquireLock(lockPath) {
  for (let i = 0; i < LOCK_MAX_RETRIES; i++) {
    try {
      (0, import_node_fs11.writeFileSync)(lockPath, `${process.pid}`, { flag: "wx" });
      return;
    } catch (e) {
      if (e.code === "EEXIST") {
        try {
          const pid = parseInt((0, import_node_fs11.readFileSync)(lockPath, "utf-8"), 10);
          if (pid && !isProcessRunning(pid)) {
            (0, import_node_fs11.unlinkSync)(lockPath);
            continue;
          }
        } catch {
        }
        const start = Date.now();
        while (Date.now() - start < LOCK_RETRY_MS) {
        }
        continue;
      }
      throw e;
    }
  }
  throw new Error(`Failed to acquire schedule lock: ${lockPath}`);
}
function releaseLock(lockPath) {
  try {
    (0, import_node_fs11.unlinkSync)(lockPath);
  } catch {
  }
}
function resolveStorePath(cwd, sessionId) {
  return (0, import_node_path12.join)(cwd, ".pi", "subagent-schedules", `${sessionId}.json`);
}
var ScheduleStore = class {
  filePath;
  lockPath;
  jobs = /* @__PURE__ */ new Map();
  constructor(filePath) {
    this.filePath = filePath;
    this.lockPath = filePath + ".lock";
    this.load();
  }
  /** Create the backing directory lazily — only when we're about to persist. */
  ensureDir() {
    (0, import_node_fs11.mkdirSync)((0, import_node_path12.dirname)(this.filePath), { recursive: true });
  }
  /** Load from disk into the in-memory cache. Silent on parse errors. */
  load() {
    if (!(0, import_node_fs11.existsSync)(this.filePath)) return;
    try {
      const data = JSON.parse((0, import_node_fs11.readFileSync)(this.filePath, "utf-8"));
      this.jobs.clear();
      for (const j of data.jobs ?? []) this.jobs.set(j.id, j);
    } catch {
    }
  }
  /** Atomic write via temp file + rename (POSIX-atomic). */
  save() {
    const data = { version: 1, jobs: [...this.jobs.values()] };
    const tmp = this.filePath + ".tmp";
    (0, import_node_fs11.writeFileSync)(tmp, JSON.stringify(data, null, 2));
    (0, import_node_fs11.renameSync)(tmp, this.filePath);
  }
  /** Acquire lock → reload → mutate → save → release. */
  withLock(fn) {
    this.ensureDir();
    acquireLock(this.lockPath);
    try {
      this.load();
      const result = fn();
      this.save();
      return result;
    } finally {
      releaseLock(this.lockPath);
    }
  }
  /** Read-only — returns a snapshot of the in-memory cache. */
  list() {
    return [...this.jobs.values()];
  }
  /** Read-only check — uses the cache. */
  hasName(name, exceptId) {
    for (const j of this.jobs.values()) {
      if (j.id !== exceptId && j.name === name) return true;
    }
    return false;
  }
  get(id) {
    return this.jobs.get(id);
  }
  add(job) {
    this.withLock(() => {
      this.jobs.set(job.id, job);
    });
  }
  update(id, patch) {
    if (!this.jobs.has(id)) return void 0;
    return this.withLock(() => {
      const existing = this.jobs.get(id);
      if (!existing) return void 0;
      const updated = { ...existing, ...patch };
      this.jobs.set(id, updated);
      return updated;
    });
  }
  remove(id) {
    if (!this.jobs.has(id)) return false;
    return this.withLock(() => this.jobs.delete(id));
  }
  /** Delete the backing file (used when no jobs remain, optional cleanup). */
  deleteFileIfEmpty() {
    if (this.jobs.size === 0 && (0, import_node_fs11.existsSync)(this.filePath)) {
      try {
        (0, import_node_fs11.unlinkSync)(this.filePath);
      } catch {
      }
    }
  }
};

// src/core/settings.ts
var import_node_fs12 = require("node:fs");
var import_node_path13 = require("node:path");
var import_pi_coding_agent13 = require("@earendil-works/pi-coding-agent");
init_agent_types();
var VALID_JOIN_MODES = /* @__PURE__ */ new Set(["async", "group", "smart"]);
var VALID_TOOL_DESCRIPTION_MODES = /* @__PURE__ */ new Set(["full", "compact", "custom"]);
var VALID_WIDGET_MODES = /* @__PURE__ */ new Set(["all", "background", "off"]);
var VALID_VIEWER_MARKDOWN_MODES = /* @__PURE__ */ new Set(["off", "assistant", "all"]);
var VALID_AGENT_MENTION_MODES = /* @__PURE__ */ new Set(["model", "direct", "off"]);
var MAX_CONCURRENT_CEILING = 1024;
var MAX_TURNS_CEILING = 1e4;
var GRACE_TURNS_CEILING = 1e3;
var SUBAGENT_DEPTH_CEILING = 16;
var SETTING_KEYS = /* @__PURE__ */ new Set([
  "maxConcurrent",
  "maxConcurrentForeground",
  "defaultMaxTurns",
  "graceTurns",
  "defaultJoinMode",
  "backgroundByDefault",
  "schedulingEnabled",
  "scopeModels",
  "strictAgentFiles",
  "disableDefaultAgents",
  "toolDescriptionMode",
  "fleetView",
  "agentMentions",
  "rememberAgents",
  "widgetMode",
  "outputTranscript",
  "worktreeIsolation",
  "maxSubagentDepth",
  "fallbackSubagent",
  "reportUsage",
  "showCost",
  "showModel",
  "viewerMarkdown"
]);
function sanitize(raw) {
  if (!raw || typeof raw !== "object") return {};
  const r = raw;
  const out = {};
  if (Number.isInteger(r.maxConcurrent) && r.maxConcurrent >= 1 && r.maxConcurrent <= MAX_CONCURRENT_CEILING) {
    out.maxConcurrent = r.maxConcurrent;
  }
  if (Number.isInteger(r.maxConcurrentForeground) && r.maxConcurrentForeground >= 0 && r.maxConcurrentForeground <= MAX_CONCURRENT_CEILING) {
    out.maxConcurrentForeground = r.maxConcurrentForeground;
  }
  if (Number.isInteger(r.defaultMaxTurns) && r.defaultMaxTurns >= 0 && r.defaultMaxTurns <= MAX_TURNS_CEILING) {
    out.defaultMaxTurns = r.defaultMaxTurns;
  }
  if (Number.isInteger(r.graceTurns) && r.graceTurns >= 1 && r.graceTurns <= GRACE_TURNS_CEILING) {
    out.graceTurns = r.graceTurns;
  }
  if (Number.isInteger(r.maxSubagentDepth) && r.maxSubagentDepth >= 0 && r.maxSubagentDepth <= SUBAGENT_DEPTH_CEILING) {
    out.maxSubagentDepth = r.maxSubagentDepth;
  }
  if (typeof r.defaultJoinMode === "string" && VALID_JOIN_MODES.has(r.defaultJoinMode)) {
    out.defaultJoinMode = r.defaultJoinMode;
  }
  if (typeof r.backgroundByDefault === "boolean") {
    out.backgroundByDefault = r.backgroundByDefault;
  }
  if (typeof r.schedulingEnabled === "boolean") {
    out.schedulingEnabled = r.schedulingEnabled;
  }
  if (typeof r.scopeModels === "boolean") {
    out.scopeModels = r.scopeModels;
  }
  if (typeof r.strictAgentFiles === "boolean") {
    out.strictAgentFiles = r.strictAgentFiles;
  }
  if (typeof r.disableDefaultAgents === "boolean") {
    out.disableDefaultAgents = r.disableDefaultAgents;
  }
  if (typeof r.toolDescriptionMode === "string" && VALID_TOOL_DESCRIPTION_MODES.has(r.toolDescriptionMode)) {
    out.toolDescriptionMode = r.toolDescriptionMode;
  }
  if (typeof r.fleetView === "boolean") {
    out.fleetView = r.fleetView;
  }
  if (typeof r.agentMentions === "boolean") {
    out.agentMentions = r.agentMentions ? "model" : "off";
  } else if (typeof r.agentMentions === "string" && VALID_AGENT_MENTION_MODES.has(r.agentMentions)) {
    out.agentMentions = r.agentMentions;
  }
  if (typeof r.rememberAgents === "boolean") {
    out.rememberAgents = r.rememberAgents;
  }
  if (typeof r.widgetMode === "string" && VALID_WIDGET_MODES.has(r.widgetMode)) {
    out.widgetMode = r.widgetMode;
  }
  if (typeof r.outputTranscript === "boolean") {
    out.outputTranscript = r.outputTranscript;
  }
  if (typeof r.worktreeIsolation === "boolean") {
    out.worktreeIsolation = r.worktreeIsolation;
  }
  if (typeof r.reportUsage === "boolean") {
    out.reportUsage = r.reportUsage;
  }
  if (typeof r.showCost === "boolean") {
    out.showCost = r.showCost;
  }
  if (typeof r.showModel === "boolean") {
    out.showModel = r.showModel;
  }
  if (typeof r.viewerMarkdown === "string" && VALID_VIEWER_MARKDOWN_MODES.has(r.viewerMarkdown)) {
    out.viewerMarkdown = r.viewerMarkdown;
  }
  if (r.fallbackSubagent === false) {
    out.fallbackSubagent = NO_FALLBACK;
  } else if (typeof r.fallbackSubagent === "string" && r.fallbackSubagent.trim()) {
    out.fallbackSubagent = r.fallbackSubagent.trim();
  }
  return out;
}
function globalPath() {
  return (0, import_node_path13.join)((0, import_pi_coding_agent13.getAgentDir)(), "subagents.json");
}
function projectPath(cwd) {
  return (0, import_node_path13.join)(cwd, ".pi", "subagents.json");
}
function readSettingsFile(path) {
  if (!(0, import_node_fs12.existsSync)(path)) return {};
  try {
    return sanitize(JSON.parse((0, import_node_fs12.readFileSync)(path, "utf-8")));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(`[pi-subagents] Ignoring malformed settings at ${path}: ${reason}`);
    return {};
  }
}
function loadSettings(cwd = process.cwd()) {
  return { ...readSettingsFile(globalPath()), ...readSettingsFile(projectPath(cwd)) };
}
function saveSettings(s2, cwd = process.cwd()) {
  const path = projectPath(cwd);
  try {
    const original = (0, import_node_fs12.existsSync)(path) ? (0, import_node_fs12.readFileSync)(path, "utf-8") : void 0;
    const document = original === void 0 ? {} : JSON.parse(original);
    if (!document || typeof document !== "object" || Array.isArray(document)) return false;
    const supported = sanitize(s2);
    for (const key of Object.keys(s2)) {
      if (!SETTING_KEYS.has(key)) continue;
      if (s2[key] === void 0) {
        delete document[key];
      } else if (Object.hasOwn(supported, key)) {
        document[key] = supported[key];
      }
    }
    const serialized = JSON.stringify(document, null, 2);
    if (original !== void 0 && JSON.stringify(JSON.parse(original)) === JSON.stringify(document)) return true;
    if (original === void 0 && Object.keys(document).length === 0) return true;
    (0, import_node_fs12.mkdirSync)((0, import_node_path13.dirname)(path), { recursive: true });
    (0, import_node_fs12.writeFileSync)(path, serialized, "utf-8");
    return true;
  } catch {
    return false;
  }
}
function applySettings(s2, appliers) {
  if (typeof s2.maxConcurrent === "number") appliers.setMaxConcurrent(s2.maxConcurrent);
  if (typeof s2.maxConcurrentForeground === "number") {
    appliers.setMaxConcurrentForeground(s2.maxConcurrentForeground);
  }
  if (typeof s2.defaultMaxTurns === "number") appliers.setDefaultMaxTurns(s2.defaultMaxTurns);
  if (typeof s2.graceTurns === "number") appliers.setGraceTurns(s2.graceTurns);
  if (typeof s2.maxSubagentDepth === "number") appliers.setMaxSubagentDepth(s2.maxSubagentDepth);
  if (typeof s2.fallbackSubagent === "string") appliers.setFallbackSubagent(s2.fallbackSubagent);
  if (s2.defaultJoinMode) appliers.setDefaultJoinMode(s2.defaultJoinMode);
  if (typeof s2.backgroundByDefault === "boolean") appliers.setBackgroundByDefault(s2.backgroundByDefault);
  if (typeof s2.schedulingEnabled === "boolean") appliers.setSchedulingEnabled(s2.schedulingEnabled);
  if (typeof s2.scopeModels === "boolean") appliers.setScopeModels(s2.scopeModels);
  if (typeof s2.strictAgentFiles === "boolean") appliers.setStrictAgentFiles(s2.strictAgentFiles);
  if (typeof s2.disableDefaultAgents === "boolean") appliers.setDisableDefaultAgents(s2.disableDefaultAgents);
  if (s2.toolDescriptionMode) appliers.setToolDescriptionMode(s2.toolDescriptionMode);
  if (typeof s2.fleetView === "boolean") appliers.setFleetView(s2.fleetView);
  if (s2.agentMentions) appliers.setAgentMentions(s2.agentMentions);
  if (typeof s2.rememberAgents === "boolean") appliers.setRememberAgents(s2.rememberAgents);
  if (s2.widgetMode) appliers.setWidgetMode(s2.widgetMode);
  if (typeof s2.outputTranscript === "boolean") appliers.setOutputTranscript(s2.outputTranscript);
  if (typeof s2.worktreeIsolation === "boolean") appliers.setWorktreeIsolation(s2.worktreeIsolation);
  if (typeof s2.reportUsage === "boolean") appliers.setReportUsage(s2.reportUsage);
  if (typeof s2.showCost === "boolean") appliers.setShowCost(s2.showCost);
  if (typeof s2.showModel === "boolean") appliers.setShowModel(s2.showModel);
  if (s2.viewerMarkdown) appliers.setViewerMarkdown(s2.viewerMarkdown);
}
function persistToastFor(successMsg, persisted) {
  return persisted ? { message: successMsg, level: "info" } : { message: `${successMsg} (session only; failed to persist)`, level: "warning" };
}
function applyAndEmitLoaded(appliers, emit, cwd = process.cwd()) {
  const settings = loadSettings(cwd);
  applySettings(settings, appliers);
  emit("subagents:settings_loaded", { settings });
  return settings;
}
function settingsChanges(previous, current) {
  return Object.fromEntries([...SETTING_KEYS].filter((key) => previous[key] !== current[key]).map((key) => [key, current[key]]));
}
function saveAndEmitChanged(snapshot, successMsg, emit, cwd = process.cwd(), previous) {
  const persisted = saveSettings(previous === void 0 ? snapshot : settingsChanges(previous, snapshot), cwd);
  emit("subagents:settings_changed", { settings: snapshot, persisted });
  return persistToastFor(successMsg, persisted);
}

// src/settings.ts
init_desktop_host();
function loadSettings2(cwd = desktopCwd()) {
  return loadSettings(cwd);
}
function applyAndEmitLoaded2(appliers, emit, cwd = desktopCwd()) {
  return applyAndEmitLoaded(appliers, emit, cwd);
}
function saveAndEmitChanged2(snapshot, successMsg, emit, cwd = desktopCwd(), previous) {
  return saveAndEmitChanged(snapshot, successMsg, emit, cwd, previous);
}

// src/index.ts
init_status_note();

// src/ui/agent-mention.ts
init_mention();
function mentionRoster(manager, types, displayNameOf = (type) => type) {
  const live = (r) => r.status === "running" || r.status === "queued";
  const records = manager.listAgents().filter((r) => r.handle !== void 0 && r.parentAgentId === void 0).sort((a, b2) => Number(live(b2)) - Number(live(a)) || a.startedAt - b2.startedAt);
  const taken = /* @__PURE__ */ new Set();
  const targets = [];
  for (const record of records) {
    const handle = record.alias ?? record.handle;
    taken.add(handle.toLowerCase());
    if (record.handle) taken.add(record.handle.toLowerCase());
    targets.push({ kind: "record", handle, record, typeLabel: displayNameOf(record.type) });
  }
  for (const entry of manager.listTombstones()) {
    const handle = entry.alias ?? entry.handle;
    if (taken.has(handle.toLowerCase())) continue;
    taken.add(handle.toLowerCase());
    taken.add(entry.handle.toLowerCase());
    targets.push({ kind: "tombstone", handle, entry, typeLabel: displayNameOf(entry.type) });
  }
  for (const type of types) {
    const handle = handleBase(type.name);
    if (taken.has(handle)) continue;
    taken.add(handle);
    targets.push({ kind: "type", handle, type: type.name, description: type.description });
  }
  return targets;
}
function createMentionProvider(current, roster, isEnabled) {
  let warnedInnerFailure = false;
  return {
    // Only `@` — the contract is "characters that should naturally trigger
    // THIS provider", and pi unions each wrapper's own set onto the outermost
    // one itself (interactive-mode.js:432), so re-declaring the wrapped
    // provider's characters here would both misreport us and duplicate that.
    triggerCharacters: ["@"],
    async getSuggestions(lines, cursorLine, cursorCol, options) {
      const mine = isEnabled() ? mentionItems(roster(), lines[cursorLine] ?? "", cursorCol) : null;
      let theirs = null;
      try {
        theirs = await current.getSuggestions(lines, cursorLine, cursorCol, options);
      } catch (err) {
        if (!warnedInnerFailure) {
          warnedInnerFailure = true;
          console.warn("[pi-subagents] the autocomplete provider below us failed; showing agent rows only:", err);
        }
        theirs = null;
      }
      if (!mine) return theirs;
      if (!theirs) return mine;
      return { items: [...mine.items, ...theirs.items], prefix: mine.prefix };
    },
    applyCompletion(lines, cursorLine, cursorCol, item, prefix) {
      return current.applyCompletion(lines, cursorLine, cursorCol, item, prefix);
    },
    shouldTriggerFileCompletion(lines, cursorLine, cursorCol) {
      return current.shouldTriggerFileCompletion?.(lines, cursorLine, cursorCol) ?? true;
    }
  };
}
function mentionItems(roster, line, cursorCol) {
  const match = MENTION_TRIGGER.exec(line.slice(0, cursorCol));
  if (!match) return null;
  const typed = match[2].toLowerCase();
  const items = [];
  for (const target of roster) {
    if (!target.handle.toLowerCase().startsWith(typed)) continue;
    items.push({ value: `@${target.handle}`, label: `@${target.handle}`, description: describeTarget(target) });
  }
  return items.length > 0 ? { items, prefix: `@${match[2]}` } : null;
}
function describeTarget(target) {
  if (target.kind === "type") return `start agent \xB7 ${summarize(target.description)}`;
  if (target.kind === "tombstone") {
    return `resume \xB7 ${target.typeLabel} \xB7 ${target.entry.description}`;
  }
  const { status, description, alias } = target.record;
  const action = status === "running" || status === "queued" ? "send message" : "resume";
  const identity = alias ? `${target.typeLabel} \xB7 ` : "";
  return `${action} \xB7 ${identity}${status} \xB7 ${description}`;
}
function summarize(description) {
  const first = (description.match(/^.*?[.!?](?=\s|$)/s)?.[0] ?? description).replace(/\s+/g, " ").trim();
  return first.length > 60 ? `${first.slice(0, 59).trimEnd()}\u2026` : first;
}

// src/index.ts
init_agent_widget();

// src/ui/fleet-list.ts
var import_pi_tui4 = require("@earendil-works/pi-tui");
init_agent_color();
init_agent_manager();
init_usage();
init_agent_widget();
init_conversation_viewer();
var FLEET_KEY = "fleet";
var MAX_AGENT_ROWS = 5;
var TICK_MS = 200;
var FINISHED_LINGER_MS = 4e3;
function formatFleetElapsed(ms) {
  return `${Math.max(0, Math.round(ms / 1e3))}s`;
}
function formatFleetTokens(count) {
  let compact;
  if (count >= 1e6) compact = `${(count / 1e6).toFixed(1)}M`;
  else if (count >= 1e3) compact = `${(count / 1e3).toFixed(1)}k`;
  else compact = `${count}`;
  return `\u2193 ${compact} tokens`;
}
function rightAlign(left, right, width) {
  const rightW = (0, import_pi_tui4.visibleWidth)(right);
  const maxLeft = Math.max(0, width - rightW - 1);
  const leftClamped = (0, import_pi_tui4.truncateToWidth)(left, maxLeft);
  const gap = Math.max(1, width - (0, import_pi_tui4.visibleWidth)(leftClamped) - rightW);
  return (0, import_pi_tui4.truncateToWidth)(leftClamped + " ".repeat(gap) + right, width);
}
var FleetList = class {
  constructor(manager, agentActivity, showCost = () => false, viewerMarkdown, onViewerMarkdown) {
    this.manager = manager;
    this.agentActivity = agentActivity;
    this.showCost = showCost;
    this.viewerMarkdown = viewerMarkdown;
    this.onViewerMarkdown = onViewerMarkdown;
  }
  manager;
  agentActivity;
  showCost;
  viewerMarkdown;
  onViewerMarkdown;
  ui;
  tui;
  inputUnsub;
  widgetRegistered = false;
  timer;
  enabled = true;
  /** Whether arrow keys currently navigate the list (vs. flow to the editor). */
  active = false;
  /** 0 = `main`, 1..N = subagents. */
  selectedIndex = 0;
  /** Set while a conversation overlay is open; calling it closes the overlay. */
  viewerClose;
  viewingAgentId;
  // ---- Lifecycle ----
  setEnabled(enabled) {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    if (!enabled) this.active = false;
    this.update();
  }
  /** Capture the UI context and (re)register the global input handler. */
  setUICtx(ui) {
    if (ui === this.ui) return;
    this.inputUnsub?.();
    this.ui = ui;
    this.widgetRegistered = false;
    this.tui = void 0;
    this.inputUnsub = ui.onTerminalInput((data) => this.handleKey(data));
  }
  /** Ensure the re-render timer is running (called when an agent spawns). */
  ensureTimer() {
    if (!this.timer) this.timer = setInterval(() => this.update(), TICK_MS);
  }
  /**
   * Called when an agent finishes. The viewer (if open on it) stays open so the
   * final output remains readable, and the row lingers in the list — just refresh.
   */
  onAgentFinished(_id) {
    this.update();
  }
  dispose() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = void 0;
    }
    this.inputUnsub?.();
    this.inputUnsub = void 0;
    if (this.viewerClose) {
      this.viewerClose();
      this.viewerClose = void 0;
    }
    this.viewingAgentId = void 0;
    if (this.ui && this.widgetRegistered) this.ui.setWidget(FLEET_KEY, void 0);
    this.widgetRegistered = false;
    this.tui = void 0;
    this.active = false;
    this.ui = void 0;
  }
  /** Re-register/refresh the below-editor widget; clears it when nothing remains. */
  update() {
    if (!this.ui) return;
    const hasRows = this.enabled && this.roster().length > 1;
    if (!hasRows) {
      if (this.widgetRegistered) {
        this.ui.setWidget(FLEET_KEY, void 0);
        this.widgetRegistered = false;
        this.tui = void 0;
      }
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = void 0;
      }
      this.active = false;
      this.selectedIndex = 0;
      return;
    }
    this.clampSelection();
    this.ensureTimer();
    if (!this.widgetRegistered) {
      this.ui.setWidget(FLEET_KEY, (tui, theme) => {
        this.tui = tui;
        return {
          render: (w2) => this.renderBar(w2, theme),
          invalidate: () => {
            this.widgetRegistered = false;
            this.tui = void 0;
          }
        };
      }, { placement: "belowEditor" });
      this.widgetRegistered = true;
    } else {
      this.tui?.requestRender();
    }
  }
  // ---- Roster ----
  /**
   * Agents shown in the list, ordered earliest-launched first so the ones you
   * started sooner sit at the top. Every row is openable (has a session), so Enter
   * never dead-ends. Included: running/queued, plus the agent currently being
   * viewed, plus recently-finished ones (they linger briefly before dropping out).
   * Pending agents with no session yet are hidden until they start.
   * (`listAgents()` is newest-first, so we re-sort.)
   */
  agentRecords() {
    const now = Date.now();
    return this.manager.listAgents().filter((a) => isTopLevelAgent(a) && a.session && (a.status === "running" || a.status === "queued" || a.id === this.viewingAgentId || a.completedAt != null && now - a.completedAt < FINISHED_LINGER_MS)).sort((a, b2) => a.startedAt - b2.startedAt);
  }
  roster() {
    return [
      { kind: "main" },
      ...this.agentRecords().map((record) => ({ kind: "agent", record }))
    ];
  }
  clampSelection() {
    const max = this.roster().length - 1;
    if (this.selectedIndex > max) this.selectedIndex = Math.max(0, max);
    if (this.selectedIndex < 0) this.selectedIndex = 0;
  }
  // ---- Key handling ----
  /** Returns `{consume:true}` to swallow a key, or undefined to let it through. */
  handleKey(data) {
    if (!this.enabled || !this.ui) return void 0;
    if ((0, import_pi_tui4.isKeyRelease)(data)) return void 0;
    if (this.viewerClose) return void 0;
    if (!this.editorHasFocus()) {
      if (this.active) this.deactivate();
      return void 0;
    }
    if (!this.active) {
      const isActivator = (0, import_pi_tui4.matchesKey)(data, "down") || (0, import_pi_tui4.matchesKey)(data, "left");
      if (isActivator && this.roster().length > 1 && this.ui.getEditorText() === "") {
        this.active = true;
        this.selectedIndex = 0;
        this.update();
        return { consume: true };
      }
      return void 0;
    }
    if ((0, import_pi_tui4.matchesKey)(data, "down")) {
      const max = this.roster().length - 1;
      this.selectedIndex = Math.min(max, this.selectedIndex + 1);
      this.update();
      return { consume: true };
    }
    if ((0, import_pi_tui4.matchesKey)(data, "up")) {
      if (this.selectedIndex === 0) {
        this.deactivate();
        return { consume: true };
      }
      this.selectedIndex -= 1;
      this.update();
      return { consume: true };
    }
    if ((0, import_pi_tui4.matchesKey)(data, "escape")) {
      this.deactivate();
      return { consume: true };
    }
    if ((0, import_pi_tui4.matchesKey)(data, import_pi_tui4.Key.enter)) {
      this.openSelected();
      return { consume: true };
    }
    this.deactivate();
    return void 0;
  }
  /**
   * True when pi's prompt editor owns the keyboard. pi's editor is an `Editor`
   * subclass (CustomEditor) while every dialog/selector is not, and the loader
   * aliases pi-tui to pi's own copy, so `instanceof` is a reliable identity
   * check. `focusedComponent` is TUI-private (no public accessor), hence the
   * best-effort peek: unknowable focus (no tui seen yet, nothing focused)
   * counts as the editor so activation keeps working.
   */
  editorHasFocus() {
    const focused = this.tui?.focusedComponent;
    return focused == null || focused instanceof import_pi_tui4.Editor;
  }
  deactivate() {
    this.active = false;
    this.selectedIndex = 0;
    this.update();
  }
  openSelected() {
    const entry = this.roster()[this.selectedIndex];
    if (!entry || entry.kind === "main") {
      this.deactivate();
      return;
    }
    const record = entry.record;
    if (!this.ui) return;
    if (!record.session) {
      this.ui.notify(`Agent is ${record.status} \u2014 no session available.`, "info");
      return;
    }
    const session = record.session;
    const activity = this.agentActivity.get(record.id);
    this.viewingAgentId = record.id;
    void this.ui.custom(
      (tui, theme, keybindings, done) => {
        this.viewerClose = () => done(void 0);
        return new ConversationViewer(
          tui,
          session,
          record,
          activity,
          theme,
          done,
          () => {
            if (this.manager.abort(record.id)) this.ui?.notify(`Stopped "${record.description}".`, "info");
          },
          keybindings,
          (message) => this.manager.steer(record.id, message),
          this.showCost(),
          this.viewerMarkdown,
          this.onViewerMarkdown
        );
      },
      {
        overlay: true,
        overlayOptions: { anchor: "center", width: "90%", maxHeight: `${VIEWPORT_HEIGHT_PCT}%` }
      }
    ).then(() => this.clearViewer(), () => this.clearViewer());
  }
  /** Reset overlay state and return to the list (on close, auto-close, or error). */
  clearViewer() {
    const viewed = this.viewingAgentId;
    if (viewed !== void 0) {
      const idx = this.roster().findIndex(
        (e) => e.kind === "agent" && e.record.id === viewed
      );
      if (idx >= 0) this.selectedIndex = idx;
    }
    this.viewerClose = void 0;
    this.viewingAgentId = void 0;
    this.update();
  }
  // ---- Rendering ----
  renderBar(width, theme) {
    const rows = this.roster().slice(1);
    if (rows.length === 0) return [];
    const sel = Math.min(this.selectedIndex, rows.length);
    const hint = this.active ? "\u2191\u2193 select \xB7 enter view \xB7 esc back" : "esc to interrupt \xB7 \u2190 for agents \xB7 \u2193 to manage";
    const lines = [];
    lines.push((0, import_pi_tui4.truncateToWidth)("  " + theme.fg("dim", hint), width));
    lines.push("");
    lines.push((0, import_pi_tui4.truncateToWidth)(`  ${this.bullet(0, sel, theme)} main`, width));
    const visible = Math.min(MAX_AGENT_ROWS, rows.length);
    const selRow = Math.max(0, sel - 1);
    const start = selRow < visible ? 0 : selRow - visible + 1;
    const hiddenBelow = rows.length - (start + visible);
    if (start > 0) lines.push(rightAlign("", theme.fg("dim", `\u2191 ${start} more`), width));
    for (let a = start; a < start + visible; a++) {
      const row = rows[a];
      lines.push(
        this.renderAgentRow(a + 1, sel, row.record, width, theme)
      );
    }
    if (hiddenBelow > 0) lines.push(rightAlign("", theme.fg("dim", `\u2193 ${hiddenBelow} more`), width));
    return lines;
  }
  bullet(rosterIndex, sel, theme) {
    return rosterIndex === sel ? theme.fg("accent", "\u25CF") : theme.fg("dim", "\u25CB");
  }
  renderAgentRow(rosterIndex, sel, record, width, theme) {
    const selected = rosterIndex === sel;
    const name = renderAgentName(record.type, theme, selected ? { fallbackColor: "text", bold: hasAgentBadge(record.type) } : { fallbackColor: "muted" });
    const description = selected ? theme.fg("text", record.description) : record.description;
    const left = `  ${this.bullet(rosterIndex, sel, theme)} ${name}  ${description}`;
    const tokens = getLifetimeTotal(record.lifetimeUsage);
    const elapsedMs = (record.completedAt ?? Date.now()) - record.startedAt;
    const cost = this.showCost() ? formatCost(getLifetimeCost(record.lifetimeUsage)) : "";
    const stats = `${formatFleetElapsed(elapsedMs)} \xB7 ${formatFleetTokens(tokens)}${cost ? ` \xB7 ${cost}` : ""}`;
    const right = selected ? theme.fg("text", stats) : theme.fg("dim", stats);
    return rightAlign(left, right, width);
  }
};

// src/ui/select-item.ts
async function selectItem(ui, title, items, format) {
  const width = String(items.length).length;
  const rows = items.map((item, i) => ({
    item,
    label: `${String(i + 1).padStart(width)}. ${format(item, i)}`
  }));
  const choice = await ui.select(title, rows.map((r) => r.label));
  if (!choice) return void 0;
  return rows.find((r) => r.label === choice)?.item;
}

// src/ui/schedule-menu.ts
function relTime(iso, now = Date.now()) {
  if (!iso) return "\u2014";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "\u2014";
  const diff = t - now;
  const abs = Math.abs(diff);
  const future = diff > 0;
  if (abs < 6e4) return future ? "in <1m" : "<1m ago";
  const m2 = Math.round(abs / 6e4);
  if (m2 < 60) return future ? `in ${m2}m` : `${m2}m ago`;
  const h = Math.round(abs / 36e5);
  if (h < 24) return future ? `in ${h}h` : `${h}h ago`;
  const d = Math.round(abs / 864e5);
  return future ? `in ${d}d` : `${d}d ago`;
}
function statusIcon(j) {
  if (!j.enabled) return "\u2717";
  if (j.lastStatus === "error") return "!";
  if (j.lastStatus === "running") return "\u22EF";
  return "\u2713";
}
function formatJob(j, scheduler) {
  const next = scheduler.getNextRun(j.id);
  return [
    statusIcon(j),
    j.name.padEnd(18).slice(0, 18),
    j.schedule.padEnd(14).slice(0, 14),
    `[${j.subagent_type}]`,
    `next ${relTime(next)}`,
    `last ${relTime(j.lastRun)}`,
    `runs ${j.runCount}`
  ].join("  ");
}
function formatDetails(j, scheduler) {
  const next = scheduler.getNextRun(j.id) ?? "\u2014";
  return [
    `name:      ${j.name}`,
    `schedule:  ${j.schedule} (${j.scheduleType})`,
    `agent:     ${j.subagent_type}`,
    `prompt:    ${j.prompt.slice(0, 200)}${j.prompt.length > 200 ? "\u2026" : ""}`,
    `created:   ${j.createdAt}`,
    `last run:  ${j.lastRun ?? "\u2014"} (${j.lastStatus ?? "\u2014"})`,
    `next run:  ${next}`,
    `runs:      ${j.runCount}`
  ].join("\n");
}
async function showSchedulesMenu(ctx, scheduler) {
  if (!scheduler.isActive()) {
    ctx.ui.notify("Scheduler is not active in this session.", "warning");
    return;
  }
  const jobs = scheduler.list();
  if (jobs.length === 0) {
    ctx.ui.notify("No scheduled jobs.", "info");
    return;
  }
  const job = await selectItem(
    ctx.ui,
    `Scheduled jobs (${jobs.length}) \u2014 select to cancel`,
    jobs,
    (j) => formatJob(j, scheduler)
  );
  if (!job) return;
  const ok = await ctx.ui.confirm(`Cancel "${job.name}"?`, formatDetails(job, scheduler));
  if (!ok) return;
  scheduler.removeJob(job.id);
  ctx.ui.notify(`Cancelled "${job.name}".`, "info");
}

// src/index.ts
init_usage();
init_worktree();

// src/xml.ts
function escapeXml(s2) {
  return s2.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// src/index.ts
init_task_coordination();
init_result_protocol();
init_desktop_host();

// src/restored-tools.ts
init_agent_manager();
init_agent_runner();
init_agent_types2();
init_custom_agents2();
init_desktop_host();
init_model_scope();
init_nested_tools();
init_output_file();
init_worktree();
function createRestoredSubagentTools(pi, policy, ownerId) {
  if (typeof ownerId !== "string" || !ownerId.trim()) {
    throw new Error("Restored subagent tools require the saved session id");
  }
  const settings = loadSettings2(policy.configCwd);
  if (typeof settings.defaultMaxTurns === "number") setDefaultMaxTurns(settings.defaultMaxTurns);
  if (typeof settings.graceTurns === "number") setGraceTurns(settings.graceTurns);
  if (typeof settings.rememberAgents === "boolean") setRememberAgents(settings.rememberAgents);
  if (typeof settings.scopeModels === "boolean") setScopeModelsEnabled(settings.scopeModels);
  if (typeof settings.worktreeIsolation === "boolean") setWorktreeIsolationEnabled(settings.worktreeIsolation);
  if (typeof settings.outputTranscript === "boolean") setOutputTranscriptDefault(settings.outputTranscript);
  if (typeof settings.maxSubagentDepth === "number") setMaxSubagentDepth(settings.maxSubagentDepth);
  if (typeof settings.fallbackSubagent === "string") setFallbackSubagent(settings.fallbackSubagent);
  if (typeof settings.disableDefaultAgents === "boolean") setDefaultsDisabled(settings.disableDefaultAgents);
  registerAgents(loadCustomAgents(policy.configCwd, settings.strictAgentFiles === true));
  const manager = new AgentManager();
  if (typeof settings.maxConcurrent === "number") manager.setMaxConcurrent(settings.maxConcurrent);
  if (typeof settings.maxConcurrentForeground === "number") manager.setMaxConcurrentForeground(settings.maxConcurrentForeground);
  if (host?.maxConcurrent !== void 0) manager.setMaxConcurrent(host.maxConcurrent);
  host?.onManager(manager);
  const nested = createNestedSubagentTools({
    manager,
    pi,
    parentAgentId: `restored:${ownerId}`,
    // Historical depth and delegation scope remain authoritative on restore.
    depth: policy.depth,
    maxSubagentDepth: policy.maxSubagentDepth,
    allowedSubagents: policy.allowedSubagents,
    configCwd: policy.configCwd
  });
  const disallowed = new Set(policy.disallowedTools);
  const tools = Object.assign(
    nested.filter((tool) => !disallowed.has(tool.name)),
    { install: nested.install, dispose: nested.dispose }
  );
  for (const tool of tools) pi.registerTool(tool);
  const startMaintenance = () => {
    manager.startMaintenance();
    if (host?.maxConcurrent !== void 0) manager.setMaxConcurrent(host.maxConcurrent);
  };
  startMaintenance();
  pi.on("session_start", startMaintenance);
  pi.on("session_shutdown", async () => {
    try {
      nested.dispose();
    } finally {
      await manager.dispose(pi);
    }
  });
  return tools;
}

// src/index.ts
function textResult2(msg, details) {
  return { content: [{ type: "text", text: msg }], details };
}
function renderRunningAgentStatus(frame, statsText, activity, theme) {
  const container = new import_pi_tui5.Container();
  container.addChild(new import_pi_tui5.Text(theme.fg("accent", frame) + (statsText ? " " + statsText : ""), 0, 0));
  container.addChild(new import_pi_tui5.Text(theme.fg("dim", `  \u23BF  ${activity}`), 0, 0));
  return container;
}
function formatLifetimeTokens(o) {
  const t = getLifetimeTotal(o.lifetimeUsage);
  return t > 0 ? formatTokens(t) : "";
}
function createActivityTracker(maxTurns, onStreamUpdate) {
  const state = {
    activeTools: /* @__PURE__ */ new Map(),
    toolUses: 0,
    turnCount: 1,
    maxTurns,
    responseText: "",
    session: void 0
  };
  const callbacks = {
    onToolActivity: (activity) => {
      if (activity.type === "start") {
        state.activeTools.set(activity.toolName + "_" + Date.now(), activity.toolName);
      } else {
        for (const [key, name] of state.activeTools) {
          if (name === activity.toolName) {
            state.activeTools.delete(key);
            break;
          }
        }
        state.toolUses++;
      }
      onStreamUpdate?.();
    },
    onTextDelta: (_delta, fullText) => {
      state.responseText = fullText;
      onStreamUpdate?.();
    },
    onTurnEnd: (turnCount) => {
      state.turnCount = turnCount;
      onStreamUpdate?.();
    },
    onSessionCreated: (session) => {
      state.session = session;
    },
    // Spend is accumulated on the AgentRecord (agent-manager), which is what
    // every surface reads; this callback exists here only to repaint on it.
    onAssistantUsage: (_usage) => {
      onStreamUpdate?.();
    }
  };
  return { state, callbacks };
}
var THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
function getStatusLabel(status, error) {
  switch (status) {
    case "error":
      return `Error: ${error ?? "unknown"}`;
    case "aborted":
      return "Aborted (max turns exceeded)";
    case "steered":
      return "Wrapped up (turn limit)";
    case "stopped":
      return "Stopped";
    default:
      return "Done";
  }
}
function formatTaskNotification(record, resultMaxLen, showCost = false) {
  const status = getStatusLabel(record.status, record.error);
  const durationMs = record.completedAt ? record.completedAt - record.startedAt : 0;
  const totalTokens = getLifetimeTotal(record.lifetimeUsage);
  const contextPercent = getSessionContextPercent(record.session);
  const ctxXml = contextPercent !== null ? `<context_percent>${Math.round(contextPercent)}</context_percent>` : "";
  const compactXml = record.compactionCount ? `<compactions>${record.compactionCount}</compactions>` : "";
  const cost = showCost ? getLifetimeCost(record.lifetimeUsage) : 0;
  const costXml = cost > 0 ? `<estimated_cost_usd>${cost.toFixed(4)}</estimated_cost_usd>` : "";
  const resultPreview = record.result ? record.result.length > resultMaxLen ? record.result.slice(0, resultMaxLen) + "\n...(truncated, use get_subagent_result for full output)" : record.result : "No output.";
  return [
    `<task-notification>`,
    `<task-id>${record.id}</task-id>`,
    record.toolCallId ? `<tool-use-id>${escapeXml(record.toolCallId)}</tool-use-id>` : null,
    record.outputFile ? `<output-file>${escapeXml(record.outputFile)}</output-file>` : null,
    `<status>${escapeXml(status)}</status>`,
    `<summary>Agent "${escapeXml(record.description)}" ${record.status}${getStatusNote(record.status)}</summary>`,
    `<result>${escapeXml(resultPreview)}</result>`,
    `<usage><total_tokens>${totalTokens}</total_tokens><tool_uses>${record.toolUses}</tool_uses>${ctxXml}${compactXml}${costXml}<duration_ms>${durationMs}</duration_ms></usage>`,
    `</task-notification>`
  ].filter(Boolean).join("\n");
}
function buildDetails(base, record, activity, overrides) {
  return {
    ...base,
    toolUses: record.toolUses,
    tokens: formatLifetimeTokens(record),
    // Raw, and unconditional: `tokens` is preformatted because it is one stat,
    // but a cost is joined by "·" in one surface, "," in another and "|" in a
    // third — so it travels as a number and each renderer punctuates its own.
    cost: getLifetimeCost(record.lifetimeUsage),
    turnCount: activity?.turnCount,
    maxTurns: activity?.maxTurns,
    durationMs: (record.completedAt ?? Date.now()) - record.startedAt,
    status: record.status,
    agentId: record.id,
    error: record.error,
    ...overrides
  };
}
function buildNotificationDetails(record, resultMaxLen, activity) {
  const totalTokens = getLifetimeTotal(record.lifetimeUsage);
  return {
    displayOrigin: "pi-subagents",
    id: record.id,
    description: record.description,
    status: record.status,
    toolUses: record.toolUses,
    turnCount: activity?.turnCount ?? 0,
    maxTurns: activity?.maxTurns,
    totalTokens,
    // Carried unconditionally; the renderer gates on the setting. Details are
    // data, and a notification rendered before a mid-session toggle should not
    // be stuck with the old answer.
    totalCost: getLifetimeCost(record.lifetimeUsage),
    durationMs: record.completedAt ? record.completedAt - record.startedAt : 0,
    outputFile: record.outputFile,
    error: record.error,
    resultPreview: record.result ? record.result.length > resultMaxLen ? record.result.slice(0, resultMaxLen) + "\u2026" : record.result : "No output."
  };
}
function formatToolsSuffix(cfg) {
  const tools = cfg?.builtinToolNames;
  if (!tools) return "*";
  if (tools.length === 0) {
    const noExtensionTools = cfg?.isolated === true || cfg?.extensions === false;
    return noExtensionTools ? "none" : "no built-ins, extension tools only";
  }
  const isFullSet = tools.length === BUILTIN_TOOL_NAMES.length && BUILTIN_TOOL_NAMES.every((t) => tools.includes(t));
  return isFullSet ? "*" : tools.join(", ");
}
var activityProbe;
var shutdownActivation;
function hasActiveWork() {
  return activityProbe?.() ?? false;
}
function shutdownSubagentModule() {
  return shutdownActivation?.() ?? Promise.resolve();
}
function index_default(pi) {
  if (inChildSessionContext()) return;
  let closed = false;
  let pendingResumes = 0;
  pi.registerMessageRenderer(
    "subagent-notification",
    (message, { expanded }, theme) => {
      const d = message.details;
      if (!d) return void 0;
      function renderOne(d2) {
        const isError = d2.status === "error" || d2.status === "stopped" || d2.status === "aborted";
        const icon = isError ? theme.fg("error", "\u2717") : theme.fg("success", "\u2713");
        const statusText2 = isError ? d2.status : d2.status === "steered" ? "completed (steered)" : "completed";
        let line = `${icon} ${theme.bold(d2.description)} ${theme.fg("dim", statusText2)}`;
        const parts = [];
        if (d2.turnCount > 0) parts.push(formatTurns(d2.turnCount, d2.maxTurns));
        if (d2.toolUses > 0) parts.push(`${d2.toolUses} tool use${d2.toolUses === 1 ? "" : "s"}`);
        if (d2.totalTokens > 0) parts.push(formatTokens(d2.totalTokens));
        if (showCost) {
          const costText = formatCost(d2.totalCost ?? 0);
          if (costText) parts.push(costText);
        }
        if (d2.durationMs > 0) parts.push(formatMs(d2.durationMs));
        if (parts.length) {
          line += "\n  " + parts.map((p2) => theme.fg("dim", p2)).join(" " + theme.fg("dim", "\xB7") + " ");
        }
        if (expanded) {
          const lines = d2.resultPreview.split("\n").slice(0, 30);
          for (const l of lines) line += "\n" + theme.fg("dim", `  ${l}`);
        } else {
          const preview = d2.resultPreview.split("\n")[0]?.slice(0, 80) ?? "";
          line += "\n  " + theme.fg("dim", `\u23BF  ${preview}`);
        }
        if (d2.outputFile) {
          line += "\n  " + theme.fg("muted", `transcript: ${d2.outputFile}`);
        }
        return line;
      }
      const all = [d, ...d.others ?? []];
      const rendered = all.map(renderOne);
      if (showCost && all.length > 1) {
        const total = formatCost(all.reduce((sum, a) => sum + (a.totalCost ?? 0), 0));
        if (total) {
          const tokens = all.reduce((sum, a) => sum + a.totalTokens, 0);
          rendered.unshift(theme.fg("dim", `${all.length} agents \xB7 ${formatTokens(tokens)} \xB7 ${total}`));
        }
      }
      return new import_pi_tui5.Text(rendered.join("\n"), 0, 0);
    }
  );
  pi.registerEntryRenderer(WORKFLOW_ENTRY_TYPE, (entry) => new import_pi_tui5.Text(renderLegacyHistory(entry.data), 0, 0));
  let strictAgentFiles = loadSettings2(desktopCwd()).strictAgentFiles === true;
  const reloadCustomAgents = (strict = false) => {
    const userAgents = loadCustomAgents(desktopCwd(), strict);
    registerAgents(userAgents);
  };
  reloadCustomAgents(strictAgentFiles);
  const agentActivity = /* @__PURE__ */ new Map();
  const coordinator = new TaskCoordinator();
  let coordinationEnabled = false;
  const assignmentInput = (params) => ({
    taskKey: params.task_key,
    scope: params.scope,
    deliverable: params.deliverable,
    inputVersion: params.input_version,
    independentWork: params.independent_work,
    required: params.required
  });
  let reportUsage = false;
  function isReportUsageEnabled() {
    return reportUsage;
  }
  function setReportUsage(b2) {
    reportUsage = b2;
    if (!b2) pendingUsage.drain();
  }
  let showCost = false;
  function isShowCostEnabled() {
    return showCost;
  }
  function setShowCost(b2) {
    showCost = b2;
    widget.update();
    fleet.update();
  }
  let showModel = false;
  function isShowModelEnabled() {
    return showModel;
  }
  function setShowModel(b2) {
    showModel = b2;
    widget.update();
  }
  let viewerMarkdown = "assistant";
  function getViewerMarkdown() {
    return viewerMarkdown;
  }
  function setViewerMarkdown(mode) {
    viewerMarkdown = mode;
  }
  function chooseViewerMarkdown(mode, ctx) {
    setViewerMarkdown(mode);
    persistSettings(ctx, `Viewer markdown set to ${mode}`);
  }
  const pendingUsage = new PendingUsagePool();
  const pendingNudges = /* @__PURE__ */ new Map();
  const NUDGE_HOLD_MS = 200;
  const QUEUE_WAIT_POLL_MS = Math.floor(NUDGE_HOLD_MS / 4);
  function scheduleNudge(key, send, delay = NUDGE_HOLD_MS) {
    if (closed) return;
    cancelNudge(key);
    pendingNudges.set(key, setTimeout(() => {
      pendingNudges.delete(key);
      try {
        send();
      } catch {
      }
    }, delay));
  }
  function cancelNudge(key) {
    const timer = pendingNudges.get(key);
    if (timer != null) {
      clearTimeout(timer);
      pendingNudges.delete(key);
    }
  }
  function emitIndividualNudge(record) {
    if (record.assignment) return;
    if (record.resultConsumed) return;
    const notification = formatTaskNotification(record, 500, showCost);
    const footer = record.outputFile ? `
Full transcript available at: ${record.outputFile}` : "";
    pi.sendMessage({
      customType: "subagent-notification",
      content: notification + footer,
      display: true,
      details: buildNotificationDetails(record, 500, agentActivity.get(record.id))
    }, { deliverAs: "followUp", triggerTurn: true });
  }
  function sendIndividualNudge(record) {
    agentActivity.delete(record.id);
    widget.markFinished(record.id);
    fleet.onAgentFinished(record.id);
    scheduleNudge(record.id, () => emitIndividualNudge(record));
    widget.update();
  }
  const groupJoin = new GroupJoinManager(
    (records, partial) => {
      for (const r of records) {
        agentActivity.delete(r.id);
        widget.markFinished(r.id);
        fleet.onAgentFinished(r.id);
      }
      const groupKey = `group:${records.map((r) => r.id).join(",")}`;
      scheduleNudge(groupKey, () => {
        const unconsumed = records.filter((r) => !r.resultConsumed && !r.assignment);
        if (unconsumed.length === 0) {
          widget.update();
          return;
        }
        const notifications = unconsumed.map((r) => formatTaskNotification(r, 300, showCost)).join("\n\n");
        const label = partial ? `${unconsumed.length} agent(s) finished (partial \u2014 others still running)` : `${unconsumed.length} agent(s) finished`;
        const [first, ...rest] = unconsumed;
        const details = buildNotificationDetails(first, 300, agentActivity.get(first.id));
        if (rest.length > 0) {
          details.others = rest.map((r) => buildNotificationDetails(r, 300, agentActivity.get(r.id)));
        }
        pi.sendMessage({
          customType: "subagent-notification",
          content: `Background agent group completed: ${label}

${notifications}

Use get_subagent_result for full output.`,
          display: true,
          details
        }, { deliverAs: "followUp", triggerTurn: true });
      });
      widget.update();
    },
    3e4
  );
  function buildEventData(record) {
    const durationMs = record.completedAt ? record.completedAt - record.startedAt : Date.now() - record.startedAt;
    const u = record.lifetimeUsage;
    const total = getLifetimeTotal(u);
    const tokens = total > 0 ? { input: u.input, output: u.output, total } : void 0;
    const usage = toReportedUsage(u);
    return {
      id: record.id,
      type: record.type,
      description: record.description,
      result: record.result,
      error: record.error,
      status: record.status,
      toolUses: record.toolUses,
      durationMs,
      tokens,
      usage
    };
  }
  const manager = new AgentManager((record) => {
    if (!isTopLevelAgent(record)) return;
    const isError = record.status === "error" || record.status === "stopped" || record.status === "aborted";
    const eventData = buildEventData(record);
    if (isError) {
      pi.events.emit("subagents:failed", eventData);
    } else {
      pi.events.emit("subagents:completed", eventData);
    }
    pi.appendEntry("subagents:record", {
      id: record.id,
      type: record.type,
      description: record.description,
      status: record.status,
      result: record.result,
      error: record.error,
      startedAt: record.startedAt,
      completedAt: record.completedAt,
      ...record.assignment ? { assignment: { ...record.assignment } } : {}
    });
    if (record.assignment) {
      coordinator.changed();
      agentActivity.delete(record.id);
      widget.markFinished(record.id);
      fleet.onAgentFinished(record.id);
      widget.update();
      return;
    }
    if (record.resultConsumed) {
      agentActivity.delete(record.id);
      widget.markFinished(record.id);
      fleet.onAgentFinished(record.id);
      widget.update();
      return;
    }
    if (currentBatchAgents.some((a) => a.id === record.id)) {
      widget.update();
      return;
    }
    const result = groupJoin.onAgentComplete(record);
    if (result === "pass") {
      sendIndividualNudge(record);
    }
    widget.update();
  }, void 0, (record) => {
    if (!isTopLevelAgent(record)) return;
    if (currentCtx?.hasUI) {
      widget.ensureTimer();
      widget.update();
      fleet.ensureTimer();
      fleet.update();
    }
    pi.events.emit("subagents:started", {
      id: record.id,
      type: record.type,
      description: record.description
    });
  }, (record, info) => {
    if (!isTopLevelAgent(record)) return;
    pi.events.emit("subagents:compacted", {
      id: record.id,
      type: record.type,
      description: record.description,
      reason: info.reason,
      tokensBefore: info.tokensBefore,
      compactionCount: record.compactionCount
    });
  }, (_record, usage) => {
    if (reportUsage) pendingUsage.add(usage);
  });
  host?.onManager(manager);
  const MANAGER_KEY = /* @__PURE__ */ Symbol.for("pi-subagents:manager");
  const spawnResolved = (piRef, ctxRef, type, prompt, options) => {
    reloadCustomAgents();
    const dispatch = resolveSpawnType(type);
    if (!dispatch.ok) throw new Error(dispatch.message);
    const { state, callbacks } = createActivityTracker(resolveEffectiveMaxTurns(dispatch.type, options?.maxTurns));
    const id = manager.spawn(piRef, ctxRef, dispatch.type, prompt, { ...options, ...callbacks });
    agentActivity.set(id, state);
    return id;
  };
  const spawnTopLevel = (piRef, ctxRef, type, prompt, options) => {
    const safeOptions = { ...options ?? {} };
    delete safeOptions.parentAgentId;
    delete safeOptions.depth;
    delete safeOptions.maxSubagentDepth;
    delete safeOptions.configCwd;
    delete safeOptions.rootSessionId;
    delete safeOptions.resumeSessionFile;
    delete safeOptions.reclaim;
    delete safeOptions.blocking;
    return spawnResolved(piRef, ctxRef, type, prompt, safeOptions);
  };
  const resolveAgentRef = (ref) => {
    const byId = manager.getRecord(ref);
    if (byId) return byId;
    const resolved = manager.resolveMention(ref);
    return resolved?.kind === "live" ? resolved.record : void 0;
  };
  const registryEntry = {
    waitForAll: () => manager.waitForAll(),
    hasRunning: () => manager.hasRunning(),
    spawn: spawnTopLevel,
    getRecord: (id) => {
      const record = manager.getRecord(id);
      return record !== void 0 && isTopLevelAgent(record) ? record : void 0;
    }
  };
  const ownsManagerRegistry = !host && globalThis[MANAGER_KEY] === void 0;
  if (ownsManagerRegistry) {
    globalThis[MANAGER_KEY] = registryEntry;
  }
  let currentCtx;
  let rpcHandle;
  let mentionProviderRegistered = false;
  const scheduler = new SubagentScheduler();
  function startScheduler(ctx) {
    try {
      const sessionId = ctx.sessionManager?.getSessionId?.();
      if (!sessionId) return;
      const path = resolveStorePath(ctx.cwd, sessionId);
      const store = new ScheduleStore(path);
      scheduler.start(pi, ctx, manager, store);
      pi.events.emit("subagents:scheduler_ready", { sessionId, jobCount: store.list().length });
    } catch (err) {
      console.warn("[pi-subagents] Failed to start scheduler:", err);
    }
  }
  pi.on("session_start", async (_event, ctx) => {
    if (closed) return;
    manager.startMaintenance();
    const maxConcurrent = host?.maxConcurrent;
    if (maxConcurrent !== void 0) manager.setMaxConcurrent(maxConcurrent);
    currentCtx = ctx;
    coordinationEnabled = host?.installRequestCoordinator?.(ctx.sessionManager.getSessionId(), coordinator) === true;
    if (ctx.hasUI) {
      widget.setUICtx(ctx.ui);
      fleet.setUICtx(ctx.ui);
    }
    manager.clearCompleted(true);
    if (!rpcHandle) {
      rpcHandle = registerRpcHandlers({
        events: pi.events,
        pi,
        getCtx: () => currentCtx,
        manager: {
          spawn: spawnTopLevel,
          awaitStartup: (id) => manager.awaitStartup(id),
          getRecord: (id) => manager.getRecord(id),
          // Unguarded on purpose: the stop handler now runs the top-level check
          // itself off `getRecord`, and reports the refusal instead of the
          // "Agent not found" a false from here used to be read as.
          abort: (id) => manager.abort(id),
          consumeResult: (id) => {
            const record = resolveAgentRef(id);
            if (!record || record.parentAgentId) return false;
            if (record.status === "running" || record.status === "queued") return false;
            record.resultConsumed = true;
            cancelNudge(record.id);
            return true;
          }
        }
      });
      pi.events.emit("subagents:ready", {});
    }
    if (isSchedulingEnabled() && !scheduler.isActive()) startScheduler(ctx);
    if (ctx.mode === "tui" && !mentionProviderRegistered) {
      mentionProviderRegistered = true;
      ctx.ui.addAutocompleteProvider(
        (current) => createMentionProvider(
          current,
          // Plain text, not renderAgentName: the same label FleetView and the
          // widget show, but the autocomplete description cannot carry ANSI.
          () => mentionRoster(manager, mentionTypes(), (type) => getConfig(type).displayName),
          isAgentMentionsEnabled
        )
      );
    }
  });
  pi.on("message_start", (event) => {
    if (coordinationEnabled && event.message.role === "user") coordinator.begin();
  });
  pi.on("turn_end", (event) => {
    if (!coordinationEnabled || event.outcome !== "completed") return;
    if (event.message.role === "assistant" && !event.message.content.some((block) => block.type === "toolCall") && coordinator.needsContinuation()) {
      coordinator.requireWait();
      return {
        entries: [{
          type: "custom_message",
          customType: "subagent-task-state",
          content: "Required delegated results are outstanding. Join them at the next request gate; do not repeat the investigation or finalize early.",
          display: false,
          details: { displayOrigin: "pi-subagents" }
        }],
        continue: true
      };
    }
  });
  pi.on("agent_settled", () => {
    if (coordinationEnabled) coordinator.end();
  });
  const mentionTypes = () => getAvailableTypes().map((name) => ({ name, description: getAgentConfig(name)?.description ?? name }));
  pi.on("input", async (event, ctx) => {
    if (event.source === "extension" || !isAgentMentionsEnabled()) return { action: "continue" };
    const canDispatchDirectly = ctx.mode === "tui";
    if (!canDispatchDirectly && getAgentMentionMode() !== "model") return { action: "continue" };
    const mention = parseMention(event.text);
    if (!mention) return { action: "continue" };
    if (isReservedHandle(mention.handle)) {
      return { action: "transform", text: mention.message, ...event.images && { images: event.images } };
    }
    const alias = stripAgentPrefix(mention.handle);
    const resolved = manager.resolveMention(mention.handle) ?? (alias ? manager.resolveMention(alias) : void 0);
    if (resolved && !canDispatchDirectly) return { action: "continue" };
    if (resolved?.kind === "live") {
      const record = resolved.record;
      const target = `@${record.alias ?? record.handle ?? mention.handle}`;
      if (record.status === "running" || record.status === "queued") {
        record.resultConsumed = false;
        manager.steer(record.id, mention.message);
        pi.events.emit("subagents:steered", { id: record.id, message: mention.message });
        ctx.ui.notify(`Sent to ${target}`, "info");
        return { action: "handled" };
      }
      if (record.session) {
        const config = getAgentConfig(record.type);
        const resumedRecord = await startBackgroundResume(ctx, record, mention.message, {
          outputTranscript: config?.outputTranscript ?? getOutputTranscriptDefault(),
          maxTurns: normalizeMaxTurns(config?.maxTurns ?? getDefaultMaxTurns())
        });
        ctx.ui.notify(
          resumedRecord ? `Resuming ${target}` : `Could not resume ${target} \u2014 it is still running.`,
          resumedRecord ? "info" : "warning"
        );
        return { action: "handled" };
      }
    }
    if (resolved?.kind === "tombstone") {
      const entry = resolved.entry;
      const target = `@${entry.alias ?? entry.handle}`;
      if (!(0, import_node_fs13.existsSync)(entry.sessionFile)) {
        manager.dropTombstone(entry.handle);
        ctx.ui.notify(`Could not resume ${target} \u2014 its session is gone.`, "warning");
        return { action: "handled" };
      }
      reloadCustomAgents();
      const dispatch = resolveSpawnType(entry.type);
      if (!dispatch.ok || dispatch.fellBackFrom !== void 0) {
        ctx.ui.notify(`Could not resume ${target} \u2014 the ${entry.type} agent is no longer available.`, "warning");
        return { action: "handled" };
      }
      try {
        const id = spawnResolved(pi, ctx, dispatch.type, mention.message, {
          description: entry.description,
          reclaim: { handle: entry.handle, alias: entry.alias },
          resumeSessionFile: entry.sessionFile,
          isBackground: true
        });
        await manager.awaitStartup(id);
        ctx.ui.notify(`Resuming ${target}`, "info");
      } catch (err) {
        ctx.ui.notify(
          `Could not resume ${target}: ${err instanceof Error ? err.message : String(err)}`,
          "warning"
        );
      }
      return { action: "handled" };
    }
    const typeHandle = mention.handle;
    const type = resolveHandleToType(typeHandle, getAvailableTypes()) ?? (alias ? resolveHandleToType(alias, getAvailableTypes()) : void 0);
    if (!type) return { action: "continue" };
    if (getAgentMentionMode() === "model") {
      const label = `@${handleBase(type)}`;
      ctx.ui.notify(`Prompting ${label}\u2026`, "info");
      void runMentionClone({ ctx, type, message: mention.message, agentTool: registeredAgentTool }).then(async (result) => {
        if (result.spawned) return;
        try {
          const id = spawnTopLevel(pi, ctx, type, mention.message, {
            description: describeMention(mention.message),
            isBackground: true
          });
          await manager.awaitStartup(id);
          ctx.ui.notify(`Started ${label} directly \u2014 ${result.error}`, "warning");
        } catch (err) {
          ctx.ui.notify(
            `Could not start ${label}: ${err instanceof Error ? err.message : String(err)}`,
            "error"
          );
        }
      });
      return { action: "handled" };
    }
    try {
      const id = spawnTopLevel(pi, ctx, type, mention.message, {
        description: describeMention(mention.message),
        isBackground: true
      });
      await manager.awaitStartup(id);
      ctx.ui.notify(`Started @${handleBase(type)}`, "info");
    } catch (err) {
      ctx.ui.notify(`Could not start @${handleBase(type)}: ${err instanceof Error ? err.message : String(err)}`, "error");
    }
    return { action: "handled" };
  });
  pi.on("session_before_switch", () => {
    coordinator.end("superseded");
    manager.clearCompleted(true);
    scheduler.stop();
  });
  let shutdownPromise;
  shutdownActivation = () => {
    if (shutdownPromise) return shutdownPromise;
    closed = true;
    coordinator.dispose();
    shutdownPromise = (async () => {
      try {
        rpcHandle?.unsubSpawn();
        rpcHandle?.unsubStop();
        rpcHandle?.unsubPing();
        rpcHandle?.unsubConsume();
        rpcHandle = void 0;
        currentCtx = void 0;
        if (ownsManagerRegistry && globalThis[MANAGER_KEY] === registryEntry) {
          delete globalThis[MANAGER_KEY];
        }
        scheduler.stop();
        manager.abortAll();
        groupJoin.dispose();
        if (batchFinalizeTimer) clearTimeout(batchFinalizeTimer);
        batchFinalizeTimer = void 0;
        currentBatchAgents = [];
        for (const timer of pendingNudges.values()) clearTimeout(timer);
        pendingNudges.clear();
        widget.dispose();
        fleet.dispose();
      } finally {
        try {
          await manager.dispose(pi);
        } finally {
          agentActivity.clear();
          pendingUsage.drain();
          currentCtx = void 0;
          activityProbe = void 0;
          shutdownActivation = void 0;
        }
      }
    })();
    return shutdownPromise;
  };
  pi.on("session_shutdown", () => shutdownPromise ?? shutdownSubagentModule());
  let widgetMode = "background";
  function getWidgetMode() {
    return widgetMode;
  }
  const widget = new AgentWidget(manager, agentActivity, getWidgetMode, isShowCostEnabled, isShowModelEnabled);
  function setWidgetMode(m2) {
    widgetMode = m2;
    widget.update();
  }
  const fleet = new FleetList(
    manager,
    agentActivity,
    isShowCostEnabled,
    getViewerMarkdown,
    (mode) => chooseViewerMarkdown(mode, currentCtx)
  );
  let fleetViewEnabled = true;
  function isFleetViewEnabled() {
    return fleetViewEnabled;
  }
  function setFleetViewEnabled(b2) {
    fleetViewEnabled = b2;
    fleet.setEnabled(b2);
  }
  let agentMentionMode = "model";
  function getAgentMentionMode() {
    return agentMentionMode;
  }
  function setAgentMentionMode(mode) {
    agentMentionMode = mode;
  }
  function isAgentMentionsEnabled() {
    return agentMentionMode !== "off";
  }
  let defaultJoinMode = "smart";
  function getDefaultJoinMode() {
    return defaultJoinMode;
  }
  function setDefaultJoinMode(mode) {
    defaultJoinMode = mode;
  }
  let backgroundByDefault = true;
  function getBackgroundByDefault() {
    return backgroundByDefault;
  }
  function setBackgroundByDefault(b2) {
    backgroundByDefault = b2;
  }
  let schedulingEnabled = true;
  function isSchedulingEnabled() {
    return schedulingEnabled;
  }
  function setSchedulingEnabled(b2) {
    schedulingEnabled = b2;
  }
  function setDisableDefaultAgents(b2) {
    setDefaultsDisabled(b2);
    reloadCustomAgents();
  }
  let toolDescriptionMode = "full";
  function getToolDescriptionMode() {
    return toolDescriptionMode;
  }
  function setToolDescriptionMode(mode) {
    toolDescriptionMode = mode;
  }
  let currentBatchAgents = [];
  let batchFinalizeTimer;
  let batchCounter = 0;
  function finalizeBatch() {
    batchFinalizeTimer = void 0;
    const batchAgents = [...currentBatchAgents];
    currentBatchAgents = [];
    const smartAgents = batchAgents.filter((a) => a.joinMode === "smart" || a.joinMode === "group");
    if (smartAgents.length >= 2) {
      const groupId = `batch-${++batchCounter}`;
      const ids = smartAgents.map((a) => a.id);
      groupJoin.registerGroup(groupId, ids);
      for (const id of ids) {
        const record = manager.getRecord(id);
        if (!record) continue;
        record.groupId = groupId;
        if (record.completedAt != null && !record.resultConsumed) {
          groupJoin.onAgentComplete(record);
        }
      }
    } else {
      for (const { id } of batchAgents) {
        const record = manager.getRecord(id);
        if (record?.completedAt != null && !record.resultConsumed) {
          sendIndividualNudge(record);
        }
      }
    }
  }
  async function startBackgroundResume(ctx, existing, prompt, opts) {
    if (closed) return void 0;
    pendingResumes++;
    try {
      const id = existing.id;
      const joinMode = resolveJoinMode(defaultJoinMode, true);
      existing.toolCallId = opts.toolCallId;
      if (joinMode) existing.joinMode = joinMode;
      if (opts.outputTranscript) {
        existing.outputFile = createOutputFilePath(ctx.cwd, id, ctx.sessionManager.getSessionId());
        ensureOutputFile(existing.outputFile);
      }
      const transcriptAnchor = existing.session?.messages.length ?? 0;
      const { state: bgState, callbacks: bgCallbacks } = createActivityTracker(opts.maxTurns);
      bgState.session = existing.session;
      const record = await manager.resume(id, prompt, void 0, {
        isBackground: true,
        onToolActivity: bgCallbacks.onToolActivity,
        onAssistantUsage: bgCallbacks.onAssistantUsage,
        // Fires when the run actually starts — immediately, or on queue
        // drain. Wiring it here (rather than after resume() returns) means a
        // resume stopped while still queued never started streaming, so
        // there is no subscription left behind for a later run to trip over.
        onStarted: () => {
          const rec = manager.getRecord(id);
          if (rec?.session && rec.outputFile) {
            rec.outputCleanup = streamToOutputFile(rec.session, rec.outputFile, id, ctx.cwd, transcriptAnchor);
          }
        }
      });
      if (!record || closed) return void 0;
      if (joinMode != null && joinMode !== "async") {
        currentBatchAgents.push({ id, joinMode });
        if (batchFinalizeTimer) clearTimeout(batchFinalizeTimer);
        batchFinalizeTimer = setTimeout(finalizeBatch, 100);
      }
      agentActivity.set(id, bgState);
      widget.markRunning(id);
      widget.ensureTimer();
      widget.update();
      fleet.ensureTimer();
      fleet.update();
      pi.events.emit("subagents:created", {
        id,
        type: existing.type,
        description: existing.description,
        isBackground: true
      });
      return record;
    } finally {
      pendingResumes--;
    }
  }
  pi.on("tool_execution_start", async (_event, ctx) => {
    widget.setUICtx(ctx.ui);
    fleet.setUICtx(ctx.ui);
    widget.onTurnStart();
  });
  const buildTypeListText = () => {
    const available = getAvailableTypes();
    return available.map((name) => {
      const cfg = getAgentConfig(name);
      const modelSuffix = cfg?.model ? ` (${getModelLabelFromConfig(cfg.model)})` : "";
      const toolsSuffix = ` (Tools: ${formatToolsSuffix(cfg)})`;
      return `- ${name}: ${cfg?.description ?? name}${modelSuffix}${toolsSuffix}`;
    }).join("\n");
  };
  const firstSentence = (text) => {
    const match = text.match(/^.*?[.!?](?=\s|$)/s);
    return (match ? match[0] : text).replace(/\s+/g, " ").trim();
  };
  const buildCompactTypeListText = () => getAvailableTypes().map((name) => {
    const cfg = getAgentConfig(name);
    return `- ${name}: ${firstSentence(cfg?.description ?? name)} (Tools: ${formatToolsSuffix(cfg)})`;
  }).join("\n");
  function getModelLabelFromConfig(model) {
    const name = model.includes("/") ? model.split("/").pop() : model;
    return name.replace(/-\d{8}$/, "");
  }
  applyAndEmitLoaded2(
    {
      setMaxConcurrent: (n) => manager.setMaxConcurrent(n),
      setMaxConcurrentForeground: (n) => manager.setMaxConcurrentForeground(n),
      setDefaultMaxTurns,
      setGraceTurns,
      setDefaultJoinMode,
      setBackgroundByDefault,
      setSchedulingEnabled,
      setScopeModels: setScopeModelsEnabled,
      setStrictAgentFiles: (b2) => {
        strictAgentFiles = b2;
      },
      setDisableDefaultAgents,
      setToolDescriptionMode,
      setFleetView: setFleetViewEnabled,
      setAgentMentions: setAgentMentionMode,
      setRememberAgents,
      setWidgetMode,
      setOutputTranscript: setOutputTranscriptDefault,
      setWorktreeIsolation: setWorktreeIsolationEnabled,
      setMaxSubagentDepth,
      setFallbackSubagent,
      setReportUsage,
      setShowCost,
      setShowModel,
      setViewerMarkdown
    },
    (event, payload) => pi.events.emit(event, payload)
  );
  const scheduleParamShape = {
    schedule: Type.Optional(
      Type.String({
        description: 'Opt-in only \u2014 fire later instead of now. Omit to run immediately (the default, almost always correct). Formats: 6-field cron ("0 0 9 * * 1" = 9am Mon), interval ("5m"/"1h"), one-shot ("+10m" or ISO). Forces run_in_background; incompatible with inherit_context and resume. Returns job ID.'
      })
    )
  };
  const scheduleParam = isSchedulingEnabled() ? scheduleParamShape : {};
  const scheduleGuideline = isSchedulingEnabled() ? `
- Use \`schedule\` only when the user explicitly asked for scheduled / recurring / delayed execution (e.g. "every Monday", "in an hour"). Don't auto-schedule from vague intent like "monitor X" \u2014 run once now or ask.` : "";
  const isolationGuideline = isWorktreeIsolationEnabled() ? `
- Use isolation: "worktree" to give the agent its own git worktree (safe parallel file modifications); leave it unset, or pass "off", for none. The worktree is removed when the agent finishes; if it made changes, they are committed to a branch and the branch is named in the result.` : "";
  const isolationCompactGuideline = isWorktreeIsolationEnabled() ? `
- isolation: "worktree" gives the agent its own git worktree (removed on completion); changes land on a branch named in the result.` : "";
  const compactAgentToolDescription = `${renderRoleGuide(getAvailableTypes(), true)}

Launch an autonomous agent for complex, multi-step tasks. Agent types:
${buildCompactTypeListText()}

Custom agents: .pi/agents/<name>.md (project) or ${(0, import_pi_coding_agent15.getAgentDir)()}/agents/<name>.md (global).

Notes:
- description: 3-5 words (shown in UI). Prompts must be self-contained \u2014 the agent has not seen this conversation.
- Parallel work: one message, multiple Agent calls \u2014 they run concurrently.
- Desktop coordinated agents default to required: spawning returns immediately, then the next model request waits and adopts a bounded summary. Declare independent_work only for genuinely separate work (one parent request/tool batch), then wait again; subagent_tasks can authorize another batch. required:false is optional advisory work and never restarts a settled answer. Legacy hosts without the request gate keep completion notifications. Never invent pending results.
- The result is not shown to the user \u2014 summarize it for them. Verify an agent's claimed code changes before reporting work done.
- resume continues a previous agent by ID; steer_subagent messages a running one.${isolationCompactGuideline}`;
  const fullAgentToolDescription = `${renderRoleGuide(getAvailableTypes())}

Launch a new agent to handle complex, multi-step tasks autonomously. Each agent type has specific capabilities and tools available to it.

Available agent types and the tools they have access to:
${buildTypeListText()}

Custom agents can be defined in .pi/agents/<name>.md (project) or ${(0, import_pi_coding_agent15.getAgentDir)()}/agents/<name>.md (global) \u2014 they are picked up automatically. Project-level agents override global ones. Desktop built-in agents take precedence over same-name custom files; edit built-ins through their own settings.

When using the Agent tool, specify a subagent_type parameter to select which agent type to use.

## When not to use

If the target is already known, use a direct tool \u2014 \`read\` for a known path, \`grep\`/\`find\` for a specific symbol or string. Reserve this tool for open-ended questions that span the codebase, or tasks that match an available agent type.

## Usage notes

- Always include a short (3-5 word) description summarizing what the agent will do (shown in UI).
- When you launch multiple agents for independent work, send them in a single message with multiple tool uses so they run concurrently. If the user specifies that they want you to run agents "in parallel", you MUST send a single message with multiple Agent tool use content blocks.
- When the agent is done, it returns a single message back to you. The result is not visible to the user \u2014 to show the user, send a text message with a concise summary.
- Trust but verify: an agent's summary describes what it intended to do, not necessarily what it did. When an agent writes or edits code, check the actual changes before reporting the work as done.
- Desktop coordinated background tasks are required by default. Agent returns immediately, but the next model request automatically waits and adopts a compact result in the current request; there is no extra completion follow-up. Do not repeat delegated investigation or poll for progress.
- **Independent work**: declare \`independent_work\` only for genuinely separate parent work. It authorizes ONE model request/tool batch, then waits again. Use \`subagent_tasks\` to declare another independent batch or wait. Scope is ownership guidance, not a file lock or semantic deduplicator.
- **Foreground vs background**: \`run_in_background: false\` still waits inside the tool call and returns full text for compatibility. Prefer coordinated background for bounded handoffs. Set \`required:false\` only for optional advisory work; late optional results are retained in Agents but never restart a finished answer. Legacy hosts without a coordinator retain completion notifications.
- **Don't race**: never fabricate pending results. A declared independent batch is not permission to redo the child's investigation. Never finalize before required results are adopted. Summary is the default; get_subagent_result view:evidence supports targeted verification and view:full retrieves original output.
- Use resume with an agent ID to continue a previous agent's work. A new (non-resume) Agent call starts a fresh agent with no memory of prior runs, so the prompt must be self-contained.
- Use steer_subagent to send mid-run messages to a running background agent.
- Clearly tell the agent whether you expect it to write code or just to do research (search, file reads, etc.), since it is not aware of the user's intent.
- If an agent's description says it should be used proactively, try to use it without the user having to ask for it first.
- Use model to specify a different model (as "provider/modelId", or fuzzy e.g. "haiku", "sonnet").
- Use thinking to control extended thinking level.
- Use inherit_context if the agent needs the parent conversation history.${isolationGuideline}${scheduleGuideline}

## Writing the prompt

Brief the agent like a smart colleague who just walked into the room \u2014 it hasn't seen this conversation, doesn't know what you've tried, doesn't understand why this task matters.
- Explain what you're trying to accomplish and why.
- Describe what you've already learned or ruled out.
- Give enough context about the surrounding problem that the agent can make judgment calls rather than just following a narrow instruction.
- If you need a short response, say so ("report in under 200 words").
- Lookups: hand over the exact command. Investigations: hand over the question \u2014 prescribed steps become dead weight when the premise is wrong.

Terse command-style prompts produce shallow, generic work.

**Never delegate understanding.** Don't write "based on your findings, fix the bug" or "based on the research, implement it." Those phrases push synthesis onto the agent instead of doing it yourself. Write prompts that prove you understood: include file paths, line numbers, what specifically to change.`;
  const renderToolDescriptionTemplate = (template) => {
    const vars = {
      typeList: buildTypeListText,
      compactTypeList: buildCompactTypeListText,
      roleGuide: () => renderRoleGuide(getAvailableTypes()),
      orchestrationGuidelines: () => ORCHESTRATION_GUIDELINES.join("\n"),
      agentDir: import_pi_coding_agent15.getAgentDir,
      isolationGuideline: () => isolationGuideline,
      scheduleGuideline: () => scheduleGuideline
    };
    return template.replace(/\{\{(\w+)\}\}/g, (raw, name) => {
      if (vars[name]) return vars[name]();
      console.warn(`[pi-subagents] agent-tool-description.md: unknown placeholder ${raw} left as-is`);
      return raw;
    });
  };
  const loadCustomToolDescription = () => {
    for (const path of [
      (0, import_node_path14.join)(desktopCwd(), ".pi", "agent-tool-description.md"),
      (0, import_node_path14.join)((0, import_pi_coding_agent15.getAgentDir)(), "agent-tool-description.md")
    ]) {
      try {
        if (!(0, import_node_fs13.existsSync)(path)) continue;
        const text = (0, import_node_fs13.readFileSync)(path, "utf-8").trim();
        if (text) return renderToolDescriptionTemplate(text);
        console.warn(`[pi-subagents] ${path} is empty \u2014 ignoring`);
      } catch (err) {
        console.warn(`[pi-subagents] failed to read ${path}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return void 0;
  };
  let customToolDescriptionLoaded = false;
  const agentToolDescription = (() => {
    const mode = getToolDescriptionMode();
    if (mode === "compact") return compactAgentToolDescription;
    if (mode === "custom") {
      const custom = loadCustomToolDescription();
      if (custom) {
        customToolDescriptionLoaded = true;
        return custom;
      }
      console.warn('[pi-subagents] toolDescriptionMode is "custom" but no agent-tool-description.md found \u2014 using "full"');
    }
    return fullAgentToolDescription;
  })();
  const agentTool = (0, import_pi_coding_agent15.defineTool)({
    name: SUBAGENT_TOOL_NAMES.AGENT,
    label: "Agent",
    description: agentToolDescription,
    promptSnippet: "Launch autonomous sub-agents for complex multi-step tasks",
    promptGuidelines: [
      ...ORCHESTRATION_GUIDELINES,
      ...customToolDescriptionLoaded ? [renderRoleGuide(getAvailableTypes(), true)] : [],
      "For broad codebase exploration or research, spawn Agent with an appropriate subagent_type (e.g. scout). Otherwise use direct tools (read, grep, find) when the target is already known.",
      "Desktop coordinated background tasks are required by default: the next model request waits and adopts their results without a follow-up. Declare independent_work only for genuinely separate work; it authorizes one parent request/tool batch, then the gate waits again. Use subagent_tasks to declare another independent batch or wait. Use required:false only for optional advisory work; late optional results do not restart a finished answer.",
      "Trust but verify: an agent's summary describes intent, not outcome. When an agent writes or edits code, check the actual changes before reporting work as done."
    ],
    parameters: Type.Object({
      prompt: Type.String({
        description: "The task for the agent to perform."
      }),
      description: Type.String({
        description: "A short (3-5 word) description of the task (shown in UI)."
      }),
      name: Type.Optional(
        Type.String({
          description: 'Optional memorable name for this agent, e.g. "auth-audit", so it can be addressed as `@name` at the prompt and by steer_subagent / get_subagent_result. Letters, digits, `_` and `-`. Worth setting when several agents of the same type run at once; omit for one-off work. The agent stays reachable by its type either way.'
        })
      ),
      subagent_type: Type.String({
        description: `The type of specialized agent to use. Available types: ${getAvailableTypes().join(", ")}. Custom agents from .pi/agents/*.md (project) or ${(0, import_pi_coding_agent15.getAgentDir)()}/agents/*.md (global) are also available.`
      }),
      model: Type.Optional(
        Type.String({
          description: `Optional model override. Accepts "provider/modelId" or fuzzy name (e.g. "haiku", "sonnet"). Omit to use the agent type's default.`
        })
      ),
      thinking: Type.Optional(
        Type.String({
          description: `Thinking level: ${THINKING_LEVELS.join(", ")}. Overrides agent default.`
        })
      ),
      max_turns: Type.Optional(
        Type.Number({
          description: "Maximum number of agentic turns before stopping. Omit to use the agent profile or configured default turn limit.",
          minimum: 1
        })
      ),
      run_in_background: Type.Optional(
        Type.Boolean({
          description: "Defaults to true unless an agent profile specifies otherwise. Desktop coordinated tasks return an ID immediately, then gate the next model request until required results are adopted; declare independent_work to authorize a separate parent batch. False waits inside the tool call and returns full output. Legacy hosts use completion notifications."
        })
      ),
      resume: Type.Optional(
        Type.String({
          description: "Optional agent ID to resume from. Continues from previous context. Resumes detached like any other spawn; pass run_in_background: false to block and get the result inline. An agent can only be resumed once its current run has finished \u2014 use steer_subagent to reach one mid-run."
        })
      ),
      isolated: Type.Optional(
        Type.Boolean({
          description: "If true, agent gets no extension/MCP tools \u2014 only built-in tools."
        })
      ),
      inherit_context: Type.Optional(
        Type.Boolean({
          description: "If true, fork parent conversation into the agent. Default: false (fresh context)."
        })
      ),
      task_key: Type.Optional(Type.String({ minLength: 1, maxLength: 160, description: "Task identity for ownership (not an automatic deduplication key)." })),
      scope: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 240 }), { maxItems: 12, description: "Delegated files or investigation scope; parent must not repeat it." })),
      deliverable: Type.Optional(Type.String({ minLength: 1, maxLength: 600, description: "Expected conclusion and evidence." })),
      input_version: Type.Optional(Type.String({ minLength: 1, maxLength: 160, description: "Revision or input version to bind evidence to." })),
      independent_work: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 300 }), { maxItems: 8, description: "Genuinely independent parent work. Authorizes one parent model request/tool batch before waiting again." })),
      required: Type.Optional(Type.Boolean({ description: "Desktop default true: adopt this result before finalizing. False is optional advisory work, never a reason to repeat its investigation." })),
      result_format: Type.Optional(Type.Union([Type.Literal("structured"), Type.Literal("text")], { description: "New Desktop coordinated agents default to an evidence-aware StructuredOutput report. Text is a compatibility escape hatch. Resume inherits the session's format; explicit format switches are rejected." })),
      ...isolationParam(isWorktreeIsolationEnabled()),
      ...scheduleParam
    }),
    // ---- Custom rendering: Claude Code style ----
    renderCall(args, theme, context) {
      const rowBackground = hasAgentBadge(args.subagent_type) ? theme.getBgAnsi(context.isPartial ? "toolPendingBg" : context.isError ? "toolErrorBg" : "toolSuccessBg") : "";
      const desc = args.description ?? "";
      const name = renderAgentName(args.subagent_type, theme, {
        fallbackColor: "toolTitle",
        restoreBackground: rowBackground,
        bold: true
      });
      return new import_pi_tui5.Text(rowBackground + "\u25B8 " + name + (desc ? "  " + theme.fg("muted", desc) : ""), 0, 0);
    },
    renderResult(result, { expanded, isPartial }, theme, renderContext) {
      const details = result.details;
      const text = result.content[0]?.type === "text" ? result.content[0].text : "";
      if (renderContext.isError || !details?.status) {
        return new import_pi_tui5.Text(text, 0, 0);
      }
      const stats = (d) => {
        const parts = [];
        if (d.modelName) parts.push(d.modelName);
        if (d.tags) parts.push(...d.tags);
        if (d.turnCount != null && d.turnCount > 0) {
          parts.push(formatTurns(d.turnCount, d.maxTurns));
        }
        if (d.toolUses > 0) parts.push(`${d.toolUses} tool use${d.toolUses === 1 ? "" : "s"}`);
        if (d.tokens) parts.push(d.tokens);
        if (showCost) {
          const costText = formatCost(d.cost ?? 0);
          if (costText) parts.push(costText);
        }
        return parts.map((p2) => fgPreservingNestedStyles(theme, "dim", p2)).join(" " + theme.fg("dim", "\xB7") + " ");
      };
      if (isPartial || details.status === "running") {
        const frame = SPINNER[details.spinnerFrame ?? 0];
        const s3 = stats(details);
        return renderRunningAgentStatus(frame, s3, details.activity ?? "thinking\u2026", theme);
      }
      if (details.status === "background") {
        return new import_pi_tui5.Text(theme.fg("dim", `  \u23BF  Running in background (ID: ${details.agentId})`), 0, 0);
      }
      if (details.status === "completed" || details.status === "steered") {
        const duration = formatMs(details.durationMs);
        const isSteered = details.status === "steered";
        const icon = isSteered ? theme.fg("warning", "\u2713") : theme.fg("success", "\u2713");
        const s3 = stats(details);
        let line2 = icon + (s3 ? " " + s3 : "");
        line2 += " " + theme.fg("dim", "\xB7") + " " + theme.fg("dim", duration);
        if (expanded) {
          const resultText = result.content[0]?.type === "text" ? result.content[0].text : "";
          if (resultText) {
            const lines = resultText.split("\n").slice(0, 50);
            for (const l of lines) {
              line2 += "\n" + theme.fg("dim", `  ${l}`);
            }
            if (resultText.split("\n").length > 50) {
              line2 += "\n" + theme.fg("muted", "  ... (use get_subagent_result with verbose for full output)");
            }
          }
        } else {
          const doneText = isSteered ? "Wrapped up (turn limit)" : "Done";
          line2 += "\n" + theme.fg("dim", `  \u23BF  ${doneText}`);
        }
        return new import_pi_tui5.Text(line2, 0, 0);
      }
      if (details.status === "stopped") {
        const s3 = stats(details);
        let line2 = theme.fg("dim", "\u25A0") + (s3 ? " " + s3 : "");
        line2 += "\n" + theme.fg("dim", "  \u23BF  Stopped");
        return new import_pi_tui5.Text(line2, 0, 0);
      }
      if (details.status !== "error" && details.status !== "aborted") {
        return new import_pi_tui5.Text(text, 0, 0);
      }
      const s2 = stats(details);
      let line = theme.fg("error", "\u2717") + (s2 ? " " + s2 : "");
      if (details.status === "error") {
        line += "\n" + theme.fg("error", `  \u23BF  Error: ${details.error ?? "unknown"}`);
      } else {
        line += "\n" + theme.fg("warning", "  \u23BF  Aborted (max turns exceeded)");
      }
      return new import_pi_tui5.Text(line, 0, 0);
    },
    // ---- Execute ----
    execute: async (toolCallId, params, signal, onUpdate, ctx) => {
      validateAssignmentInput(assignmentInput(params));
      widget.setUICtx(ctx.ui);
      reloadCustomAgents();
      const rawType = params.subagent_type;
      const dispatch = resolveSpawnType(rawType);
      if (!dispatch.ok && !params.resume) return textResult2(dispatch.message);
      const subagentType = dispatch.ok ? dispatch.type : rawType;
      const requestedType = dispatch.ok && dispatch.fellBackFrom || subagentType;
      const fallbackNote = dispatch.ok && dispatch.fellBackFrom !== void 0 ? `Note: Unknown agent type "${dispatch.fellBackFrom}" \u2014 using ${resolveType(subagentType) ? subagentType : "the fallback agent config"}.

` : "";
      const displayName = getDisplayName(subagentType);
      const customConfig = getAgentConfig(subagentType);
      const resolvedConfig = resolveAgentInvocationConfig(customConfig, params, {
        worktreeAllowed: isWorktreeIsolationEnabled(),
        defaultRunInBackground: getBackgroundByDefault()
      });
      let model = ctx.model;
      if (resolvedConfig.modelInput) {
        const resolved = resolveModel(resolvedConfig.modelInput, ctx.modelRegistry);
        if (typeof resolved === "string") {
          if (resolvedConfig.modelFromParams) return textResult2(resolved);
        } else {
          model = resolved;
        }
      }
      const scopeVerdict = checkModelScope({
        model,
        cwd: ctx.cwd,
        modelRegistry: ctx.modelRegistry,
        callerSupplied: resolvedConfig.modelFromParams,
        agentLabel: customConfig?.displayName ?? subagentType,
        modelInput: resolvedConfig.modelInput
      });
      if (scopeVerdict.kind === "error") return textResult2(scopeVerdict.message);
      if (scopeVerdict.kind === "warn") ctx.ui.notify(scopeVerdict.message, "warning");
      const thinking = resolvedConfig.thinking;
      const inheritContext = resolvedConfig.inheritContext;
      const runInBackground = resolvedConfig.runInBackground;
      const isolated = resolvedConfig.isolated;
      const isolation = resolvedConfig.isolation;
      const outputTranscript = customConfig?.outputTranscript ?? getOutputTranscriptDefault();
      const attachTranscript = (rec, agentId) => {
        if (!rec || !outputTranscript) return;
        rec.outputFile = createOutputFilePath(ctx.cwd, agentId, ctx.sessionManager.getSessionId());
        writeInitialEntry(rec.outputFile, agentId, params.prompt, ctx.cwd);
      };
      const { modelName, modelId } = model ? describeModel(model) : { modelName: void 0, modelId: void 0 };
      const askedModel = ((asked) => {
        if (!asked) return void 0;
        const resolvedAsked = resolveModel(asked, ctx.modelRegistry);
        if (typeof resolvedAsked === "string") return asked;
        return resolvedAsked.provider === model?.provider && resolvedAsked.id === model?.id ? void 0 : asked;
      })(resolvedConfig.overridden?.model);
      const effectiveMaxTurns = normalizeMaxTurns(resolvedConfig.maxTurns ?? getDefaultMaxTurns());
      const agentInvocation = {
        modelName,
        modelId,
        thinking,
        // Only set where the agent file outranked the caller, so the surfaces can
        // disclose a parameter that was accepted but could not take effect (#182).
        requestedThinking: resolvedConfig.overridden?.thinking,
        requestedModel: askedModel,
        // Explicit value only — the default fallback would just add noise.
        // Normalize so `0` (unlimited) doesn't surface as a misleading "max turns: 0".
        maxTurns: normalizeMaxTurns(resolvedConfig.maxTurns),
        isolated,
        inheritContext,
        runInBackground,
        isolation
      };
      const modeLabel = getPromptModeLabel(subagentType);
      const { tags: invocationTags } = buildInvocationTags(agentInvocation);
      const agentTags = modeLabel ? [modeLabel, ...invocationTags] : invocationTags;
      const detailBase = {
        displayName,
        description: params.description,
        subagentType,
        modelName,
        tags: agentTags.length > 0 ? agentTags : void 0
      };
      const detailBaseFor = (rec) => {
        if (!rec?.invocation) return detailBase;
        const type = rec.type;
        const { modelName: recModelName, tags } = buildInvocationTags(rec.invocation);
        const recModeLabel = getPromptModeLabel(type);
        const recTags = recModeLabel ? [recModeLabel, ...tags] : tags;
        return {
          displayName: getDisplayName(type),
          description: rec.description,
          subagentType: type,
          modelName: recModelName,
          tags: recTags.length > 0 ? recTags : void 0
        };
      };
      const delegatedPrompt = coordinationEnabled ? params.prompt + "\n\nDelegation contract (data, not evidence): " + JSON.stringify(assignmentInput(params)) + "\nReport only evidence you actually checked. Do not invent a line, input version, test result, or certainty. Preserve unresolved issues in uncertainties; the report is the handoff, not a human-facing answer." : params.prompt;
      if (params.schedule) {
        if (!isSchedulingEnabled()) {
          return textResult2("Scheduling is disabled in this project. Enable via /agents \u2192 Settings \u2192 Scheduling.");
        }
        if (params.resume) {
          return textResult2("Cannot combine `schedule` with `resume` \u2014 schedules create fresh agents.");
        }
        if (params.inherit_context) {
          return textResult2("Cannot combine `schedule` with `inherit_context` \u2014 there is no parent conversation at fire time.");
        }
        if (params.run_in_background === false) {
          return textResult2("Cannot combine `schedule` with `run_in_background: false` \u2014 scheduled jobs always run in background.");
        }
        if (!scheduler.isActive()) {
          return textResult2("Scheduler is not active in this session yet. Try again after the session has fully started.");
        }
        try {
          const job = scheduler.addJob({
            name: params.description,
            description: params.description,
            schedule: params.schedule,
            // The caller's own name, not the substitute — the scheduler re-resolves
            // at fire time, and the original is what a user edits.
            subagent_type: requestedType,
            prompt: params.prompt,
            model: params.model,
            thinking,
            max_turns: effectiveMaxTurns,
            isolated,
            isolation
          });
          const next = scheduler.getNextRun(job.id);
          return textResult2(
            `${fallbackNote}Scheduled "${job.name}" (id: ${job.id}, type: ${job.scheduleType}). Next run: ${next ?? "(unknown)"}. Manage via /agents \u2192 Scheduled jobs.`
          );
        } catch (err) {
          return textResult2(err instanceof Error ? err.message : String(err));
        }
      }
      if (params.resume) {
        const existing = manager.getRecord(params.resume);
        if (!existing || !isTopLevelAgent(existing)) {
          return textResult2(`Agent not found: "${params.resume}". It may have been cleaned up.`);
        }
        if (!existing.session) {
          return textResult2(`Agent "${params.resume}" has no active session to resume.`);
        }
        const inheritedFormat = existing.resultFormat ?? (existing.structuredJson ? "structured" : "text");
        if (params.result_format && params.result_format !== inheritedFormat) {
          throw new Error(`Cannot switch result_format on resume (${inheritedFormat} to ${params.result_format}). Start a new agent to change its output contract.`);
        }
        if (existing.status === "running" || existing.status === "queued") {
          return textResult2(`Agent "${params.resume}" is still ${existing.status} \u2014 it can only be resumed once its current run finishes.
Use steer_subagent to send it a message mid-run, or get_subagent_result to wait for it.`);
        }
        if (existing.runSettled === false) {
          throw new Error(`Agent "${params.resume}" is still running, queued, or settling. Resume only after the previous run and cleanup have fully settled.`);
        }
        if (runInBackground) {
          const id = existing.id;
          const record3 = await startBackgroundResume(ctx, existing, delegatedPrompt, {
            outputTranscript,
            maxTurns: effectiveMaxTurns,
            toolCallId
          });
          if (!record3) {
            return textResult2(`Failed to resume agent "${params.resume}".`);
          }
          if (coordinationEnabled) coordinator.register(record3, assignmentInput(params));
          const isQueued = record3.status === "queued";
          return textResult2(
            `Agent ${isQueued ? "queued" : "resumed"} in background.
Agent ID: ${id}
Type: ${existing.type}
` + (record3.outputFile ? `Output file: ${record3.outputFile}
` : "") + (isQueued ? `Position: queued (max ${manager.getMaxConcurrent()} concurrent)
` : "") + (record3.assignment ? `
Resumed task registered (run=${record3.assignment.runVersion}, required=${record3.assignment.required}); next request waits unless independent_work was declared. No extra completion follow-up.
` : `
You will be notified when this agent completes.
`) + `Use get_subagent_result for a summary, view:evidence for references, or view:full for original output.`,
            { ...detailBaseFor(record3), toolUses: record3.toolUses, tokens: "", durationMs: 0, status: "background", agentId: id }
          );
        }
        const record2 = await manager.resume(params.resume, params.prompt, signal);
        if (!record2) {
          return textResult2(`Failed to resume agent "${params.resume}".`);
        }
        if (record2.status === "error") {
          return textResult2(record2.structuredJson ? renderAgentResult(record2, "full") : `Agent failed: ${record2.error}${partialOutputSuffix(record2)}`, buildDetails(detailBaseFor(record2), record2));
        }
        return textResult2(
          record2.structuredJson ? renderAgentResult(record2, "full") : record2.result?.trim() || "No output.",
          buildDetails(detailBaseFor(record2), record2)
        );
      }
      if (runInBackground) {
        const { state: bgState, callbacks: bgCallbacks } = createActivityTracker(effectiveMaxTurns);
        let id;
        const origBgOnSession = bgCallbacks.onSessionCreated;
        bgCallbacks.onSessionCreated = (session) => {
          origBgOnSession(session);
          const rec = manager.getRecord(id);
          if (rec?.outputFile) {
            rec.outputCleanup = streamToOutputFile(session, rec.outputFile, id, ctx.cwd);
          }
        };
        id = manager.spawn(pi, ctx, subagentType, delegatedPrompt, {
          description: params.description,
          name: params.name,
          model,
          maxTurns: effectiveMaxTurns,
          isolated,
          inheritContext,
          thinkingLevel: thinking,
          isBackground: true,
          structuredOutput: coordinationEnabled && params.result_format !== "text" ? compiledResultReport : void 0,
          isolation,
          invocation: agentInvocation,
          rootSessionId: ctx.sessionManager.getSessionId(),
          ...bgCallbacks
        });
        const joinMode = resolveJoinMode(defaultJoinMode, true);
        const record2 = manager.getRecord(id);
        if (record2 && coordinationEnabled) coordinator.register(record2, assignmentInput(params));
        if (record2 && joinMode) {
          record2.joinMode = joinMode;
          record2.toolCallId = toolCallId;
          attachTranscript(record2, id);
        }
        try {
          await manager.awaitStartup(id);
        } catch (error) {
          if (record2?.assignment) coordinator.consumeRecord(record2);
          throw error;
        }
        if (record2?.assignment || joinMode == null || joinMode === "async") {
        } else {
          currentBatchAgents.push({ id, joinMode });
          if (batchFinalizeTimer) clearTimeout(batchFinalizeTimer);
          batchFinalizeTimer = setTimeout(finalizeBatch, 100);
        }
        agentActivity.set(id, bgState);
        widget.ensureTimer();
        widget.update();
        fleet.ensureTimer();
        fleet.update();
        pi.events.emit("subagents:created", {
          id,
          type: subagentType,
          description: params.description,
          isBackground: true
        });
        const isQueued = record2?.status === "queued";
        return textResult2(
          `${fallbackNote}Agent ${isQueued ? "queued" : "started"} in background.
Agent ID: ${id}
Type: ${displayName}
Description: ${params.description}
` + (record2?.outputFile ? `Output file: ${record2.outputFile}
` : "") + (isQueued ? `Position: queued (max ${manager.getMaxConcurrent()} concurrent)
` : "") + (record2?.assignment ? `
Task registered (${record2.assignment.taskKey}, required=${record2.assignment.required}). ${params.independent_work?.length ? "One independent parent batch authorized; then wait." : "The next model request waits for required results and adopts them."} No extra completion follow-up.
` : `
You will be notified when this agent completes.
`) + `Use get_subagent_result for results, subagent_tasks for coordination, or steer_subagent for messages.
Do not duplicate this agent's work.`,
          { ...detailBaseFor(record2), toolUses: 0, tokens: "", durationMs: 0, status: "background", agentId: id }
        );
      }
      let spinnerFrame = 0;
      const startedAt = Date.now();
      let fgId;
      let queuedAhead;
      const streamUpdate = () => {
        const fgRecord = fgId ? manager.getRecord(fgId) : void 0;
        const details2 = {
          ...detailBaseFor(fgRecord),
          toolUses: fgState.toolUses,
          tokens: fgRecord ? formatLifetimeTokens(fgRecord) : "",
          cost: fgRecord ? getLifetimeCost(fgRecord.lifetimeUsage) : 0,
          turnCount: fgState.turnCount,
          maxTurns: fgState.maxTurns,
          durationMs: Date.now() - startedAt,
          // Deliberately still "running" while queued: the renderer routes any
          // status it doesn't know to raw text (see the catch-all below), which
          // would drop the spinner and read as hung. Only the activity line
          // changes — "thinking…" would be a lie for an agent that has not
          // started and may not for minutes.
          status: "running",
          activity: queuedAhead === void 0 ? describeActivity(fgState.activeTools, fgState.responseText) : `queued \u2014 waiting for a foreground slot${queuedAhead > 0 ? ` (${queuedAhead} ahead)` : ""}`,
          spinnerFrame: spinnerFrame % SPINNER.length
        };
        onUpdate?.({
          content: [{ type: "text", text: `${fgState.toolUses} tool uses...` }],
          details: details2
        });
      };
      const { state: fgState, callbacks: fgCallbacks } = createActivityTracker(effectiveMaxTurns, streamUpdate);
      const origOnSession = fgCallbacks.onSessionCreated;
      fgCallbacks.onSessionCreated = (session) => {
        origOnSession(session);
        if (queuedAhead !== void 0) {
          queuedAhead = void 0;
          streamUpdate();
        }
        for (const a of manager.listAgents()) {
          if (a.session === session) {
            fgId = a.id;
            agentActivity.set(a.id, fgState);
            widget.ensureTimer();
            fleet.ensureTimer();
            fleet.update();
            break;
          }
        }
        if (fgId) {
          const rec = manager.getRecord(fgId);
          if (rec?.outputFile) {
            rec.outputCleanup = streamToOutputFile(session, rec.outputFile, fgId, ctx.cwd);
          }
        }
      };
      const spinnerInterval = setInterval(() => {
        spinnerFrame++;
        streamUpdate();
      }, 80);
      streamUpdate();
      let record;
      try {
        const fgResult = await manager.spawnAndWait(pi, ctx, subagentType, params.prompt, {
          description: params.description,
          name: params.name,
          model,
          maxTurns: effectiveMaxTurns,
          isolated,
          inheritContext,
          thinkingLevel: thinking,
          isolation,
          invocation: agentInvocation,
          signal,
          rootSessionId: ctx.sessionManager.getSessionId(),
          // Deliberately does NOT set fgId: that drives agentActivity, the
          // widget and the `finally` cleanup below, none of which should see an
          // agent that has no session and may never get one.
          onQueued: (_id, ahead) => {
            queuedAhead = ahead;
            streamUpdate();
          },
          ...fgCallbacks
        }, (fgAgentId) => {
          const fgRec = manager.getRecord(fgAgentId);
          attachTranscript(fgRec, fgAgentId);
        });
        record = fgResult.record;
      } finally {
        clearInterval(spinnerInterval);
        if (fgId) {
          agentActivity.delete(fgId);
          widget.markFinished(fgId);
          fleet.onAgentFinished(fgId);
        }
      }
      const tokenText = formatLifetimeTokens(record);
      const details = buildDetails(detailBaseFor(record), record, fgState, { tokens: tokenText });
      if (record.status === "error") {
        return textResult2(`${fallbackNote}Agent failed: ${record.error}${partialOutputSuffix(record)}`, details);
      }
      const durationMs = (record.completedAt ?? Date.now()) - record.startedAt;
      const statsParts = [`${record.toolUses} tool uses`];
      if (tokenText) statsParts.push(tokenText);
      if (showCost) {
        const costText = formatCost(getLifetimeCost(record.lifetimeUsage));
        if (costText) statsParts.push(costText);
      }
      return textResult2(
        `${fallbackNote}Agent completed in ${formatMs(durationMs)} (${statsParts.join(", ")})${getForegroundOutcomeNote(record.status)}.

` + (record.result?.trim() || "No output."),
        details
      );
    }
  });
  function withUsageReporting(tool) {
    return {
      ...tool,
      execute: async (toolCallId, ...rest) => {
        const result = await tool.execute(toolCallId, ...rest);
        if (!reportUsage || !toolCallId) return result;
        const usage = pendingUsage.drain();
        return usage ? { ...result, usage } : result;
      }
    };
  }
  function registerToolReportingUsage(tool) {
    pi.registerTool(withUsageReporting(tool));
  }
  const registeredAgentTool = withUsageReporting(agentTool);
  pi.registerTool(registeredAgentTool);
  activityProbe = () => !closed && (manager.hasRunning() || pendingResumes > 0 || pendingNudges.size > 0 || batchFinalizeTimer !== void 0 || manager.listAgents().some((record) => !record.resultConsumed && groupJoin.isGrouped(record.id)) || scheduler.list().some((job) => job.enabled && scheduler.getNextRun(job.id) !== void 0));
  registerToolReportingUsage((0, import_pi_coding_agent15.defineTool)({
    name: SUBAGENT_TOOL_NAMES.GET_RESULT,
    label: "Get Agent Result",
    description: "Retrieve a background agent result. Default view summary contains conclusion and uncertainties, not its whole investigation. Use view:evidence for file/line/input-version references, view:full for original output, or verbose:true for the full transcript. Shape validation does not verify the facts.",
    promptSnippet: "Check status and retrieve results from a background agent",
    parameters: Type.Object({
      agent_id: Type.String({
        description: "The agent ID to check. The agent's handle also works \u2014 its `name` if you gave it one, otherwise its type (`explore`, `explore-2`)."
      }),
      wait: Type.Optional(
        Type.Boolean({
          description: "If true, wait for the agent to complete before returning. Default: false."
        })
      ),
      verbose: Type.Optional(
        Type.Boolean({
          description: "If true, include the agent's full conversation (messages + tool calls) and full result. Default: false."
        })
      ),
      view: Type.Optional(Type.Union([Type.Literal("summary"), Type.Literal("evidence"), Type.Literal("full")], { description: "Default summary; evidence for targeted verification; full for original result." }))
    }),
    execute: async (_toolCallId, params, signal, _onUpdate, _ctx) => {
      const record = resolveAgentRef(params.agent_id);
      if (!record || !isTopLevelAgent(record)) {
        return textResult2(`Agent not found: "${params.agent_id}". It may have been cleaned up.`);
      }
      if (params.wait && (record.status === "running" || record.status === "queued" || record.runSettled === false)) {
        while (record.status === "queued") {
          await abortable(
            new Promise((resolve3) => setTimeout(resolve3, QUEUE_WAIT_POLL_MS)),
            signal
          );
        }
        if (record.promise) await abortable(record.promise, signal);
      }
      const displayName = getDisplayName(record.type);
      const duration = formatDuration(record.startedAt, record.completedAt);
      const tokens = formatLifetimeTokens(record);
      const contextPercent = getSessionContextPercent(record.session);
      const statsParts = [`Tool uses: ${record.toolUses}`];
      if (tokens) statsParts.push(tokens);
      if (showCost) {
        const costText = formatCost(getLifetimeCost(record.lifetimeUsage));
        if (costText) statsParts.push(`Cost: ${costText}`);
      }
      if (contextPercent !== null) statsParts.push(`Context: ${Math.round(contextPercent)}%`);
      if (record.compactionCount) statsParts.push(`Compactions: ${record.compactionCount}`);
      statsParts.push(`Duration: ${duration}`);
      let output = `Agent: ${record.id}
Type: ${displayName} | Status: ${record.status}${getStatusNote(record.status)} | ${statsParts.join(" | ")}
Description: ${record.description}

`;
      const view = params.verbose ? "full" : params.view ?? "summary";
      if (!["summary", "evidence", "full"].includes(view)) throw new Error("Invalid result view");
      if (record.status === "running" || record.status === "queued" || record.runSettled === false && record.status !== "stopped") {
        output += "Agent is still running, queued, or settling. Use wait: true.";
      } else {
        output += renderAgentResult(record, view);
        if (record.assignment) output += `
Task: ${record.assignment.taskKey}; run: ${record.assignment.runVersion}; input version: ${record.assignment.inputVersion ?? "unspecified"}; delivery: ${record.assignment.delivery}.`;
      }
      if (record.runSettled === false && record.status === "stopped") output += "\nStopped, but provider/cleanup is still settling. wait:true is required before resume.";
      if (params.verbose && record.session) {
        const conversation = getAgentConversation(record.session, { full: true });
        if (conversation) {
          output += `

--- Agent Conversation ---
${conversation}`;
        }
      }
      if (record.status !== "running" && record.status !== "queued" && (record.runSettled !== false || record.status === "stopped")) {
        coordinator.consumeRecord(record);
        cancelNudge(record.id);
      }
      return textResult2(output);
    }
  }));
  registerToolReportingUsage((0, import_pi_coding_agent15.defineTool)({
    name: SUBAGENT_TOOL_NAMES.TASKS,
    label: "Subagent Tasks",
    description: "Control Desktop delegated work: independent authorizes one genuinely independent parent request/tool batch; wait revokes that allowance; finish explicitly closes a task only after required results were adopted. Does not stop children or clear user queues.",
    parameters: Type.Object({
      action: Type.Union([Type.Literal("independent"), Type.Literal("wait"), Type.Literal("finish")]),
      work: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 300 }), { minItems: 1, maxItems: 8 }))
    }),
    execute: async (_id, params) => {
      if (!coordinationEnabled) throw new Error("Request coordination is unavailable in this host; use get_subagent_result with wait:true.");
      if (params.action === "independent") coordinator.allowIndependent(params.work ?? []);
      else if (params.action === "wait") coordinator.requireWait();
      else if (params.action === "finish") coordinator.finish();
      else throw new Error("Unknown coordination action");
      return textResult2(coordinator.snapshot() || "No outstanding delegated tasks.");
    }
  }));
  registerToolReportingUsage((0, import_pi_coding_agent15.defineTool)({
    name: SUBAGENT_TOOL_NAMES.STEER,
    label: "Steer Agent",
    description: "Send a steering message to a running agent. The message will interrupt the agent after its current tool execution and be injected into its conversation, allowing you to redirect its work mid-run. Only works on running agents.",
    promptSnippet: "Send a steering message to redirect a running background agent",
    parameters: Type.Object({
      agent_id: Type.String({
        description: "The agent ID to steer (must be currently running). The agent's handle also works \u2014 its `name` if you gave it one, otherwise its type (`explore`, `explore-2`)."
      }),
      message: Type.String({
        description: "The steering message to send. This will appear as a user message in the agent's conversation."
      })
    }),
    execute: async (_toolCallId, params, _signal, _onUpdate, _ctx) => {
      const record = resolveAgentRef(params.agent_id);
      if (!record || !isTopLevelAgent(record)) {
        return textResult2(`Agent not found: "${params.agent_id}". It may have been cleaned up.`);
      }
      if (record.status !== "running") {
        return textResult2(`Agent "${params.agent_id}" is not running (status: ${record.status}). Cannot steer a non-running agent.`);
      }
      if (!record.session) {
        if (!record.pendingSteers) record.pendingSteers = [];
        record.pendingSteers.push(params.message);
        pi.events.emit("subagents:steered", { id: record.id, message: params.message });
        return textResult2(`Steering message queued for agent ${record.id}. It will be delivered once the session initializes.`);
      }
      try {
        await steerAgent(record.session, params.message);
        pi.events.emit("subagents:steered", { id: record.id, message: params.message });
        const tokens = formatLifetimeTokens(record);
        const contextPercent = getSessionContextPercent(record.session);
        const stateParts = [];
        if (tokens) stateParts.push(tokens);
        if (showCost) {
          const costText = formatCost(getLifetimeCost(record.lifetimeUsage));
          if (costText) stateParts.push(costText);
        }
        stateParts.push(`${record.toolUses} tool ${record.toolUses === 1 ? "use" : "uses"}`);
        if (contextPercent !== null) stateParts.push(`context ${Math.round(contextPercent)}% full`);
        if (record.compactionCount) stateParts.push(`${record.compactionCount} compaction${record.compactionCount === 1 ? "" : "s"}`);
        return textResult2(
          `Steering message sent to agent ${record.id}. The agent will process it after its current tool execution.
Current state: ${stateParts.join(" \xB7 ")}`
        );
      } catch (err) {
        return textResult2(`Failed to steer agent: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }));
  function getModelLabel(type, registry) {
    const cfg = getAgentConfig(type);
    if (!cfg?.model) return "inherit";
    const label = getModelLabelFromConfig(cfg.model);
    if (!registry) return label;
    const resolved = resolveModel(cfg.model, registry);
    if (typeof resolved === "string") return `${label} (unavailable, fallback: inherit)`;
    const resolvedFull = `${resolved.provider}/${resolved.id}`;
    const norm = (s2) => s2.toLowerCase().replace(/\./g, "-").replace(/-\d{8}$/, "");
    if (norm(cfg.model) === norm(resolvedFull)) return label;
    return `${label} (\u2192 ${resolvedFull.replace(/-\d{8}$/, "")})`;
  }
  async function showAgentsMenu(ctx) {
    reloadCustomAgents();
    const allNames = getAllTypes();
    const options = [];
    const agents2 = manager.listAgents().filter(isTopLevelAgent);
    if (agents2.length > 0) {
      const running = agents2.filter((a) => a.status === "running" || a.status === "queued").length;
      const done = agents2.filter((a) => a.status === "completed" || a.status === "steered").length;
      options.push(`Running agents (${agents2.length}) \u2014 ${running} running, ${done} done`);
    }
    if (allNames.length > 0) {
      options.push(`Agent types (${allNames.length})`);
    }
    if (scheduler.isActive()) {
      const jobCount = scheduler.list().length;
      options.push(`Scheduled jobs (${jobCount})`);
    }
    options.push("Create new agent");
    options.push("Settings");
    const noAgentsMsg = allNames.length === 0 && agents2.length === 0 ? "No agents found. Create specialized subagents that can be delegated to.\n\nEach subagent has its own context window, custom system prompt, and specific tools.\n\nTry creating: Code Reviewer, Security Auditor, Test Writer, or Documentation Writer.\n\n" : "";
    if (noAgentsMsg) {
      ctx.ui.notify(noAgentsMsg, "info");
    }
    const choice = await ctx.ui.select("Agents", options);
    if (!choice) return;
    if (choice.startsWith("Running agents (")) {
      await showRunningAgents(ctx);
      await showAgentsMenu(ctx);
    } else if (choice.startsWith("Agent types (")) {
      await showAllAgentsList(ctx);
      await showAgentsMenu(ctx);
    } else if (choice.startsWith("Scheduled jobs (")) {
      await showSchedulesMenu(ctx, scheduler);
      await showAgentsMenu(ctx);
    } else if (choice === "Create new agent") {
      await showCreateWizard(ctx);
    } else if (choice === "Settings") {
      await showSettings(ctx);
      await showAgentsMenu(ctx);
    }
  }
  async function showAllAgentsList(ctx) {
    const allNames = getAllTypes();
    if (allNames.length === 0) {
      ctx.ui.notify("No agents.", "info");
      return;
    }
    const sourceIndicator = (cfg) => {
      const disabled = cfg?.enabled === false;
      if (cfg?.source === "project") return disabled ? "\u2715\u2022 " : "\u2022  ";
      if (cfg?.source === "global") return disabled ? "\u2715\u25E6 " : "\u25E6  ";
      if (disabled) return "\u2715  ";
      return "   ";
    };
    const items = allNames.map((name) => {
      const cfg = getAgentConfig(name);
      const disabled = cfg?.enabled === false;
      const model = getModelLabel(name, ctx.modelRegistry);
      return {
        id: name,
        label: `${sourceIndicator(cfg)}${name}`,
        currentValue: model,
        description: disabled ? "(disabled)" : cfg?.description ?? name,
        // Single-value list so Enter "activates" the row (fires onChange with the
        // agent's id) without offering anything to actually cycle.
        values: [model]
      };
    });
    const hasCustom = allNames.some((n) => {
      const c = getAgentConfig(n);
      return c && !c.isDefault && c.enabled !== false;
    });
    const hasDisabled = allNames.some((n) => getAgentConfig(n)?.enabled === false);
    const legendParts = [];
    if (hasCustom) legendParts.push("\u2022 = project  \u25E6 = global");
    if (hasDisabled) legendParts.push("\u2715 = disabled");
    const selected = await ctx.ui.custom((_tui, _theme, _kb, done) => {
      const slTheme = (0, import_pi_coding_agent15.getSettingsListTheme)();
      const list = new import_pi_tui5.SettingsList(
        items,
        Math.min(items.length, 12),
        slTheme,
        (id) => done(id),
        // Enter/Space on a row → return that agent's name
        () => done(void 0)
        // Esc → cancel
      );
      const container = new import_pi_tui5.Container();
      container.addChild(new import_pi_tui5.Text("Agent types", 0, 0));
      if (legendParts.length) container.addChild(new import_pi_tui5.Text(slTheme.hint(legendParts.join("  ")), 0, 0));
      container.addChild(new import_pi_tui5.Spacer(1));
      container.addChild(list);
      return {
        render: (w2) => container.render(w2),
        invalidate: () => container.invalidate(),
        handleInput: (data) => list.handleInput?.(data)
      };
    });
    if (selected && getAgentConfig(selected)) {
      await showAgentDetail(ctx, selected);
      await showAllAgentsList(ctx);
    }
  }
  async function showRunningAgents(ctx) {
    const agents2 = manager.listAgents().filter(isTopLevelAgent);
    if (agents2.length === 0) {
      ctx.ui.notify("No agents.", "info");
      return;
    }
    const record = await selectItem(ctx.ui, "Running agents", agents2, (a) => {
      const dn = getDisplayName(a.type);
      const dur = formatDuration(a.startedAt, a.completedAt);
      return `${dn} (${a.description}) \xB7 ${a.toolUses} tools \xB7 ${a.status} \xB7 ${dur}`;
    });
    if (!record) return;
    await viewAgentConversation(ctx, record);
    await showRunningAgents(ctx);
  }
  async function viewAgentConversation(ctx, record) {
    if (!record.session) {
      ctx.ui.notify(`Agent is ${record.status === "queued" ? "queued" : "expired"} \u2014 no session available.`, "info");
      return;
    }
    const { ConversationViewer: ConversationViewer2, VIEWPORT_HEIGHT_PCT: VIEWPORT_HEIGHT_PCT2 } = await Promise.resolve().then(() => (init_conversation_viewer(), conversation_viewer_exports));
    const session = record.session;
    const activity = agentActivity.get(record.id);
    await ctx.ui.custom(
      (tui, theme, keybindings, done) => {
        return new ConversationViewer2(tui, session, record, activity, theme, done, () => {
          if (manager.abort(record.id)) {
            ctx.ui.notify(`Stopped "${record.description}".`, "info");
          }
        }, keybindings, (message) => manager.steer(record.id, message), showCost, getViewerMarkdown, (mode) => chooseViewerMarkdown(mode, ctx));
      },
      {
        overlay: true,
        overlayOptions: { anchor: "center", width: "90%", maxHeight: `${VIEWPORT_HEIGHT_PCT2}%` }
      }
    );
  }
  async function showAgentDetail(ctx, name) {
    const cfg = getAgentConfig(name);
    if (!cfg) {
      ctx.ui.notify(`Agent config not found for "${name}".`, "warning");
      return;
    }
    const file = locateAgentFile(name, cfg.sourcePath);
    const isDefault = cfg.isDefault === true;
    const disabled = cfg.enabled === false;
    let menuOptions;
    if (disabled && file) {
      menuOptions = isDefault ? ["Enable", "Edit", "Reset to default", "Delete", "Back"] : ["Enable", "Edit", "Delete", "Back"];
    } else if (isDefault && !file) {
      menuOptions = ["Eject (export as .md)", "Disable", "Back"];
    } else if (isDefault && file) {
      menuOptions = ["Edit", "Disable", "Reset to default", "Delete", "Back"];
    } else {
      menuOptions = ["Edit", "Disable", "Delete", "Back"];
    }
    const choice = await ctx.ui.select(name, menuOptions);
    if (!choice || choice === "Back") return;
    if (choice === "Edit" && file) {
      const content = (0, import_node_fs13.readFileSync)(file.path, "utf-8");
      const edited = await ctx.ui.editor(`Edit ${name}`, content);
      if (edited !== void 0 && edited !== content) {
        const { writeFileSync: writeFileSync4 } = await import("node:fs");
        writeFileSync4(file.path, edited, "utf-8");
        reloadCustomAgents();
        ctx.ui.notify(`Updated ${file.path}`, "info");
      }
    } else if (choice === "Delete") {
      if (file) {
        const confirmed = await ctx.ui.confirm("Delete agent", `Delete ${name} from ${file.location} (${file.path})?`);
        if (confirmed) {
          (0, import_node_fs13.unlinkSync)(file.path);
          reloadCustomAgents();
          ctx.ui.notify(`Deleted ${file.path}`, "info");
        }
      }
    } else if (choice === "Reset to default" && file) {
      const confirmed = await ctx.ui.confirm("Reset to default", `Delete override ${file.path} and restore embedded default?`);
      if (confirmed) {
        (0, import_node_fs13.unlinkSync)(file.path);
        reloadCustomAgents();
        ctx.ui.notify(`Restored default ${name}`, "info");
      }
    } else if (choice.startsWith("Eject")) {
      await ejectAgent(ctx, name, cfg);
    } else if (choice === "Disable") {
      await disableAgent(ctx, name);
    } else if (choice === "Enable") {
      await enableAgent(ctx, name);
    }
  }
  async function ejectAgent(ctx, name, cfg) {
    const location = await ctx.ui.select("Choose location", [
      "Project (.pi/agents/)",
      `Personal (${personalAgentsDir()})`
    ]);
    if (!location) return;
    const targetDir = location.startsWith("Project") ? projectAgentsDir() : personalAgentsDir();
    (0, import_node_fs13.mkdirSync)(targetDir, { recursive: true });
    const targetPath = (0, import_node_path14.join)(targetDir, `${name}.md`);
    if ((0, import_node_fs13.existsSync)(targetPath)) {
      const overwrite = await ctx.ui.confirm("Overwrite", `${targetPath} already exists. Overwrite?`);
      if (!overwrite) return;
    }
    const content = serializeAgentFile(cfg);
    const { writeFileSync: writeFileSync4 } = await import("node:fs");
    writeFileSync4(targetPath, content, "utf-8");
    reloadCustomAgents();
    ctx.ui.notify(`Ejected ${name} to ${targetPath}`, "info");
  }
  async function disableAgent(ctx, name) {
    const file = locateAgentFile(name, getAgentConfig(name)?.sourcePath);
    if (file) {
      const content = (0, import_node_fs13.readFileSync)(file.path, "utf-8");
      const { content: updated, outcome } = disableInContent(content);
      if (outcome === "already-disabled") {
        ctx.ui.notify(`${name} is already disabled.`, "info");
        return;
      }
      if (outcome === "no-frontmatter") {
        ctx.ui.notify(`Cannot disable ${name}: ${file.path} has no frontmatter block.`, "error");
        return;
      }
      const { writeFileSync: writeFileSync5 } = await import("node:fs");
      writeFileSync5(file.path, updated, "utf-8");
      reloadCustomAgents();
      ctx.ui.notify(`Disabled ${name} (${file.path})`, "info");
      return;
    }
    const location = await ctx.ui.select("Choose location", [
      "Project (.pi/agents/)",
      `Personal (${personalAgentsDir()})`
    ]);
    if (!location) return;
    const targetDir = location.startsWith("Project") ? projectAgentsDir() : personalAgentsDir();
    (0, import_node_fs13.mkdirSync)(targetDir, { recursive: true });
    const targetPath = (0, import_node_path14.join)(targetDir, `${name}.md`);
    const { writeFileSync: writeFileSync4 } = await import("node:fs");
    writeFileSync4(targetPath, "---\nenabled: false\n---\n", "utf-8");
    reloadCustomAgents();
    ctx.ui.notify(`Disabled ${name} (${targetPath})`, "info");
  }
  async function enableAgent(ctx, name) {
    const file = locateAgentFile(name, getAgentConfig(name)?.sourcePath);
    if (!file) return;
    const content = (0, import_node_fs13.readFileSync)(file.path, "utf-8");
    const { content: updated, changed } = enableInContent(content);
    if (!changed && !isEmptyStub(updated)) {
      ctx.ui.notify(`${name} is not disabled in ${file.path}.`, "info");
      return;
    }
    const { writeFileSync: writeFileSync4 } = await import("node:fs");
    if (isEmptyStub(updated)) {
      (0, import_node_fs13.unlinkSync)(file.path);
      reloadCustomAgents();
      ctx.ui.notify(`Enabled ${name} (removed ${file.path})`, "info");
    } else {
      writeFileSync4(file.path, updated, "utf-8");
      reloadCustomAgents();
      ctx.ui.notify(`Enabled ${name} (${file.path})`, "info");
    }
  }
  async function showCreateWizard(ctx) {
    const location = await ctx.ui.select("Choose location", [
      "Project (.pi/agents/)",
      `Personal (${personalAgentsDir()})`
    ]);
    if (!location) return;
    const targetDir = location.startsWith("Project") ? projectAgentsDir() : personalAgentsDir();
    const method = await ctx.ui.select("Creation method", [
      "Generate with Claude (recommended)",
      "Manual configuration"
    ]);
    if (!method) return;
    if (method.startsWith("Generate")) {
      await showGenerateWizard(ctx, targetDir);
    } else {
      await showManualWizard(ctx, targetDir);
    }
  }
  async function showGenerateWizard(ctx, targetDir) {
    const description = await ctx.ui.input("Describe what this agent should do");
    if (!description) return;
    const name = await ctx.ui.input("Agent name (filename, no spaces)");
    if (!name) return;
    (0, import_node_fs13.mkdirSync)(targetDir, { recursive: true });
    const targetPath = (0, import_node_path14.join)(targetDir, `${name}.md`);
    if ((0, import_node_fs13.existsSync)(targetPath)) {
      const overwrite = await ctx.ui.confirm("Overwrite", `${targetPath} already exists. Overwrite?`);
      if (!overwrite) return;
    }
    ctx.ui.notify("Generating agent definition...", "info");
    const generatePrompt = `Create a custom pi sub-agent definition file based on this description: "${description}"

Write a markdown file to: ${targetPath}

The file format is a markdown file with YAML frontmatter and a system prompt body:

\`\`\`markdown
---
description: <one-line description shown in UI>
color: <optional agent name badge color: red, blue, green, yellow, purple, orange, pink, cyan, an Agency Agents alias, or quoted "#RRGGBB">
tools: <comma-separated built-in tools: read, bash, edit, write, grep, find, ls. Use "none" for no tools. Omit for all tools>
model: <optional model as "provider/modelId", e.g. "anthropic/claude-haiku-4-5". Omit to inherit parent model>
thinking: <optional thinking level: ${THINKING_LEVELS.join(", ")}. Omit to inherit>
max_turns: <optional max agentic turns. 0 or omit for unlimited (default)>
prompt_mode: <"replace" (body IS the full system prompt) or "append" (body is appended to default prompt). Default: replace>
extensions: <true (inherit all MCP/extension tools), false (none), or comma-separated names. Default: true>
skills: <true (inherit all), false (none), or comma-separated skill names to preload into prompt. Default: true>
disallowed_tools: <comma-separated tool names to block, even if otherwise available. Omit for none>
inherit_context: <true to fork parent conversation into agent so it sees chat history. Default: false>
run_in_background: <pin this agent to background (true) or foreground (false). Omit to follow the backgroundByDefault setting, which is background>
output_transcript: <false to write no transcript file or path for this agent. Independent of persist_session. Default: true>
isolated: <true for no extension/MCP tools, only built-in tools. Default: false>
memory: <"user" (global), "project" (per-project), or "local" (gitignored per-project) for persistent memory. Omit for none>${// Offering the field on a project that turned worktrees off would bake a
    // request that is refused at spawn time into a file that outlives the
    // session — the #231 pathology (models fill the fields they are shown)
    // one layer up. Built per invocation, so this read is live.
    isWorktreeIsolationEnabled() ? `
isolation: <"worktree" to run in isolated git worktree; "off" to refuse one even when the caller asks. Omit for normal>` : ""}
---

<system prompt body \u2014 instructions for the agent>
\`\`\`

Guidelines for choosing settings:
- For read-only tasks (review, analysis): tools: read, bash, grep, find, ls
- For code modification tasks: include edit, write
- Use prompt_mode: append if the agent should keep the default system prompt and add specialization on top
- Use prompt_mode: replace for fully custom agents with their own personality/instructions
- Set inherit_context: true if the agent needs to know what was discussed in the parent conversation
- Set isolated: true if the agent should NOT have access to MCP servers or other extensions
- Set output_transcript: false to skip writing this agent's transcript; this alone doesn't keep the run off disk (persist_session, isolation: worktree commits, and memory still write) \u2014 set those too if that's the goal
- Only include frontmatter fields that differ from defaults \u2014 omit fields where the default is fine

Write the file using the write tool. Only write the file, nothing else.`;
    const { record } = await manager.spawnAndWait(pi, ctx, "work", generatePrompt, {
      description: `Generate ${name} agent`,
      maxTurns: 5,
      // Exempt from maxConcurrentForeground. This runs from a modal wizard, not
      // a tool call: it passes no signal, and Esc in `ctx.ui` never reaches the
      // manager — so a user waiting behind a full pool would have no way to
      // cancel at all. It is also one human action that cannot fan out, which
      // is what the limit exists to bound. It still counts once started.
      bypassQueue: true
    });
    if (record.status === "error") {
      ctx.ui.notify(`Generation failed: ${record.error}`, "warning");
      return;
    }
    reloadCustomAgents();
    if ((0, import_node_fs13.existsSync)(targetPath)) {
      ctx.ui.notify(`Created ${targetPath}`, "info");
    } else {
      ctx.ui.notify("Agent generation completed but file was not created. Check the agent output.", "warning");
    }
  }
  async function showManualWizard(ctx, targetDir) {
    const name = await ctx.ui.input("Agent name (filename, no spaces)");
    if (!name) return;
    const description = await ctx.ui.input("Description (one line)");
    if (!description) return;
    const toolChoice = await ctx.ui.select("Tools", ["all", "none", "read-only (read, bash, grep, find, ls)", "custom..."]);
    if (!toolChoice) return;
    let tools;
    if (toolChoice === "all") {
      tools = BUILTIN_TOOL_NAMES.join(", ");
    } else if (toolChoice === "none") {
      tools = "none";
    } else if (toolChoice.startsWith("read-only")) {
      tools = "read, bash, grep, find, ls";
    } else {
      const customTools = await ctx.ui.input("Tools (comma-separated)", BUILTIN_TOOL_NAMES.join(", "));
      if (!customTools) return;
      tools = customTools;
    }
    const modelChoice = await ctx.ui.select("Model", [
      "inherit (parent model)",
      "haiku",
      "sonnet",
      "opus",
      "custom..."
    ]);
    if (!modelChoice) return;
    let model;
    if (modelChoice === "haiku") model = "anthropic/claude-haiku-4-5";
    else if (modelChoice === "sonnet") model = "anthropic/claude-sonnet-4-6";
    else if (modelChoice === "opus") model = "anthropic/claude-opus-4-6";
    else if (modelChoice === "custom...") {
      model = await ctx.ui.input("Model (provider/modelId)") || void 0;
    }
    const thinkingChoice = await ctx.ui.select("Thinking level", ["inherit", ...THINKING_LEVELS]);
    if (!thinkingChoice) return;
    const systemPrompt = await ctx.ui.editor("System prompt", "");
    if (systemPrompt === void 0) return;
    const content = buildNewAgentFile({
      description,
      tools,
      model,
      thinking: thinkingChoice === "inherit" ? void 0 : thinkingChoice,
      systemPrompt
    });
    (0, import_node_fs13.mkdirSync)(targetDir, { recursive: true });
    const targetPath = (0, import_node_path14.join)(targetDir, `${name}.md`);
    if ((0, import_node_fs13.existsSync)(targetPath)) {
      const overwrite = await ctx.ui.confirm("Overwrite", `${targetPath} already exists. Overwrite?`);
      if (!overwrite) return;
    }
    const { writeFileSync: writeFileSync4 } = await import("node:fs");
    writeFileSync4(targetPath, content, "utf-8");
    reloadCustomAgents();
    ctx.ui.notify(`Created ${targetPath}`, "info");
  }
  function snapshotSettings() {
    return {
      maxConcurrent: manager.getMaxConcurrent(),
      // 0 = unlimited, and the default — see SubagentsSettings.
      maxConcurrentForeground: manager.getMaxConcurrentForeground(),
      // 0 = unlimited — per SubagentsSettings.defaultMaxTurns docstring and
      // normalizeMaxTurns() in agent-runner.ts (which maps 0 → undefined).
      defaultMaxTurns: getDefaultMaxTurns() ?? 0,
      graceTurns: getGraceTurns(),
      defaultJoinMode: getDefaultJoinMode(),
      backgroundByDefault: getBackgroundByDefault(),
      schedulingEnabled: isSchedulingEnabled(),
      scopeModels: isScopeModelsEnabled(),
      strictAgentFiles,
      disableDefaultAgents: isDefaultsDisabled(),
      toolDescriptionMode: getToolDescriptionMode(),
      fleetView: isFleetViewEnabled(),
      agentMentions: getAgentMentionMode(),
      rememberAgents: getRememberAgents(),
      widgetMode: getWidgetMode(),
      outputTranscript: getOutputTranscriptDefault(),
      worktreeIsolation: isWorktreeIsolationEnabled(),
      maxSubagentDepth: getMaxSubagentDepth(),
      // Preserve the implicit fallback so an explicit override can be cleared.
      fallbackSubagent: getFallbackSubagent(),
      reportUsage: isReportUsageEnabled(),
      showCost: isShowCostEnabled(),
      showModel: isShowModelEnabled(),
      viewerMarkdown: getViewerMarkdown()
    };
  }
  const _settingsSnapshotIsComplete = true;
  void _settingsSnapshotIsComplete;
  let settingsBaseline = snapshotSettings();
  pi.on("session_start", () => {
    settingsBaseline = snapshotSettings();
  });
  function persistSnapshot(changeMsg) {
    const snapshot = snapshotSettings();
    const result = saveAndEmitChanged2(
      snapshot,
      changeMsg,
      (event, payload) => pi.events.emit(event, payload),
      desktopCwd(),
      settingsBaseline
    );
    if (result.level === "info") settingsBaseline = snapshot;
    return result;
  }
  const NUMERIC_IDS = /* @__PURE__ */ new Set([
    "maxConcurrent",
    "maxConcurrentForeground",
    "defaultMaxTurns",
    "graceTurns",
    "maxSubagentDepth"
  ]);
  async function showSettings(ctx) {
    function buildItems() {
      const mc = manager.getMaxConcurrent();
      const mcf = manager.getMaxConcurrentForeground();
      const dmt = getDefaultMaxTurns() ?? 0;
      const gt = getGraceTurns();
      const msd = getMaxSubagentDepth();
      const fallbackValue = getFallbackSubagent() ?? "work";
      const fallbackValues = [.../* @__PURE__ */ new Set([...getAvailableTypes(), NO_FALLBACK])];
      return [
        {
          id: "maxConcurrent",
          label: "Max concurrency",
          description: "Max concurrent background agents (Enter to type)",
          currentValue: String(mc),
          values: [String(mc)]
        },
        {
          id: "maxConcurrentForeground",
          label: "Max foreground concurrency",
          description: "Max concurrent foreground (blocking) agents (0 = unlimited, Enter to type)",
          currentValue: String(mcf),
          values: [String(mcf)]
        },
        {
          id: "defaultMaxTurns",
          label: "Default max turns",
          description: "Default max turns before wrap-up (0 = unlimited, Enter to type)",
          currentValue: String(dmt),
          values: [String(dmt)]
        },
        {
          id: "graceTurns",
          label: "Grace turns",
          description: "Grace turns after wrap-up steer (Enter to type)",
          currentValue: String(gt),
          values: [String(gt)]
        },
        {
          id: "maxSubagentDepth",
          label: "Nested depth",
          description: "Hard cap on nested delegation \u2014 main is 0, its subagents 1 (0/1 = nesting off, Enter to type)",
          currentValue: String(msd),
          values: [String(msd)]
        },
        {
          id: "joinMode",
          label: "Join mode",
          description: "Default join mode for background agents",
          currentValue: getDefaultJoinMode(),
          values: ["smart", "async", "group"]
        },
        {
          id: "backgroundByDefault",
          label: "Background by default",
          description: "An Agent call that doesn't say runs detached (off = blocks the turn and returns inline)",
          currentValue: getBackgroundByDefault() ? "on" : "off",
          values: ["on", "off"]
        },
        {
          id: "schedulingEnabled",
          label: "Scheduling",
          description: "Schedule subagent feature (off removes `schedule` param from Agent tool spec on next pi session)",
          currentValue: isSchedulingEnabled() ? "on" : "off",
          values: ["on", "off"]
        },
        {
          id: "scopeModels",
          label: "Scope models",
          description: "Validate subagent models against scoped models (/scoped-models)",
          currentValue: isScopeModelsEnabled() ? "on" : "off",
          values: ["on", "off"]
        },
        {
          id: "strictAgentFiles",
          label: "Strict agent files",
          description: "Fail startup on an unreadable/unparseable agent .md instead of skipping it with a warning",
          currentValue: strictAgentFiles ? "on" : "off",
          values: ["on", "off"]
        },
        {
          id: "disableDefaultAgents",
          label: "Disable defaults",
          description: "Hide all built-in agent presets \u2014 custom agents are unaffected",
          currentValue: isDefaultsDisabled() ? "on" : "off",
          values: ["on", "off"]
        },
        {
          id: "fallbackSubagent",
          label: "Fallback agent",
          description: `Agent used when subagent_type is unknown, disabled, or ambiguous; "${NO_FALLBACK}" rejects the call instead (strict dispatch)`,
          currentValue: fallbackValue,
          values: fallbackValues
        },
        {
          id: "outputTranscript",
          label: "Output transcript",
          description: "Write each subagent's .output transcript by default. A custom agent's output_transcript frontmatter overrides this.",
          currentValue: getOutputTranscriptDefault() ? "on" : "off",
          values: ["on", "off"]
        },
        {
          id: "worktreeIsolation",
          label: "Worktree isolation",
          description: "Allow isolation: worktree to copy the repo. Off refuses worktrees on every path immediately \u2014 for repos where a copy costs too much time or disk \u2014 and drops the `isolation` param from the Agent tool spec on next pi session.",
          currentValue: isWorktreeIsolationEnabled() ? "on" : "off",
          values: ["on", "off"]
        },
        {
          id: "reportUsage",
          label: "Report usage to session",
          description: "Add subagent tokens and cost to this session's own totals, so pi's footer and /cost stop reading a delegating session as nearly free. Reported on the next tool result (agents that finish in the background are counted on the one after). Context-window % is unaffected.",
          currentValue: isReportUsageEnabled() ? "on" : "off",
          values: ["on", "off"]
        },
        {
          id: "showCost",
          label: "Show cost",
          description: "Show an estimated `~$0.0042` beside subagent token counts in the widget, fleet view, results and notifications. Priced by pi from the model's rates \u2014 omitted entirely for a model it has no rates for.",
          currentValue: isShowCostEnabled() ? "on" : "off",
          values: ["on", "off"]
        },
        {
          id: "showModel",
          label: "Show model",
          description: "Name the model driving each agent, and the thinking level it is running at, on the widget's running rows. The Agent tool result and the conversation viewer show the pair either way \u2014 this adds it to the widget, where the row is already dense.",
          currentValue: isShowModelEnabled() ? "on" : "off",
          values: ["on", "off"]
        },
        {
          id: "viewerMarkdown",
          label: "Viewer markdown",
          description: "How much of the conversation viewer renders as Markdown. assistant = assistant text only (default); all = tool results too, for tools that emit Markdown \u2014 accepting that a Markdown pass over a diff or a log eats `#` comments, swallows a `---` line and re-fences indented output; off = everything verbatim. `m` in the viewer cycles the same setting (footer: raw / md / md+).",
          currentValue: getViewerMarkdown(),
          values: ["off", "assistant", "all"]
        },
        {
          id: "fleetView",
          label: "Fleet view",
          description: "Claude Code-style main+subagents list below the editor (\u2193/\u2190 to navigate, Enter to view)",
          currentValue: isFleetViewEnabled() ? "on" : "off",
          values: ["on", "off"]
        },
        {
          id: "agentMentions",
          label: "Agent mentions",
          description: "Route `@handle message` at the prompt to that agent. model = an off-screen clone of this conversation calls the Agent tool, so the agent gets a context-written prompt, a transcript and per-tool detail, and the chat stays clean; direct = started here from your text, no model call. Messaging and resuming are direct either way.",
          currentValue: getAgentMentionMode(),
          values: ["model", "direct", "off"]
        },
        {
          id: "rememberAgents",
          label: "Remember agents",
          description: "Persist subagent sessions so `@handle` can resume one long after it finished (they also appear in /resume)",
          currentValue: getRememberAgents() ? "on" : "off",
          values: ["on", "off"]
        },
        {
          id: "widgetMode",
          label: "Widget",
          description: "Above-editor agent widget: all = every agent; background = hide foreground (they already render inline); off = hide the widget.",
          currentValue: getWidgetMode(),
          values: ["all", "background", "off"]
        },
        {
          id: "toolDescriptionMode",
          label: "Tool description",
          description: "Agent tool description sent to the LLM: full (rich, default), compact (~75% fewer tokens, for small/local models), or custom (.pi/agent-tool-description.md with {{placeholders}})",
          currentValue: getToolDescriptionMode(),
          values: ["full", "compact", "custom"]
        }
      ];
    }
    function applyValue(id, value) {
      if (id === "maxConcurrent") {
        const n = parseInt(value, 10);
        if (n >= 1) {
          manager.setMaxConcurrent(n);
          notifyApplied(ctx, `Max concurrency set to ${n}`);
        }
      } else if (id === "maxConcurrentForeground") {
        const n = parseInt(value, 10);
        if (n >= 0) {
          manager.setMaxConcurrentForeground(n);
          notifyApplied(ctx, n === 0 ? "Max foreground concurrency set to unlimited" : `Max foreground concurrency set to ${n}`);
        }
      } else if (id === "defaultMaxTurns") {
        const n = parseInt(value, 10);
        if (n === 0) {
          setDefaultMaxTurns(void 0);
          notifyApplied(ctx, "Default max turns set to unlimited");
        } else if (n >= 1) {
          setDefaultMaxTurns(n);
          notifyApplied(ctx, `Default max turns set to ${n}`);
        }
      } else if (id === "graceTurns") {
        const n = parseInt(value, 10);
        if (n >= 1) {
          setGraceTurns(n);
          notifyApplied(ctx, `Grace turns set to ${n}`);
        }
      } else if (id === "maxSubagentDepth") {
        const n = parseInt(value, 10);
        if (n >= 0) {
          setMaxSubagentDepth(n);
          notifyApplied(
            ctx,
            n <= 1 ? "Nested delegation disabled" : `Nested depth set to ${n}. Applies to agents started from now on.`
          );
        }
      } else if (id === "joinMode") {
        setDefaultJoinMode(value);
        notifyApplied(ctx, `Default join mode set to ${value}`);
      } else if (id === "backgroundByDefault") {
        const enabled = value === "on";
        setBackgroundByDefault(enabled);
        notifyApplied(
          ctx,
          enabled ? "Agent calls run in the background unless they pass run_in_background: false" : "Agent calls block and return inline unless they pass run_in_background: true"
        );
      } else if (id === "schedulingEnabled") {
        const enabled = value === "on";
        if (enabled === isSchedulingEnabled()) {
          ctx.ui.notify(`Scheduling already ${enabled ? "enabled" : "disabled"}.`, "info");
        } else {
          setSchedulingEnabled(enabled);
          if (!enabled) scheduler.stop();
          notifyApplied(
            ctx,
            `Scheduling ${enabled ? "enabled" : "disabled"}. Tool spec change takes effect on next pi session.`
          );
        }
      } else if (id === "scopeModels") {
        const enabled = value === "on";
        setScopeModelsEnabled(enabled);
        notifyApplied(ctx, `Scope models ${enabled ? "enabled" : "disabled"}`);
      } else if (id === "strictAgentFiles") {
        const enabled = value === "on";
        strictAgentFiles = enabled;
        notifyApplied(ctx, `Strict agent files ${enabled ? "enabled" : "disabled"}. Takes effect on next pi session.`);
      } else if (id === "disableDefaultAgents") {
        const enabled = value === "on";
        setDisableDefaultAgents(enabled);
        notifyApplied(ctx, `Default agents ${enabled ? "disabled" : "enabled"}. Tool spec change takes effect on next pi session.`);
      } else if (id === "fallbackSubagent") {
        setFallbackSubagent(value);
        notifyApplied(
          ctx,
          value === NO_FALLBACK ? "Unknown or disabled agent types will now be rejected" : `Unknown agent types will fall back to ${value}`
        );
      } else if (id === "outputTranscript") {
        const enabled = value === "on";
        setOutputTranscriptDefault(enabled);
        notifyApplied(ctx, `Output transcript ${enabled ? "enabled" : "disabled"} by default`);
      } else if (id === "worktreeIsolation") {
        const enabled = value === "on";
        setWorktreeIsolationEnabled(enabled);
        notifyApplied(
          ctx,
          `Worktree isolation ${enabled ? "enabled" : "disabled"}. Tool parameter updates on next pi session.`
        );
      } else if (id === "toolDescriptionMode") {
        setToolDescriptionMode(value);
        notifyApplied(ctx, `Tool description set to ${value}. Takes effect on next pi session.`);
      } else if (id === "reportUsage") {
        const enabled = value === "on";
        setReportUsage(enabled);
        notifyApplied(
          ctx,
          enabled ? "Subagent usage now counted in this session's totals" : "Subagent usage no longer counted in this session's totals"
        );
      } else if (id === "showCost") {
        const enabled = value === "on";
        setShowCost(enabled);
        notifyApplied(ctx, `Cost display ${enabled ? "enabled" : "disabled"}`);
      } else if (id === "showModel") {
        const enabled = value === "on";
        setShowModel(enabled);
        notifyApplied(ctx, `Model display ${enabled ? "enabled" : "disabled"}`);
      } else if (id === "viewerMarkdown") {
        setViewerMarkdown(value);
        notifyApplied(ctx, `Viewer markdown set to ${value}`);
      } else if (id === "fleetView") {
        const enabled = value === "on";
        setFleetViewEnabled(enabled);
        notifyApplied(ctx, `Fleet view ${enabled ? "enabled" : "disabled"}`);
      } else if (id === "agentMentions") {
        const mode = value;
        setAgentMentionMode(mode);
        notifyApplied(
          ctx,
          mode === "off" ? "Agent mentions disabled" : mode === "model" ? "Agent mentions on \u2014 a conversation clone starts a mentioned agent off-screen" : "Agent mentions on \u2014 a mentioned agent starts here, with no model call"
        );
      } else if (id === "rememberAgents") {
        const enabled = value === "on";
        setRememberAgents(enabled);
        notifyApplied(ctx, `Remember agents ${enabled ? "enabled" : "disabled"}`);
      } else if (id === "widgetMode") {
        setWidgetMode(value);
        notifyApplied(ctx, `Widget set to ${value}`);
      }
    }
    let list;
    let currentIndex = 0;
    const result = await ctx.ui.custom((_tui, _theme, _kb, done) => {
      const items = buildItems();
      list = new import_pi_tui5.SettingsList(
        items,
        items.length + 2,
        (0, import_pi_coding_agent15.getSettingsListTheme)(),
        (id, newValue) => {
          applyValue(id, newValue);
        },
        () => done(void 0)
      );
      const container = new import_pi_tui5.Container();
      container.addChild(new import_pi_tui5.Text("\u2699  Subagent Settings", 0, 0));
      container.addChild(new import_pi_tui5.Spacer(1));
      container.addChild(list);
      return {
        render: (w2) => container.render(w2),
        invalidate: () => container.invalidate(),
        handleInput: (data) => {
          if ((0, import_pi_tui5.matchesKey)(data, "up")) {
            currentIndex = Math.max(0, currentIndex - 1);
          } else if ((0, import_pi_tui5.matchesKey)(data, "down")) {
            currentIndex = Math.min(items.length - 1, currentIndex + 1);
          }
          if ((0, import_pi_tui5.matchesKey)(data, import_pi_tui5.Key.enter) && NUMERIC_IDS.has(items[currentIndex].id)) {
            done(items[currentIndex].id);
            return;
          }
          list.handleInput?.(data);
        }
      };
    });
    if (result && NUMERIC_IDS.has(result)) {
      const current = result === "maxConcurrent" ? String(manager.getMaxConcurrent()) : result === "maxConcurrentForeground" ? String(manager.getMaxConcurrentForeground()) : result === "defaultMaxTurns" ? String(getDefaultMaxTurns() ?? 0) : result === "maxSubagentDepth" ? String(getMaxSubagentDepth()) : String(getGraceTurns());
      const label = result === "maxConcurrent" ? "Max concurrency (1+)" : result === "maxConcurrentForeground" ? "Max foreground concurrency (0 = unlimited)" : result === "defaultMaxTurns" ? "Default max turns (0 = unlimited)" : result === "maxSubagentDepth" ? "Nested depth (0/1 = nesting off)" : "Grace turns (1+)";
      let input = await ctx.ui.input(label, current);
      while (input != null) {
        const trimmed = input.trim();
        const n = Number(trimmed);
        if (trimmed !== "" && Number.isInteger(n)) {
          applyValue(result, String(n));
          await showSettings(ctx);
          return;
        }
        input = await ctx.ui.input(label, trimmed);
      }
    }
  }
  function persistSettings(ctx, changeMsg) {
    const { message, level } = persistSnapshot(changeMsg);
    if (level === "warning") ctx?.ui.notify(message, level);
  }
  function notifyApplied(ctx, successMsg) {
    const { message, level } = persistSnapshot(successMsg);
    ctx.ui.notify(message, level);
  }
  pi.registerCommand("agents", {
    description: "Manage agents",
    handler: async (_args, ctx) => {
      await showAgentsMenu(ctx);
    }
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  WORKFLOW_ENTRY_TYPE,
  configureDesktopHost,
  createRestoredSubagentTools,
  formatToolsSuffix,
  hasActiveWork,
  renderRunningAgentStatus,
  shutdownSubagentModule
});

return module.exports;
}
